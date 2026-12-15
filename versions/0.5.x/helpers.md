---
title: Helpers
description: The plain, fully typed helper functions you can import anywhere (config, route, now, app, redirect, signed URLs, encrypt and decrypt), how they find the current app, what to do outside a request, and how to stop a request with an error.
---

**Helpers** are small functions you import and call from anywhere in your app's code: `config('app.name')`, `route('posts.show', { post })`, `now()`. They save you from passing the application object around, and they find the right app by themselves.

:::tip[In short]
Import `config`, `route`, `now`, `app`, `redirect` and `url` from `@strutvane/framework` and call them during a request or command.
They read "the current app", so two apps in one process (two tests) never see each other.
Outside a request, wrap the code in `app.run(() => …)`.
:::

## The smallest example

```ts title="app/http/controllers/home.controller.ts"
import { Controller, config, type HttpContext, now, route } from '@strutvane/framework'

export class HomeController extends Controller {
  index(ctx: HttpContext): Response {
    return ctx.json({
      app: config('app.name'),
      time: now().toISOString(),
      health: route('api.health'),
    })
  }
}
```

**What you'll see** at `GET /api/home` (something like this):

```json
{
  "app": "my-app",
  "time": "2026-11-14T10:00:00.000Z",
  "health": "/api/health"
}
```

## Every helper at a glance

| Helper | Returns | Import from |
|---|---|---|
| `config(key)` | A config value by dot path | `@strutvane/framework` |
| `route(name, params?, options?)` | The URL of a named route | `@strutvane/framework` |
| `now()` | The current `Date`, from the app's clock | `@strutvane/framework` |
| `app()` | The current application: its `container` and `basePath` | `@strutvane/framework` |
| `redirect()` | A redirector: `.to()`, `.intended()`, `.away()` | `@strutvane/framework` |
| `url.signedRoute(…)`, `url.temporarySignedRoute(…)` | A tamper-proof URL of a named route | `@strutvane/framework` |
| `encrypt(value, options?)` / `decrypt(payload, options?)` | An encrypted string / the original value | `@strutvane/framework` |
| `defer(task)` | Runs `task` after the response is sent | `@strutvane/framework` |

## `config()`: settings by name

```ts
config('app.name')   // 'my-app'
config('app.debug')  // false
config('app.env')    // 'local'
config('app.nmae')   // throws: there is no config value at "app.nmae"
```

The key is a **dot path**: the first part is the file name in `config/`, the rest is the path inside it. Config is **frozen** after boot: you read it, you don't change it.

To make TypeScript check every key and know each value's type (so `config('app.nmae')` is a compile error instead of a runtime one), describe your config once in `bootstrap/app.ts`. See [Configuration: typed keys](../configuration/#typed-keys-catch-typos-before-the-code-runs).

## `route()`: URLs from names

```ts
route('posts.index')                                   // '/api/posts'
route('posts.show', { post })                          // '/api/posts/hello-world' (the post's slug)
route('posts.show', { post: 'hello-world' })           // a plain string or number works too
route('posts.index', {}, { query: { page: 2 } })       // '/api/posts?page=2'
route('posts.show', { post }, { absolute: true })      // 'http://localhost:3000/api/posts/hello-world'
```

Pass a model and Strutvane uses the field the route binds by (`{post:slug}` uses the slug). `absolute: true` puts `APP_URL` in front. An unknown name throws, and suggests the closest one. Full details in [Routing](../routing/).

## `now()`: a clock you can freeze

```ts
import { now } from '@strutvane/framework'

const publishedAt = now() // a Date from the app's clock
```

`now()` reads the clock bound to `ClockToken` in the container. In tests, bind a test clock and every timestamp is predictable:

```ts
import { ClockToken, createTestClock } from '@strutvane/framework/core'

app.container.value(ClockToken, createTestClock(Date.UTC(2026, 10, 14, 10)))
```

Use `now()` instead of `new Date()` in app code, so tests can control time. The rate limiter and signed URLs read the same clock.

## `app()`: the current application

```ts
import { app, DatabaseConnectionToken } from '@strutvane/framework'

const db = app().container.make(DatabaseConnectionToken)
```

Prefer constructor injection (`static inject`) in your own classes; `app()` is the way out for places where injection isn't available. See [Service Container](../container/).

## `redirect()`: send the browser elsewhere, safely

```ts title="app/http/controllers/session.controller.ts"
import { Controller, type HttpContext, redirect } from '@strutvane/framework'

export class SessionController extends Controller {
  afterLogin(ctx: HttpContext): Response {
    // Back to where the user was going (?intended=/posts/42), or /dashboard.
    return redirect().intended(ctx, '/dashboard')
  }
}
```

| Call | Goes to | When the target is unsafe |
|---|---|---|
| `redirect().to('/posts', 303)` | One of **your own** paths (status 302 by default) | Throws: a bug in your code |
| `redirect().intended(ctx, '/dashboard')` | The `intended` query value, if it's a same-site path | Falls back to `/dashboard` quietly |
| `redirect().away('https://billing.example.com')` | Another site, on purpose (http or https only) | Throws for anything that isn't a full http(s) URL |

**What you'll see:** status `302` (or the one you passed) with a `Location` header.

**Why so strict?** An **open redirect** (your site sending people anywhere a link says) is a classic phishing tool. `to()` and `intended()` accept only same-site paths, and catch tricks like `//evil.com` and `/\evil.com`. Leaving your site is always the explicit `away()`.

## Stopping a request with an error

There's no special helper for this: throw one of the framework's error classes, and the exception handler turns it into a `problem+json` response with a stable `code`:

```ts title="app/http/controllers/post.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { ForbiddenError, NotFoundError } from '@strutvane/framework/core'

export class PostController extends Controller {
  publish(ctx: HttpContext): Response {
    const user = ctx.user
    if (user === null) throw new ForbiddenError()
    if (ctx.param('post') === 'missing') throw new NotFoundError()
    return ctx.noContent()
  }
}
```

| Throw | Status |
|---|---|
| `new UnauthenticatedError()` | 401 |
| `new ForbiddenError()` | 403 |
| `new NotFoundError()` | 404 |
| `new ConflictError()` | 409 |

Code after a `throw` never runs. See [Error Handling](../errors/).

## `url.signedRoute()` and `url.temporarySignedRoute()`: links nobody can change

A **signed URL** carries a signature made with your `APP_KEY`. Change any part of it (the id, the expiry) and the signature no longer matches. Use them for "unsubscribe" links, downloads, or anything you email.

```ts title="app/http/controllers/newsletter.controller.ts"
import { Controller, type HttpContext, url } from '@strutvane/framework'

export class NewsletterController extends Controller {
  unsubscribeLink(ctx: HttpContext): Response {
    const user = ctx.requireUser()
    const in24Hours = new Date(Date.now() + 24 * 60 * 60 * 1000)
    return ctx.json({ link: url.temporarySignedRoute('newsletter.unsubscribe', in24Hours, { user: user.id }) })
  }
}
```

Protect the target route with the `signed` middleware:

```ts title="routes/api.ts"
Route.get('/newsletter/unsubscribe/{user}', [NewsletterController, 'unsubscribe']).name('newsletter.unsubscribe').middleware('signed'),
```

**What you'll see:** the link works until it expires. A changed link answers `403 invalid_signature`, an expired one `403 signature_expired`. See [Routing](../routing/).

**One keyring for every key.** Nothing uses `APP_KEY` directly. Each feature gets its own key, derived from `APP_KEY` and the feature's purpose, and old keys in `APP_PREVIOUS_KEYS` are still accepted after `node strut key:rotate`, so rotating the key doesn't break links already sent.

## `encrypt()` and `decrypt()`

```ts
import { decrypt, encrypt } from '@strutvane/framework'

const sealed = encrypt({ iban: 'DE89 3704 0044 0532 0130 00' }, { purpose: 'billing' })
const original = decrypt(sealed, { purpose: 'billing' }) // unknown: check its shape before use
```

- Values are encrypted with a key derived from your `APP_KEY`; tampering is detected.
- `purpose` must match when decrypting, so a value encrypted for one job can't be replayed in another.
- After `node strut key:rotate`, the old key moves to `APP_PREVIOUS_KEYS`, so values encrypted earlier still decrypt.
- A tampered or foreign value throws a `DecryptError`.

See [Encryption](../encryption/).

## How they know which app you mean

There is no global app object. Instead, Strutvane remembers "the current app" for the duration of each request and each `node strut` command, using Node's `AsyncLocalStorage` (a built-in feature that follows your code across every `await`).

```mermaid
flowchart TD
  accTitle: How helpers know which app you mean
  accDescr: A request arrives, app.handle(request) marks this app as the current app, then middleware and the controller run, and config() reads that same app.

  r(["`📨 **request arrives**`"]):::cmd --> h("`⚙️ **app.handle(request)**`"):::req --> c("`🏠 **current app = this app**`"):::you --> m("`🛡️ **middleware**`"):::req --> ctl("`🎯 **controller**`"):::boot --> cfg("`✅ **config()** reads this app`"):::out

  classDef cmd fill:#ffe07a,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef boot fill:#9fe8c8,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef req fill:#9fd0ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef you fill:#ff5b1f,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef out fill:#b9a6ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
```

**Why go to this trouble?** Because one Node process can hold several apps: a test run may create more than one. With a global, test A could read test B's config. With `AsyncLocalStorage`, each request only ever sees its own app.

## Outside a request: `app.run()`

Code that runs at the top level of a file (when it's imported), in a standalone script, or in a test runs **outside** any request. There's no current app there, so the helpers stop with a clear message. Wrap the code in `app.run()`:

```ts title="scripts/print-routes.ts"
import { route } from '@strutvane/framework'
import app from '../bootstrap/app.ts'

await app.boot()
const url = app.run(() => route('api.health'))
process.stdout.write(`${url}\n`)
await app.shutdown()
```

```bash
node scripts/print-routes.ts
```

**What you'll see:**

```text
/api/health
```

In a test, `await app.run(async () => …)` works the same way and supports `await` inside. With Docker, run scripts inside the container: `node strut node scripts/print-routes.ts`.

## Everyday utilities

Strutvane doesn't ship a separate toolbox of string, number or retry helpers. The platform covers most of it: `Intl.NumberFormat` for money and numbers, `Promise.all()` for several calls at once, and plain arrays (`map`, `filter`, `Object.groupBy`) for lists. Query results are ordinary arrays too; see [ORM: Collections](../orm-collections/). Running work in parallel and running other programs have their own pages: [Concurrency](../concurrency/) and [Processes](../processes/).

## Common mistakes

### "… was called outside a request or console command"

```text
route() was called outside a request or console command, so there is no current app.
Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

**Why:** the helper ran when no request or command was active, for example in a constant at the top of a file:

```ts
const HEALTH_URL = route('api.health') // runs on import: too early
```

**Fix:** compute it inside a function that runs during a request, or use `app.run()`:

```ts
function healthUrl(): string {
  return route('api.health')
}
```

### "There is no config value at …"

```text
There is no config value at "app.nmae".
Check the key against the files in config/; the first segment is the file name (for example "app.name" reads config/app.ts).
```

**Why:** the key doesn't exist, often a typo.
**Fix:** fix the spelling. To catch this before the code runs, turn on [typed config keys](../configuration/#typed-keys-catch-typos-before-the-code-runs):

```ts
config('app.name')
```

### "No route is named …"

```text
No route is named "post.show".
Did you mean "posts.show"?
```

**Fix:** use the suggested name, or list every name:

```bash
node strut route:list
```

### "redirect().to() was given …, which is not a same-origin path"

```text
redirect().to() was given "https://partner.example/page", which is not a same-origin path.
```

**Why:** `to()` only goes to your own paths.
**Fix:** use `away()` when leaving your site is intended:

```ts
return redirect().away('https://partner.example/page')
```

### My test's timestamps are different every run

**Why:** the code uses `new Date()` instead of `now()`, so it ignores the test's frozen clock.
**Fix:** use `now()` in app code, and bind a test clock in the test:

```ts
app.container.value(ClockToken, createTestClock(Date.UTC(2026, 10, 14, 10)))
```

## Next steps

- [Facades](../facades/): typed static accessors like `Log` and `Cache`.
- [Configuration](../configuration/): the files `config()` reads.
- [Routing](../routing/): naming routes for `route()`, and signed routes.
- [Service Container](../container/): what `app().container` holds.
