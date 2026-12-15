---
title: CSRF Protection
description: How Strutvane stops other websites from sending requests as your signed-in users, the exact rules, what a 419 means, and every way to adjust the check (app-wide, per route, per group, per controller, per function or by hand) with examples.
---

**CSRF** (cross-site request forgery) is an attack where another website makes your user's browser send a request to your app. The browser attaches your app's session cookie by itself, so without protection the request would run as that user: "delete my account", "publish this post".

Strutvane checks every request that could change something (POST, PUT, PATCH, DELETE) and **arrives with the session cookie**. Such a request must carry a **CSRF token**: a secret value tied to the user's session, which another site can't read or guess. The check is on by default in both the `web` and the `api` route groups, so you write nothing to get it. When you do need to adjust it, pick whichever style suits you, and every change stays visible in `node strut route:list --security`.

:::tip[In short]
Requests that change something and carry the session cookie need the token. `@strutvane/ui` and the generated API client send it for you.
For a plain `fetch`, copy the `XSRF-TOKEN` cookie into an `X-XSRF-TOKEN` header. For webhooks and front ends on another origin, list them under `csrf` in `config/session.ts` (or in `bootstrap/app.ts`).
:::

## The smallest example (nothing to do)

The framework puts the token in a cookie called **`XSRF-TOKEN`** that your own JavaScript can read. `@strutvane/ui` and the generated API client copy it into an `X-XSRF-TOKEN` header on every request that changes something. So a screen built with them passes without any code from you.

A plain `fetch` does the same in three lines:

```ts title="resources/ui/lib/xsrf.ts"
export function xsrfToken(): string {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='))
  return cookie === undefined ? '' : decodeURIComponent(cookie.slice('XSRF-TOKEN='.length))
}

export async function createPost(title: string): Promise<Response> {
  return fetch('/api/posts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-xsrf-token': xsrfToken() },
    body: JSON.stringify({ title }),
  })
}
```

**What you'll see:** the request passes. Reading the cookie is safe: another site can make the browser *send* it, but can't *read* it, so it can't copy it into a header.

## The rules, exactly

For each request, the `csrf` middleware decides in this order:

| # | Situation | Result |
|---|---|---|
| 1 | The method is GET, HEAD, OPTIONS or TRACE (these must never change anything) | **Pass** |
| 2 | The test client switched the check off with `withoutCsrf()` (only when `APP_ENV=testing`) | **Pass** |
| 3 | No session cookie (the name in `config/session.ts`, `strutvane_session` by default; with the `__Host-` prefix over HTTPS) | **Pass** (the browser attached nothing an attacker could borrow) |
| 4 | The path matches an app-wide exception (`csrf.except` in `config/session.ts`, or `validateCsrfTokens({ except })`) | **Pass** |
| 5 | The request has an `Origin` header that isn't your app's own (`APP_URL`, or the address the request came in on) or one you trust in `csrf.origins`. Without an `Origin` header: the browser says `Sec-Fetch-Site: cross-site` or `same-site` | **419**, even with a valid token |
| 6 | A valid token in the `X-XSRF-TOKEN` or `X-CSRF-TOKEN` header, or in the `_token` field of a urlencoded form | **Pass** |
| — | Anything else | **419** |

Since 0.5, rule 5 compares **every** `Origin` header, on page posts and API writes alike. Before, an API write from another origin with a valid token could pass. Requests without an `Origin` header, and bearer-token requests, are decided as before.

Two layers, both needed. Headers like `Sec-Fetch-Site: same-origin` are never enough on their own, because any other page on the same origin sends them too. And a valid token doesn't help a request the browser itself marks as coming from another site.

The `Referer` header is never used: browsers often strip it, and a page on a sibling subdomain can shape it.

A failure is a problem response (the error format every Strutvane API uses). Every cross-origin refusal in Strutvane, from the framework or from the auth package, is this same 419 with the code `csrf_token_mismatch`:

```text
HTTP/1.1 419
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/csrf-token-mismatch","title":"Page expired","status":419,"code":"csrf_token_mismatch","detail":"This request could not be verified as coming from this site. Reload the page and try again.","traceId":"…","instance":"/api/posts"}
```

### What "419" means

**419** isn't an official HTTP status. Many web apps use it to mean "Page expired": "this request changes something, it came with your session cookie, and nothing proves it came from your pages". A user usually sees it after a page sat open so long that the session behind its token ended, which is why the message says "Reload the page".

## Why bearer tokens skip the check

A browser attaches cookies (and Basic credentials) to requests **by itself**, which is what makes CSRF possible. It never attaches an `Authorization: Bearer` header by itself: your code has to add it. Scripts, mobile apps and other servers that sign in with an API token send no session cookie, so rule 3 lets them through.

```bash
curl -X POST http://localhost:3000/api/posts \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"title":"From a script"}'
```

**What you'll see:** `201 Created`. Token clients never deal with CSRF.

One detail keeps this safe: a request that carries the session cookie **is** checked, even when it also sends an `Authorization` header. The framework can't know which of the two the sign-in layer will accept, so a junk bearer header next to a real cookie never switches the check off.

## Every way to adjust it

The check is a **protection**: a middleware you can add or remove in several styles. All of them run the same code. Pick the one that fits the place you're working in.

| Style | Code | Shown by `route:list --security` |
|---|---|---|
| Default | nothing: on for the `web` and `api` groups | yes |
| App-wide settings in config | `csrf: { except: ['api/webhooks/*'], origins: [...] }` in `config/session.ts` | yes, as `csrf (app: api/webhooks/*)` |
| App-wide exceptions in code | `validateCsrfTokens({ except: ['api/webhooks/*'] })` in `bootstrap/app.ts` | yes, as `csrf (app: api/webhooks/*)` |
| One route | `.middleware('csrf')` / `.withoutMiddleware('csrf')` | yes, as `csrf (route)` |
| A group | `Route.middleware('csrf').group(() => [...])` / `Route.withoutMiddleware('csrf').group(() => [...])` (an array instead of the callback works too) | yes, as `csrf (group)` |
| A controller | `static readonly middleware = [csrf({ except: ['callback'] })]` | yes, as `csrf (controller)` |
| A plain function | `export default withCsrf(async (ctx) => ...)` | yes |
| By hand | `await csrf.verify(ctx)` | no (it runs inside your code) |

### App-wide settings in `config/session.ts` (smallest)

Since 0.5.1, the two app-wide lists can live in your session config. `origins` lists front ends on other origins that may send signed-in writes (they still send the token); `except` lists paths a third party posts to:

```ts title="config/session.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  cookie: env.string('SESSION_COOKIE', 'my_app_session'),
  csrf: {
    origins: ['https://spa.example.com'], // front ends on another origin
    except: ['api/webhooks/*'], // callbacks a third party posts to
  },
}))
```

**What you'll see:** a signed-in write from `https://spa.example.com` that carries the token passes; `POST /api/webhooks/stripe` passes without one. Make sure `config/index.ts` lists `session`.

The settings here and the ones in `bootstrap/app.ts` (below) are **merged**, so use whichever you like. They're checked when the app starts: an origin that isn't exactly `scheme://host[:port]`, an unknown key (such as `origin` instead of `origins`), a value that isn't a list, and `csrf: false` all stop the app with an `insecure_configuration` error naming `config('session.csrf')`. There is no app-wide switch to turn CSRF off; opt a route out instead.

If you use `@strutvane/auth`, list the same origin in `auth.trustedOrigins` too, so that front end can sign in. See [Authentication](../authentication/).

### App-wide exceptions (small)

Use this for **webhooks**: payment providers and other services post to you from their servers, with no token. Listing their paths here keeps all exceptions in one file.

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
    middleware.validateCsrfTokens({
      // Full paths, `api/` prefix included, without the leading slash. `*` matches anything, slashes included.
      except: ['api/webhooks/*'],
      // Another of your own sites whose pages may post here (exact origins only).
      origins: ['https://admin.example.com'],
    })
  })
  .create()
```

**What you'll see:** `POST /api/webhooks/stripe` with a cookie and no token passes; `POST /api/webhooksx` still gets 419. A page on `https://admin.example.com` is no longer treated as "another site" (rule 5), while `https://admin.example.com.evil.net` and `http://admin.example.com` (no `s`) still are.

Patterns match the **full path**, so routes in `routes/api.ts` need the `api/` prefix: `except: ['webhooks/*']` would only match `/webhooks/...`, never `/api/webhooks/...`.

A pattern that matches no registered route is almost always this mistake, so the app logs a warning naming the pattern when it starts:

```text
The CSRF exception "webhooks/*" matches no route. Patterns match the full path without the leading slash (for example "api/webhooks/*").
```

An origin must be exactly `scheme://host[:port]`. `null`, `*` and origins with a path are refused when the app starts, because any of them would accept pages you don't own.

### One route

When a single endpoint needs a different rule than its group:

```ts title="routes/web.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { ImportController } from '../app/http/controllers/import.controller.ts'
import { PaymentWebhookController } from '../app/http/controllers/payment-webhook.controller.ts'

export default defineRoutes([
  // The provider posts here from its own servers: no token.
  Route.post('/payments/notify', [PaymentWebhookController, 'handle']).withoutMiddleware('csrf'),
  // Already on through the web group; writing it again is harmless and documents intent.
  Route.post('/import', [ImportController, 'store']).middleware('csrf'),
])
```

**What you'll see:** `/payments/notify` accepts the provider's posts, and `route:list --security` lists `! csrf (route)` next to it so a reviewer notices.

### A group

Add or remove the check for several routes at once:

```ts title="routes/web.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { InboundMailController } from '../app/http/controllers/inbound-mail.controller.ts'

export default defineRoutes([
  Route.withoutMiddleware('csrf').group(() => [
    Route.post('/inbound/mail', [InboundMailController, 'receive']),
    // A more specific add wins over the group's opt-out: this one is protected again.
    Route.post('/inbound/settings', [InboundMailController, 'settings']).middleware('csrf'),
  ]),
])
```

**What you'll see:** a forged post to `/inbound/mail` passes (200), and one to `/inbound/settings` gets 419. Adding a protection is always safe, so a route or controller that adds `csrf` keeps it even inside a group that opted out.

`.group()` takes the routes from a callback or directly as an array: `Route.middleware('csrf').group([...])`. Both give the same group. `Route.group({ prefix, name, middleware, withoutMiddleware: ['csrf'] }, [...])` does the same as the fluent form, together with a prefix and a name.

### A controller

When the rule belongs with the code it protects, write it in the controller's `static readonly middleware` list. Each entry is built by a protection function: `csrf()`, `auth()`, `can()`, `throttle()`.

```ts title="app/http/controllers/payment.controller.ts"
import { csrf, type HttpContext } from '@strutvane/framework'

export class PaymentController {
  // CSRF on every action except the provider's callback.
  static readonly middleware = [csrf({ except: ['callback'] })]

  callback(ctx: HttpContext): Response {
    return ctx.json({ received: true })
  }

  pay(ctx: HttpContext): Response {
    return ctx.json({ paid: true })
  }
}
```

**What you'll see:** a forged post to the `callback` action passes; one to `pay` gets 419. `except` both adds the protection to the other actions and **opts these actions out**, even when a group added `csrf`. Use `only: ['store']` to add it to some actions without opting anything out.

### A plain function

Small routes are often a single function instead of a controller. Wrap it:

```ts title="app/http/handlers/import-posts.ts"
import { withCsrf } from '@strutvane/framework'

export default withCsrf(async (ctx) => {
  return ctx.json({ imported: true })
})
```

**What you'll see:** the check runs even if the route sits in a group that opted out. When the router already ran `csrf`, the wrapper doesn't run it a second time; when you call the function directly (outside the router), the wrapper runs the check itself.

### By hand

Sometimes the decision depends on the request, so the check has to happen inside your code:

```ts title="app/http/controllers/comment.controller.ts"
import { csrf, type HttpContext } from '@strutvane/framework'

export class CommentController {
  async store(ctx: HttpContext): Promise<Response> {
    // Verify now. Resolves when the request passes; throws the 419 when it doesn't.
    await csrf.verify(ctx)
    return ctx.json({ saved: true }, 201)
  }
}
```

**What you'll see:** the same 419 as the middleware. This is the one style `route:list --security` can't see, so reach for the others when you can.

## Sending the token yourself

The token is an HMAC (a keyed fingerprint) of the session cookie under a key derived from your `APP_KEY`, so it's tied to one session and useless in any other.

The key comes from the framework's keyring (`keyring.derive('csrf')`), which also accepts the keys in `APP_PREVIOUS_KEYS`. So `node strut key:rotate` doesn't break forms that are already open, and the `XSRF-TOKEN` cookie is reissued with the new key on the next response.

### From a server-rendered page or a plain HTML form

```ts title="app/http/controllers/post-form.controller.ts"
import { csrf_field, csrf_meta, type HttpContext } from '@strutvane/framework'

export class PostFormController {
  create(ctx: HttpContext): Response {
    return ctx.html(`<!doctype html>
<html>
  <head>${csrf_meta(ctx)}</head>
  <body>
    <form method="post" action="/posts">
      ${csrf_field(ctx)}
      <input name="title">
      <button>Save</button>
    </form>
  </body>
</html>`)
  }
}
```

**What you'll see** in the page source:

```html
<meta name="csrf-token" content="k1YqZ3x0...">
<input type="hidden" name="_token" value="k1YqZ3x0...">
```

The form posts `_token` with the other fields (rule 6). The value is HTML-escaped for you.

### From your own JavaScript

The `XSRF-TOKEN` cookie is readable by scripts (`SameSite=Lax`, not `HttpOnly`, on purpose) and is kept in step with the session cookie. It's marked `Secure` when `APP_URL` starts with `https://`. The [smallest example](#the-smallest-example-nothing-to-do) above shows how to send it.

You can also read the meta tag and send the `X-CSRF-TOKEN` header:

```ts title="resources/ui/lib/api.ts"
const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? ''

export async function createPost(title: string): Promise<Response> {
  return fetch('/api/posts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': token },
    body: JSON.stringify({ title }),
  })
}
```

**What you'll see:** the request passes rule 6. The token is compared in constant time, so it can't be guessed byte by byte from response timings.

`csrf.token(ctx)` returns the bare token, for anything else (a JSON bootstrap, a custom header).

## In tests

Feature tests post with a session cookie and no real browser, so they would get 419. Turn the check off for a test client with `withoutCsrf()`:

```ts title="tests/feature/posts.test.ts"
import { testClient } from '@strutvane/framework/testing'
import { afterAll, beforeAll, describe, it } from 'vitest'
import app from '../../bootstrap/app.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

describe('posts', () => {
  it('creates a post', async () => {
    const response = await testClient(app)
      .withCookie('my_app_session', 'test-session')   // your cookie name from config/session.ts
      .withoutCsrf()
      .postJson('/api/posts', { title: 'Hello' })
    response.assertStatus(201)
  })
})
```

**What you'll see:** the test passes. `withoutCsrf()` works **only** with `APP_ENV=testing`; in `local`, `staging` or `production` the request throws, so it can never switch CSRF off in a real deployment.

To sign in as a user without a cookie at all, use `actingAs(user)`, which is a test helper too. See [HTTP Tests](../http-tests/).

Keep at least one test that proves a route **rejects** a forged request: post with the cookie and no token, and check for the 419 with `response.assertProblem(419, 'csrf_token_mismatch')`.

## Seeing every opt-out: `route:list --security`

Every style except the by-hand call shows up here, with the place it was written:

```bash
node strut route:list --security
```

**What you'll see** (something like this; the routes are your own):

```text
  Method  URI                     Name                  Protections            Opt-outs                       Warnings
  ------  ----------------------  --------------------  ---------------------  -----------------------------  --------
  POST    /payments/notify                              (none)                 ! csrf (route)
  POST    /inbound/mail                                 (none)                 ! csrf (group)
  POST    /api/webhooks/stripe                          throttle:api           ! csrf (app: api/webhooks/*)
  POST    /api/pay/callback                             throttle:api           ! csrf (controller)
  GET     /api/me                                       csrf, auth, throttle:api
  POST    /_strutvane/csp-report  strutvane.csp-report  throttle:60,1          ! csrf (route)

  6 routes, 5 opt-outs, 0 warnings.
```

- **Protections** are the security middleware that really run, after groups, the route, the controller and wrappers: `csrf`, `signed`, `auth`, `can`, `throttle`, `idempotent`.
- **Opt-outs** say where each one was switched off: `route`, `group`, `controller` or `app` (with the pattern).
- **Warnings** flag an unsafe route (POST, PUT, PATCH, DELETE) with no CSRF check at all, and a developer tool route (a path starting with `/_`) with no `auth`, `can` or `signed`.

The framework's own CSP report endpoint is listed with a deliberate opt-out: browsers post violation reports without your token, and a report changes nothing. Add `--json` for the same data in a form scripts can read.

## The rules for opting out

These rules make a mistake fail loudly instead of quietly removing a protection:

1. An opt-out removes the protection whichever group added it.
2. A route, controller or wrapper that **adds** a protection its group opted out of keeps it: the more specific declaration wins.
3. Adding and removing the same protection at the same level is an error when the app starts.
4. Opting out of a name nobody registered (a typo) is an error when the app starts, with a suggestion.
5. A controller's `only`/`except` naming an action the controller doesn't have is an error when the app starts.

Because these are start-up errors, `node strut route:list` and every test fail on them too, long before a request arrives.

## The same styles for other protections

CSRF is one example of a rule that runs through the whole framework: every protection can be applied by default, in `bootstrap/app.ts`, per route, per group, per controller, as a wrapper function and by hand.

| Protection | What it checks | Styles |
|---|---|---|
| `csrf` | the request came from your pages | `csrf()`, `withCsrf()`, `csrf.verify(ctx)` |
| `auth` (`auth:optional`) | someone is signed in | `auth()`, `withAuth()`, `auth.verify(ctx)` |
| `can` | a named ability (`can:view-reports`) | `can({ params: ['view-reports'] })`, `withCan(handler, 'view-reports')` |
| `throttle` | the rate limit (`throttle:60,1`, `throttle:api`) | `throttle({ params: ['10', '1'] })`, `withThrottle(handler, '10', '1')` |
| `signed`, `idempotent` | a valid signed URL (403 `invalid_signature` / `signature_expired`), an idempotency key | `withSigned(handler)`, `withIdempotency(handler)` |

```ts title="app/http/controllers/report.controller.ts"
import { auth, can, throttle, type HttpContext } from '@strutvane/framework'

export class ReportController {
  static readonly middleware = [
    auth({ except: ['index'] }),
    can({ params: ['view-reports'], only: ['secret'] }),
    throttle({ params: ['10', '1'], only: ['index'] }),
  ]

  index(ctx: HttpContext): Response {
    return ctx.json({ public: true })
  }

  secret(ctx: HttpContext): Response {
    return ctx.json({ secret: true })
  }
}
```

**What you'll see:** a guest can read `index` (at most 10 times a minute), gets 401 on `secret`, and a signed-in user without the `view-reports` ability gets 403. See [Middleware](../middleware/) and [Rate Limiting](../rate-limiting/).

## Why not decorators?

Some TypeScript code puts `@csrf()` above a method. Strutvane doesn't offer that, for now:

- the engineering standard bans decorators;
- Node's built-in TypeScript support (type stripping, which runs your `.ts` files without a build step) can't run them, so development would need a compiler;
- they hide behaviour from `route:list --security`, which is how a reviewer sees the whole security picture.

The controller's `static readonly middleware` list gives the same "rule next to the code" feel without these costs.

## With Docker or without

Nothing changes. In Docker mode your browser still talks to `http://localhost:3000` (the published port), so `APP_URL` stays `http://localhost:3000` and your app's own origin matches. If you open the app through another address (a LAN IP, a tunnel), set `APP_URL` to that address.

## Common mistakes

### My form post from another subdomain gets 419

```text
{"type":"https://strutvane.dev/errors/csrf-token-mismatch","title":"Page expired","status":419,"code":"csrf_token_mismatch","detail":"This request could not be verified as coming from this site. Reload the page and try again.", …}
```

**Why:** `admin.example.com` calling `api.example.com` is `same-site`, not `same-origin`, and Strutvane treats a sibling subdomain as another site unless you say otherwise (rule 5).

**Fix:** trust that exact origin, and send the token:

```ts title="config/session.ts (excerpt)"
csrf: { origins: ['https://admin.example.com'] },
```

### My single-page app on another origin gets 419 after upgrading to 0.5

**Why:** since 0.5, every signed-in write's `Origin` header is compared (rule 5). A front end served from another origin, such as `https://spa.example.com` talking to `https://api.example.com`, is now refused until you trust it. Listing it only in `auth.trustedOrigins` lets it sign in, but not write.

**Fix:** list it in `csrf.origins` as well, and keep sending the token:

```ts title="config/session.ts (excerpt)"
csrf: { origins: ['https://spa.example.com'] },
```

Behind a proxy that rewrites the `Host` header, also set `APP_URL` to the address the browser uses, so your own origin is recognised.

### "config('session.csrf') is false"

```text
config('session.csrf') is false, but CSRF protection can't be switched off app-wide. List callback paths a third party posts to in csrf.except, or opt one route out with .withoutMiddleware('csrf').
```

**Why:** turning off CSRF for the whole app would leave every signed-in user open to forged requests, so Strutvane refuses to start (before 0.5.1 the setting was silently ignored).

**Fix:** list the paths that need it, and remove `csrf: false`:

```ts title="config/session.ts (excerpt)"
csrf: { except: ['api/webhooks/*'] },
```

### My `fetch` from my own page gets 419

**Why:** the request carries the session cookie but no token. Being on the same origin isn't enough on its own, because any page on that origin could send the same headers.

**Fix:** send the `XSRF-TOKEN` cookie back as a header, as in [the smallest example](#the-smallest-example-nothing-to-do):

```ts
headers: { 'content-type': 'application/json', 'x-xsrf-token': xsrfToken() }
```

### My script gets 419

**Why:** it sends a session cookie copied from the browser, so it's checked like a browser request.

**Fix:** authenticate scripts with a token, never a copied cookie:

```bash
curl -X POST http://localhost:3000/api/posts -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{"title":"Hi"}'
```

### My webhook gets 419

**Why:** the provider's request carries no token. (It also usually carries no session cookie, in which case it passes rule 3; a 419 means a cookie was sent, often by a proxy or a test tool.)

**Fix:** list the path as an exception, with the `api/` prefix for API routes, and verify the provider's signature in the controller:

```ts title="bootstrap/app.ts"
// inside .withMiddleware((middleware) => { ... })
middleware.validateCsrfTokens({ except: ['api/webhooks/*'] })
```

### "There is no session on this request" when I call `csrf.token(ctx)`

```text
There is no session on this request, so there is no CSRF token to give out.
→ Start the session first (the auth package does it at sign-in); front ends read the XSRF-TOKEN cookie.
```

**Why:** the token is bound to a session, and this request has none yet (nobody has signed in). A token bound to nothing would protect nothing. The error code is `no_session_for_csrf`.

**Fix:** render the token only on pages that have a session. `@strutvane/auth` starts the session at sign-in; front ends read the `XSRF-TOKEN` cookie.

### `withoutCsrf()` throws outside my tests

```text
withoutCsrf()/actingAs() was used with APP_ENV=local.
```

**Why:** it's a test helper, and it refuses to run unless `APP_ENV=testing`, so it can never switch CSRF off in a real deployment.

**Fix:** run your tests with `APP_ENV=testing` (the skeleton's tests set it), and use one of the styles above for real exceptions:

```ts
process.env['APP_ENV'] = 'testing'
```

### The app won't start after I added an exception or origin

Something like this:

```text
csrf.origins: "*" must be an exact origin such as https://admin.example.com (no path, no "*", never "null")
```

**Why:** an origin was `*`, `null` or carried a path, or an `except` pattern was empty or contained a space. Each would accept far more than you meant, so the app stops instead of guessing.

**Fix:** list exact origins and plain path patterns. A leading slash is fine (it's ignored):

```ts title="bootstrap/app.ts"
// inside .withMiddleware((middleware) => { ... })
middleware.validateCsrfTokens({ except: ['api/webhooks/*'], origins: ['https://admin.example.com'] })
```

### "both adds "csrf" and opts out of it"

```text
POST /import both adds "csrf" and opts out of it (route).
```

**Why:** the same route both adds and removes the protection, and guessing which one you meant could quietly remove a protection someone wrote on purpose. The code is `middleware_conflict`.

**Fix:** remove one of the two. An opt-out can only remove middleware the route inherits from a group:

```ts
Route.post('/import', [ImportController, 'store']).withoutMiddleware('csrf'),
```

## Next steps

- [Security Features](../security/): every protection that is on by default.
- [Middleware](../middleware/): where `csrf` sits in the order.
- [Authentication](../authentication/): sessions and tokens.
- [CLI Reference](../cli-reference/): `route:list` and its options.
