---
title: Facades
description: Strutvane's facades are typed static accessors (Log, Cache, DB, Route, Mail, Storage, Http, Queue, Bus, Event, Notification, Crypt, Url) that resolve from the current app's container, so tests can swap them. How they work, how to fake them, and when to inject instead.
---

A **facade** is a short, static-looking way to reach a service, like `Cache.get('key')` or `Log.info('hi')`. It reads like a global, but each call is forwarded to a real service inside the **current app's** [container](../container/), so a test can swap that service for a fake.

Strutvane's facades are plain, typed objects: every method is a real method, so autocomplete and the compiler know exactly what exists and what it returns. You import them from `@strutvane/framework/facades`.

:::tip[In short]
`import { Log, Cache } from '@strutvane/framework/facades'`, then call `Log.info('…')` or `await Cache.get('key')` anywhere a request or command is running.
Each call asks the current app's container, so tests never share a fake.
In your own classes, prefer asking for the service in `static inject`.
:::

## The smallest example

```ts title="app/http/controllers/report.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { Log } from '@strutvane/framework/facades'

export class ReportController extends Controller {
  show(ctx: HttpContext): Response {
    Log.info('Report opened', { report: 'monthly' })
    return ctx.json({ data: { opened: true } })
  }
}
```

**What you'll see** in your log file under `storage/logs/` (something like this; the request id is added for you):

```text
[2026-11-15 10:00:00] local.INFO: Report opened {"report":"monthly","requestId":"01J…"}
```

## Why "static" doesn't mean "global" here

A facade asks the **current app**, the same way `config()` and `route()` do: Strutvane remembers which app is handling the request (with Node's `AsyncLocalStorage`), and the facade looks up its service in **that** app's container, on every call.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TD
  accTitle: How a static-looking accessor finds its service
  accDescr: Log.info('hi') asks the current app, the app handling this request. That app's container makes the LoggerToken service, which is the logger you, or a test, bound.

  a("`📝 **Log.info('hi')**`"):::cmd --> b("`🏠 **current app**
this request's app`"):::req --> c("`📦 **container.make(LoggerToken)**`"):::boot --> d("`🪵 **the logger you (or a test) bound**`"):::out

  classDef cmd fill:#ffe07a,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef boot fill:#9fe8c8,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef req fill:#9fd0ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef out fill:#b9a6ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
```

So:

- **swapping works per app:** bind a different service in one test's app and only that test sees it;
- **outside a request**, a facade fails with the same friendly "called outside a request or console command" error as the helpers, telling you to use `app.run()`;
- **when nothing is bound** (for example a feature whose package isn't installed), the error says what the facade needs and what to install;
- **nothing is hidden:** each facade is a thin, typed shortcut to one container token, listed below.

## Every facade

| Facade | Shortcut to | Fake for tests | Learn more |
|---|---|---|---|
| `Log` | the logger and its channels | bind a logger that keeps lines in memory | [Logging](../logging/) |
| `Cache` | the cache | use the `memory` store in tests | [Cache](../cache/) |
| `DB` | a database connection (`query`, `execute`, `transaction`) | none: tests use a real test database | [Database](../database/) |
| `Route` | the route builder | none | [Routing](../routing/) |
| `Mail` | the mailer | `Mail.fake()`, then assert what was sent | [Mail](../mail/) |
| `Storage` | file disks | bind a temporary disk | [File Storage](../storage/) |
| `Http` | the outgoing HTTP client | `Http.fake()`, `Http.preventStrayRequests()` | [HTTP Client](../http-client/) |
| `Queue`, `Bus` | the queue, and dispatching jobs | use the `sync` connection in tests | [Queues](../queues/) |
| `Event` | the event bus | listen with `Event.on()` and check what arrived | [Events](../events/) |
| `Notification` | notifications | `Notification.fake()` | [Notifications](../notifications/) |
| `Crypt` | encryption | none | [Encryption](../encryption/) |
| `Url` | URL generation and signed links | none | [URL Generation](../urls/) |

:::caution[Not yet available]
`Hash` is reserved and typed, but every method throws `facade_not_available` for now. Hash passwords through `@strutvane/auth` instead. See [Hashing](../hashing/).
:::

## Every way to reach a service

Facades are one of three ways to get a service. All three end at the same container binding, so they always agree.

### 1. Constructor injection (recommended for your classes)

The class says what it needs; the container passes it in. It's the best choice for testing and for reading code, because dependencies are visible at the top of the class:

```ts title="app/http/controllers/stats.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import type { Logger } from '@strutvane/framework/contracts'
import { LoggerToken } from '@strutvane/framework/core'

export class StatsController extends Controller {
  static readonly inject = [LoggerToken] as const
  readonly #log: Logger

  constructor(log: Logger) {
    super()
    this.#log = log
  }

  show(ctx: HttpContext): Response {
    this.#log.info('Stats viewed')
    return ctx.json({ data: {} })
  }
}
```

See [Service Container](../container/).

### 2. `app()` (anywhere a request or command runs)

```ts
import { app } from '@strutvane/framework'
import { LoggerToken } from '@strutvane/framework/core'

app().container.make(LoggerToken).info('Hello')
```

See [Helpers](../helpers/).

### 3. Facades (anywhere a request or command runs)

```ts
import { Log } from '@strutvane/framework/facades'

Log.info('Hello')
```

The shortest, for code that isn't a class you control: a route closure, a small function, a seeder.

| | Injection | `app()` | Facade |
|---|---|---|---|
| Typed | yes | yes | yes |
| Dependencies visible | yes, in `static inject` | no | no |
| Needs a class | yes | no | no |

## Faking in tests

Some facades come with a fake that replaces the real service **in that test's app only**. Run the code inside the app with `app.run()`, so the facade knows which app you mean:

```ts title="tests/feature/rates.test.ts"
import { randomBytes } from 'node:crypto'
import { Http } from '@strutvane/framework/facades'
import { afterAll, beforeAll, expect, test } from 'vitest'
import app from '../../bootstrap/app.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

test('rates are read from the partner', async () => {
  await app.run(async () => {
    // answer from the fake, and fail any request that no fake answers
    Http.fake({ 'rates.example.com/*': { status: 200, body: { rate: 1.08 } } }).preventStrayRequests()
    // … call your code that fetches the rate here, then check what it sent:
    expect(Http.recorded()).toHaveLength(1)
  })
})
```

**What you'll see:** the test passes without calling the internet. With `preventStrayRequests()`, a request without a fake fails loudly instead of reaching a real server. See [Mocking](../mocking/) and [HTTP Client](../http-client/) for the exact shape of each fake.

## When to use which

- **Your own classes** (controllers, services, middleware): inject. It's explicit and needs no current app.
- **Route closures, seeders, small functions**: facades.
- **Library code you publish as a package**: inject, and bind your defaults in your provider.

## Common mistakes

### "… was called outside a request or console command"

```text
Log.info() was called outside a request or console command, so there is no current app.
Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

**Why:** facades read the current app, which exists only while a request or command runs. Code at the top level of a file runs when it's imported, before that.
**Fix:** call it inside a function that runs during a request, or wrap it:

```ts
await app.run(async () => Log.info('hi'))
```

### "… needs …, but nothing is bound"

**Why:** the facade's service isn't in this app's container, usually because the package that provides it isn't installed or its provider isn't listed in `bootstrap/providers.ts`. The message names the facade, what it needs, and what to install.
**Fix:** add the package it names, for example:

```bash
node strut add redis
```

### `Route.get()` alone does nothing

**Why:** `Route.get()` returns a route **value** that you put in `defineRoutes([...])`. Calling it on its own registers nothing.
**Fix:**

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'

export default defineRoutes([
  Route.get('/hello', (ctx) => ctx.json({ message: 'Hello!' })),
])
```

### `Hash.make()` throws `facade_not_available`

**Why:** the `Hash` facade is reserved for later; its methods throw on purpose instead of failing with `undefined is not a function`.
**Fix:** let `@strutvane/auth` hash passwords for you. See [Hashing](../hashing/).

## Next steps

- [Helpers](../helpers/): `config()`, `route()`, `app()` and friends.
- [Service Container](../container/): tokens, bindings and injection.
- [Mocking](../mocking/): fakes in tests.
- [Logging](../logging/): `Log` channels and context.
