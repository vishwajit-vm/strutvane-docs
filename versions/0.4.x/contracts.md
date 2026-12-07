---
title: Contracts
description: The interfaces behind the framework's services (`@strutvane/framework/contracts`), how each is bound to a container token, how to provide your own implementation, and when your code should depend on a contract instead of a concrete class.
---

A **contract** is an interface: a list of what a service can do, without saying how. The framework's logger, its permission checks and the shapes it shares with packages (problems, list queries, the resource manifest) are each described by a contract. The app gets a concrete implementation through the [service container](../container/), so your code can depend on the contract and you can switch the implementation (a different logger, a fake in tests) without touching the code that uses it.

:::tip[In short]
Contracts are TypeScript types in `@strutvane/framework/contracts`, such as `Logger`.
Types vanish when the code runs, so each service contract is paired with a **token** (`LoggerToken`), and the token is what you bind and inject.
Start with concrete classes; reach for a contract when a second implementation shows up.
:::

## The smallest example

Depend on the `Logger` contract, not on a particular logger:

```ts title="app/services/report.service.ts"
import type { Logger } from '@strutvane/framework/contracts'
import { LoggerToken } from '@strutvane/framework/core'

export class ReportService {
  static readonly inject = [LoggerToken] as const
  readonly #log: Logger

  constructor(log: Logger) {
    this.#log = log
  }

  build(): void {
    this.#log.info('Report built')
  }
}
```

**What you'll see:** in the app, the line goes to your log files; in a test that passes a logger writing to an array, it lands there instead. `ReportService` didn't change.

## The contracts

The ones you're most likely to use:

| Contract (from `@strutvane/framework/contracts`) | Token (from `@strutvane/framework/core`) | What it promises |
|---|---|---|
| `Logger` | `LoggerToken` | `trace`, `debug`, `info`, `warn`, `error`, `fatal` with a fields object, plus `child()`, `isLevelEnabled()` and `flush()` |
| `Clock` (from `@strutvane/framework/core`) | `ClockToken` | `now()`: the current time in milliseconds |
| `PermissionProvider` | `PermissionProviderToken` | `can(actor, action, resource?)`: may this actor do this? |
| `Problem`, `ValidationIssue` | none (data shapes) | the one error shape every API answer uses |
| `ListQuery`, `ListResult` | none (data shapes) | a parsed list request (filters, sort, page) and its answer |
| `ResourceManifest` | none (data shapes) | what the API publishes at `/.well-known/strutvane.json` for the admin UI |

Data shapes have no token: they describe what packages send each other, not a service to swap. The cache, mail, queue, storage and HTTP client services are reached through their own tokens and [facades](../facades/).

## Providing your own implementation

1. Write a class that implements the contract. `implements Logger` makes the compiler check every method:

   ```ts title="app/services/prefix-logger.ts"
   import type { LogFields, Logger, LogLevel } from '@strutvane/framework/contracts'

   /** Adds "[reports]" in front of every message, then hands it to the real logger. */
   export class PrefixLogger implements Logger {
     readonly #inner: Logger

     constructor(inner: Logger) {
       this.#inner = inner
     }

     trace(msg: string, fields?: LogFields): void { this.#inner.trace(`[reports] ${msg}`, fields) }
     debug(msg: string, fields?: LogFields): void { this.#inner.debug(`[reports] ${msg}`, fields) }
     info(msg: string, fields?: LogFields): void { this.#inner.info(`[reports] ${msg}`, fields) }
     warn(msg: string, fields?: LogFields): void { this.#inner.warn(`[reports] ${msg}`, fields) }
     error(msg: string, fields?: LogFields): void { this.#inner.error(`[reports] ${msg}`, fields) }
     fatal(msg: string, fields?: LogFields): void { this.#inner.fatal(`[reports] ${msg}`, fields) }
     child(bindings: LogFields): Logger { return new PrefixLogger(this.#inner.child(bindings)) }
     isLevelEnabled(level: LogLevel): boolean { return this.#inner.isLevelEnabled(level) }
     flush(): Promise<void> { return this.#inner.flush() }
   }
   ```

2. Bind it to your own token in a provider's `register()`, built on top of the framework's logger:

   ```ts title="app/providers/app.provider.ts"
   import { type Application, ServiceProvider } from '@strutvane/framework'
   import type { Logger } from '@strutvane/framework/contracts'
   import { LoggerToken, token } from '@strutvane/framework/core'
   import { PrefixLogger } from '../services/prefix-logger.ts'

   export const ReportLoggerToken = token<Logger>('app.report-logger')

   export class AppServiceProvider extends ServiceProvider {
     override register(app: Application): void {
       app.container.singleton(ReportLoggerToken, (container) => new PrefixLogger(container.make(LoggerToken)))
     }
   }
   ```

**What you'll see:** a class that injects `ReportLoggerToken` writes `[reports] Report built`, through the framework's own logger, so channels and redaction still apply. If your class misses a method, it doesn't compile.

To change where *all* logs go, configure channels instead of replacing the logger: see [Logging](../logging/).

## Contracts in tests

Because `ReportService` depends only on the `Logger` contract, a test can hand it any logger. `createLogger()` from `@strutvane/framework/core` writes lines to a function you choose:

```ts title="tests/unit/report.service.test.ts"
import { createLogger } from '@strutvane/framework/core'
import { expect, test } from 'vitest'
import { ReportService } from '../../app/services/report.service.ts'

test('building a report logs it', () => {
  const lines: string[] = []
  const log = createLogger({ sink: (line) => lines.push(line) })

  new ReportService(log).build()

  expect(lines.join('\n')).toContain('Report built')
})
```

**What you'll see** with `npm test`: the test passes, with nothing written to your log files, and no app booted at all.

## Contract or concrete class?

| Depend on… | When | Example |
|---|---|---|
| **A contract** (token + interface) | The implementation may change: per environment, per customer, in tests, or by a package | the logger, a payment gateway, your own `Notifier` |
| **A concrete class** | There's exactly one implementation and it's yours | `PostStats`, `InvoiceNumberGenerator` |
| **A facade** | Short code that isn't a class you control (a route closure, a seeder) | `Log.info(…)` ([Facades](../facades/)) |

Rules of thumb:

- **Start concrete.** List your own class in `static inject` directly (Strutvane builds it for you). Introduce a contract when a second implementation appears, not before.
- **Packages depend on contracts.** A package doesn't import another package's classes: it asks for a token, so any implementation can be bound. That's how Strutvane's own packages stay independent.
- **Keep contracts small.** A contract with three methods is quick to implement and to fake; one with thirty isn't.

### Your own contract

```ts title="app/contracts/notifier.ts"
import { token } from '@strutvane/framework/core'

export interface Notifier {
  notify(message: string): Promise<void>
}

export const NotifierToken = token<Notifier>('app.notifier')
```

Bind an implementation per environment in a provider, and inject `NotifierToken` where you need it. See [Service Container](../container/).

## Common mistakes

### "No binding for …"

```text
No binding for "app.notifier". Register it in a service provider.
```

**Why:** a contract (a token) has nothing to build from, so it must be bound. (Classes are built automatically; tokens never are.)
**Fix:** bind an implementation in a provider's `register()`:

```ts
app.container.singleton(NotifierToken, () => new ConsoleNotifier())
```

### I put the interface in `static inject` and it doesn't compile

**Why:** an interface doesn't exist when the code runs, so it can't be a key. `static inject = [Logger]` refers to nothing.
**Fix:** inject the **token**, and type the constructor parameter with the interface:

```ts
static readonly inject = [LoggerToken] as const
constructor(log: Logger) { … }
```

### My fake isn't used in the test

**Why:** it was bound after the app booted, and something had already used the real service.
**Fix:** bind fakes before `await app.boot()`, or pass the fake straight to the class you're testing, as in [Contracts in tests](#contracts-in-tests).

## Next steps

- [Service Container](../container/): tokens, bindings and injection.
- [Service Providers](../providers/): where bindings live.
- [Facades](../facades/): the short form for the same services.
