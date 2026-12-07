---
title: Middleware
description: Middleware is code that runs around your controllers. Use the built-in auth, throttle and csrf middleware, write your own, give it an alias, set up rate limiters, run work after the response, and understand the order things run in.
---

**Middleware** is code that runs before (and, if you like, after) your controller, for every request on a route. It's the home for checks that many routes share: "is someone signed in?", "is this user an admin?", "has this client sent too many requests?".

Each middleware gets the request and a `next` function. It can stop the request (by throwing an error or returning a response), or call `next()` to let it carry on.

:::tip[In short]
A middleware is a class with a `handle(ctx, next)` method. Give it a short name (an **alias**) in `bootstrap/app.ts`, then list it on a route: `.middleware('auth', 'admin')`.
Every alias is checked when the app starts, so a typo shows up in `node strut route:list`, not on a live request.
:::

## The smallest example

```ts title="app/http/middleware/ensure-admin.ts"
import { hasAdminRole, type HttpContext, type Middleware, type Next } from '@strutvane/framework'
import { ForbiddenError } from '@strutvane/framework/core'

/** The `admin` middleware: only admins pass. */
export class EnsureAdmin implements Middleware {
  async handle(ctx: HttpContext, next: Next): Promise<Response> {
    if (hasAdminRole(ctx.requireUser())) return next()
    throw new ForbiddenError()
  }
}
```

Give it an alias in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
// the rest of the file is unchanged
import { EnsureAdmin } from '../app/http/middleware/ensure-admin.ts'

// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.alias({ admin: EnsureAdmin })
  })
```

Use the alias on a route, after `auth`, so someone is signed in:

```ts title="routes/api.ts"
Route.get('/admin/stats', [StatsController, 'show']).name('admin.stats').middleware('auth', 'admin'),
```

**What you'll see** when a signed-in user who isn't an admin calls it (something like this):

```text
HTTP/1.1 403 Forbidden
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/forbidden","title":"Not allowed","status":403,"code":"forbidden","detail":"You don't have permission to do this.","traceId":"…","instance":"/api/admin/stats"}
```

The wording comes from the message catalog, never from the error you throw, so every 403 in your app reads the same and can be translated in one place. See [Error Handling](../errors/).

## How `handle()` works

```ts
async handle(ctx: HttpContext, next: Next, ...params: string[]): Promise<Response>
```

| Argument | What it is |
|---|---|
| `ctx` | The request context: `ctx.user`, `ctx.request`, `ctx.ip`, `ctx.method`… |
| `next` | Calls the rest of the chain (more middleware, then the controller) and returns its `Response` |
| `params` | The text after the colon in the alias: `'throttle:60,1'` → `['60', '1']` |

A middleware can do one of three things:

1. **Let the request through:** `return next()`.
2. **Stop it:** throw an HTTP error (`ForbiddenError`, `UnauthenticatedError`…) or return your own response.
3. **Change the response:** `const response = await next()`, then return a changed copy.

### Changing the response (after the controller)

```ts title="app/http/middleware/add-timing.ts"
import type { HttpContext, Middleware, Next } from '@strutvane/framework'

/** Adds how long the request took, in milliseconds. */
export class AddTiming implements Middleware {
  async handle(_ctx: HttpContext, next: Next): Promise<Response> {
    const started = performance.now()
    const response = await next()
    // Copy before setting headers: some responses can't be changed in place.
    const timed = new Response(response.body, response)
    timed.headers.set('server-timing', `app;dur=${(performance.now() - started).toFixed(1)}`)
    return timed
  }
}
```

**What you'll see** in the response headers:

```text
server-timing: app;dur=3.4
```

### Middleware with parameters

Parameters let one class serve many routes. Here the header name comes from the alias:

```ts title="app/http/middleware/require-header.ts"
import type { HttpContext, Middleware, Next } from '@strutvane/framework'
import { StrutvaneError } from '@strutvane/framework/core'

/** `require-header:x-client-version` refuses requests without that header. */
export class RequireHeader implements Middleware {
  async handle(ctx: HttpContext, next: Next, name = 'x-client-version'): Promise<Response> {
    if (ctx.request.headers.get(name) !== null) return next()
    throw new StrutvaneError('missing_header', { status: 400, params: { header: name } })
  }
}
```

```ts title="bootstrap/app.ts and routes/api.ts"
middleware.alias({ 'require-header': RequireHeader })
Route.get('/sync', [SyncController, 'show']).middleware('require-header:x-client-version'),
```

**What you'll see** without the header: a `400` problem with `"code":"missing_header"` and the title `Missing header`. To give it a friendly sentence too, add `errors.missing_header.detail` to your messages (see [Localization](../localization/)).

### Middleware that needs services

The [container](../container/) builds middleware once per request, so it can use `static inject` like any other class:

```ts title="app/http/middleware/audit-requests.ts"
import type { HttpContext, Middleware, Next } from '@strutvane/framework'
import type { Logger } from '@strutvane/framework/contracts'
import { LoggerToken } from '@strutvane/framework/core'

/** Logs every request's method and route template (never the URL: it can carry tokens). */
export class AuditRequests implements Middleware {
  static readonly inject = [LoggerToken] as const
  readonly #logger: Logger

  constructor(logger: Logger) {
    this.#logger = logger
  }

  async handle(ctx: HttpContext, next: Next): Promise<Response> {
    this.#logger.info('request', { method: ctx.method, route: ctx.route?.uri })
    return next()
  }
}
```

## Built-in middleware

| Alias | What it does | Fails with |
|---|---|---|
| `auth` | Requires a signed-in user | `401 unauthenticated` |
| `auth:optional` | Lets guests through too; `ctx.user` is `null` for them | — |
| `throttle:api` | Rate limit with the named limiter `api` | `429 rate_limited` |
| `throttle:60,1` | Rate limit: 60 requests per 1 minute | `429 rate_limited` |
| `csrf` | Checks that cookie-signed-in unsafe requests come from your own pages (see [CSRF Protection](../csrf/)) | `419 csrf_token_mismatch` |
| `can:<ability>` | Runs a named ability you defined with `defineAbility()` | `403 forbidden` |
| `signed` | The URL must carry a valid, unexpired signature | `403 invalid_signature` / `signature_expired` |
| `idempotent` | A retry with the same `Idempotency-Key` gets the first response instead of running twice | `400`, `409` or `422` (see below) |

### `auth` and `auth:optional`

```ts title="routes/api.ts"
Route.get('/me', (ctx) => ctx.json({ data: ctx.requireUser() })).middleware('auth'),
Route.apiResource('posts', PostController).middlewareFor(['index', 'show'], 'auth:optional'),
```

**What you'll see** when a guest calls an `auth` route:

```text
HTTP/1.1 401 Unauthorized
www-authenticate: Bearer
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/unauthenticated","title":"Sign-in required","status":401,"code":"unauthenticated","detail":"Please sign in to continue.","traceId":"…","instance":"/api/me"}
```

**Who is signed in?** The framework doesn't read sessions or tokens itself. `@strutvane/auth` works out the user for every request (from the session cookie, or from an `Authorization: Bearer` API token) and the `auth` middleware checks that someone was found. That keeps one place in charge of sign-in. See [Authentication](../authentication/).

### `can:<ability>`: named permissions

An **ability** is a named yes/no rule about the user. Define it once, then use it on any route:

```ts title="bootstrap/app.ts"
import { hasAdminRole } from '@strutvane/framework'

// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.defineAbility('view-stats', (user) => user !== null && hasAdminRole(user))
  })
```

```ts title="routes/api.ts"
Route.get('/admin/stats', [StatsController, 'show']).middleware('auth', 'can:view-stats'),
```

**What you'll see** for a member who isn't an admin: a `403` with `"code":"forbidden"` and `"detail":"You don't have permission to do this."`.

Only a literal `true` allows. A rule that returns a string or an object denies, so a slip in a rule fails closed. A `can:` that names an ability you never defined stops the app at start-up. Rules about **one record** ("may this user edit this post?") belong in a policy, called from the controller, because records are loaded after middleware runs. See [Authorization](../authorization/).

### `signed`

```ts title="routes/api.ts"
Route.get('/downloads/{file}', [DownloadController, 'show']).name('downloads.show').middleware('signed'),
```

Only links made with `url.signedRoute()` or `url.temporarySignedRoute()` get through. The route needs a name, because a signature belongs to one route name. See [URL Generation](../urls/).

### `idempotent`: safe retries

Networks drop answers. A client that retries "charge the card" must not charge twice. With `idempotent`, the client sends a unique `Idempotency-Key` header (a UUID). A retry with the same key gets the **first** response again, marked with `Idempotent-Replayed: true`, and your action doesn't run a second time.

```ts title="routes/api.ts"
Route.post('/payments', [PaymentController, 'store']).middleware('auth', 'idempotent'),
```

```bash
curl -X POST http://localhost:3000/api/payments \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -H "Idempotency-Key: 6f1c2a9e-1b7d-4c1e-9f0a-2b3c4d5e6f70" \
  -d '{"amount":"19.90"}'
```

| Situation | Answer |
|---|---|
| First request with this key | Your action runs; its response is stored for 24 hours |
| Retry with the same key and the same body | The stored response, with `Idempotent-Replayed: true` |
| No `Idempotency-Key` header | `400 idempotency_key_required` (use `idempotent:optional` to allow requests without one) |
| A key that isn't 1–255 visible ASCII characters | `400 idempotency_key_invalid` |
| Same key while the first is still running | `409 idempotency_in_progress`, `Retry-After: 1` |
| Same key with a **different** request | `422 idempotency_key_reused` |

Only the status, body, `content-type` and `location` are replayed, never cookies. Stored responses are kept in memory by default; bind `IdempotencyStoreToken` to share them between servers.

## Every way to apply a protection

`auth`, `csrf`, `can`, `throttle`, `signed` and `idempotent` can each be applied in **six styles**. Pick whichever reads best where you are. They all run the same middleware class, so the behaviour is identical.

| Style | Code |
|---|---|
| Default / app-wide | in the `web` and `api` groups, or `withMiddleware(…)` in `bootstrap/app.ts` |
| One route | `Route.post('/import', handler).middleware('throttle:10,1')` / `.withoutMiddleware('csrf')` |
| A group | `Route.middleware('auth').group(() => { Route.get(…) })` (or an array), `Route.withoutMiddleware('csrf').group([...])`, `Route.group({ withoutMiddleware: ['csrf'] }, [...])` |
| A controller | `static readonly middleware = [auth({ except: ['index', 'show'] })]` |
| A handler function | `export default withAuth(async (ctx) => …)` |
| By hand | `await auth.verify(ctx)` |

### A controller's own middleware

```ts title="app/http/controllers/post.controller.ts"
import { auth, Controller, throttle, type HttpContext } from '@strutvane/framework'

export class PostController extends Controller {
  static readonly middleware = [
    auth({ except: ['index', 'show'] }),                      // guests may read
    throttle({ params: ['10', '1'], only: ['store'] }),       // throttle:10,1 on store only
  ]

  index(ctx: HttpContext): Response { return ctx.json({ data: [] }) }
  show(ctx: HttpContext): Response { return ctx.json({ data: {} }) }
  store(ctx: HttpContext): Response { return ctx.json({ data: {} }, 201) }
}
```

- `only` adds the protection to those actions.
- `except` adds it everywhere else **and opts those actions out**, even if a group added it. That's how `csrf({ except: ['callback'] })` turns CSRF off for one webhook action.
- An action name that doesn't exist on the controller stops the app at start-up with "Did you mean …?".

### Wrapping a plain function

For routes with a closure, wrap it:

```ts title="routes/api.ts"
import { defineRoutes, Route, withAuth, withThrottle } from '@strutvane/framework'

export default defineRoutes([
  Route.get('/me', withAuth(async (ctx) => ctx.json({ data: ctx.requireUser() }))),
  Route.post('/contact', withThrottle(async (ctx) => ctx.json({ sent: true }), '5', '1')),
])
```

The wrappers are `withAuth`, `withCsrf`, `withCan`, `withThrottle`, `withSigned` and `withIdempotency`. Parameters come after the handler: `withCan(handler, 'view-stats')`. When the route is matched, the router runs the middleware in priority order and the wrapper sees it already ran, so it never runs twice.

### Checking by hand: `.verify(ctx)`

Inside your own code, you can run a check right now. It resolves when the request passes and throws an HTTP error when it doesn't:

```ts title="app/http/controllers/import.controller.ts"
import { csrf, throttle, type HttpContext } from '@strutvane/framework'

export async function importPosts(ctx: HttpContext): Promise<Response> {
  await csrf.verify(ctx)
  await throttle.verify(ctx, '3', '1')   // 3 per minute
  return ctx.json({ queued: true })
}
```

This is the one style `route:list --security` can't see, so reach for the others first.

### Your own middleware in every style

:::caution[Not yet available]
The function that turns your own middleware into the six styles above (`defineProtection()`) exists inside the framework but isn't exported in 0.4. Until it is, use your own middleware by its alias: on a route, a group, or a group in `bootstrap/app.ts`.
:::

### See what really applies: `route:list --security`

```bash
node strut route:list --security
```

**What you'll see** (shortened, something like this):

```text
  Method  URI                      Name           Protections                Opt-outs                Warnings
  ------  -----------------------  -------------  -------------------------  ----------------------  ----------------------------------
  GET     /api/posts               posts.index    csrf, throttle:api
  POST    /api/posts               posts.store    csrf, auth, throttle:api
  POST    /api/webhooks/stripe     webhooks       throttle:api               ! csrf (route)
  POST    /api/legacy-import                      throttle:api                                       ! unsafe method with no CSRF check

  4 routes, 1 opt-out, 1 warning.
```

Every opt-out and every unsafe route without a CSRF check is flagged, so a reviewer sees the whole security picture in one table.

## Global middleware

Some checks run for **every** request, before routing, and belong to no group: the trusted-host check, maintenance mode and CORS preflights. Security headers are added to every response at the end. You set them up in `bootstrap/app.ts` (`trustHosts`, `trustProxies`, `cors`, `securityHeaders`, `limits`); see [Request Lifecycle](../lifecycle/) and [Security Features](../security/).

## Groups: `web` and `api`

Every route gets its file's group automatically:

| Group | Contains | Applied to |
|---|---|---|
| `web` | `csrf` | `routes/web.ts` |
| `api` | `csrf`, `throttle:api` | `routes/api.ts` |

Add your own middleware to a group, and it runs for every route in it:

```ts title="bootstrap/app.ts"
// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.alias({ timing: AddTiming })
    middleware.appendToGroup('api', 'timing')        // at the end
    middleware.prependToGroup('web', 'timing')       // at the start
  })
```

## Rate limiters

`throttle` counts requests per **bucket**. Each signed-in user gets their own bucket; guests share one per IP address (IPv6 clients per `/64` network, so they can't dodge the limit by changing addresses).

The `api` group uses the limiter named `api`: 60 requests per minute by default. Change it, or add your own:

```ts title="bootstrap/app.ts"
// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.rateLimiter('api', { maxAttempts: 120, decaySeconds: 60 })
    middleware.rateLimiter('uploads', { maxAttempts: 10, decaySeconds: 60, by: (ctx) => ctx.ip })
  })
```

```ts title="routes/api.ts"
Route.post('/uploads', [UploadController, 'store']).middleware('throttle:uploads'),
```

Every throttled response carries the limit:

```text
x-ratelimit-limit: 120
x-ratelimit-remaining: 117
```

When the bucket is empty:

```text
HTTP/1.1 429 Too Many Requests
retry-after: 42

{"type":"https://strutvane.dev/errors/rate-limited","title":"Too many requests","status":429,"code":"rate_limited","detail":"Please wait a moment and try again.","traceId":"…","instance":"/api/uploads"}
```

The counts live in your app's default **cache** store (see [Cache](../cache/)), so limits hold across processes, and across servers when that store is shared (the `database` store, or Redis). An app without a cache config counts in memory, per process. You can plug in another store with `RateLimitStoreToken`.

Everything about limits (named limiters, buckets, headers, testing) is on [Rate Limiting](../rate-limiting/).

## The order middleware runs in

Middleware runs in the order it's listed: the group first, then the route's own, then the controller's and a wrapper's. The same alias with the same parameters is kept once. **Except** for six built-ins, which always run in this fixed order wherever they're listed:

```mermaid
flowchart TD
  accTitle: The fixed order of the six built-in middleware
  accDescr: csrf runs first, then signed, then auth, then can, then throttle, and idempotent runs last.

  m1("🛡️ csrf"):::req --> m2("✍️ signed"):::req --> m3("🔑 auth"):::boot --> m4("✅ can"):::boot --> m5("⏱️ throttle"):::cmd --> m6("🔁 idempotent"):::out

  classDef cmd fill:#ffe07a,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef boot fill:#9fe8c8,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef req fill:#9fd0ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef out fill:#b9a6ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
```

**Why this order?**

- `csrf` first: a forged request is refused before anything else.
- `signed` before `auth`: a tampered link is a `403` whoever you are.
- `can` after `auth`: it needs the user.
- `throttle` after `auth`: the `api` group lists `throttle` before your route's `auth`. If they ran in that order, the rate limiter wouldn't know who's signed in yet, and everyone behind one office IP would share one bucket.
- `idempotent` last: a replayed response belongs to one user and never skips the checks before it.

Your own middleware keeps its place; only these six are reordered among themselves.

## Work after the response

Some work shouldn't make the user wait: writing an audit line, sending a metric. Strutvane can run it **after** the response has gone out, in two ways.

A middleware can have a `terminate()` method. It runs once the response is sent:

```ts title="app/http/middleware/record-timing.ts"
import type { HttpContext, Middleware, Next } from '@strutvane/framework'

export class RecordTiming implements Middleware {
  async handle(_ctx: HttpContext, next: Next): Promise<Response> {
    return next()
  }

  /** Runs after the response was sent to the client. */
  async terminate(ctx: HttpContext, response: Response): Promise<void> {
    // store timing for ctx.route?.uri and response.status
  }
}
```

Anywhere inside a request (a controller, a middleware), `defer()` queues a small task for the same moment:

```ts title="app/http/controllers/signup.controller.ts"
import { defer, type HttpContext } from '@strutvane/framework'

export async function signup(ctx: HttpContext): Promise<Response> {
  const user = { id: 42 }   // create the user here
  defer(async () => {
    await sendWelcomeMetric(user.id)   // runs after the response
  })
  return ctx.json({ data: user }, 201)
}
```

Errors inside `terminate()` or deferred work are **logged, never lost**, and they can't change a response that was already sent. This work runs in the same process, so it's gone if the server stops first. For anything that must happen, with retries, use a [queued job](../queues/). See also [Concurrency](../concurrency/).

## Common mistakes

### "No middleware is called …"

```text
✖ No middleware is called "admn" (used by GET /api/admin/stats).
→ Did you mean "admin"?
```

**Why:** the alias on the route isn't registered. Don't worry: this is caught when the app starts, before any request is served.

**Fix:** correct the spelling, or register the alias:

```ts title="bootstrap/app.ts"
middleware.alias({ admin: EnsureAdmin })
```

### "No rate limiter is called …"

```text
No rate limiter is called "logins".
```

**Why:** `throttle:logins` names a limiter you haven't defined.

**Fix:** define it, or use numbers instead (`throttle:60,1`):

```ts title="bootstrap/app.ts"
middleware.rateLimiter('logins', { maxAttempts: 5, decaySeconds: 60 })
```

### `ctx.requireUser()` throws 401 in my middleware

```text
{"type":"https://strutvane.dev/errors/unauthenticated","title":"Sign-in required","status":401,"code":"unauthenticated", …}
```

**Why:** your middleware runs on a route without `auth`, so nobody was signed in.

**Fix:** list `auth` before your middleware on the route:

```ts title="routes/api.ts"
Route.get('/admin/stats', [StatsController, 'show']).middleware('auth', 'admin'),
```

### "… uses can:…, but no such ability is defined"

```text
✖ GET /api/admin/stats uses can:view-stat, but no such ability is defined.
→ Did you mean "view-stats"?
```

**Fix:** correct the name, or define the ability:

```ts title="bootstrap/app.ts"
middleware.defineAbility('view-stats', (user) => user !== null && hasAdminRole(user))
```

### "… middleware must be a list of protections …"

```text
✖ PostController.middleware must be a list of protections such as [csrf(), auth({ except: ['index'] })].
→ Build each entry with a protection function (csrf, auth, can, throttle, signed, idempotent, or one made with defineProtection).
```

**Why:** the controller listed a string (`'auth'`) or a class instead of a protection entry. Strings aren't accepted there, so a typo can't quietly drop a check.

**Fix:**

```ts
static readonly middleware = [auth()]
```

### "… names "…", which is not an action of …"

```text
✖ PostController.middleware names "stor", which is not an action of PostController (POST /api/posts).
→ Did you mean "store"?
```

**Fix:** correct the action name in `only` or `except`: `auth({ only: ['store'] })`.

### My POST answers 400 "idempotency_key_required"

**Why:** the route has `idempotent`, and the request didn't send `Idempotency-Key`.

**Fix:** send a fresh UUID for each action, and reuse it only when retrying the **same** request:

```bash
# macOS / Linux
curl -X POST http://localhost:3000/api/payments -H "Idempotency-Key: $(uuidgen)" -d '{"amount":"19.90"}'
# PowerShell
curl.exe -X POST http://localhost:3000/api/payments -H "Idempotency-Key: $([guid]::NewGuid())" -d '{\"amount\":\"19.90\"}'
```

### Headers I set disappear or throw

**Why:** some `Response` objects can't be changed in place.

**Fix:** copy first, then set headers on the copy:

```ts
const copy = new Response(response.body, response)
copy.headers.set('x-powered-by-team', 'billing')
```

## Next steps

- [CSRF Protection](../csrf/): what the `csrf` middleware checks.
- [Authorization](../authorization/): per-record permissions, beyond "is admin".
- [Routing](../routing/): attaching middleware to routes and groups.
- [Rate Limiting](../rate-limiting/): limiters, buckets and headers in depth.
