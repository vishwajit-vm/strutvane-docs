// Tests for scripts/private-docs.mjs: the sign-in page and session in front of /internal/ (fail
// closed, nothing served without a valid session, no open redirect, the page fetched from GitHub).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  MIN_PASSWORD_LENGTH,
  PRIVATE_REPO,
  SESSION_COOKIE,
  SESSION_SECONDS,
  cookieValue,
  handlePrivateRequest,
  issueSession,
  resetPrivateCache,
  sameSecret,
  signInPage,
  validSession,
  withSignOut,
} from './private-docs.mjs'

const PASSWORD = 'correct-horse-battery-staple' // trufflehog:ignore (test value)
const TOKEN = 'test-token-not-real' // trufflehog:ignore (test value)
const env = { INTERNAL_DOCS_PASSWORD: PASSWORD, ARCH_DOCS_TOKEN: TOKEN }
const ORIGIN = 'https://strutvane-docs.vercel.app'
const NOW = 1_800_000_000_000

/** @param {string} path @param {{ cookie?: string, method?: string, body?: Record<string, string>, origin?: string }} [o] */
function req(path, o = {}) {
  const headers = {}
  if (o.cookie !== undefined) headers.cookie = o.cookie
  if (o.origin !== undefined) headers.origin = o.origin
  if (o.body !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded'
  return new Request(`${ORIGIN}${path}`, {
    method: o.method ?? 'GET',
    headers,
    body: o.body === undefined ? undefined : new URLSearchParams(o.body).toString(),
  })
}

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

const run = (request, extra = {}) => handlePrivateRequest(request, { env, now: () => NOW, ...extra })
const sessionCookie = () => `${SESSION_COOKIE}=${issueSession(PASSWORD, NOW)}`

beforeEach(() => resetPrivateCache())

describe('sessions', () => {
  it('a fresh session is valid; an expired, tampered or other-password one is not', () => {
    const value = issueSession(PASSWORD, NOW)
    assert.equal(validSession(value, PASSWORD, NOW), true)
    assert.equal(validSession(value, PASSWORD, NOW + SESSION_SECONDS * 1000 + 1), false)
    assert.equal(validSession(value.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), PASSWORD, NOW), false)
    assert.equal(validSession(value, `${PASSWORD}-changed`, NOW), false, 'changing the password signs everyone out')
    assert.equal(validSession(null, PASSWORD, NOW), false)
    assert.equal(validSession('v1.99999999999.short', PASSWORD, NOW), false)
  })

  it('reads one cookie out of a Cookie header', () => {
    assert.equal(cookieValue('a=1; sv_internal=xyz; b=2', 'sv_internal'), 'xyz')
    assert.equal(cookieValue('a=1', 'sv_internal'), null)
    assert.equal(cookieValue(null, 'sv_internal'), null)
  })

  it('compares passwords of any length without throwing', () => {
    assert.equal(sameSecret(PASSWORD, PASSWORD), true)
    assert.equal(sameSecret('short', PASSWORD), false)
  })
})

describe('handlePrivateRequest', () => {
  it('fails closed (503) when the password or the token is not configured, or the password is short', async () => {
    for (const bad of [{}, { ARCH_DOCS_TOKEN: TOKEN }, { INTERNAL_DOCS_PASSWORD: PASSWORD }, { ...env, INTERNAL_DOCS_PASSWORD: 'x'.repeat(MIN_PASSWORD_LENGTH - 1) }]) {
      const res = await handlePrivateRequest(req('/internal/architecture/', { cookie: sessionCookie() }), { env: bad, now: () => NOW })
      assert.equal(res.status, 503)
    }
  })

  it('shows the themed sign-in page (no Basic-auth pop-up) and fetches nothing without a session', async () => {
    const github = fakeGitHub()
    const res = await run(req('/internal/architecture/'), { fetch: github.impl })
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('www-authenticate'), null, 'never triggers the browser prompt')
    assert.equal(res.headers.get('cache-control'), 'private, no-store, max-age=0')
    const page = await res.text()
    assert.match(page, /<form method="post" action="\/internal\/login\/"/)
    assert.match(page, /name="next" value="\/internal\/architecture\/"/)
    assert.doesNotMatch(page, /<title>Architecture<\/title>/)
    assert.equal(github.calls.length, 0)
  })

  it('signs in with the right password: a Secure HttpOnly cookie scoped to /internal, then back to the page', async () => {
    const res = await run(req('/internal/login', { method: 'POST', origin: ORIGIN, body: { password: PASSWORD, next: '/internal/architecture/' } }))
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), '/internal/architecture/')
    const cookie = res.headers.get('set-cookie') ?? ''
    assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=v1\\.`))
    for (const part of ['Path=/internal', 'HttpOnly', 'Secure', 'SameSite=Lax', `Max-Age=${SESSION_SECONDS}`]) assert.ok(cookie.includes(part), part)
  })

  it('a wrong password shows the page again with a friendly message and sets no cookie', async () => {
    const res = await run(req('/internal/login', { method: 'POST', origin: ORIGIN, body: { password: 'wrong-password-123456', next: '/internal/architecture/' } }))
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('set-cookie'), null)
    assert.match(await res.text(), /didn&#39;t match/)
  })

  it('refuses a sign-in posted from another site, and never redirects outside /internal/', async () => {
    const cross = await run(req('/internal/login', { method: 'POST', origin: 'https://evil.example', body: { password: PASSWORD } }))
    assert.equal(cross.status, 403)
    for (const next of ['https://evil.example/', '//evil.example', '/internal/../docs', '/docs/0.5.x/']) {
      const res = await run(req('/internal/login', { method: 'POST', origin: ORIGIN, body: { password: PASSWORD, next } }))
      assert.equal(res.headers.get('location'), '/internal/architecture/', next)
    }
  })

  it('serves the private page from the private repo with a valid session, never cached', async () => {
    const github = fakeGitHub()
    const res = await run(req('/internal/architecture/', { cookie: sessionCookie() }), { fetch: github.impl })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'private, no-store, max-age=0')
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow')
    assert.match(await res.text(), /Architecture/)
    assert.equal(github.calls[0].url, `https://api.github.com/repos/${PRIVATE_REPO}/contents/index.html?ref=main`)
    assert.equal(github.calls[0].headers.authorization, `Bearer ${TOKEN}`)
  })

  it('redirects /internal and the sign-in page to the docs when signed in, and 404s unknown paths', async () => {
    for (const path of ['/internal', '/internal/', '/internal/login', '/internal/login/']) {
      const res = await run(req(path, { cookie: sessionCookie() }))
      assert.equal(res.status, 303, path)
      assert.equal(res.headers.get('location'), '/internal/architecture/')
    }
    assert.equal((await run(req('/internal/other/', { cookie: sessionCookie() }))).status, 404)
  })

  it('accepts the sign-in post at /internal/login/ (Vercel adds the trailing slash with a 308)', async () => {
    const res = await run(req('/internal/login/', { method: 'POST', origin: ORIGIN, body: { password: PASSWORD, next: '/internal/architecture/' } }))
    assert.equal(res.status, 303)
    assert.match(res.headers.get('set-cookie') ?? '', /^sv_internal=v1\./)
    const out = await run(req('/internal/logout/', { cookie: sessionCookie() }))
    assert.equal(out.headers.get('location'), '/internal/login/')
    assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/)
  })

  it('signs out by clearing the cookie', async () => {
    const res = await run(req('/internal/logout', { cookie: sessionCookie() }))
    assert.equal(res.status, 303)
    assert.match(res.headers.get('set-cookie') ?? '', /Max-Age=0/)
  })

  it('keeps the page in memory for a few minutes, then revalidates with the ETag', async () => {
    let clock = NOW
    const github = fakeGitHub([{ status: 200, body: '<!doctype html><title>Architecture</title>', etag: 'W/"1"' }, { status: 304 }])
    const ask = () => handlePrivateRequest(req('/internal/architecture/', { cookie: sessionCookie() }), { env, fetch: github.impl, now: () => clock })
    assert.equal((await ask()).status, 200)
    clock += 60_000
    assert.equal((await ask()).status, 200)
    assert.equal(github.calls.length, 1)
    clock += 10 * 60_000
    assert.equal((await ask()).status, 200)
    assert.equal(github.calls.length, 2)
    assert.equal(github.calls[1].headers['if-none-match'], 'W/"1"')
  })

  it('answers 502 (and leaks nothing) when GitHub refuses the token or is unreachable', async () => {
    for (const answer of [{ status: 401, body: 'Bad credentials' }, new Error('network down')]) {
      resetPrivateCache()
      const res = await run(req('/internal/architecture/', { cookie: sessionCookie() }), { fetch: fakeGitHub([answer]).impl })
      assert.equal(res.status, 502)
      assert.doesNotMatch(await res.text(), /Bad credentials|network/)
    }
  })

  it('every message is a themed page (never plain text) that says nothing internal', async () => {
    const cases = [
      [await handlePrivateRequest(req('/internal/architecture/'), { env: {}, now: () => NOW }), 503, /Not open yet/],
      [await run(req('/internal/other/', { cookie: sessionCookie() })), 404, /Nothing here/],
      [await run(req('/internal/login', { method: 'POST', origin: 'https://evil.example', body: { password: PASSWORD } })), 403, /Sign in from the sign-in page/],
      [await run(req('/internal/architecture/', { cookie: sessionCookie() }), { fetch: fakeGitHub([{ status: 401, body: 'Bad credentials' }]).impl }), 502, /couldn&#39;t load the docs/],
    ]
    for (const [res, status, text] of cases) {
      assert.equal(res.status, status)
      assert.match(res.headers.get('content-type') ?? '', /^text\/html/)
      const body = await res.text()
      assert.match(body, /<main>/)
      assert.match(body, text)
      assert.doesNotMatch(body, /Bad credentials|GitHub|ARCH_DOCS_TOKEN/)
      resetPrivateCache()
    }
  })

  it('trims a pasted token (a stray space or line break would break the request)', async () => {
    const github = fakeGitHub()
    const res = await handlePrivateRequest(req('/internal/architecture/', { cookie: sessionCookie() }), {
      env: { ...env, ARCH_DOCS_TOKEN: `  ${TOKEN}\n` },
      now: () => NOW,
      fetch: github.impl,
    })
    assert.equal(res.status, 200)
    assert.equal(github.calls[0].headers.authorization, `Bearer ${TOKEN}`)
  })

  it('sends the page gzipped when the browser accepts it', async () => {
    const big = `<!doctype html><title>Architecture</title>${'x'.repeat(50_000)}`
    const r = req('/internal/architecture/', { cookie: sessionCookie() })
    const withGzip = new Request(r, { headers: { cookie: r.headers.get('cookie') ?? '', 'accept-encoding': 'gzip, deflate, br' } })
    const res = await run(withGzip, { fetch: fakeGitHub([{ status: 200, body: big }]).impl })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-encoding'), 'gzip')
    const { gunzipSync } = await import('node:zlib')
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.ok(bytes.length < big.length / 10)
    assert.equal(gunzipSync(bytes).toString(), withSignOut(big))
  })

  it('adds a sign-out button to the private page, just before </body>', async () => {
    const github = fakeGitHub([{ status: 200, body: '<!doctype html><title>Architecture</title><body><p>docs</p></body></html>' }])
    const res = await run(req('/internal/architecture/', { cookie: sessionCookie() }), { fetch: github.impl })
    const body = await res.text()
    assert.match(body, /<p>docs<\/p><a href="\/internal\/logout\/" class="sv-internal-signout"[^>]*>Sign out<\/a>/)
    assert.ok(body.indexOf('sv-internal-signout') < body.lastIndexOf('</body>'))
    assert.equal(withSignOut('no body tag').endsWith('</style>'), true)
  })

  it('accepts the password with stray spaces in the setting or the form', async () => {
    const res = await handlePrivateRequest(req('/internal/login/', { method: 'POST', origin: ORIGIN, body: { password: ` ${PASSWORD} ` } }), { env: { ...env, INTERNAL_DOCS_PASSWORD: `${PASSWORD}\n` }, now: () => NOW })
    assert.equal(res.status, 303)
    assert.match(res.headers.get('set-cookie') ?? '', /^sv_internal=v1\./)
  })

  it('the health check says whether GitHub answers and why not, never the content or the token', async () => {
    const ok = await run(req('/internal/health/'), { fetch: fakeGitHub().impl })
    assert.equal(ok.status, 200)
    const body = await ok.json()
    assert.equal(body.github, 'ok')
    assert.equal(typeof body.bytes, 'number')
    resetPrivateCache()
    const bad = await run(req('/internal/health'), { fetch: fakeGitHub([{ status: 401, body: 'Bad credentials' }]).impl })
    assert.equal(bad.status, 502)
    const info = await bad.json()
    assert.equal(info.status, 401)
    assert.equal(info.message, 'Bad credentials')
    assert.equal(JSON.stringify(info).includes(TOKEN), false)
  })

  it('a real browser sign-in goes straight to the page, also when the browser sends Origin: null', async () => {
    const post = (site) => new Request(`${ORIGIN}/internal/login/`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'null', 'sec-fetch-site': site }, body: new URLSearchParams({ password: PASSWORD, next: '/internal/architecture/' }).toString() })
    const browser = post('same-origin')
    const res = await run(browser)
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), '/internal/architecture/')
    const foreign = post('cross-site')
    assert.equal((await run(foreign)).status, 403)
    const page = await run(req('/internal/architecture/'))
    assert.equal(page.headers.get('referrer-policy'), 'same-origin')
  })

  it('the sign-in page has an accessible show/hide password button', () => {
    const page = signInPage({ next: '/internal/architecture/' })
    assert.match(page, /<button type="button" class="eye" aria-controls="password" aria-pressed="false" aria-label="Show password"/)
    assert.match(page, /input\.type = show \? 'text' : 'password'/)
  })

  it('the sign-in page escapes what it echoes', () => {
    assert.doesNotMatch(signInPage({ next: '/internal/"><script>x</script>', error: '<b>' }), /<script>x|<b>/)
  })
})
