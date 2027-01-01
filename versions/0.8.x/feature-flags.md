---
title: "Feature Flags"
description: "Turn features on per user, team or plan: install @strutvane/feature-flags, declare typed flags in code, roll them out to a stable percentage of users, and change overrides safely through code or the admin API."
---

**Feature flags** (`@strutvane/feature-flags`) let you ship code that stays switched off until you decide who gets it. A **flag** is a named switch you declare in code, such as `new-checkout`. It is either on or off, or it picks one of a fixed list of **variants** (`'control' | 'blue' | 'green'`). You can turn a flag on for one user, one team, one plan or everyone, or roll it out to a stable percentage of users. Use it to release a feature gradually, to test a new design, or to keep a kill switch for something risky.

:::tip[In short]
`npm install @strutvane/feature-flags`, then `node strut install:feature-flags` and `node strut migrate`.
Declare flags with `defineFlag` in `app/features/index.ts`, then ask `await Feature.active(newCheckout, { user: user.id })`.
Change who gets a flag with `Feature.activate`, `Feature.set` and `Feature.forget`, or through the admin API, which nobody may use until you grant its permissions.
:::

:::note[Which version you get]
`@strutvane/feature-flags` 0.1.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every 0.5, 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.1.
:::

## What you get

- Typed flags in code: on or off, or one of a fixed list of variants, with a default.
- Overrides per user, team or plan, a global kill switch, and stable percentage rollouts.
- The browser gets only the flags you mark as visible to it.
- An admin API and two admin screens; every change is logged and announced as an event.

## The smallest example

Install the package, run its installer and create its table:

```bash
npm install @strutvane/feature-flags
node strut install:feature-flags
node strut migrate
```

**What you'll see:** these changes to your app:

- `config/feature-flags.ts`, the settings, registered in `config/index.ts`;
- `app/features/index.ts`, your flags, with one example flag `new-dashboard`, off by default;
- `app/providers/features.provider.ts`, which hands your flags to the package;
- `database/migrations/2026_12_28_000000_create_feature_flag_tables.ts`, the migration for the overrides table (and a second, per-team table when your app has tenancy);
- `FEATURE_FLAGS_STORE=database` in `.env` and `.env.example`;
- `FeatureFlagsServiceProvider` and your `FeaturesProvider`, listed in `bootstrap/providers.ts`.

With `@strutvane/auth`, the installer also adds `feature_flags` to `wildcardExclude` in `config/auth.ts` (see [Security](#security)) and grants no role anything. It never overwrites a file you already have, and running it twice changes nothing. Its last messages look something like this:

```text
Tenancy is off: overrides are for everyone, a plan or a user. If the app has teams, run install:feature-flags --tenancy before migrating.
Run `node strut migrate` to create the overrides table.
Declare flags in app/features/index.ts; grant feature_flags.view / feature_flags.update by exact name to the roles that manage them (for example admin with scope: 'global').
```

Then check the example flag anywhere in your code:

```ts title="app/http/controllers/dashboard.controller.ts (excerpt)"
import { Feature } from '@strutvane/feature-flags'
import { newDashboard } from '../../features/index.ts'

const useNewDashboard = await Feature.active(newDashboard, { user: user.id })
// → false: the flag is off until you turn it on
```

### Teams: decide before you migrate

The installer looks at `config/tenancy.ts`. When it says `enabled: true`, team overrides and per-team user overrides get their own table with your **tenant column** (the column that says which team a row belongs to), and the message says so:

```text
Tenancy is on: team and per-team user overrides get their own table with the tenant column tenant_id (and row-level security on PostgreSQL).
```

You can also decide yourself. Do it before `node strut migrate`, because the migration is written once and isn't rewritten on a second install:

```bash
node strut install:feature-flags --tenancy      # the app has teams
node strut install:feature-flags --no-tenancy   # no teams
```

## Declaring flags

Every flag lives in `app/features/index.ts` and is added to the `flags` list at the bottom, which the provider hands to the package:

```ts title="app/features/index.ts"
import { defineFlag } from '@strutvane/feature-flags'

export const newCheckout = defineFlag('new-checkout', {
  default: false,
  client: true,            // the browser may read it
  tenantOverridable: true, // a team admin may turn it on for their own team
  rollout: { by: 'user', percent: 20 },
})

export const checkoutTheme = defineFlag('checkout-theme', {
  variants: ['control', 'blue', 'green'],
  default: 'control',
  resolve: ({ plan }) => (plan === 'enterprise' ? 'blue' : undefined),
})

export const flags = [newCheckout, checkoutTheme]
```

Flags are typed from the declaration, so `Feature.value(checkoutTheme, …)` gives `'control' | 'blue' | 'green'`, and a wrong declaration is refused when it's declared.

| Option | What it does |
|---|---|
| `default` | The answer when nothing else decides. `false`/`true` for an on/off flag, one of `variants` for a variant flag |
| `variants` | The fixed list of values a variant flag can have |
| `description` | A short sentence for the admin screens |
| `client` | `true` lets the browser read the flag through `GET /api/_features`. Leave it off for server-only flags |
| `tenantOverridable` | `true` lets a team admin change the flag for their own team and its users |
| `rollout` | `{ by: 'user' \| 'tenant', percent }`: a stable percentage rollout |
| `resolve` | A function that decides from the scope (such as `{ plan }`), or returns `undefined` to pass. It has 250 ms |

## Reading a flag

### For one user

```ts title="app/http/controllers/checkout.controller.ts (excerpt)"
import { Feature } from '@strutvane/feature-flags'
import { checkoutTheme, newCheckout } from '../../features/index.ts'

if (await Feature.active(newCheckout, { user: user.id })) {
  // show the new checkout
}

const theme = await Feature.value(checkoutTheme, { user: user.id })
// → 'control' | 'blue' | 'green'
```

**What you'll see:** `true` or `false` from `active`, and one of the variants from `value`. A call without a scope means the current team and no user, so pass `{ user }` for per-user answers.

### Once per request

`Feature.forRequest(ctx)` loads every override that can apply to the signed-in user in at most two queries, and remembers the answers for the rest of the request:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { Feature } from '@strutvane/feature-flags'
import { checkoutTheme, newCheckout } from '../app/features/index.ts'

export default defineRoutes([
  Route.get('/checkout/options', async (ctx) => {
    const flags = Feature.forRequest(ctx)
    return ctx.json({
      newCheckout: await flags.active(newCheckout),
      theme: await flags.value(checkoutTheme),
    })
  }),
])
```

**What you'll see**, something like this:

```json
{ "newCheckout": true, "theme": "control" }
```

The same object also has `is(flag, variant)`, `explain(flag)`, `all()` and `client()`.

### Why did a flag answer that?

`Feature.explain` tells you the value and where it came from:

```ts
await Feature.explain(newCheckout, { user: 42 })
// → { value: true, source: 'rollout' }
```

`source` is one of `global`, `user`, `tenant`, `plan`, `resolver`, `rollout` or `default`.

## How a flag is decided

Each flag is decided in this order, and the first one that has an answer wins:

1. a **locked** global override, the platform's kill switch;
2. a user override;
3. a team override;
4. a plan override;
5. a global override;
6. the flag's own `resolve()` (250 ms budget);
7. its rollout;
8. its default.

**Rollouts are stable.** `rollout: { by: 'user', percent: 20 }` puts the same user in the same bucket on every machine (a SHA-256 of a salt, the kind and the id). Raising the percent only adds users; nobody who had the feature loses it.

**Teams decide only what you let them.** With tenancy on, team and per-team user overrides apply only to flags declared `tenantOverridable: true`, so a team admin can never lift a plan gate or a lock.

## Changing who gets a flag

An **override** is a value someone set for a flag at one scope. Overrides are kept in the database and win over the rollout and the default.

```ts
import { Feature } from '@strutvane/feature-flags'
import { checkoutTheme, newCheckout } from '../features/index.ts'

await Feature.activate(newCheckout, { scope: 'tenant' })                 // on for the current team
await Feature.deactivate(newCheckout, { scope: 'user', user: 42 })       // off for user 42
await Feature.set(checkoutTheme, { scope: 'plan', plan: 'pro' }, 'green') // a variant for a plan
await Feature.forget(newCheckout, { scope: 'user', user: 42 })           // remove an override
```

The scopes are `{ scope: 'global' }`, `{ scope: 'plan', plan }`, `{ scope: 'tenant' }` and `{ scope: 'user', user }`. Inside one team's context, naming another team is refused (`feature_flags_tenant_mismatch`); cross teams on purpose with `runWithTenant` (see [Multi-tenancy](../tenancy/)).

### The kill switch

A **locked** global override wins over everything else, so you can switch a feature off for everyone at once:

```ts
await Feature.set(newCheckout, { scope: 'global' }, false, { locked: true })
// A later write that doesn't name `locked` keeps the lock; unlock with `locked: false`.
```

### Plans

Plan overrides need to know a user's plan, which comes from your billing code. Bind `FeaturePlanResolverToken` to a function from `{ user, tenant }` to a plan name, in the provider the installer wrote:

```ts title="app/providers/features.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { FeatureDefinitionsToken, FeaturePlanResolverToken } from '@strutvane/feature-flags'
import { flags } from '../features/index.ts'

export class FeaturesProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.value(FeatureDefinitionsToken, flags)
    // Replace this with a lookup in your own billing data.
    app.container.value(FeaturePlanResolverToken, async ({ tenant }) => (tenant === undefined ? undefined : 'pro'))
  }
}
```

The resolver has a 250 ms budget and fails closed.

### Removing flags you no longer use

When you delete a flag from code, its overrides stay in the database. Remove them with:

```bash
node strut features:purge              # overrides of flags no longer declared
node strut features:purge --flag=a,b   # overrides of these flags
```

With tenancy, `--tenant=<id>` is required: run it once per team.

## Configuration

`config/feature-flags.ts` holds the settings. Every value has a safe default.

| Setting | Default | What it does |
|---|---|---|
| `store` | `env.string('FEATURE_FLAGS_STORE', 'database')` | Where overrides are kept: `'database'`, or `'memory'` for tests (refused in production) |
| `path` | `'/api/_features'` | Where the JSON API is served |
| `routes` | `true` | Serve the JSON API |
| `screens` | `true` | Register the admin screens |
| `clientGuests` | `false` | Let signed-out visitors read the flags declared `client: true` (global answers only) |
| `plans` | `null` | The plans overrides may name, such as `['free', 'pro', 'enterprise']`; `null` allows any |
| `permissions` | `{ view: 'feature_flags.view', update: 'feature_flags.update' }` | The permissions the admin API checks |

| `.env` key | Written by the installer | What it does |
|---|---|---|
| `FEATURE_FLAGS_STORE` | `database` | Where overrides are kept: `database`, or `memory` for tests |

## The JSON API

The API lives under `/api/_features`.

| Request | Needs |
|---|---|
| `GET /api/_features` | Signed in (or `clientGuests: true`). Answers `{ data: { <client flag>: value } }` |
| `GET /api/_features/admin/flags`, `GET /api/_features/admin/flags/{flag}` | `feature_flags.view` |
| `GET /api/_features/admin/overrides`, `GET /api/_features/admin/overrides/{id}` | `feature_flags.view` |
| `PUT /api/_features/admin/flags/{flag}/overrides` with `{ scope, id?, value, locked? }` | `feature_flags.update` |
| `DELETE /api/_features/admin/flags/{flag}/overrides?scope=&id=` | `feature_flags.update` (answers `204`, also when there was nothing to delete) |

**What you'll see** from `GET /api/_features` for a signed-in user, something like this:

```json
{ "data": { "new-checkout": true } }
```

Only flags declared `client: true` are listed, never server-only ones.

**Where an admin works follows the request, never the body.** Outside a team, an admin changes global (optionally `locked`) and plan overrides (and per-user ones without tenancy). Inside a team, an admin changes that team's override and its users', on `tenantOverridable` flags only. A team admin's write to a flag that isn't `tenantOverridable` answers `403`, and an undeclared flag `404`. Override ids are UUIDv7. Errors use the same problem format as the rest of your API, with stable `feature_flags_*` codes.

Two admin screens, one for flags and one for overrides, are registered for `@strutvane/ui`. In 0.1 they are read-only: change overrides through the API or in code.

Every change emits an event: `feature_flags.changed`, `feature_flags.cleared` or `feature_flags.purged`, each with a UUIDv7 `eventId` and the `tenantId`, and writes one info line to the log. See [Events](../events/).

## Security

- **Deny by default.** The admin API needs `feature_flags.view` or `feature_flags.update`, and no role has them until you grant them. See [Authorization](../authorization/).
- **Nothing to probe.** The permission is checked before any flag or override is looked up, so a caller without it can't tell what exists.
- **Server-only flags stay on the server.** The browser endpoint lists only flags declared `client: true`.
- **Teams can't reach past their own scope.** A team admin works only on their own team and its users, and only on `tenantOverridable` flags. On PostgreSQL, the per-team table is guarded by row-level security too. See [Multi-tenancy](../tenancy/).
- **Fails safe.** If overrides can't be read, every flag answers its declared default, never a rollout a global override was holding back.
- **Ids reveal nothing.** Override ids are UUIDv7, so they don't show how many overrides other teams hold.

:::danger[Grant the two permissions by exact name]
A platform role with a wildcard such as `*.update` would also reach `feature_flags.update`, and a global override switches a feature for every team. With `@strutvane/auth`, keep `feature_flags` in `wildcardExclude` in `config/auth.ts`. The installer adds it, and the app warns at boot when it is missing (for example when auth was installed afterwards).
:::

## Databases

0.1 supports SQLite and PostgreSQL. **MySQL and MariaDB are not supported in 0.1:** user ids must compare exactly (`Ab1` is not `ab1`), their default collations ignore case, and the store's test suite hasn't run on them yet.

## Removing feature flags

```bash
node strut remove feature-flags
```

**What you'll see:** the providers, the config entry and the `.env` key removed, then the package uninstalled, with this message:

```text
Kept config/feature-flags.ts, app/features/index.ts, app/providers/features.provider.ts, the migration and the tables. Remove them yourself if you no longer need them.
```

Before removing, delete your own code that imports `@strutvane/feature-flags`, or `npm run typecheck` fails.

## Common mistakes

### Every admin request answers 403

```text
Not allowed
Ask for the feature flags permission; overrides for every tenant or a plan can only be changed outside a tenant.
```

**Why:** no role has `feature_flags.view` or `feature_flags.update` until you grant them. Inside a team, global and plan overrides are refused even with the permission.

**Fix:** grant the permissions by exact name to the roles that manage flags (never through a wildcard), and change global and plan overrides from outside a team.

### "This feature flag is not declared"

```text
This feature flag is not declared
Declare it with defineFlag and bind it in app/providers/features.provider.ts, or fix the name.
```

**Why:** the flag isn't in the `flags` list the provider hands to the package, or its name is misspelled.

**Fix:** add it to the list:

```ts title="app/features/index.ts (excerpt)"
export const flags = [newDashboard, newCheckout]
```

### "The scope names another tenant"

```text
The scope names another tenant
Read another tenant’s flags inside runWithTenant(<tenant>), never from inside a different tenant.
```

**Why:** code running inside one team named a different team in the scope. That is refused so one team's request can never read or change another team's flags by accident.

**Fix:** leave the team out to use the current one, or wrap the call in `runWithTenant` for the team you mean.

### The installer refuses because a table name is taken

```text
install:feature-flags needs the table "feature_flag_overrides", which the app already declares in database/migrations/…. Rename the app's table (a migration with schema.rename), then run the installer again; nothing was changed.
```

The table and file in the message are the ones it found in your app.

**Why:** the package needs its own `feature_flag_overrides` and `tenant_feature_flag_overrides` tables, and won't share a name with your data.

**Fix:** rename your table in a migration, then run `node strut install:feature-flags` again. See [Migrations](../migrations/).

## Links

- npm: [https://www.npmjs.com/package/@strutvane/feature-flags](https://www.npmjs.com/package/@strutvane/feature-flags)
- Repository: [https://github.com/vishwajit-vm/strutvane-feature-flags](https://github.com/vishwajit-vm/strutvane-feature-flags)
- Changelog: [https://github.com/vishwajit-vm/strutvane-feature-flags/blob/main/CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-feature-flags/blob/main/CHANGELOG.md)

## Next steps

- [Authorization](../authorization/): grant the permissions that manage flags.
- [Multi-tenancy](../tenancy/): how team overrides stay inside each team.
- [Events](../events/): react to `feature_flags.changed`.
- [@strutvane/feature-flags](../packages/feature-flags/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- **Teams apps:** the installer now sees that teams are on in apps made by `npm create strutvane --teams`, so team overrides get their table. When it can't tell, it asks for `--tenancy` or `--no-tenancy` instead of guessing.

### 0.1.0 (2026-12-29)

- First release: typed flags, overrides, percentage rollouts, the admin API and screens. SQLite and PostgreSQL only.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-feature-flags/blob/main/CHANGELOG.md).
