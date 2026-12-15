---
title: Service Providers
description: Service providers are where your app (and every package) plugs itself in. Learn the register-then-boot order, what belongs in each, and how packages add routes and commands.
---

A **service provider** is a small class that sets up one part of your app when it starts. It can put services into the [container](../container/), add routes, and add `node strut` commands.

Every app has at least one, `AppServiceProvider`, and every package you add brings its own. They're all listed, in order, in `bootstrap/providers.ts`.

:::tip[In short]
A provider has two methods: `register()` binds services, `boot()` uses them.
Every provider's `register()` runs before any `boot()`, so nobody sees a half-built app.
Providers run only if they're listed in `bootstrap/providers.ts`; there's no hidden auto-discovery.
:::

## The smallest example

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'

import { LoggerToken } from '@strutvane/framework/core'

/** The app's own provider. */
export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(LoggerToken).info('App started', { environment: app.environment })
  }
}
```

```ts title="bootstrap/providers.ts"
import type { AnyProvider } from '@strutvane/framework'
import { AppServiceProvider } from '../app/providers/app.provider.ts'

/** The app's service providers, in the order they run. Adding a package adds its line here. */
const providers: readonly AnyProvider[] = [AppServiceProvider]

export default providers
```

**What you'll see:** each time the app starts, a line like `App started {"environment":"local"}` in your log. `boot()` can use the logger safely, because every provider's `register()` has already run.

## Register, then boot

When the app boots, Strutvane runs providers in **two rounds**:

1. **`register(app)` on every provider**, in the order of `bootstrap/providers.ts`.
2. **`boot(app)` on every provider**, in the same order.

| Method | Do here | Don't do here |
|---|---|---|
| `register(app)` | Bind services (`app.container.singleton(…)`), add routes (`app.addRoutes(…)`), add commands (`app.addCommand(…)`) | Use other services: they may not be registered yet |
| `boot(app)` | Use services, read config, listen to events | Add routes (it's too late, they're already compiled) |

**Why two rounds?** So no provider ever sees a half-built app. By the time any `boot()` runs, every provider has registered everything.

`register()` is synchronous. `boot()` may be `async` (return a `Promise`), and Strutvane waits for each one before the next. A provider can also have a `shutdown(app)` method, which runs when the app stops, to close a connection or a pool.

## Binding services (typical)

The most common job of `register()` is putting your services into the container:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { LogMailer } from '../services/log-mailer.ts'
import { MailerToken } from '../services/tokens.ts'

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.singleton(MailerToken, () => new LogMailer())
  }
}
```

Any controller, middleware or command that lists `MailerToken` in its `static inject` now gets this mailer. See [Service Container](../container/).

## Sidebar entries: not from providers (yet)

The tables you create with migrations get their sidebar entries on their own. For a page of your own, add it to the `routes` list in `resources/ui/main.tsx`: a route with a `title` appears in the sidebar.

```tsx title="resources/ui/main.tsx"
// the rest of the file is unchanged
import { ReportsPage } from './pages/reports.tsx'

const routes: RouteDefinition[] = [
  { path: '/reports', title: 'Reports', icon: 'chart-bar', group: 'Insights', order: 10, element: <ReportsPage /> },
]
```

**What you'll see:** after a reload, **Reports** in the sidebar under **Insights**. See [Sidebar](../crud-sidebar/) and [Frontend](../frontend/).

### Sidebar links and admin pages from a provider

Providers can call `app.navigation.add({ name, label, path, icon, group, order, permission })`, and the framework collects those entries (two entries with the same `name` stop the boot). Since 0.5 the admin shows them in the sidebar: an entry with a `permission` only to people your permission provider allows, one without to every signed-in user. Call it before the app has booted, in `register()` or `boot()`.

Add-ons can also register whole **admin pages** (screens) the admin draws for them, from a provider's `boot()`, through `ScreenRegistryToken` from `@strutvane/framework/core`. Each page names a permission or a `visible` check (deny by default), its sidebar slot, a generic page type (`table-timeline` or `widget-grid`) and the same-site JSON endpoints it reads. This is how the inspector and dashboards add their pages. See [The Sidebar](../crud-sidebar/#links-and-pages-that-add-ons-add).

## Adding routes and commands from a package (advanced)

A package's provider can bring its own routes and commands. Add both in `register()`:

```ts title="node_modules/@acme/billing/src/billing.provider.ts"
import { type Application, defineRoutes, Route, ServiceProvider } from '@strutvane/framework'
import { billingSyncCommand } from './billing-sync.command.ts'
import { InvoiceController } from './invoice.controller.ts'

const billingRoutes = defineRoutes([
  Route.get('/invoices', [InvoiceController, 'index']).name('billing.invoices'),
])

export class BillingServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.addRoutes(billingRoutes, { prefix: '/api/billing', group: 'api' })
    app.addCommand(billingSyncCommand)
  }
}
```

Check the routes:

```bash
node strut route:list
```

**What you'll see** (something like this, among your other routes):

```text
  GET     /api/billing/invoices   billing.invoices  InvoiceController@index  api
```

`group: 'api'` gives the routes the same middleware as your own API routes (CSRF check for cookie requests, and the rate limit).

Your own app adds commands in `bootstrap/app.ts` with `.withCommands([…])` instead. See [Strut Console](../strut-console/).

## Writing your own provider

Big apps split their setup by topic: one provider for billing, one for reports. A provider is any class that extends `ServiceProvider`:

1. Create the file:

   ```ts title="app/providers/report.provider.ts"
   import { type Application, config, ServiceProvider } from '@strutvane/framework'
   import { token } from '@strutvane/framework/core'

   export interface ReportSettings {
     readonly title: string
     readonly timezone: string
   }

   export const ReportSettingsToken = token<ReportSettings>('app.report-settings')

   /** Everything the reports feature needs. */
   export class ReportServiceProvider extends ServiceProvider {
     override register(app: Application): void {
       // config() works inside the factory: it runs later, inside the app.
       app.container.singleton(ReportSettingsToken, () => ({
         title: `${String(config('app.name'))} reports`,
         timezone: 'UTC',
       }))
     }
   }
   ```

2. Add it to the list:

   ```ts title="bootstrap/providers.ts"
   import type { AnyProvider } from '@strutvane/framework'
   import { AppServiceProvider } from '../app/providers/app.provider.ts'
   import { ReportServiceProvider } from '../app/providers/report.provider.ts'

   const providers: readonly AnyProvider[] = [ReportServiceProvider, AppServiceProvider]

   export default providers
   ```

3. Check that the app still boots:

   ```bash
   node strut route:list
   ```

**What you'll see:** your routes, as usual. If a provider throws while booting, the app doesn't start and the command prints the error, so a broken provider never reaches production silently.

There's no `make:provider` command: create the file by hand as above.

## Only in some environments

A provider can check where it runs and skip work. `app.environment` is `APP_ENV` (`local`, `testing`, `staging` or `production`):

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { ConsoleNotifier } from '../services/console-notifier.ts'
import { SlackNotifier } from '../services/slack-notifier.ts'
import { NotifierToken } from '../services/tokens.ts'

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    // Real Slack messages only in production; the terminal everywhere else.
    app.container.singleton(NotifierToken, () =>
      app.environment === 'production' ? new SlackNotifier() : new ConsoleNotifier(),
    )
  }
}
```

**What you'll see:** on your laptop, notifications are written to the terminal; in production they go to Slack. The code that sends them doesn't change.

## How a package plugs in

A Strutvane package (the log viewer, health checks, your own) ships one provider. Adding it with `node strut add <name>` runs its installer: it adds the package's config file, `.env` keys (and `.env.example` entries, never secrets), migrations, routes and screens, and the provider line in `bootstrap/providers.ts`. Install order never changes the result, and running it twice changes nothing.

Each package describes what it installs in a `strutvane` block in its `package.json` (the framework versions it supports, its config and `.env` keys), so nothing has to run to read it. A package whose supported versions don't include your framework version is refused with `incompatible_package` (exit code 7). `node strut remove <name>` takes the provider line and config entry out again.

## Testing a provider

Boot the app in the test, and look at what the provider set up:

```ts title="tests/feature/report-provider.test.ts"
import { randomBytes } from 'node:crypto'
import { afterAll, expect, test } from 'vitest'
import { ReportSettingsToken } from '../../app/providers/report.provider.ts'
import app from '../../bootstrap/app.ts'

afterAll(async () => {
  await app.shutdown()
})

test('the report provider binds its settings', async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await app.boot()

  expect(app.make(ReportSettingsToken).timezone).toBe('UTC')
})
```

**What you'll see** with `npm test`: the test passes.

## Order matters (a little)

Providers run in the order of the `providers` array. That matters only when two providers bind the **same** key: the later binding wins. Put `AppServiceProvider` last if you want your app to override a package's default.

```ts title="bootstrap/providers.ts"
const providers: readonly AnyProvider[] = [BillingServiceProvider, AppServiceProvider]
```

## Common mistakes

### "Routes were added after the app compiled its routes"

```text
Routes were added after the app compiled its routes, so they would never be matched.
Call app.addRoutes() in a provider's register() method.
```

**Why:** routes are compiled between the two rounds. Anything added in `boot()` is too late.

**Fix:** move `app.addRoutes(...)` into `register()`:

```ts
override register(app: Application): void {
  app.addRoutes(billingRoutes, { prefix: '/api/billing', group: 'api' })
}
```

### "No binding for …" from inside `register()`

```text
No binding for "app.mailer". Register it in a service provider.
```

**Why:** one provider's `register()` used a service another provider registers later.

**Fix:** don't *use* services in `register()`. Bind with a factory (it runs later, when someone asks), or move the code to `boot()`:

```ts
override register(app: Application): void {
  app.container.singleton(ReportServiceToken, (container) => new ReportService(container.make(MailerToken)))
}
```

### "Two navigation entries are named …"

```text
Two navigation entries are named "reports".
```

**Why:** two providers (or one provider twice) added an entry with the same `name`.
**Fix:** give each entry its own `name`, or remove one of them.

### My provider never runs

**Why:** it isn't in `bootstrap/providers.ts`. There is no auto-discovery, so the list always shows exactly what runs.

**Fix:** add it to the array:

```ts title="bootstrap/providers.ts"
const providers: readonly AnyProvider[] = [ReportServiceProvider, AppServiceProvider]
```

### "… was called outside a request or console command" in a provider file

```text
config() was called outside a request or console command, so there is no current app.
```

**Why:** the helper ran at the **top level** of the provider file, when it was imported, before any app existed.
**Fix:** move the call into `register()` (inside a factory) or `boot()`, which both run inside the app:

```ts
override boot(app: Application): void {
  const name = config('app.name') // fine here
}
```

## Next steps

- [Service Container](../container/): the bindings providers create.
- [Request Lifecycle](../lifecycle/): where boot happens.
- [CLI Reference](../cli-reference/): `node strut add` and every other command.
