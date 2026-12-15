---
title: Request Lifecycle
description: Follow one request through a Strutvane app, from bootstrap/app.ts to your controller and back, so you know where each piece of your code runs and why.
---

When something goes wrong, the fastest way to find it is to know the order things happen in. This page follows **one request** from the moment it reaches your app to the moment the response leaves, and names the file you edit for each step.

You don't need to remember all of it. Read it once, then come back when you wonder "does my middleware run before or after the post is looked up?".

:::tip[In short]
`bootstrap/app.ts` builds the app; providers **register**, then **boot**; routes are checked once at start-up.
Then every request passes global checks, middleware and route model binding before it reaches your controller.
Errors become `problem+json`, and every response gets security headers, even error pages.
:::

## The whole journey in one picture

```mermaid
flowchart LR
  accTitle: The whole journey of a request
  accDescr: Steps 1 to 4 run once per process (build the app, boot and validate the environment, register and boot providers, compile routes). Steps 5 to 11 run for every request (global checks, route match, middleware, route model binding, your controller, the exception handler, then security and CORS headers on every response).

  subgraph once ["🔧 Once per process"]
    direction TB
    start(["`🚀 **npm run dev** · npm start`"]):::cmd
    s1("`**1 · Build the app**
bootstrap/app.ts: Application.configure() lists config, providers, routes and middleware; .create() makes the app`"):::boot
    s2("`**2 · Boot**
.env and every config file validated, every bad variable reported at once`"):::boot
    s3("`**3 · Providers**
all register(), then boot() · bootstrap/providers.ts`"):::boot
    s4("`**4 · Routes compiled and checked**
routes/web.ts, routes/api.ts`"):::boot
  end

  subgraph each ["🔁 Every request"]
    direction TB
    s5("`**5 · Global checks** (before any of your code)
trusted host, maintenance mode, CORS preflight`"):::req
    s6("`**6 · Match the route**
404 / 405`"):::req
    s7("`**7 · Middleware** · app/http/middleware
run in the order listed; the six built-ins always keep this order: csrf → signed → auth → can → throttle → idempotent`"):::req
    s8("`**8 · Route model binding**
{post} → Post, 404 if not found`"):::req
    s9("`🎯 **9 · Your controller action**
app/http/controllers`"):::you
    s10("`🧯 **10 · Exception handler**
problem+json · bootstrap/app.ts withExceptions`"):::err
    s11("`🛡️ **11 · Security + CORS headers**
on EVERY response, even 404s and error pages`"):::out
  end

  %% Steps link inside their own column; the two columns link to each other as a whole, which
  %% keeps each column vertical (Mermaid ignores a subgraph's direction if its nodes link out).
  start --> s1
  s1 -->|"first request (or command)"| s2 --> s3 --> s4
  s5 --> s6 --> s7 --> s8 --> s9
  s9 -->|"a Response, or a thrown error"| s10 --> s11
  once ==>|"each request"| each

  classDef cmd fill:#ffe07a,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef boot fill:#9fe8c8,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef req fill:#9fd0ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef you fill:#ff5b1f,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef err fill:#ff8fb1,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef out fill:#b9a6ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
```

Steps 1 to 4 happen **once per process**. Steps 5 to 11 happen **for every request**.

## Step 1: `bootstrap/app.ts` builds the app

Everything starts in one file. It's a single chain that lists your config, providers, routes, middleware and error handling. Here is a new app's file, with a few extras filled in:

```ts title="bootstrap/app.ts"
import { dirname } from 'node:path'
import { Application } from '@strutvane/framework'
import { EnsureAdmin } from '../app/http/middleware/ensure-admin.ts'
import { Post } from '../app/models/post.ts'
import config from '../config/index.ts'
import api from '../routes/api.ts'
import web from '../routes/web.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withConfig(config)
  .withProviders(providers)
  .withRouting({ web, api, apiPrefix: '/api', health: '/up', bindings: { post: Post } })
  .withMiddleware((middleware) => {
    middleware.alias({ admin: EnsureAdmin })
  })
  .withExceptions((exceptions) => exceptions.shouldRenderJsonWhen((ctx) => ctx.wantsJson()))
  .create()
```

`create()` does **no work**: no files are read and no database is opened. That makes importing the app cheap and safe, so `node strut` commands and tests can import it freely.

## Step 2: boot checks your settings

The first request (or the first `node strut` command that needs the app) **boots** it. Booting starts by reading `.env`, merging in real environment variables (those win), and running every file in `config/`.

Every problem is collected and reported together, so you fix them all in one go:

```text
The app can't start: 2 environment variables need attention.
  - APP_DEBUG must be true or false (got "yes") (read in config/app.ts)
  - APP_KEY is required (a text value); add it to .env (read in config/app.ts)
Fix the values in .env (see .env.example for every key) and start again.
```

See [Configuration](../configuration/) for how config files read `.env`.

## Step 3: providers register, then boot

A **service provider** is a class that sets up one part of your app: it puts services into the container and adds routes or commands. Your providers are listed in `bootstrap/providers.ts`.

Strutvane calls them in **two rounds**:

1. `register()` on **every** provider. Only bind things here.
2. `boot()` on every provider. Now it's safe to use other services, because everything is registered.

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { LoggerToken } from '@strutvane/framework/core'

export class AppServiceProvider extends ServiceProvider {
  override register(_app: Application): void {
    // 1st round: bind services
  }

  override boot(app: Application): void {
    // 2nd round: use services, read config, listen to events
    app.make(LoggerToken).info('App booted', { environment: app.environment })
  }
}
```

More in [Service Providers](../providers/).

## Step 4: routes are compiled and checked

Strutvane reads `routes/web.ts` and `routes/api.ts`, adds the `/api` prefix to API routes, and then **checks every route** before any request is served: every middleware alias exists, every `{post}` parameter has a model to look up, every controller action exists, and no two routes share a name or a method and path. A mistake stops the start with a message that names the route.

**Why at start-up?** Because `node strut route:list` and your test suite boot the app too. A typo fails there, on your machine, instead of on the first real request in production.

## Step 5: global checks, before any of your code

Before Strutvane even looks for a route, every request passes three global checks:

1. **Trusted host.** The `Host` header must be one your app serves: `APP_URL`'s host, plus `localhost`, `127.0.0.1` and `[::1]`. Anything else is a `400 untrusted_host`, and the bad host name isn't echoed back. This stops attacks where a fake `Host` ends up in a password-reset link.
2. **Maintenance mode.** While the app is "down", requests stop here with a `503` (except the health route and people with the bypass cookie). See [Maintenance Mode](../maintenance-mode/).
3. **CORS preflight.** If you switched CORS on for other sites, their browser's preflight `OPTIONS` request is answered here.

At the same time the request's **state** is worked out once: the real client IP (forwarded headers are believed only from proxies you trust), whether it came over HTTPS, the body size limits, and a fresh **CSP nonce** (a random value for this response's inline scripts). Your code reads them as `ctx.ip`, `ctx.nonce` and so on.

```bash
curl -i http://localhost:3000/up -H "Host: evil.example"
```

**What you'll see** (something like this):

```text
HTTP/1.1 400 Bad Request
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/untrusted-host","title":"Untrusted host","status":400,"code":"untrusted_host","detail":"This server does not answer for the requested host name."}
```

To serve more host names, list them in `bootstrap/app.ts`: `.withMiddleware((m) => m.trustHosts({ at: ['blog.example.com'], subdomains: true }))`. See [Security Features](../security/).

## Step 6: the route is matched

For each request, Strutvane finds the route whose method and path match.

- **No route has that path:** a `404` with the code `not_found`.
- **The path exists, but not with that method:** a `405`, with an `Allow` header listing the methods that do work:

```bash
curl -i -X DELETE http://localhost:3000/up
```

**What you'll see** (something like this):

```text
HTTP/1.1 405 Method Not Allowed
allow: GET, HEAD
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/method-not-allowed","title":"Method not allowed","status":405,"code":"method_not_allowed"}
```

## Step 7: middleware runs

**Middleware** is code that runs before (and after) your controller, for things every request needs: checking the CSRF token, signing the user in, rate limiting.

Routes in `routes/web.ts` get the `web` group. Routes in `routes/api.ts` get the `api` group (CSRF for cookie requests, and the `api` rate limiter). Each route can add more, like `auth`, and a controller can add more again. Strutvane merges all of them for each route at start-up.

Whatever order they're listed in, the built-in ones always run in this order: **`csrf` → `signed` → `auth` → `can` → `throttle` → `idempotent`**. Why:

- `csrf` first: a forged request is refused before anything else happens;
- `signed` before `auth`: a tampered link is a `403` whoever you are;
- `can` after `auth`: it needs to know who you are;
- `throttle` after `auth`: each signed-in user gets their own rate-limit bucket instead of sharing one per IP;
- `idempotent` last: a replayed response never skips the checks before it.

Your own middleware keeps its place in the list. See [Middleware](../middleware/).

## Step 8: route model binding

If the route has a parameter like `{post}` or `{post:slug}`, Strutvane looks up the matching record **after** middleware has run:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { PostController } from '../app/http/controllers/post.controller.ts'

export default defineRoutes([
  Route.get('/posts/{post:slug}', [PostController, 'show']), // GET /api/posts/hello-world
])
```

- Found: the controller gets it with `ctx.model(Post)`.
- Not found: a `404`.

**Why after middleware?** So a guest gets `401 Unauthenticated` from `auth` before they can learn whether a record exists.

## Step 9: your controller answers

Your controller action receives one argument, `ctx` (the **HTTP context**: the request, the user, the bound models), and returns a `Response`:

```ts title="app/http/controllers/post.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { Post } from '../../models/post.ts'

export class PostController extends Controller {
  show(ctx: HttpContext): Response {
    return ctx.json({ data: ctx.model(Post) })
  }
}
```

A new controller object is created **for every request**, so nothing you store on `this` can leak from one user's request into another's.

## Step 10: errors become problem+json

If anything throws (a policy says no, validation fails, or a real bug), the **exception handler** turns it into a response:

| What was thrown | Logged? | What the client gets |
|---|---|---|
| An HTTP error (401, 403, 404, 422, 429…) | No | `application/problem+json` with a stable `code` |
| A busy or briefly unreachable database | Yes | `503 service_unavailable` with `Retry-After: 2`, so clients know to try again |
| A bug, in local development with `APP_DEBUG=true` | Yes | The debug page, or JSON with a `debug` member |
| A bug, in production | Yes, with a reference id | A plain 500 that quotes the reference id |

See [Error Handling](../errors/).

## Step 11: headers on every response

Last, every response (your JSON, a 404, the debug page, a 500) gets the **security headers**: a Content-Security-Policy with this request's nonce, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, framing protection, and HSTS in production over `https`. Responses for one signed-in user also get `Cache-Control: no-store`, so a shared cache never keeps them. If you switched CORS on, the CORS headers are added here too.

This runs **outside** the exception handler on purpose, so even an error page is protected. You can check it on any route:

```bash
curl -i http://localhost:3000/up
```

**What you'll see** (the headers, shortened):

```text
HTTP/1.1 200 OK
content-type: application/json
content-security-policy: default-src 'self'; script-src 'nonce-…'; …
x-content-type-options: nosniff
referrer-policy: strict-origin-when-cross-origin
```

See [Security Features](../security/) to adjust them.

## "The current app": how helpers find it

Helpers like `route()`, `config()` and `now()` need to know which app they belong to. Strutvane sets the **current app** around every request and every command, using Node's `AsyncLocalStorage` (a way to carry a value through every `await` of one request, without passing it as an argument).

That's why:

- two apps in one test file never see each other's routes or config;
- a helper called at the top level of a file (when it's imported, before any request) fails with a clear message instead of reading the wrong app.

Outside a request or command (a script, a test), run code inside the app explicitly:

```ts title="scripts/print-url.ts"
import { route } from '@strutvane/framework'
import app from '../bootstrap/app.ts'

await app.boot()
const url = app.run(() => route('api.health'))
process.stdout.write(`${url}\n`) // → /api/health
await app.shutdown()
```

See [Helpers](../helpers/).

To add values such as an order id to every log line of one request, use `Log.withContext()`. See [Logging](../logging/).

## After the response: shutdown and deferred work

Some work doesn't need to make the user wait, such as sending an analytics event. `defer()` runs it **after** the response is sent. Errors in deferred work are logged, never lost, and never change the response:

```ts title="app/http/controllers/signup.controller.ts"
import { Controller, defer, type HttpContext } from '@strutvane/framework'

export class SignupController extends Controller {
  store(ctx: HttpContext): Response {
    defer(async () => {
      // runs after the response has left
    })
    return ctx.noContent()
  }
}
```

Middleware can do the same with an optional `terminate(ctx, response)` method. See [Middleware](../middleware/).

When you stop the server with `Ctrl+C` (or your host sends `SIGTERM`), it stops accepting connections, waits for the open ones, then closes the database connection (`app.shutdown()`), so nothing is cut off halfway.

## Calling the app directly (tests)

An app is a function from a `Request` to a `Response`. Tests don't need a port or a server. This is the feature test every new app starts with, shortened:

```ts title="tests/feature/health.test.ts"
import { randomBytes } from 'node:crypto'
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

it('GET /up answers ok', async () => {
  const response = await app.handle(new Request('http://localhost/up'))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: 'ok' })
})
```

**What you'll see** with `npm test`: the test passes, and it went through every step on this page: boot, global checks, routing, middleware, your action, and the headers. See [Testing](../testing/).

## Console commands follow the same path

`node strut route:list` boots the app exactly like a request does (steps 1–4), then runs the command instead of a controller. That's why `route:list` is a quick way to check that your whole app starts.

```bash
node strut route:list
```

Commands that only write files (`make:*`) skip booting, so they work even before `.env` exists. See [Strut Console](../strut-console/).

## With Docker, in production, and on Windows

- **With Docker**, the same steps run inside the `app` container; nothing changes in your code.
- **In production**, boot happens once when the process starts, and the debug page is never shown. With `APP_DEBUG=true` and `APP_ENV=production` the app refuses to boot unless you pass `--force-debug`, and even then the debug page stays off.
- **On every operating system**, the order is the same; only file paths in error messages look different (`C:\…` on Windows).

## Common mistakes

### "config() was called outside a request"

```text
config() was called outside a request or console command, so there is no current app.
Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

**Why:** helpers find "the current app" from the request or command that is running. Code at the top level of a file runs when the file is imported, before any request exists.

**Fix:** call the helper inside a function that runs during a request, or wrap it:

```ts
const name = await app.run(() => config('app.name'))
```

### "Routes were added after the app compiled its routes"

```text
Routes were added after the app compiled its routes, so they would never be matched.
Call app.addRoutes() in a provider's register() method.
```

**Why:** routes are compiled once, during boot (step 4).

**Fix:** move the `app.addRoutes(...)` call from `boot()` to `register()`:

```ts title="app/providers/billing.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import billingRoutes from '../../routes/billing.ts'

export class BillingServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.addRoutes(billingRoutes, { prefix: '/api/billing', group: 'api' })
  }
}
```

### Every request answers 400 "Untrusted host"

```text
{"type":"https://strutvane.dev/errors/untrusted-host","title":"Untrusted host","status":400,"code":"untrusted_host","detail":"This server does not answer for the requested host name."}
```

**Why:** the request's host name isn't `APP_URL`'s host (or a loopback name). It happens when you open the app under a new domain, or behind a proxy that changes the host.
**Fix:** set `APP_URL` to the address people use, or allow more names in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
.withMiddleware((middleware) => {
  middleware.trustHosts({ at: ['blog.example.com'], subdomains: true })
})
```

Behind a load balancer, also tell Strutvane how many proxies to believe with `TRUST_PROXY` in `.env` (see [Configuration](../configuration/)).

### "… was used before the app booted"

```text
app.routes was used before the app booted.
Call `await app.boot()` first (requests and commands do it for you).
```

**Why:** a script or test read `app.routes`, `app.config` or `app.url` on an app that hasn't booted yet.
**Fix:** boot it first. Requests (`app.handle()`) and `node strut` commands boot for you:

```ts
await app.boot()
```

## Next steps

- [Service Providers](../providers/): what goes in `register()` and `boot()`.
- [Routing](../routing/): define the routes from step 4.
- [Middleware](../middleware/): write your own step 7.
