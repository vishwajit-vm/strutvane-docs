// Tests for scripts/private-docs.mjs: the password gate in front of /internal/ (fail closed, no
// timing leak, nothing served without the password, the private page fetched from GitHub).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { MIN_PASSWORD_LENGTH, PRIVATE_REPO, handlePrivateRequest, passwordFrom, resetPrivateCache, sameSecret } from './private-docs.mjs'

const PASSWORD = 'correct-horse-battery-staple' // trufflehog:ignore (test value)
const TOKEN = 'test-token-not-real' // trufflehog:ignore (test value)
const env = { INTERNAL_DOCS_PASSWORD: PASSWORD, ARCH_DOCS_TOKEN: TOKEN }
const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`
const req = (path, authorization) =>
  new Request(`https://strutvane-docs.vercel.app${path}`, { headers: authorization === undefined ? {} : { authorization } })

/** A fake GitHub that records calls and answers with the page. */
function fakeGitHub(answers = [{ status: 200, body: '<!doctype html><title>Architecture</title>', etag: 'W/"1"' }]) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, headers: init.headers })
    const next = answers[Math.min(calls.length - 1, answers.length - 1)]
    if (next instanceof Error) throw next
    return new Response(next.status === 304 ? null : next.body, { status: next.status, headers: next.etag ? { etag: next.etag } : {} })
  }
  return { impl, calls }
}

beforeEach(() => resetPrivateCache())

describe('passwordFrom', () => {
  it('reads the password and ignores the user name', () => {
    assert.equal(passwordFrom(basic('anyone', 'pa:ss')), 'pa:ss')
  })
  it('returns null for a missing, non-Basic or malformed header', () => {
    assert.equal(passwordFrom(null), null)
    assert.equal(passwordFrom('Bearer abc'), null)
    assert.equal(passwordFrom('Basic !!!'), null)
    assert.equal(passwordFrom(`Basic ${Buffer.from('no-colon').toString('base64')}`), null)
  })
})

describe('sameSecret', () => {
  it('compares values of any length without throwing', () => {
    assert.equal(sameSecret('a', 'a'), true)
    assert.equal(sameSecret('a', 'a-much-longer-value'), false)
  })
})

describe('handlePrivateRequest', () => {
  it('fails closed (503) when the password or the token is not configured, or the password is short', async () => {
    const github = fakeGitHub()
    for (const bad of [{}, { ARCH_DOCS_TOKEN: TOKEN }, { INTERNAL_DOCS_PASSWORD: PASSWORD }, { ...env, INTERNAL_DOCS_PASSWORD: 'x'.repeat(MIN_PASSWORD_LENGTH - 1) }]) {
      const res = await handlePrivateRequest(req('/internal/architecture/', basic('me', PASSWORD)), { env: bad, fetch: github.impl })
      assert.equal(res.status, 503)
    }
    assert.equal(github.calls.length, 0, 'nothing is fetched without a configured gate')
  })

  it('asks for the password (401 + Basic prompt) when it is missing or wrong, and fetches nothing', async () => {
    const github = fakeGitHub()
    for (const authorization of [undefined, basic('me', 'wrong-password-123456'), 'Bearer x']) {
      const res = await handlePrivateRequest(req('/internal/architecture/', authorization), { env, fetch: github.impl })
      assert.equal(res.status, 401)
      assert.match(res.headers.get('www-authenticate') ?? '', /^Basic realm=/)
      assert.equal(res.headers.get('cache-control'), 'private, no-store, max-age=0')
      assert.doesNotMatch(await res.text(), /Architecture/)
    }
    assert.equal(github.calls.length, 0)
  })

  it('serves the private page from the private repo with the right password, never cached', async () => {
    const github = fakeGitHub()
    const res = await handlePrivateRequest(req('/internal/architecture/', basic('anyone', PASSWORD)), { env, fetch: github.impl })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /^text\/html/)
    assert.equal(res.headers.get('cache-control'), 'private, no-store, max-age=0')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow')
    assert.match(await res.text(), /Architecture/)
    assert.equal(github.calls.length, 1)
    assert.equal(github.calls[0].url, `https://api.github.com/repos/${PRIVATE_REPO}/contents/index.html?ref=main`)
    assert.equal(github.calls[0].headers.authorization, `Bearer ${TOKEN}`)
  })

  it('redirects /internal and /internal/architecture to the page, and 404s anything else', async () => {
    const github = fakeGitHub()
    for (const path of ['/internal', '/internal/', '/internal/architecture']) {
      const res = await handlePrivateRequest(req(path, basic('me', PASSWORD)), { env, fetch: github.impl })
      assert.equal(res.status, 308)
      assert.equal(res.headers.get('location'), '/internal/architecture/')
    }
    const missing = await handlePrivateRequest(req('/internal/other/', basic('me', PASSWORD)), { env, fetch: github.impl })
    assert.equal(missing.status, 404)
    assert.equal(github.calls.length, 0)
  })

  it('keeps the page in memory for a few minutes, then revalidates with the ETag', async () => {
    let clock = 0
    const github = fakeGitHub([
      { status: 200, body: '<!doctype html><title>Architecture</title>', etag: 'W/"1"' },
      { status: 304 },
    ])
    const ask = () => handlePrivateRequest(req('/internal/architecture/', basic('me', PASSWORD)), { env, fetch: github.impl, now: () => clock })
    assert.equal((await ask()).status, 200)
    clock += 60_000
    assert.equal((await ask()).status, 200)
    assert.equal(github.calls.length, 1, 'served from memory within the cache window')
    clock += 10 * 60_000
    const res = await ask()
    assert.equal(res.status, 200)
    assert.match(await res.text(), /Architecture/)
    assert.equal(github.calls.length, 2)
    assert.equal(github.calls[1].headers['if-none-match'], 'W/"1"')
  })

  it('answers 502 (and leaks nothing) when GitHub refuses the token or is unreachable', async () => {
    for (const answer of [{ status: 401, body: 'Bad credentials' }, new Error('network down')]) {
      resetPrivateCache()
      const github = fakeGitHub([answer])
      const res = await handlePrivateRequest(req('/internal/architecture/', basic('me', PASSWORD)), { env, fetch: github.impl })
      assert.equal(res.status, 502)
      assert.doesNotMatch(await res.text(), /Bad credentials|network/)
    }
  })
})
