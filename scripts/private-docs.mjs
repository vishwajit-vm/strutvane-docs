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
import { gzipSync } from 'node:zlib'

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
  // same-origin, not no-referrer: with no-referrer a browser sends `Origin: null` on the sign-in
  // form, which looked like a cross-site post. Nothing is ever sent to other sites either way.
  'referrer-policy': 'same-origin',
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
 * The page shell every answer from the private area uses: the docs' own look (paper and ink, a
 * hard shadow, the butter button, light and dark). Self-contained: no script.
 * @param {{ title: string, body: string }} options
 */
function pageShell({ title, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)} · Strutvane</title>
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
  /* The Strutvane logo (orange S-arrow on an ink tile). Its outline uses --line: ink on the light
     page (invisible against the tile), cream on the dark page so the tile keeps its edge. */
  .brand-tile { stroke: var(--line); }
  .card { background: var(--card); border: 1.6px solid var(--line); border-radius: 18px; box-shadow: 6px 6px 0 0 var(--line); padding: 28px 26px 24px; }
  .pill { display:inline-block; margin-bottom: 14px; padding: 2px 12px; border: 1.4px solid var(--line); border-radius: 999px; background: var(--butter); color: #15130f; font-size:.78rem; font-weight:700; }
  h1 { margin: 0 0 8px; font: 800 2rem/1.1 'Bricolage Grotesque', Inter, sans-serif; letter-spacing:-.03em; }
  p.lead { margin: 0 0 22px; color: var(--muted); }
  label { display:block; margin-bottom: 6px; font-weight:600; font-size:.92rem; }
  .field { position: relative; }
  .field input { width:100%; padding: 12px 52px 12px 14px; border: 1.6px solid var(--line); border-radius: 12px; background: transparent; color: inherit; font: inherit; outline: none; transition: box-shadow .15s ease; }
  .field input:focus-visible { box-shadow: 3px 3px 0 0 var(--orange); }
  .eye { position:absolute; top:50%; right:7px; width:38px; height:38px; margin:0; padding:0; display:grid; place-items:center; transform: translateY(-50%); border: 1.4px solid transparent; border-radius: 10px; background: transparent; color: inherit; box-shadow: none; cursor:pointer; transition: background-color .15s ease, border-color .15s ease, transform .15s ease; }
  .eye:hover { background: var(--butter); border-color: var(--line); color:#15130f; transform: translateY(-50%) scale(1.06); box-shadow:none; }
  .eye:active { transform: translateY(-50%) scale(.94); }
  .eye:focus-visible { outline: 2.5px solid var(--orange); outline-offset: 2px; }
  .eye svg { overflow: visible; }
  .eye .lid { transition: transform .28s cubic-bezier(.2,.8,.2,1); transform-origin: 12px 12px; }
  .eye .pupil { transition: transform .28s cubic-bezier(.2,1.4,.3,1), opacity .2s ease; transform-origin: 12px 12px; }
  .eye .slash { stroke-dasharray: 30; stroke-dashoffset: 0; transition: stroke-dashoffset .32s cubic-bezier(.2,.8,.2,1); }
  .eye[aria-pressed="true"] .slash { stroke-dashoffset: 30; }
  .eye[aria-pressed="false"] .lid { transform: scaleY(.82); }
  .eye[aria-pressed="false"] .pupil { transform: scale(.6); opacity: .55; }
  .eye[aria-pressed="true"] .pupil { transform: scale(1); opacity: 1; }
  button { margin-top: 16px; width:100%; padding: 12px 16px; border: 1.6px solid var(--line); border-radius: 999px; background: var(--butter); color: #15130f; font: 700 1rem/1.2 Inter, sans-serif; cursor:pointer; box-shadow: 3px 3px 0 0 var(--line); transition: transform .12s ease, box-shadow .12s ease; }
  button:hover { transform: translate(-1px,-1px); box-shadow: 5px 5px 0 0 var(--orange); }
  button:active { transform: translate(2px,2px); box-shadow: 0 0 0 0 var(--line); }
  button:focus-visible { outline: 2.5px solid var(--orange); outline-offset: 3px; }
  .error { margin: 0 0 16px; padding: 10px 14px; border: 1.4px solid var(--line); border-radius: 12px; background: var(--rose); color:#4b1726; font-weight:600; font-size:.92rem; }
  .foot { margin: 18px 4px 0; font-size:.88rem; color: var(--muted); }
  .foot a { color: inherit; }
  .actions { display:flex; flex-wrap:wrap; gap:10px; margin-top: 6px; }
  .btn { display:inline-block; padding: 10px 18px; border: 1.6px solid var(--line); border-radius: 999px; background: var(--butter); color: #15130f; font-weight:700; text-decoration:none; box-shadow: 3px 3px 0 0 var(--line); transition: transform .12s ease, box-shadow .12s ease; }
  .btn:hover { transform: translate(-1px,-1px); box-shadow: 5px 5px 0 0 var(--orange); }
  .btn.ghost { background: transparent; color: inherit; }
  .pill.rose { background: var(--rose); }
  .pill.sky { background: #bde3ff; }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<main>
  <a class="brand" href="/"><svg width="30" height="30" viewBox="0 0 100 100" aria-hidden="true"><rect class="brand-tile" x="2" y="2" width="96" height="96" rx="22" fill="#15130f" stroke-width="4"/><g transform="translate(-5 2)"><path d="M62 29 H36 V50 H64 V71 H30" fill="none" stroke="#ff5b1f" stroke-width="12" stroke-miterlimit="10" stroke-linecap="square"/><polygon points="58,18 80,29 58,40" fill="#ff5b1f"/></g></svg>Strutvane</a>
${body}
</main>
</body>
</html>`
}

/**
 * The sign-in page.
 * @param {{ next: string, error?: string }} options
 */
export function signInPage({ next, error }) {
  const message = error === undefined ? '' : `<p class="error" role="alert">${escapeHtml(error)}</p>`
  return pageShell({
    title: 'Private docs',
    body: `  <div class="card">
    <span class="pill">Private</span>
    <h1>Architecture docs</h1>
    <p class="lead">The HLD and LLD for every Strutvane package. Enter the password you were given to read them.</p>
    ${message}
    <form method="post" action="/internal/login/" autocomplete="on">
      <input type="hidden" name="next" value="${escapeHtml(next)}">
      <label for="password">Password</label>
      <div class="field">
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
        <button type="button" class="eye" aria-controls="password" aria-pressed="false" aria-label="Show password" title="Show password" hidden>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="lid" d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle class="pupil" cx="12" cy="12" r="3"/><path class="slash" d="M3 3l18 18"/></svg>
        </button>
      </div>
      <script>
        (() => {
          const input = document.getElementById('password')
          const eye = document.querySelector('.eye')
          if (!input || !eye) return
          eye.hidden = false
          eye.addEventListener('click', () => {
            const show = input.type === 'password'
            input.type = show ? 'text' : 'password'
            eye.setAttribute('aria-pressed', String(show))
            const label = show ? 'Hide password' : 'Show password'
            eye.setAttribute('aria-label', label)
            eye.title = label
            input.focus({ preventScroll: true })
            const end = input.value.length
            try { input.setSelectionRange(end, end) } catch {}
          })
          // Never submit the password as visible text left on screen: hide it again on submit.
          input.form?.addEventListener('submit', () => { input.type = 'password' })
        })()
      </script>
      <button type="submit">Sign in</button>
    </form>
  </div>
  <p class="foot">You stay signed in on this browser for 12 hours. <a href="/">Back to the public docs</a></p>`,
  })
}

/** What each message page says. Friendly words; no internal detail ever reaches the visitor. */
const MESSAGES = Object.freeze({
  'not-set-up': { pill: 'Private', tone: '', title: 'Not open yet', text: "The private docs aren't switched on for this site yet. If you look after the site, add the two settings described in the docs repository's README, then redeploy." },
  'unavailable': { pill: 'Try again soon', tone: 'rose', title: "We couldn't load the docs", text: "You're signed in, but the architecture docs didn't arrive this time. This is usually brief: wait a minute, then try again." },
  'not-found': { pill: 'Not found', tone: 'sky', title: 'Nothing here', text: "There's no private page at this address. The architecture docs are one click away." },
  'cross-site': { pill: 'Blocked', tone: 'rose', title: 'Sign in from the sign-in page', text: 'That sign-in came from another site, so it was refused to keep your account safe. Open the sign-in page and try again.' },
})

/**
 * A themed message page (instead of plain text) for every non-content answer.
 * @param {keyof typeof MESSAGES} kind
 */
export function messagePage(kind) {
  const m = MESSAGES[kind]
  const retry = kind === 'unavailable' ? '<a class="btn" href="/internal/architecture/">Try again</a>' : '<a class="btn" href="/internal/architecture/">Open the architecture docs</a>'
  return pageShell({
    title: m.title,
    body: `  <div class="card">
    <span class="pill ${m.tone}">${escapeHtml(m.pill)}</span>
    <h1>${escapeHtml(m.title)}</h1>
    <p class="lead">${escapeHtml(m.text)}</p>
    <div class="actions">${kind === 'not-set-up' ? '' : retry}<a class="btn ghost" href="/">Back to the public docs</a></div>
  </div>
  <p class="foot">${kind === 'not-set-up' ? '' : '<a href="/internal/logout/">Sign out</a>'}</p>`,
  })
}

/** @param {number} status @param {keyof typeof MESSAGES} kind */
function message(status, kind) {
  return new Response(messagePage(kind), { status, headers: { ...PRIVATE_HEADERS, 'content-type': 'text/html; charset=utf-8' } })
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

/**
 * A "Sign out" button pinned to the corner of the private page, in the docs' look. The page comes
 * from the private repo as one self-contained file, so the button is added here as it's served:
 * the repo stays the plain offline viewer, and only the signed-in web copy gets the button.
 */
export const SIGN_OUT_BUTTON = `<a href="/internal/logout/" class="sv-internal-signout" aria-label="Sign out of the private docs">Sign out</a>
<style>
  .sv-internal-signout { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; padding: 9px 18px; border: 1.6px solid #15130f; border-radius: 999px; background: #ffe07a; color: #15130f !important; font: 700 14px/1.2 Inter, ui-sans-serif, system-ui, sans-serif; text-decoration: none !important; box-shadow: 3px 3px 0 0 #15130f; transition: transform .12s ease, box-shadow .12s ease; }
  .sv-internal-signout:hover { transform: translate(-1px, -1px); box-shadow: 5px 5px 0 0 #ff5b1f; }
  .sv-internal-signout:focus-visible { outline: 2.5px solid #ff5b1f; outline-offset: 3px; }
  @media print { .sv-internal-signout { display: none; } }
  @media (prefers-reduced-motion: reduce) { .sv-internal-signout { transition: none; } }
</style>`

/**
 * The page with the sign-out button added just before its last `</body>` (or at the end).
 * @param {string} page
 */
export function withSignOut(page) {
  const at = page.toLowerCase().lastIndexOf('</body>')
  return at === -1 ? `${page}\n${SIGN_OUT_BUTTON}` : `${page.slice(0, at)}${SIGN_OUT_BUTTON}\n${page.slice(at)}`
}

/** Why the last GitHub fetch failed (status and GitHub's short message; never the token). */
let lastFailure = null

/** @type {{ html: string, etag: string | null, at: number, gz?: Buffer } | null} */
let cached = null

/** The cached page, gzipped once per fetch. */
function gzipped() {
  if (cached === null) return null
  if (cached.gz === undefined) cached = { ...cached, gz: gzipSync(cached.html, { level: 6 }) }
  return cached.gz
}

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
  } catch (error) {
    lastFailure = { status: 0, message: (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 200) }
    console.error(`[private-docs] GitHub fetch failed: ${lastFailure.message}`)
    return cached?.html ?? null
  }
  if (response.status === 304 && cached !== null) {
    cached = { ...cached, at: now() }
    return cached.html
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 200)
    lastFailure = { status: response.status, message: detail.replace(/[A-Za-z0-9_]{30,}/g, '[redacted]') }
    console.error(`[private-docs] GitHub answered ${response.status}: ${detail}`)
    return null
  }
  cached = { html: withSignOut(await response.text()), etag: response.headers.get('etag'), at: now() }
  return cached.html
}

/** Forgets the in-memory copy (tests use it). */
export function resetPrivateCache() {
  cached = null
  lastFailure = null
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
  if (origin === null || origin === new URL(request.url).origin) return true
  // Some browsers still send `Origin: null` (privacy settings, older pages); their own
  // Sec-Fetch-Site header then says whether the form was on this site.
  return origin === 'null' && request.headers.get('sec-fetch-site') === 'same-origin'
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
  // Trimmed: a value pasted into Vercel often carries a space or line break the person never typed.
  const password = (env['INTERNAL_DOCS_PASSWORD'] ?? '').trim()
  const token = (env['ARCH_DOCS_TOKEN'] ?? '').trim()
  if (password.length < MIN_PASSWORD_LENGTH || token === '') {
    return message(503, 'not-set-up')
  }
  const url = new URL(request.url)
  // Vercel adds a trailing slash to every page address (trailingSlash in vercel.json, a 308 that
  // keeps POST), so /internal/login and /internal/login/ must mean the same thing.
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname

  // A status check for whoever looks after the site: is the private page reachable from GitHub?
  // It says only "ok" or the GitHub status and the size, never any content, so it needs no sign-in.
  if (path === '/internal/health') {
    const page = await privatePage(token, options.fetch ?? fetch, now)
    const body = page === null ? { github: 'error', status: lastFailure?.status ?? null, message: lastFailure?.message ?? null } : { github: 'ok', bytes: page.length }
    return new Response(JSON.stringify(body), { status: page === null ? 502 : 200, headers: { ...PRIVATE_HEADERS, 'content-type': 'application/json' } })
  }

  if (path === '/internal/logout') {
    return redirect('/internal/login/', { 'set-cookie': `${SESSION_COOKIE}=; Path=/internal; Max-Age=0; HttpOnly; Secure; SameSite=Lax` })
  }

  if (path === '/internal/login') {
    if (request.method === 'POST') {
      if (!sameOrigin(request)) return message(403, 'cross-site')
      let form
      try {
        form = await request.formData()
      } catch {
        return html(400, { next: HOME, error: 'That sign-in did not arrive in one piece. Please try again.' })
      }
      const raw = form.get('password')
      const guess = typeof raw === 'string' ? raw.trim() : raw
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
    return html(401, { next: safeNext(path === '/internal' ? HOME : url.pathname) })
  }

  if (path === '/internal') return redirect(HOME)
  if (path !== '/internal/architecture' && path !== '/internal/architecture/index.html') return message(404, 'not-found')
  const page = await privatePage(token, options.fetch ?? fetch, now)
  if (page === null) return message(502, 'unavailable')
  const headers = { ...PRIVATE_HEADERS, 'content-type': 'text/html; charset=utf-8', vary: 'accept-encoding' }
  const gz = /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '') ? gzipped() : null
  if (gz !== null) return new Response(gz, { status: 200, headers: { ...headers, 'content-encoding': 'gzip' } })
  return new Response(page, { status: 200, headers })
}
