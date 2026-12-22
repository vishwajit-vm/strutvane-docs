// Private docs behind a password, on the same Vercel site as the public docs.
//
// What it does: every request under `/internal/` goes through `middleware.js` (Vercel Routing
// Middleware, which runs before the CDN cache, so nothing cached can skip it). This module answers
// those requests:
// - no password or token configured on the deployment → 503 (fail closed: never serve without one);
// - not signed in → a sign-in page in the docs' own look (never the browser's Basic-auth pop-up);
// - POST /internal/login with the right password → a signed, HttpOnly session cookie (12 hours),
//   then back to the page asked for; a wrong password shows the sign-in page again with a message;
// - signed in → the private page, fetched at request time from the PRIVATE GitHub repo
//   (PRIVATE_REPO below) with a read-only token. Nothing private is ever written into the public
//   build output, the public repo or GitHub Pages, so this gate is the only way in;
// - /internal/logout → clears the cookie.
//
// Configuration (Vercel → Project → Settings → Environment Variables; never in this repo):
// - INTERNAL_DOCS_PASSWORD: the password (at least 16 characters). Changing it signs everyone out,
//   because the session cookie is signed with a key derived from it;
// - ARCH_DOCS_TOKEN: a fine-grained GitHub token with read-only "Contents" access to PRIVATE_REPO
//   only, so a leaked token can read nothing else.

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/** The private repository that holds the architecture docs (`index.html` at its root). */
export const PRIVATE_REPO = 'vishwajit-vm/strutvane-architecture'

/** The shortest password accepted; a shorter one is treated as "not set up" (fail closed). */
export const MIN_PASSWORD_LENGTH = 16

/** The session cookie: scoped to /internal, HttpOnly, Secure, SameSite=Lax. */
export const SESSION_COOKIE = 'sv_internal'

/** How long a sign-in lasts. */
export const SESSION_SECONDS = 12 * 60 * 60

/** The page people land on after signing in. */
const HOME = '/internal/architecture/'

/** How long a fetched page is kept in memory before it's checked against GitHub again. */
const CACHE_MS = 5 * 60 * 1000

/** Headers on every answer from this module: never cached by a browser or CDN, never indexed. */
const PRIVATE_HEADERS = Object.freeze({
  'cache-control': 'private, no-store, max-age=0',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
})

// ---------------------------------------------------------------------------------------------
// Passwords and sessions
// ---------------------------------------------------------------------------------------------

/** A random salt for comparing guesses: derived keys are never stored, so it never persists. */
const GUESS_SALT = randomBytes(16)

/** Derived keys of the configured password, computed once per process (scrypt is slow on purpose). */
const derived = new Map()

/** @param {string} value @param {Buffer | string} salt */
function slowKey(value, salt) {
  return scryptSync(value, salt, 32)
}

/** @param {string} kind @param {string} password @param {Buffer | string} salt */
function configuredKey(kind, password, salt) {
  const cacheKey = `${kind}\u0000${password}`
  let key = derived.get(cacheKey)
  if (key === undefined) {
    key = slowKey(password, salt)
    if (derived.size > 8) derived.clear()
    derived.set(cacheKey, key)
  }
  return key
}

/**
 * Compares a guess with the password in constant time. Both go through scrypt first: that makes
 * them the same length for `timingSafeEqual`, and makes every guess slow, which blunts guessing.
 * @param {string} guess
 * @param {string} password
 */
export function sameSecret(guess, password) {
  return timingSafeEqual(slowKey(guess, GUESS_SALT), configuredKey('guess', password, GUESS_SALT))
}

/**
 * The key that signs session cookies: derived from the password with a fixed label, so every
 * server instance agrees on it and changing the password signs everyone out.
 * @param {string} password
 */
function sessionKey(password) {
  return configuredKey('session', password, 'strutvane-internal-session-v1')
}

/** @param {Buffer} key @param {string} payload */
function sign(key, payload) {
  return createHmac('sha256', key).update(payload).digest('base64url')
}

/**
 * A session cookie value: `v1.<expiry in seconds>.<signature>`.
 * @param {string} password
 * @param {number} nowMs
 */
export function issueSession(password, nowMs) {
  const payload = `v1.${Math.floor(nowMs / 1000) + SESSION_SECONDS}`
  return `${payload}.${sign(sessionKey(password), payload)}`
}

/**
 * Whether a cookie value is a valid, unexpired session for this password.
 * @param {string | null} value
 * @param {string} password
 * @param {number} nowMs
 */
export function validSession(value, password, nowMs) {
  if (value === null) return false
  const match = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value)
  if (match === null) return false
  if (Number(match[1]) * 1000 <= nowMs) return false
  const expected = Buffer.from(sign(sessionKey(password), `v1.${match[1]}`))
  const given = Buffer.from(match[2])
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * One cookie's value from a `Cookie` header.
 * @param {string | null} header
 * @param {string} name
 */
export function cookieValue(header, name) {
  if (header === null) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

/** A `next` target is kept only when it's a plain path inside /internal/ (no open redirects). */
function safeNext(value) {
  return typeof value === 'string' && /^\/internal\/[A-Za-z0-9/_.-]*$/.test(value) && !value.includes('..') ? value : HOME
}

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------

/** @param {string} text */
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

/**
 * The sign-in page, in the docs' own look (paper and ink, a hard shadow, the butter button,
 * light and dark). Self-contained: no script, no request to the public site.
 * @param {{ next: string, error?: string }} options
 */
export function signInPage({ next, error }) {
  const message = error === undefined ? '' : `<p class="error" role="alert">${escapeHtml(error)}</p>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Private docs · Strutvane</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root { --ink:#15130f; --paper:#fffdf8; --page:#f4efe6; --muted:#5b554b; --line:#15130f; --butter:#ffe07a; --orange:#ff5b1f; --rose:#ffc4d6; --card:#fffdf8; --dot:rgb(21 19 15 / .09); color-scheme: light dark; }
  @media (prefers-color-scheme: dark) { :root { --page:#15130f; --card:#2a261f; --paper:#fffdf8; --muted:#b9b0a1; --line:#d9d1c2; --dot:rgb(244 239 230 / .07); } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:24px 16px; background: var(--page) radial-gradient(var(--dot) 1.2px, transparent 1.2px) 0 0 / 22px 22px; color: var(--paper); font: 16px/1.6 Inter, ui-sans-serif, system-ui, sans-serif; }
  @media (prefers-color-scheme: light) { body { color: var(--ink); } }
  main { width: min(440px, 100%); }
  .brand { display:flex; align-items:center; gap:10px; margin: 0 0 18px; font: 800 1.35rem/1 'Bricolage Grotesque', Inter, sans-serif; letter-spacing:-.02em; color: inherit; text-decoration:none; }
  .brand svg { flex:none; }
  .card { background: var(--card); border: 1.6px solid var(--line); border-radius: 18px; box-shadow: 6px 6px 0 0 var(--line); padding: 28px 26px 24px; }
  .pill { display:inline-block; margin-bottom: 14px; padding: 2px 12px; border: 1.4px solid var(--line); border-radius: 999px; background: var(--butter); color: #15130f; font-size:.78rem; font-weight:700; }
  h1 { margin: 0 0 8px; font: 800 2rem/1.1 'Bricolage Grotesque', Inter, sans-serif; letter-spacing:-.03em; }
  p.lead { margin: 0 0 22px; color: var(--muted); }
  label { display:block; margin-bottom: 6px; font-weight:600; font-size:.92rem; }
  input[type=password] { width:100%; padding: 12px 14px; border: 1.6px solid var(--line); border-radius: 12px; background: transparent; color: inherit; font: inherit; outline: none; transition: box-shadow .15s ease; }
  input[type=password]:focus-visible { box-shadow: 3px 3px 0 0 var(--orange); }
  button { margin-top: 16px; width:100%; padding: 12px 16px; border: 1.6px solid var(--line); border-radius: 999px; background: var(--butter); color: #15130f; font: 700 1rem/1.2 Inter, sans-serif; cursor:pointer; box-shadow: 3px 3px 0 0 var(--line); transition: transform .12s ease, box-shadow .12s ease; }
  button:hover { transform: translate(-1px,-1px); box-shadow: 5px 5px 0 0 var(--orange); }
  button:active { transform: translate(2px,2px); box-shadow: 0 0 0 0 var(--line); }
  button:focus-visible { outline: 2.5px solid var(--orange); outline-offset: 3px; }
  .error { margin: 0 0 16px; padding: 10px 14px; border: 1.4px solid var(--line); border-radius: 12px; background: var(--rose); color:#4b1726; font-weight:600; font-size:.92rem; }
  .foot { margin: 18px 4px 0; font-size:.88rem; color: var(--muted); }
  .foot a { color: inherit; }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<main>
  <a class="brand" href="/"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 20 20 4"/><path d="M9 4h11v11"/></svg>Strutvane</a>
  <div class="card">
    <span class="pill">Private</span>
    <h1>Architecture docs</h1>
    <p class="lead">The HLD and LLD for every Strutvane package. Enter the password you were given to read them.</p>
    ${message}
    <form method="post" action="/internal/login" autocomplete="on">
      <input type="hidden" name="next" value="${escapeHtml(next)}">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
      <button type="submit">Sign in</button>
    </form>
  </div>
  <p class="foot">You stay signed in on this browser for 12 hours. <a href="/">Back to the public docs</a></p>
</main>
</body>
</html>`
}

/** @param {number} status @param {string} text */
function plain(status, text) {
  return new Response(`${text}\n`, { status, headers: { ...PRIVATE_HEADERS, 'content-type': 'text/plain; charset=utf-8' } })
}

/** @param {number} status @param {{ next: string, error?: string }} options */
function html(status, options) {
  return new Response(signInPage(options), { status, headers: { ...PRIVATE_HEADERS, 'content-type': 'text/html; charset=utf-8' } })
}

/** @param {string} location @param {Record<string, string>} [extra] */
function redirect(location, extra = {}) {
  return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, location, ...extra } })
}

// ---------------------------------------------------------------------------------------------
// The private page from GitHub
// ---------------------------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------------------------

/**
 * A POST must come from this site: when the browser sends an Origin, it has to match ours.
 * @param {Request} request
 */
function sameOrigin(request) {
  const origin = request.headers.get('origin')
  return origin === null || origin === new URL(request.url).origin
}

/**
 * Answers one request under `/internal/`.
 * @param {Request} request
 * @param {{ env?: Record<string, string | undefined>, fetch?: typeof fetch, now?: () => number }} [options]
 * @returns {Promise<Response>}
 */
export async function handlePrivateRequest(request, options = {}) {
  const env = options.env ?? process.env
  const now = options.now ?? Date.now
  const password = env['INTERNAL_DOCS_PASSWORD'] ?? ''
  const token = env['ARCH_DOCS_TOKEN'] ?? ''
  if (password.length < MIN_PASSWORD_LENGTH || token === '') {
    return plain(503, 'The private docs are not set up on this deployment.')
  }
  const url = new URL(request.url)
  const path = url.pathname

  if (path === '/internal/logout') {
    return redirect('/internal/login', { 'set-cookie': `${SESSION_COOKIE}=; Path=/internal; Max-Age=0; HttpOnly; Secure; SameSite=Lax` })
  }

  if (path === '/internal/login') {
    if (request.method === 'POST') {
      if (!sameOrigin(request)) return plain(403, 'Sign in from the sign-in page.')
      let form
      try {
        form = await request.formData()
      } catch {
        return html(400, { next: HOME, error: 'That sign-in did not arrive in one piece. Please try again.' })
      }
      const guess = form.get('password')
      const next = safeNext(form.get('next'))
      if (typeof guess !== 'string' || guess.length === 0 || guess.length > 1024 || !sameSecret(guess, password)) {
        return html(401, { next, error: "That password didn't match. Check it and try again." })
      }
      const cookie = `${SESSION_COOKIE}=${issueSession(password, now())}; Path=/internal; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`
      return redirect(next, { 'set-cookie': cookie })
    }
    if (validSession(cookieValue(request.headers.get('cookie'), SESSION_COOKIE), password, now())) return redirect(HOME)
    return html(200, { next: safeNext(url.searchParams.get('next')) })
  }

  if (!validSession(cookieValue(request.headers.get('cookie'), SESSION_COOKIE), password, now())) {
    // Show the sign-in page right here (401), so the address stays the one that was asked for.
    return html(401, { next: safeNext(path === '/internal' ? HOME : path) })
  }

  if (path === '/internal' || path === '/internal/' || path === '/internal/architecture') return redirect(HOME)
  if (path !== HOME && path !== '/internal/architecture/index.html') return plain(404, 'There is no private page here.')
  const page = await privatePage(token, options.fetch ?? fetch, now)
  if (page === null) return plain(502, 'The private docs could not be loaded from GitHub. Try again in a minute.')
  return new Response(page, { status: 200, headers: { ...PRIVATE_HEADERS, 'content-type': 'text/html; charset=utf-8' } })
}
