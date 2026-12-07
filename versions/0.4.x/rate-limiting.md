---
title: Rate Limiting
description: Limit how often a client may call your routes, per signed-in user or per IP address. The `throttle` middleware, named limiters (api, login, password-reset, aggregate), your own keys, the headers clients see, every way to apply a limit, and how to test it.
---

**Rate limiting** means refusing requests when one client sends too many in a short time. It protects sign-in forms from password guessing, keeps one busy script from slowing your app for everyone, and makes expensive endpoints (reports, exports) affordable.

Strutvane rate-limits every `/api` route out of the box: **60 requests per minute**, counted **per signed-in user**, or per IP address for guests. You can change that, and add tighter limits where they matter.

:::tip[In short]
Every `/api` route already allows 60 requests a minute per user (or per IP for guests). Add a tighter limit with `.middleware('throttle:5,1')`, or define a named one with `middleware.rateLimiter('reports', { … })` in `bootstrap/app.ts`.
:::

`throttle` always runs **after** `auth`, whatever order you list them in, so signed-in users always get their own bucket.

## The smallest example

Nothing to write: every route in `routes/api.ts` has `throttle:api`. Call one:

```bash
curl -i http://localhost:3000/api/posts -H "Authorization: Bearer $TOKEN"
```

**What you'll see** among the headers:

```text
x-ratelimit-limit: 60
x-ratelimit-remaining: 59
```

Call it 61 times within a minute, and the 61st answers:

```text
HTTP/1.1 429 Too Many Requests
retry-after: 42
x-ratelimit-limit: 60
x-ratelimit-remaining: 0
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/rate-limited","title":"Too many requests","status":429,"code":"rate_limited","detail":"Please wait a moment and try again."}
```

`retry-after` says how many seconds until the window resets. Well-behaved clients wait that long, and then everything works again.

## Who shares a bucket?

A **bucket** is one counter. Requests in the same bucket count together:

| Client | Bucket | Why |
|---|---|---|
| A signed-in user | their user id | Colleagues behind one office IP don't slow each other down |
| A guest | their IP address | The only thing we know about them |
| A guest on IPv6 | their `/64` network | One person usually controls a whole `/64`, so changing the last part of the address mustn't reset the limit |
| Behind a load balancer | the real client IP | Only if you trust the proxy: `middleware.trustProxies({ at: [...] })` (otherwise everyone shares the proxy's bucket) |

## Two ways to write a limit

| Reference | Means |
|---|---|
| `throttle:60,1` | 60 requests per 1 minute |
| `throttle:10` | 10 requests per minute (the minutes default to 1) |
| `throttle:api` | Use the named limiter `api` |
| `throttle` | The same as `throttle:api` |

```ts title="routes/api.ts (excerpt)"
Route.post('/contact', [ContactController, 'store']).middleware('throttle:5,1'),
Route.get('/reports/{report}', [ReportController, 'show']).middleware('throttle:reports'),
```

## Named limiters

A **named limiter** is a limit you define once and use by name. Define it in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts (excerpt)"
.withMiddleware((middleware) => {
  middleware.rateLimiter('api', { maxAttempts: 120, decaySeconds: 60 })      // change the default
  middleware.rateLimiter('reports', { maxAttempts: 10, decaySeconds: 60 })
})
```

| Option | Means |
|---|---|
| `maxAttempts` | How many requests the bucket allows |
| `decaySeconds` | The window, in seconds |
| `by` | Optional: a function `(ctx) => string` that picks the bucket |

### The limiters every app has

| Name | Meant for | Default |
|---|---|---|
| `api` | every route in `routes/api.ts` | 60 a minute per user, else per IP |
| `login` | sign-in forms | 5 a minute per IP |
| `password-reset` | "forgot password" forms | 3 per 15 minutes per IP |
| `aggregate` | routes a crowd of addresses could hammer together | 1,000 a minute shared by **every** client: a circuit breaker |

Redefining one with `rateLimiter()` replaces it. (`@strutvane/auth` keeps its own sign-in limits on top; see [Authentication](../authentication/).)

### Your own bucket key: `by`

By default a bucket is the user, or the IP for guests. `by` lets you pick something else, such as "per user, across every device" or "per IP, even for signed-in users":

```ts title="bootstrap/app.ts (excerpt)"
.withMiddleware((middleware) => {
  middleware.rateLimiter('login-by-ip', { maxAttempts: 20, decaySeconds: 60, by: (ctx) => ctx.ip })
  middleware.rateLimiter('exports', {
    maxAttempts: 3,
    decaySeconds: 3600,
    by: (ctx) => `user:${String(ctx.user?.id ?? ctx.ip)}`,   // 3 exports an hour per user
  })
})
```

```ts title="routes/api.ts (excerpt)"
Route.post('/exports', [ExportController, 'store']).middleware('auth', 'throttle:exports'),
```

**What you'll see:** the fourth export within an hour answers `429` with a `retry-after` of up to 3,600 seconds.

## Every way to apply a limit

`throttle` works in every style the other protections do:

| Style | Code |
|---|---|
| App-wide | it's in the `api` group already; change the `api` limiter |
| One route | `.middleware('throttle:5,1')` |
| A group | `Route.middleware('throttle:reports').group(() => { Route.get(…) })` |
| A whole resource | `Route.apiResource('posts', PostController).middleware('throttle:30,1')` |
| Some resource actions | `.middlewareFor(['store'], 'throttle:10,1')` |
| A controller | `static readonly middleware = [throttle({ params: ['10', '1'], only: ['store'] })]` |
| A closure | `withThrottle(async (ctx) => …, '5', '1')` |
| By hand | `await throttle.verify(ctx, '5', '1')` |
| Turn it off for a route | `.withoutMiddleware('throttle')` (flagged by `route:list --security`) |

Typical example, a controller that throttles only writing:

```ts title="app/http/controllers/comment.controller.ts"
import { Controller, throttle, type HttpContext } from '@strutvane/framework'

export class CommentController extends Controller {
  static readonly middleware = [throttle({ params: ['20', '1'], only: ['store'] })]

  index(ctx: HttpContext): Response { return ctx.json({ data: [] }) }
  store(ctx: HttpContext): Response { return ctx.json({ data: {} }, 201) }
}
```

See [Middleware](../middleware/) for the styles in detail.

## Several limits on one route

Limits add up: a route in the `api` group with `throttle:5,1` of its own is limited by **both** (`api` and `5,1` are different buckets). Whichever runs out first answers the 429.

## Seeing the limits

```bash
node strut route:list --security
```

The Protections column shows every `throttle:…` that really applies to each route, after groups, the route, the controller and wrappers.

## Testing limits

Send requests through the test client and check that the next one is refused:

```ts title="tests/feature/contact-throttle.test.ts"
import { randomBytes } from 'node:crypto'
import { testClient } from '@strutvane/framework/testing'
import { afterAll, beforeAll, expect, it } from 'vitest'
import app from '../../bootstrap/app.ts'
import { migrateTestDatabase } from '../support/test-database.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await migrateTestDatabase()
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

it('the contact form allows 5 posts a minute', async () => {
  const http = testClient(app).withoutCsrf()

  for (let i = 0; i < 5; i += 1) (await http.postJson('/api/contact', { message: 'hi' })).assertStatus(200)
  const sixth = await http.postJson('/api/contact', { message: 'hi' })

  sixth.assertProblem(429, 'rate_limited')
  expect(sixth.headers.get('retry-after')).not.toBeNull()
})
```

**What you'll see** with `npm test`: the test passes. (`withoutCsrf()` skips the CSRF check for the test client. It only works under `APP_ENV=testing`, so it can never switch CSRF off in a real deployment.) Use `.fromIp('198.51.100.7')` on the client when you want a second guest with a bucket of its own.

## With Docker, several processes and several servers

The counts live in the app's **cache** (its default store), so the limit is only as shared as the cache is:

| Cache store (`CACHE_STORE`) | One process | Several processes on one server | Several servers |
|---|---|---|---|
| `database` | correct | shared, so the limit holds | shared, so the limit holds |
| `file` | correct | shared, so the limit holds | each server counts alone |
| `memory` | correct | each process counts alone | each process counts alone |

When "each counts alone", the real limit is multiplied by the number of processes or servers. Docker mode changes nothing: in development the app container is one process. To count somewhere else, bind `RateLimitStoreToken` in a provider's `register()`.

:::caution[Not yet available]
Sliding windows (smoother than a fixed window), lockout with a growing wait after repeated failed sign-ins, and **lockout events** for the audit log.
:::

## Common mistakes

### "No rate limiter is called …"

```text
✖ No rate limiter is called "report".
→ Define it in bootstrap/app.ts: withMiddleware((m) => m.rateLimiter('report', { maxAttempts: 60, decaySeconds: 60 })), or use numbers: throttle:60,1.
```

**Why:** a `throttle:report` reference names a limiter nobody defined. The app stops at boot, so you find out before a visitor does.
**Fix:** define it, or correct the name:

```ts title="bootstrap/app.ts (excerpt)"
.withMiddleware((middleware) => {
  middleware.rateLimiter('report', { maxAttempts: 10, decaySeconds: 60 })
})
```

### Everyone in our office gets 429 at once

```text
HTTP/1.1 429 Too Many Requests
```

**Why:** they're guests (not signed in), so they share their office's IP bucket. Or the app runs behind a proxy you haven't trusted, so **everyone** shares the proxy's address.
**Fix:** require sign-in for that route (users get their own bucket), and trust your load balancer so the real client address is used:

```ts title="bootstrap/app.ts (excerpt)"
.withMiddleware((middleware) => {
  middleware.trustProxies({ at: ['10.0.0.0/8'] })
})
```

### Signed-in users still share a bucket

```text
x-ratelimit-remaining: 0
```

**Why:** the route has `throttle` but no `auth`, so nobody is signed in when it counts.
**Fix:** add `auth` to the route. `throttle` always runs after it:

```ts title="routes/api.ts (excerpt)"
Route.post('/exports', [ExportController, 'store']).middleware('auth', 'throttle:exports'),
```

### The limit seems higher than I set in production

**Why:** the cache store isn't shared (the `memory` store, or the `file` store on several servers), so each process or server counts on its own.
**Fix:** use a shared cache store, such as the database:

```ini title=".env"
CACHE_STORE=database
```

## Next steps

- [Middleware](../middleware/): every style and the run order.
- [Authentication](../authentication/): sign-in throttling and lockouts.
- [Security Features](../security/): the other protections.
