---
title: Security Features
description: Every protection Strutvane turns on by default, how to adjust each one in bootstrap/app.ts, the security commands (key:rotate, env:encrypt, session:flush, security:check), and what is in 0.8 versus still being built.
---

Strutvane's security rule is short: **safe without doing anything, and adjustable in whichever style you like.** Every protection on this page is on by default. You can apply or skip each one per route, group or controller, or call it as a plain function, and every opt-out is written down where `node strut route:list --security` shows it.

This page is the map. Each protection gets a short explanation, a small example where there's something to set, and its **status** in 0.8. You don't need to read it all at once: start with the first example, and come back when you need a section.

:::tip[In short]
A new app is already protected: security headers, CSRF, trusted hosts, body limits, rate limits and deny-by-default authorization are on from the first start. You adjust them in one place, `withMiddleware()` in `bootstrap/app.ts`, and `node strut security:check` reviews everything before a deploy.
:::

A few choices worth knowing:
- security headers (a CSP with nonces, HSTS, `frame-ancestors 'none'`) are **on by default**;
- trusted hosts are on by default too;
- CORS is **off** until you list origins, and `*` with credentials stops the app from starting;
- a `security:check` command reviews your configuration before you deploy.

## The smallest example (nothing to do)

A new app is protected the moment it starts. Ask it for a page and look at the headers:

```bash
curl -I http://localhost:3000/up
```

**What you'll see** (something like this; the nonce changes on every response):

```text
HTTP/1.1 200 OK
content-security-policy: default-src 'self'; script-src 'self' 'nonce-Zm9vYmFy'; style-src 'self' 'nonce-Zm9vYmFy'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; report-uri /_strutvane/csp-report
x-content-type-options: nosniff
referrer-policy: strict-origin-when-cross-origin
permissions-policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()
cross-origin-opener-policy: same-origin
cross-origin-resource-policy: same-origin
x-frame-options: DENY
```

HSTS (`strict-transport-security`, which tells browsers to always use HTTPS for your site) is added only in production over HTTPS. Browsers ignore it over plain HTTP, and during development it would pin `localhost` to HTTPS.

`/up` is the health route every app has. It answers `200 {"status":"ok"}` to GET and HEAD, and stays reachable during [maintenance mode](../maintenance-mode/), so a load balancer doesn't take a healthy server out of rotation. A readiness check that also looks at the database and other services comes from the [health package](../packages/health/).

## Where you adjust things

Settings that change a protection live in one place: `withMiddleware()` in `bootstrap/app.ts`. One place means you (and a reviewer) can see every security decision at a glance.

```ts title="bootstrap/app.ts"
import { dirname } from 'node:path'
import { Application } from '@strutvane/framework'
import config from '../config/index.ts'
import api from '../routes/api.ts'
import web from '../routes/web.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withConfig(config)
  .withProviders(providers)
  .withRouting({ web, api, apiPrefix: '/api', health: '/up' })
  .withMiddleware((middleware) => {
    // Patterns match the full path, so API routes need the `api/` prefix.
    middleware.validateCsrfTokens({ except: ['api/webhooks/*'] })
    middleware.trustProxies({ at: ['10.0.0.0/8'] })
    middleware.trustHosts({ at: ['blog.example.com'], subdomains: true })
    middleware.cors({ origins: ['https://app.example.com'], credentials: true })
    middleware.securityHeaders({ csp: { 'img-src': ['https://images.example.com'] } })
    middleware.limits({ maxBytes: 5 * 1024 * 1024 })
    middleware.rateLimiter('login', { maxAttempts: 5, decaySeconds: 60 })
  })
  .create()
```

**What you'll see:** nothing, if every value is valid. If any setting is unsafe or invalid, the app refuses to start and lists **every** problem at once, so you can fix them in one go:

```text
  ✖ The app can't start: 2 security settings are unsafe or invalid.
  - cors: origins "*" can't be combined with credentials: true. List the exact origins that may send cookies.
  - trustProxies: "*" is not an IP address or CIDR range (to trust a load balancer, list its address or subnet, never "*").
  → Fix them in bootstrap/app.ts (withMiddleware). Each line above says what is wrong and what is allowed.
```

Calls add up: a package's provider and your app can both add CSRF exceptions or trusted proxies.

## Every protection

| Area | Protection (on by default) | Status |
|---|---|---|
| Requests | CSRF on every cookie-authenticated write (419 `csrf_token_mismatch`), including an `Origin` check on API writes (since 0.5) | in 0.8 |
| Requests | Trusted hosts: a `Host` header allowlist (400 `untrusted_host`) | in 0.8 |
| Requests | Trusted proxies: `X-Forwarded-*` only from listed proxies (`trustProxies()`, or `TRUST_PROXY` in `.env`) | in 0.8 |
| Requests | Body size, JSON depth and JSON key-count limits; JSON that can't pollute prototypes | in 0.8 |
| Requests | A request timeout (30 s by default, `requestTimeout()`), and slow-client limits on the server (headers within 15 s, the whole request within 130 s, at most 1,024 connections) | in 0.8 |
| Responses | CSP with a fresh nonce per response, HSTS (production), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, `frame-ancestors 'none'`, CSP violation reports to the log | in 0.8 |
| Responses | `Cache-Control: no-store` on responses for one user (signed in, `Authorization`, or setting a cookie) | in 0.8 |
| CORS | Off by default; an exact allowlist; never `*` with credentials | in 0.8 |
| Sessions and cookies | The `strutvane_session` cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` prefix on HTTPS; new id on sign-in; idle and absolute timeouts; "sign out other sessions" | in 0.8 (with `@strutvane/auth`); encrypted cookies not yet available |
| Rate limiting | `throttle` with named limiters (`api`, `login`, `password-reset`, `aggregate`), per-IP (IPv6 per /64) and per-user keys, `Retry-After`, counted in the app's cache | in 0.8; sliding windows not yet available |
| Rate limiting | Lockout on repeated sign-in and 2FA failures | in 0.8 (`@strutvane/auth`) |
| Validation | Unknown fields rejected; writes only through `fillable` | in 0.8 |
| Passwords | 12 to 256 characters, common passwords refused (`passwords.rejectCommon`, on by default), no composition rules; hashed with scrypt | in 0.8 (`@strutvane/auth`); a breached-password service is something you plug in (`passwordCheck`); the `Hash` facade not yet available |
| Authorization | Deny by default; policies; `can` middleware; a development-only "why was this denied" hint | in 0.8 |
| Tenancy | The ORM tenant scope everywhere, plus PostgreSQL row-level security | in 0.8 |
| Data | Parameterised SQL only | in 0.8 |
| Data | `encrypt()` / `decrypt()` (AES-256-GCM) with key rotation | in 0.8 |
| Data | `.secret()` and `.hidden()` columns never serialised, searched or shown | in 0.8 |
| Data | Encrypted casts | not yet available |
| Output | React escaping in the admin UI; template escaping in mail | in 0.8 |
| Output | `sanitizeHtml()`, a rich-text cast that sanitises on write, a CSV formula-injection guard | not yet available |
| URLs and redirects | Signed and temporary signed URLs (`signed`, 403 `invalid_signature` / `signature_expired`), one-time links, one shared signer; open-redirect guard | in 0.8 |
| Outgoing HTTP | The `Http` client and `safeFetch()` block private, loopback and metadata addresses (SSRF guard), with timeouts and a size cap; since 0.7.0 only ports 80 and 443 by default, one deadline that includes the name lookup, and `untrusted()` for URLs users type | in 0.8 |
| Outgoing HTTP | HMAC webhook signatures | not yet available |
| Files | Uploads checked by content, not extension; size and type limits; random stored names; path-traversal guards; since 0.8.0 private files `0600` and folders `0700` on local disks, read-only disks and no copies between teams | in 0.8 |
| Files | A virus-scan hook | not yet available (`@strutvane/storage`) |
| Secrets and logs | Secrets only in `.env`; `env:encrypt`; log redaction; log-injection-safe lines; no debug page in production; `APP_DEBUG=true` in production refuses to start | in 0.8 |
| Production | An `APP_URL` that isn't `https://` refuses to start in production (`app_url_not_https`, since 0.6; `APP_REQUIRE_HTTPS=false` opts out) | in 0.8 |
| Admin | The admin UI is never served without sign-in outside `local` and `testing` (`admin_requires_auth` at boot, since 0.5.9); in those two it answers only a browser on the same machine | in 0.8 |
| Abuse | `idempotent` middleware for payments and imports | in 0.8 |
| Abuse | Honeypot and a CAPTCHA hook for public forms | not yet available |
| Auth | 2FA, passkeys, email-link sign-in, password confirmation, token abilities and expiry, impersonation | in 0.8 (`@strutvane/auth`, each switched on in `features`) |
| Supply chain | Install scripts only from an allowlist; a shipped lockfile; `npm audit` in `security:check --audit` | in 0.8 |
| Operations | `security:check`, `session:flush`, `key:rotate`, `env:encrypt`, the maintenance-mode secret link | in 0.8 |

The framework's protections ship with attack-style tests (tests that play the attacker). The sections below explain each area.

## Requests

### CSRF

**CSRF** (cross-site request forgery) is when another website tricks a signed-in user's browser into sending a request to your app. So every POST, PUT, PATCH or DELETE that rides on a session cookie must prove it came from your own pages, or it gets a **419** with the problem code `csrf_token_mismatch`. Every cross-origin refusal uses that same status and code, whichever package refuses it. Bearer-token API calls skip the check, because a browser never adds those by itself. Since 0.5, a cookie-authenticated write whose `Origin` header isn't your app's own (or one you list in `csrf.origins` in `config/session.ts`) is refused too, page posts and API writes alike. Every way to adjust it is on its own page: [CSRF Protection](../csrf/).

### Trusted hosts

A request whose `Host` header isn't on the allowlist is refused before any of your code runs. **Why:** anything built from the request's host (a password-reset link, a redirect) could otherwise be poisoned by `Host: evil.example`, and DNS rebinding lets a website you visit talk to your local app under its own name.

The default list is `APP_URL`'s host, plus `localhost`, `127.0.0.1` and `[::1]` in `local` and `testing`. To serve more names:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.trustHosts({ at: ['blog.example.com'], subdomains: true })
```

**What you'll see:** `blog.example.com` and `acme.blog.example.com` are answered; `evil.example` gets a 400:

```text
{"type":"https://strutvane.dev/errors/untrusted-host","title":"Untrusted host","status":400,"code":"untrusted_host","detail":"This server does not answer for the requested host name."}
```

`*` on its own is refused, because it would trust every host.

### Trusted proxies

`X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host` are believed **only** when the request comes straight from a proxy you listed. From anyone else they're ignored, because any client can send them to fake its IP (and dodge rate limits) or to claim HTTPS.

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
// Your load balancer's subnet. There is no "trust everyone" value, on purpose.
middleware.trustProxies({ at: ['10.0.0.0/8'] })
```

**What you'll see:** behind that load balancer, `ctx.ip` is the visitor's address and HTTPS is detected. The client's address is found by reading `X-Forwarded-For` from the right and skipping your proxies, because the left-most entries are written by the client and prove nothing.

When `bootstrap/app.ts` doesn't call `trustProxies()`, the app reads `TRUST_PROXY` from `.env` as the number of proxies in front of it. With an `https://` `APP_URL` and no trusted proxy, `node strut doctor` warns you (`proxy-https`), because HTTPS then can't be detected behind a proxy.

### Body limits and safe JSON

JSON bodies are capped before they're parsed:

| Limit | Default | Over the limit |
|---|---|---|
| Size | 1 MiB | `413 payload_too_large` |
| Nesting depth | 32 | `413 json_too_deep` |
| Object keys in total | 1,000 | `413 json_too_many_keys` |
| `__proto__` keys, `constructor.prototype` objects | never accepted | `400 forbidden_json_key` |
| Not JSON at all | — | `400 invalid_json` |

A `__proto__` key is refused because the first deep merge of such a body would change every object in your app (**prototype pollution**). To accept bigger JSON bodies on an API:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.limits({ maxBytes: 5 * 1024 * 1024 })
```

Each limit has a ceiling (100 MiB, depth 512, a million keys). Past it a limit protects nothing, so the app refuses to start. File uploads have their own limits; see [File Storage](../storage/#uploads).

### Timeouts and slow clients

A request that takes longer than 30 seconds gets a 503, so one stuck request can't hold the server forever. Change it with `middleware.requestTimeout(10_000)` (milliseconds; `0` turns it off).

The Node server also guards against clients that send very slowly to tie up connections: request headers must arrive within 15 seconds and the whole request within 130 seconds, with at most 100 headers and 1,024 open connections. Set them in `.env` with `SERVER_HEADERS_TIMEOUT_MS`, `SERVER_REQUEST_TIMEOUT_MS`, `SERVER_MAX_HEADERS` and `SERVER_MAX_CONNECTIONS` (`0` turns one off).

## Responses: security headers

The headers in the [first example](#the-smallest-example-nothing-to-do) go on **every** response, error pages included. A header your route sets itself wins, so an embeddable page can send its own `frame-ancestors`.

The **CSP** (Content Security Policy) tells the browser which scripts, styles and images it may load. Scripts and styles need the response's **nonce** (a random value made fresh for each response), so an injected `<script>` without it doesn't run. To allow images from your CDN:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.securityHeaders({
  csp: { 'img-src': ['https://images.example.com'] },
  // true tries a stricter policy first: violations are reported, nothing is blocked.
  cspReportOnly: false,
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: false },
})
```

**What you'll see:** `img-src 'self' data: https://images.example.com` in the header. A source containing `;`, `,` or a space is refused at start-up, because it would sneak in another directive. Violations are posted to `/_strutvane/csp-report` and written to the [log](../logging/).

Responses meant for one person (a signed-in user, a request with `Authorization`, or one that sets a cookie) also get `Cache-Control: no-store`, so a shared cache never hands one person's page to another. A `Cache-Control` your handler sets is kept; `securityHeaders({ cacheControl })` changes the default.

## CORS

**CORS** (cross-origin resource sharing) lets JavaScript on *another* site read your API's responses. Same-origin apps don't need it, so it's **off**. Turn it on for exact origins:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.cors({ origins: ['https://app.example.com'], credentials: true })
```

**What you'll see:** requests from `https://app.example.com` to `/api/...` (the default `paths: ['api/*']`) get `access-control-allow-origin: https://app.example.com` and `access-control-allow-credentials: true`; other origins get no CORS headers, so the browser blocks them. `origins: ['*']` is allowed only for a public API **without** credentials.

## Sessions and cookies

The session cookie is called `strutvane_session`. It is `HttpOnly` (scripts can't read it), `Secure` over HTTPS, `SameSite=Lax`, and uses the `__Host-` name prefix on HTTPS (`__Host-strutvane_session`), which stops a sibling subdomain from setting it. A new session id is issued at every sign-in (against **session fixation**, where an attacker plants a known session id), sessions end after 2 hours idle or 12 hours in total (30 days with "remember me"), and users can sign out their other sessions. An `https://` `APP_URL` also makes the `XSRF-TOKEN` cookie `Secure`. See [Authentication](../authentication/).

## Rate limiting

The `throttle` middleware limits how often a client may call a route. Named limiters keep the numbers in one place:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.rateLimiter('api', { maxAttempts: 120, decaySeconds: 60 })
middleware.rateLimiter('login', { maxAttempts: 5, decaySeconds: 60 })
```

```ts title="routes/web.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { LoginController } from '../app/http/controllers/login.controller.ts'

export default defineRoutes([Route.post('/login', [LoginController, 'store']).middleware('throttle:login')])
```

**What you'll see** on the sixth attempt within a minute:

```text
HTTP/1.1 429 Too Many Requests
retry-after: 42

{"type":"https://strutvane.dev/errors/rate-limited","title":"Too many requests","status":429,"code":"rate_limited","detail":"Please wait a moment and try again."}
```

Signed-in users are counted per user, guests per IP, and IPv6 addresses per /64 block, so hopping between one home network's addresses doesn't help. Every app has four named limiters: `api`, `login`, `password-reset` and `aggregate`. The counts live in the app's **cache**, so a limit holds across processes when the cache store is shared. See [Rate Limiting](../rate-limiting/).

## Validation, authorization and tenancy

- **Unknown fields** in a request body are a 422 `validation_failed` with an `unknown_field` issue, and writes accept only the model's `fillable` columns, so a form can't set `is_admin`. Each issue has the shape `{ path, field, code, message }`, for example `{ "path": ["is_admin"], "field": "is_admin", "code": "unknown_field", "message": "…" }`. See [Validation](../validation/).
- **Passwords** (with `@strutvane/auth`) must be 12 to 256 characters, and common passwords are refused by default (`passwords.rejectCommon` in `config/auth.ts`). There are **no** composition rules ("one symbol"), because those push people towards predictable passwords. Passwords are hashed with scrypt. See [Passwords](../passwords/) and [Hashing](../hashing/).
- **Deny by default:** a missing policy method denies, generated policies allow only admins, and a record you can't view answers 404, the same as a missing one. In development, a 403 explains which rule denied it. See [Authorization](../authorization/).
- **Tenancy:** with teams on, every query goes through the ORM's tenant scope; on PostgreSQL, row-level security inside the database is a second wall. See [Tenancy](../tenancy/).

## Data and output

- **SQL** only ever gets values as bound parameters. Raw SQL is written with the `` sql`...` `` tagged template, which binds every `${value}`.
- **Hidden and secret columns** (`.hidden()`, `.secret()`, and names such as `password` or `api_token`) are never sent, searched, sorted or shown.
- **Encryption:** `encrypt()` / `decrypt()` use AES-256-GCM and keep working across key rotation. See [Encryption](../encryption/).
- **Not yet available:** encrypted casts, `sanitizeHtml()`, a rich-text cast that sanitises on write, and a formula-injection guard for CSV exports (a cell starting with `=` can run in a spreadsheet).

Every key Strutvane uses comes from **one keyring**: `keyring.derive(purpose)` is HKDF-SHA256 over `APP_KEY` (salt `strutvane`, info `strutvane:<purpose>:v1`), and it also knows the keys in `APP_PREVIOUS_KEYS`. Encryption, signed links, CSRF tokens and cookies each get their own subkey, so a weakness in one can't spill into another, and every one of them survives a [key rotation](#keys).

## URLs, outgoing HTTP, files and abuse

### Signed URLs

A **signed URL** carries a signature that proves your app made it, so a link in an email ("unsubscribe", "download your export") can't be edited to point at someone else's data:

```ts title="app/http/controllers/export.controller.ts"
import { url, type HttpContext } from '@strutvane/framework'

export class ExportController {
  store(ctx: HttpContext): Response {
    // Valid for one hour, and only once.
    const link = url.signedRoute('exports.download', { export: 42 }, { expiresIn: 3600, oneTime: true })
    // Valid until a fixed moment.
    const report = url.temporarySignedRoute('reports.show', new Date('2026-12-01T00:00:00Z'), { report: 7 })
    return ctx.json({ link, report })
  }
}
```

The route checks it with the `signed` middleware: `Route.get('/exports/{export}', [ExportController, 'download']).name('exports.download').middleware('signed')`.

**What you'll see:** the link works as it is. Change one character and it answers:

```text
{"type":"https://strutvane.dev/errors/invalid-signature","title":"Invalid link","status":403,"code":"invalid_signature","detail":"This link is not valid. It may have been changed or copied incompletely. Ask for a new one."}
```

An expired link answers 403 `signature_expired` instead, so the page can offer "send me a new link". Every link answers this way, including email-verification and password-reset links from the auth package.

There is **one signer** in the framework. Signed routes, auth verification and reset links, and temporary storage URLs all use it: an HMAC over the path, the sorted query, the expiry and a `purpose`, under a key from the keyring.

### Redirects, outgoing HTTP, uploads and abuse

- **Open redirects:** `redirect().intended()` goes only to same-origin paths, so a link can't bounce users to a phishing site.
- **SSRF guard:** the `Http` client and `safeFetch()` refuse private, loopback and cloud-metadata addresses (so a "fetch this URL" feature can't reach your internal network), look up DNS once and connect only to the address they checked, with timeouts and a response size cap. See [HTTP Client](../http-client/).
- **Uploads** are checked by their content (the first bytes), not their extension, with size and type limits and random stored names. See [File Storage](../storage/).
- **Idempotency:** the `idempotent` middleware makes a retried payment or import run once.

:::caution[Not yet available]
HMAC signatures for webhooks, a virus-scan hook for uploads, and a honeypot field and CAPTCHA hook for public forms.
:::

## Secrets and the debug page

- Secrets live only in `.env`, never in `.env.example`, code or logs. The logging pipeline redacts tokens, passwords, keys and cookies, and writes every record as one line, so a value can't forge extra log lines.
- The detailed **debug page** appears only when `APP_DEBUG=true` **and** `APP_ENV` is `local` or `testing`.
- With `APP_DEBUG=true` and `APP_ENV=production`, the app **refuses to start**. That combination almost always means a development `.env` was deployed, with its development keys and passwords, so failing closed is safer than starting. For a deliberate short investigation, `--force-debug` starts it anyway with a logged warning; the debug page stays off in production either way.

```bash
node strut serve --force-debug
```

## The security profile question

The installer asks for a **security profile** and records the answer (`--security-profile standard|strict`). **Standard** is everything on this page.

:::caution[Not yet available]
What the **Strict** profile will switch on (two-factor authentication required for admins, shorter sessions, a stricter CSP and HSTS with `preload`) isn't built yet. For now, the answer is only recorded.
:::

## Security commands

`token:revoke` isn't available yet: revoke personal access tokens from the account settings, or see [API Tokens](../api-tokens/).

### Keys

```bash
node strut key:generate      # a new 32-byte APP_KEY in .env (new apps get one from the installer)
node strut key:rotate        # a new APP_KEY; the old one moves to the front of APP_PREVIOUS_KEYS
```

**What you'll see** after `key:rotate` (something like this):

```text
  ✔ New APP_KEY set; the old key is first in APP_PREVIOUS_KEYS.
```

Neither command prints the key, because it would land in terminal scrollback and CI logs. Deploy the new `.env` everywhere, and run `node strut optimize` again if you cache config.

**Rotation keeps things working.** Encrypted values, signed links and CSRF tokens are checked against `APP_KEY` first and then every key in `APP_PREVIOUS_KEYS`, so open forms and links sent before the rotation keep working.

:::caution[Sign-in doesn't survive a rotation yet]
`@strutvane/auth` 0.5 ties sign-in sessions, API tokens, recovery codes and emailed links to the current `APP_KEY` only; it doesn't read `APP_PREVIOUS_KEYS` yet. So in an app with sign-in, rotating the key signs everyone out and old tokens stop working. Plan a rotation for a quiet moment and let people know they'll need to sign in again.
:::

### Encrypted environment files

```bash
node strut env:encrypt --env=production   # .env.production → .env.production.encrypted, which you can commit
node strut env:decrypt --env=production   # turns it back into .env.production on the server
```

This lets you commit production settings without exposing them. Without a key, `env:encrypt` makes one and prints it **once**; it's never written to disk, so keep it in your secrets manager or CI secrets. Give it back to `env:decrypt` through the `STRUT_ENV_KEY` environment variable (or `--key`, which lands in shell history). A wrong key or a changed file writes nothing. `--force` overwrites an existing file.

### After an incident

```bash
node strut session:flush          # signs every user out of the web app
```

**What you'll see** (something like this):

```text
  ✔ 14 sessions deleted. Everyone signed in with a session must sign in again.
  · API tokens are not affected; revoke them with the auth package.
```

### `security:check`

Run it before every deploy (and in CI):

```bash
node strut security:check
```

It checks:

| Check | Fails (✖) or warns (!) when |
|---|---|
| `debug` | ✖ `APP_DEBUG=true` with `APP_ENV=production` |
| `app-key` | ✖ `APP_KEY` is missing, shorter than 32 bytes or malformed |
| `https` | ✖ the production `APP_URL` isn't HTTPS (the same text `node strut start` stops with since framework 0.6; it still fails with `APP_REQUIRE_HTTPS=false`) |
| `cookies` | ✖ production cookies can't be `Secure` (because `APP_URL` is plain HTTP) |
| `boot` | ✖ the app refuses to start (CORS `*` with credentials, unsafe headers, bad hosts, …) |
| `csp` | ! the CSP is off, or scripts are allowed through `'unsafe-inline'`, `'unsafe-eval'`, `*`, `http:`, `https:` or `data:` |
| `csrf-exceptions` | ! a CSRF exception pattern matches every path |
| `cors` | ! CORS is open to `*` |
| `dev-tools` | ✖ in production (! elsewhere) a developer tool under `/_…` is reachable without sign-in |
| `npm-audit` | ✖ high or critical advisories; runs only with `--audit`, because it needs the network |

**What you'll see** (something like this):

```text
     Check            Detail
  -  ---------------  ------------------------------------------------------------
  ✖  debug            APP_DEBUG=true with APP_ENV=production. Set APP_DEBUG=false.
  ✔  app-key          APP_KEY is set and at least 32 bytes
  ✔  https            https://blog.example.com
  ✔  cookies          Secure, HttpOnly, SameSite=Lax
  ✔  boot             every boot-time security check passed (CORS, headers, hosts, proxies, limits, routes)
  !  csp              script-src allows 'unsafe-inline'
  ✔  csrf-exceptions  1 exception pattern(s)
  ✔  cors             off
  ✔  dev-tools        no /_ routes without auth
  ·  npm-audit        run with --audit (needs the network)

  ✖ 1 failure, 1 warning.
```

It exits with code `1` when any check fails, so CI can stop the deploy. Add `--json` for the same report in a form scripts can read.

## The security tests your app gets

:::caution[Not yet available]
A security test suite generated in your app for every resource (CSRF, tenancy, mass assignment and enumeration) isn't built yet. The framework's own protections ship with attack-style tests, and you can write your own with the [test client](../http-tests/).
:::

## With Docker or without

The protections are the same. Two settings differ in practice:

- **With Docker**, the dev server listens on `0.0.0.0` *inside* the container and is published only on `127.0.0.1` on your computer, so nothing on your network can reach it; the trusted-hosts list still refuses other host names.
- **Behind a proxy in production** (a load balancer, a Kubernetes ingress), list it with `trustProxies()` (or set `TRUST_PROXY`), or every visitor looks like the proxy and HTTPS isn't detected.

## Common mistakes

### The app won't start: "cors: origins "*" can't be combined with credentials: true"

```text
  - cors: origins "*" can't be combined with credentials: true. List the exact origins that may send cookies.
```

**Why:** that combination would let every website read a signed-in user's API responses.

**Fix:** list the exact origins:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.cors({ origins: ['https://app.example.com'], credentials: true })
```

### The app won't start in production: "APP_DEBUG=true with APP_ENV=production"

```text
The app refuses to start: APP_DEBUG=true with APP_ENV=production.
  → Set APP_DEBUG=false in the production environment. To start anyway for a short investigation, pass --force-debug (the debug page stays off in production either way).
```

**Why:** detailed error pages show code and configuration, so they never appear outside `local` and `testing`, and `APP_DEBUG=true` in production usually means a development `.env` was deployed by mistake.

**Fix:** set it to false in production, and read the [logs](../logging/) instead. Each production 500 carries a reference id that matches its log line:

```ini title=".env (on the server)"
APP_DEBUG=false
```

### Every visitor has the same IP and rate limits hit everyone

**Why:** the app sits behind a proxy you haven't trusted, so `X-Forwarded-For` is ignored and every request seems to come from the proxy.

**Fix:**

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.trustProxies({ at: ['10.0.0.0/8'] })
```

### I get 400 "Untrusted host"

```text
{"type":"https://strutvane.dev/errors/untrusted-host","title":"Untrusted host","status":400,"code":"untrusted_host","detail":"This server does not answer for the requested host name."}
```

**Why:** the address you used isn't `APP_URL`'s host (or a loopback name in development).

**Fix:** use the address in `APP_URL`, change `APP_URL`, or add the host:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.trustHosts({ at: ['blog.example.com', 'www.blog.example.com'] })
```

### My JSON import gets 413

```text
{"type":"https://strutvane.dev/errors/payload-too-large","title":"Request too large","status":413,"code":"payload_too_large"}
```

**Why:** JSON bodies are capped at 1 MiB by default.

**Fix:** raise the limit for your app, or send files as uploads instead of JSON:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.limits({ maxBytes: 5 * 1024 * 1024 })
```

### My JSON is refused as "nested too deeply"

```text
{"type":"https://strutvane.dev/errors/json-too-deep","title":"JSON nested too deeply","status":413,"code":"json_too_deep","detail":"The request body is nested deeper than this server accepts."}
```

**Why:** deeply nested or huge JSON is a common way to wear a server out, so it's refused before parsing.

**Fix:** flatten the payload, or raise the limit deliberately:

```ts title="bootstrap/app.ts (excerpt)"
// inside .withMiddleware((middleware) => { ... })
middleware.limits({ maxDepth: 64 })
```

## Next steps

- [CSRF Protection](../csrf/): every style, with examples.
- [Authentication](../authentication/): sign-in, 2FA, passkeys and tokens.
- [Authorization](../authorization/): policies and deny by default.
- [Configuration](../configuration/): `.env` and `APP_KEY`.
