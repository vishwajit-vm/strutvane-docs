---
title: Service Container
description: How Strutvane creates and shares services (the database, the logger, your own classes), how constructor injection works without decorators, and how to swap a service in tests.
---

The **service container** is the place where your app keeps its shared services, like the database connection, the logger or the clock, and builds the objects that need them. You ask for something by its key; the container builds it (once, or every time) and hands it over.

You'll rarely call the container yourself. You *will* use it when a controller needs a service in its constructor, when you register your own services in a provider, and when a test replaces a real service with a fake.

:::tip[In short]
Make a typed key with `token<Mailer>('app.mailer')`, bind it in a provider's `register()` with `app.container.singleton(…)`, and get it back with `app.make(…)`.
Classes list what they need in `static inject`, in constructor order, and the compiler checks the list.
Tests swap a service by binding a fake before the app boots.
:::

## The smallest example

Make a key (a **token**), bind something to it, and get it back:

```ts title="scripts/container-demo.ts"
import { createContainer, token } from '@strutvane/framework/core'

const Greeting = token<string>('app.greeting')

const container = createContainer()
container.singleton(Greeting, () => 'Hello from the container')

process.stdout.write(`${container.make(Greeting)}\n`)
```

**What you'll see:**

```text
Hello from the container
```

`container.make(Greeting)` is typed as `string`, because the token says so. In an app you don't create a container yourself: every app has its own, at `app.container`.

## Tokens: typed keys

A **token** is a key that also carries the type of the value it stands for. You create one with `token<Type>('readable.name')`:

```ts title="app/services/tokens.ts"
import { token } from '@strutvane/framework/core'

export interface Mailer {
  send(to: string, subject: string): Promise<void>
}

/** The app's mailer. The name shows up in error messages. */
export const MailerToken = token<Mailer>('app.mailer')
```

**Why tokens and not strings like `'mailer'`?** A string can't tell TypeScript what comes back. With a token, `app.make(MailerToken)` is a `Mailer`, and a typo is a compile error. Two tokens with the same name are still different keys, so a package can never take over yours by accident.

Strutvane binds many tokens for you during boot. These are the ones you'll meet first:

| Token | Import from | What you get |
|---|---|---|
| `LoggerToken` | `@strutvane/framework/core` | The logger (`info`, `warn`, `error`) |
| `ClockToken` | `@strutvane/framework/core` | The clock: `now()` returns the current time in milliseconds |
| `ConfigRepositoryToken` | `@strutvane/framework` | The loaded config (what `config()` reads) |
| `DatabaseConnectionToken` | `@strutvane/framework` | The default database connection |
| `RateLimitStoreToken` | `@strutvane/framework` | Where the `throttle` middleware counts hits |
| `KeyringToken` | `@strutvane/framework` | Your `APP_KEY` and retired keys (`APP_PREVIOUS_KEYS`) |
| `EncrypterToken` | `@strutvane/framework` | What `encrypt()` and `decrypt()` use |
| `SecurityToken` | `@strutvane/framework` | The resolved security settings (hosts, proxies, CORS, headers) |

Some of these, like the clock and the logger, are **defaults that only fill gaps**: if you bind your own before the app boots (in a test), yours wins.

## Ways to bind

| Method | Runs the factory… | Use it for |
|---|---|---|
| `bind(key, factory)` | on **every** `make()` | Something fresh each time, like a request id |
| `singleton(key, factory)` | **once**, then reuses the value | Shared services: a mailer, a client |
| `scoped(key, factory)` | once per scope (for example one request) | Something one request shares, but the next one mustn't |
| `value(key, value)` | never (you pass the value) | Something you already built |

```ts title="app/providers/app.provider.ts"
import { randomUUID } from 'node:crypto'
import { type Application, ServiceProvider } from '@strutvane/framework'
import { token } from '@strutvane/framework/core'
import { LogMailer } from '../services/log-mailer.ts'
import { MailerToken } from '../services/tokens.ts'

export const RequestIdToken = token<string>('app.request-id')

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.bind(RequestIdToken, () => randomUUID())          // new every time
    app.container.singleton(MailerToken, () => new LogMailer())     // one for the whole app
  }
}
```

The factory receives a resolver, so one service can be built from another:

```ts
app.container.singleton(ReportServiceToken, (container) => new ReportService(container.make(MailerToken)))
```

Check whether something is bound with `app.container.has(MailerToken)` (it returns `true` or `false`).

## Constructor injection with `static inject`

A class that needs services lists their keys in `static inject`, **in the same order** as its constructor parameters. Strutvane reads the list, builds each dependency, and passes them in. It does this for **controllers, middleware, policies and console commands**.

```ts title="app/http/controllers/report.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { type Clock, ClockToken } from '@strutvane/framework/core'

export class ReportController extends Controller {
  static readonly inject = [ClockToken] as const
  readonly #clock: Clock

  constructor(clock: Clock) {
    super()
    this.#clock = clock
  }

  show(ctx: HttpContext): Response {
    return ctx.json({ data: { generated_at: new Date(this.#clock.now()).toISOString() } })
  }
}
```

Route it as usual. Strutvane builds the controller for each request:

```bash
curl http://localhost:3000/api/report
```

**What you'll see** (something like this):

```json
{ "data": { "generated_at": "2026-12-07T10:00:00.000Z" } }
```

**Why `as const`?** It keeps the list's exact order and types, which is what lets the compiler compare it with the constructor. If the list and the constructor don't match (wrong order, wrong type, a missing entry), the route that uses the class doesn't compile.

An entry in `inject` can also be a **class** with its own `static inject` (or no constructor parameters). Strutvane builds it the same way, fresh each time. Only **tokens** must be bound, because a token has nothing to build from. A class with no constructor parameters needs no `inject` at all.

## Interfaces and implementations

The most useful pattern: code depends on an **interface** (what a service can do), and a provider decides which **implementation** (how it does it) the app gets. Then you can switch the implementation per environment, or in tests, without touching the code that uses it.

```ts title="app/services/tokens.ts"
import { token } from '@strutvane/framework/core'

export interface Notifier {
  notify(message: string): Promise<void>
}

export const NotifierToken = token<Notifier>('app.notifier')
```

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { ConsoleNotifier } from '../services/console-notifier.ts'
import { SlackNotifier } from '../services/slack-notifier.ts'
import { NotifierToken } from '../services/tokens.ts'

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.singleton(NotifierToken, () =>
      app.environment === 'production' ? new SlackNotifier() : new ConsoleNotifier(),
    )
  }
}
```

Classes that need it ask for the token: `static inject = [NotifierToken] as const`, constructor `(notifier: Notifier)`.

**Binding twice:** a later binding for the same key replaces the earlier one, as long as nobody has used it yet. That's how your app's provider can override a package's default, and a test can override both. Once a service has been handed out, rebinding it throws, because the code that already holds the old one would quietly keep using it.

## How long things live

| What | Lifetime | Why |
|---|---|---|
| A `singleton()` or `value()` | The whole app (one per process) | Shared, expensive things: connections, clients |
| A `scoped()` binding | One scope, such as one request | Shared within a request, never across requests |
| A `bind()` | Built on every `make()` | Cheap things that must not be shared |
| Controllers and middleware | Built for **every request** | Nothing stored on `this` can leak from one user's request into another's |

Anything about the current request (the user, the bound models, the body) also lives on `ctx`, the HTTP context, which every action and middleware receives.

## Contracts: the interfaces the framework uses

The interfaces behind the framework's services live in `@strutvane/framework/contracts`: the `Logger` and others. A package or your app can provide another implementation and bind it to the framework's token. See [Contracts](../contracts/).

## Facades and the container

A **facade** is a static-looking shortcut to a service in the current app's container, such as `Log.info(…)`. It's resolved when you call it, so a test can swap the service behind it by binding a fake. See [Facades](../facades/).

## Getting a service

| Where you are | How to get it |
|---|---|
| In a provider | `app.make(MailerToken)` (or `app.container.make(MailerToken)`) |
| In a controller, middleware, policy or command | Ask for it in `static inject` (preferred) |
| Anywhere during a request or command | `app().container.make(MailerToken)` (see [Helpers](../helpers/)) |

Prefer `static inject`: the class says up front what it depends on, and tests can see it.

## Swapping a service in tests

Because each app has its **own** container (nothing is global), a test can replace any service before the app boots. Strutvane only fills in its defaults (such as the clock) when you haven't bound them yourself:

```ts title="tests/feature/clock.test.ts"
import { randomBytes } from 'node:crypto'
import { ClockToken, createTestClock } from '@strutvane/framework/core'
import { expect, it } from 'vitest'
import app from '../../bootstrap/app.ts'

it('uses a frozen clock', async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  app.container.value(ClockToken, createTestClock(Date.UTC(2026, 10, 14, 10)))
  await app.boot()

  expect(app.make(ClockToken).now()).toBe(Date.UTC(2026, 10, 14, 10))
  await app.shutdown()
})
```

**What you'll see:** the test passes. Everything that asks the clock for the time in that app sees exactly 2026-11-14 10:00 UTC, and the test clock can `advance(ms)` when you need time to pass.

## Common mistakes

### "No binding for … Register it in a service provider."

```text
No binding for "app.mailer". Register it in a service provider.
```

**Why:** you asked for a token nobody bound. (Classes are built automatically; tokens never are.) When another service needed it, the message says which one: `(needed by "…")`.

**Fix:** bind it in a provider's `register()`:

```ts
app.container.singleton(MailerToken, () => new LogMailer())
```

### "Circular dependency"

```text
Circular dependency: app.reports -> app.mailer -> app.reports
```

**Why:** A needs B and B needs A, so neither can be built first. (For classes in `static inject`, the message reads "These classes depend on each other in a loop", with the same chain.)

**Fix:** inject a function that builds the other service later:

```ts
app.container.singleton(MailerToken, (container) => new LogMailer(() => container.make(ReportServiceToken)))
```

### "Cannot rebind … it was already resolved"

```text
Cannot rebind "app.mailer": it was already resolved, so existing users hold the old instance.
```

**Why:** something already used the service, and then your code tried to bind it again.
**Fix:** bind in `register()`, which runs before anything is used. In tests, bind your fake before `await app.boot()`.

### My route doesn't compile after adding `static inject`

**Why:** the `static inject` list doesn't match the constructor (different order, a missing entry, or a wrong type), or you forgot `as const`.

**Fix:** write the list in the same order as the constructor parameters, and end it with `as const`:

```ts
static readonly inject = [ClockToken, MailerToken] as const
constructor(clock: Clock, mailer: Mailer) { … }
```

### "TypeScript parameter property is not supported in strip-only mode"

```text
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript parameter property is not supported in strip-only mode
```

**Why:** Node runs your `.ts` files by **stripping** the types, and a constructor shorthand like `constructor(readonly db: Connection) {}` is real code, not only a type, so it can't be stripped.
**Fix:** declare the field and assign it in the constructor, as every example on this page does:

```ts
readonly #clock: Clock
constructor(clock: Clock) {
  this.#clock = clock
}
```

### My controller's `this.something` is empty on the second request

**Why:** a new controller is built for every request, so values you stored on `this` in an earlier request are gone (on purpose: one user's data must never reach another's request).
**Fix:** keep shared state in a `singleton()` service and inject it; keep per-request data on `ctx`.

## Next steps

- [Service Providers](../providers/): where your bindings live.
- [Controllers](../controllers/): constructor injection in practice.
- [Helpers](../helpers/) and [Facades](../facades/): reaching the container from anywhere.
