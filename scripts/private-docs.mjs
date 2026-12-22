// Private docs behind a password, on the same Vercel site as the public docs.
//
// What it does: every request under `/internal/` goes through `middleware.js` (Vercel Routing
// Middleware, which runs before the CDN cache, so nothing cached can skip it). This module answers
// those requests:
// - no password configured on the deployment → 503 (fail closed: never serve without a password);
// - wrong or missing password → 401 with a Basic-auth prompt;
// - right password → the private page, fetched at request time from the PRIVATE GitHub repo
//   (PRIVATE_REPO below) with a read-only token. Nothing private is ever written into the public
//   build output, the public repo or GitHub Pages, so the gate is the only way in.
//
// Configuration (Vercel → Project → Settings → Environment Variables; never in this repo):
// - INTERNAL_DOCS_PASSWORD: the password (at least 16 characters; any user name is accepted);
// - ARCH_DOCS_TOKEN: a fine-grained GitHub token with read-only "Contents" access to PRIVATE_REPO
//   only, so a leaked token can read nothing else.
//
// Pages: `/internal/` and `/internal/architecture` redirect to `/internal/architecture/`, which
// serves `index.html` (the offline HLD/LLD viewer: one self-contained file). Anything else under
// `/internal/` is 404.

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/** The private repository that holds the architecture docs (`index.html` at its root). */
export const PRIVATE_REPO = 'vishwajit-vm/strutvane-architecture'

/** The shortest password accepted; a shorter one is treated as "not set up" (fail closed). */
export const MIN_PASSWORD_LENGTH = 16

/** How long a fetched page is kept in memory before it's checked against GitHub again. */
const CACHE_MS = 5 * 60 * 1000

/** Headers on every answer from this module: never cached by a browser or CDN, never indexed. */
const PRIVATE_HEADERS = Object.freeze({
  'cache-control': 'private, no-store, max-age=0',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
})

/** A random salt for this process: derived keys are never stored, so it never needs to persist. */
const SALT = randomBytes(16)

/** The configured password's derived key, computed once per process (scrypt is slow on purpose). */
const derivedCache = new Map()

/** @param {string} value */
function derive(value) {
  return scryptSync(value, SALT, 32)
}

/**
 * Compares a guess with the password in constant time. Both go through scrypt first: that makes
 * them the same length for `timingSafeEqual`, and makes every guess slow, which blunts guessing.
 * The configured side is derived once and kept in memory.
 * @param {string} guess
 * @param {string} password
 */
export function sameSecret(guess, password) {
  let expected = derivedCache.get(password)
  if (expected === undefined) {
    expected = derive(password)
    derivedCache.clear()
    derivedCache.set(password, expected)
  }
  return timingSafeEqual(derive(guess), expected)
}

/**
 * The password in a Basic `Authorization` header, or `null` when there is none or it's malformed.
 * The user name is ignored on purpose: one shared password, any name.
 * @param {string | null} header
 * @returns {string | null}
 * @example passwordFrom('Basic ' + btoa('me:secret')) // 'secret'
 */
export function passwordFrom(header) {
  if (header === null) return null
  const match = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header.trim())
  if (match === null) return null
  let decoded
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8')
  } catch {
    return null
  }
  const colon = decoded.indexOf(':')
  return colon === -1 ? null : decoded.slice(colon + 1)
}

/** @param {number} status @param {string} text @param {Record<string, string>} [extra] */
function plain(status, text, extra = {}) {
  return new Response(`${text}\n`, {
    status,
    headers: { ...PRIVATE_HEADERS, 'content-type': 'text/plain; charset=utf-8', ...extra },
  })
}

/** @type {{ html: string, etag: string | null, at: number } | null} */
let cached = null

/**
 * Reads `index.html` from the private repo, reusing the copy in memory for a few minutes and
 * asking GitHub with the last ETag after that (a 304 costs no download).
 * @param {string} token
 * @param {typeof fetch} fetchImpl
 * @param {() => number} now
 * @returns {Promise<string | null>} the page, or `null` when GitHub refuses or is unreachable
 */
async function privatePage(token, fetchImpl, now) {
  if (cached !== null && now() - cached.at < CACHE_MS) return cached.html
  /** @type {Record<string, string>} */
  const headers = {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github.raw',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'strutvane-docs-private',
  }
  if (cached?.etag) headers['if-none-match'] = cached.etag
  let response
  try {
    response = await fetchImpl(`https://api.github.com/repos/${PRIVATE_REPO}/contents/index.html?ref=main`, { headers })
  } catch {
    return cached?.html ?? null
  }
  if (response.status === 304 && cached !== null) {
    cached = { ...cached, at: now() }
    return cached.html
  }
  if (!response.ok) return null
  cached = { html: await response.text(), etag: response.headers.get('etag'), at: now() }
  return cached.html
}

/** Forgets the in-memory copy (tests use it). */
export function resetPrivateCache() {
  cached = null
}

/**
 * Answers one request under `/internal/`.
 * @param {Request} request
 * @param {{ env?: Record<string, string | undefined>, fetch?: typeof fetch, now?: () => number }} [options]
 * @returns {Promise<Response>}
 */
export async function handlePrivateRequest(request, options = {}) {
  const env = options.env ?? process.env
  const password = env['INTERNAL_DOCS_PASSWORD'] ?? ''
  const token = env['ARCH_DOCS_TOKEN'] ?? ''
  if (password.length < MIN_PASSWORD_LENGTH || token === '') {
    return plain(503, 'The private docs are not set up on this deployment.')
  }
  const given = passwordFrom(request.headers.get('authorization'))
  if (given === null || !sameSecret(given, password)) {
    return plain(401, 'This page is private. Enter the password you were given.', {
      'www-authenticate': 'Basic realm="Strutvane private docs", charset="UTF-8"',
    })
  }
  const url = new URL(request.url)
  if (url.pathname === '/internal' || url.pathname === '/internal/' || url.pathname === '/internal/architecture') {
    return new Response(null, { status: 308, headers: { ...PRIVATE_HEADERS, location: '/internal/architecture/' } })
  }
  if (url.pathname !== '/internal/architecture/' && url.pathname !== '/internal/architecture/index.html') {
    return plain(404, 'There is no private page here.')
  }
  const html = await privatePage(token, options.fetch ?? fetch, options.now ?? Date.now)
  if (html === null) return plain(502, 'The private docs could not be loaded from GitHub. Try again in a minute.')
  return new Response(html, { status: 200, headers: { ...PRIVATE_HEADERS, 'content-type': 'text/html; charset=utf-8' } })
}
