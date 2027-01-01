---
title: "Settings"
description: "Let people change values at run time, for the whole app, for each team or for each user: install @strutvane/settings, declare typed groups with defaults, read and write them in code or over a small JSON API, and keep secret values encrypted."
---

**Settings** (`@strutvane/settings`) are values that people change while the app runs: the site name, a team's invoice currency, a user's theme, an integration's API key. You declare them in code as a **group**: a name, who the values belong to (the whole app, each team or each user) and typed fields with defaults. The values live in your database, every change is validated, reads are cached, and fields you mark secret are encrypted and never sent to a browser.

:::tip[In short]
`node strut add settings`, then `node strut migrate`.
Declare a group with `defineSettings('billing', { scope, fields })`, then read it with `app().container.make(SettingsToken).get(billing)`.
Nobody can see or change a group over HTTP until you grant its permissions, `settings_<group>.view` and `settings_<group>.update`.
:::

:::note
Version 0.1.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.4 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

## What you get

- Typed settings groups for the whole app, for each team or for each user, with defaults.
- Every write is checked, and unknown keys are refused.
- Secret fields are encrypted and never sent over HTTP.
- A JSON API behind a permission per group.

## The smallest example

Add settings to an existing app, then create its table:

```bash
node strut add settings
node strut migrate
```

**What you'll see:** the package installed and these changes to your app:

- `config/settings.ts`, the package's options, registered in `config/index.ts`;
- `SETTINGS_CACHE_TTL=60` in `.env` and `.env.example`;
- the migration `database/migrations/2026_12_13_000000_create_settings_tables.ts`, which `migrate` runs. It creates the `settings` table and, when teams are on in `config/tenancy.ts`, the `tenant_settings` table too. Both are **internal** tables, like the framework's own bookkeeping, so they never get an API, a screen or a sidebar entry of their own;
- `app/settings/general.ts`, an example group for the whole app, and `app/settings/index.ts`, your list of groups;
- `app/providers/settings.provider.ts`, registered in `bootstrap/providers.ts`.

The new lines in `.env` look like this:

```ini title=".env"
# ─── Settings (@strutvane/settings) ─────────────────────────────
# Seconds a settings group stays cached (secrets stay encrypted). 0: off.
SETTINGS_CACHE_TTL=60
```

The installer ends with this message (in an app without teams it adds one more sentence: `Tenancy is off, so no tenant_settings table was added (tenant-scoped groups need it).`):

```text
Settings are served under /api/_settings. Run node strut migrate, then grant settings_general.view / settings_general.update to the roles that may see or change the example group.
```

Running the installer twice changes nothing, and it never overwrites a file you already have.

The table names `settings` and `tenant_settings` are fixed. If your app already declares a table with either name (a migration that creates, alters or renames it, a `Model('settings')`, or a `CREATE TABLE` in `database/migrations/` or `app/models/`), the installer refuses and changes nothing, so it never shares or overwrites your table. A column called `settings` doesn't count. See [The installer refuses: "already declares a settings table"](#the-installer-refuses-already-declares-a-settings-table).

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/settings` followed by `node strut install:settings` does the same. The installer looks at `config/tenancy.ts` to decide whether to add `tenant_settings`; add `--tenancy` or `--no-tenancy` to decide yourself.
:::

Now read the example group from your own code. The installed group `general` has a `siteName` field that defaults to `'My app'`:

```ts title="app/services/site.ts"
import { app } from '@strutvane/framework'
import { SettingsToken } from '@strutvane/settings'
import { generalSettings } from '../settings/general.ts'

export async function siteName(): Promise<string> {
  const general = await app().container.make(SettingsToken).get(generalSettings)
  return general.siteName
}
```

**What you'll see:** `await siteName()` returns `'My app'` until someone changes it. `general` is fully typed: `general.itemsPerPage` is a `number`, and a typo such as `general.siteNam` doesn't compile.

## Settings, config files or `.env`?

Your app already has two places for values: `.env` and `config/*.ts` (see [Configuration](../configuration/)). Settings are a third place, for a different kind of value:

| Put it in | When | Who changes it | Examples |
|---|---|---|---|
| **`.env`** | It differs per machine, or it's a secret the server needs to start | You, on each server | `DB_PASSWORD`, `APP_KEY`, `APP_PORT` |
| **`config/*.ts`** | It's the same everywhere and only changes with a deploy | Developers, in git | the cache store, rate limits, `SETTINGS_CACHE_TTL` read through `config/settings.ts` |
| **Settings** | People change it while the app runs, maybe per team or per user | Admins, team owners and users, through your screens or API | the site name, a team's currency, a user's theme, a team's own API key |

**Why keep them apart:** config is read once at start-up and can be cached as a file, so changing it means a deploy. Settings are read from the database on demand, so a change takes effect without a restart, and each team or user can have its own value.

## Declaring a group

A group lives in its own file in `app/settings/`. This one belongs to each **team** (the technical name is **tenant**, so its scope is `'tenant'`; see [Multi-tenancy](../tenancy/)):

```ts title="app/settings/billing.ts"
import { defineSettings, s } from '@strutvane/settings'

export const billing = defineSettings('billing', {
  scope: 'tenant', // 'app' | 'tenant' | 'user'
  label: 'Billing',
  fields: {
    currency: s.enum(['USD', 'EUR', 'INR']).default('USD'),
    invoicePrefix: s.string({ max: 10 }).default('INV-').label('Invoice prefix'),
    dueDays: s.integer({ min: 0, max: 365 }).default(30).help('Days after the invoice date.'),
    reminderDays: s.list(s.integer({ min: 1, max: 60 }), { max: 5, unique: true }).default([7]),
    stripeKey: s.string({ max: 200 }).nullable().secret(),
  },
})
```

And this one belongs to each **user**:

```ts title="app/settings/preferences.ts"
import { defineSettings, s } from '@strutvane/settings'

export const preferences = defineSettings('preferences', {
  scope: 'user',
  fields: {
    theme: s.enum(['light', 'dark', 'system']).default('system'),
    pageSize: s.integer({ min: 5, max: 100 }).default(25),
  },
})
```

Then list both in `app/settings/index.ts`, next to the example group:

```ts title="app/settings/index.ts"
import type { SettingsGroup } from '@strutvane/settings'
import { billing } from './billing.ts'
import { generalSettings } from './general.ts'
import { preferences } from './preferences.ts'

export const groups: readonly SettingsGroup[] = [generalSettings, billing, preferences]
```

**What you'll see:** after a restart, both groups are ready. Nothing is stored yet, so every field reads its default.

**Every field needs a default.** A `.nullable()` field defaults to `null`; any other field without `.default()` doesn't compile. That way a group can always be read, even before anyone saved anything.

### The scopes

| Scope | Whose values | Needs |
|---|---|---|
| `'app'` | One set for the whole app | Nothing |
| `'tenant'` | One set per team | Teams on in `config/tenancy.ts`, and the `tenant_settings` table |
| `'user'` | One set per user, the same in every team | A user id |

### The building blocks

| Builder | Value | Options |
|---|---|---|
| `s.string()` | `string` | `min`, `max` (characters; default max 1,000), `pattern` (a `RegExp` without the `g` or `y` flag; anchor it yourself: `/^[A-Z]{3}$/`) |
| `s.integer()` | `number` (a whole number) | `min`, `max` |
| `s.number()` | `number` (any finite number) | `min`, `max` |
| `s.boolean()` | `true` or `false` | |
| `s.enum([...])` | one of the listed strings or numbers | |
| `s.list(field)` | a list of the item field's values | `min`, `max` (items; default max 100), `unique` |
| `s.custom(schema)` | any JSON value a [Standard Schema](https://standardschema.dev) library accepts | `maxBytes` (default 16 KiB) |

Every builder takes the same **modifiers**: `.default(value)`, `.nullable()`, `.secret()` ([below](#secret-settings)), `.label(text)` and `.help(text)`. Labels and help texts are for a settings screen; without a label, the field name is turned into words (`invoicePrefix` → `Invoice prefix`).

A group also takes:

| Option | Default | What it does |
|---|---|---|
| `label` | the name in words | The group's title |
| `description` | none | One sentence under the title |
| `http` | `true` | `false` keeps the group out of the HTTP API, for server code only |
| `permissions` | `{ view: 'settings_<name>.view', update: 'settings_<name>.update' }` | The permissions the API checks (two parts, `<resource>.<action>`) |

**Names:** a group's name is lowercase letters, digits and `_`, starting with a letter (at most 48 characters). A field's name is letters, digits and `_`, starting with a letter (at most 64). A group has at most 100 fields. Values are JSON only (strings, numbers, booleans, `null`, lists and, through `s.custom()`, plain objects), because they are stored in a JSON column; dates and class instances wouldn't survive it.

Mistakes in a group stop the app at start-up, with a message that says how to fix them, so a bad group never reaches a request.

## Reading and writing in code

Your server code reads and writes through the settings service, `SettingsToken`. **Code is trusted:** the service checks no permission. That's the job of the HTTP API ([below](#the-http-api)), or of your own controller.

```ts title="app/http/controllers/preferences.controller.ts"
import { app, Controller, type HttpContext } from '@strutvane/framework'
import { SettingsToken } from '@strutvane/settings'
import { preferences } from '../../settings/preferences.ts'

export class PreferencesController extends Controller {
  /** GET /api/me/theme */
  async theme(ctx: HttpContext): Promise<Response> {
    const user = ctx.requireUser()
    const settings = app().container.make(SettingsToken)
    const { theme } = await settings.get(preferences, { user: String(user.id) })
    return ctx.json({ data: { theme } })
  }
}
```

**What you'll see:** `{ "data": { "theme": "system" } }` until the user picks another theme.

The service has four methods:

| Call | What it does |
|---|---|
| `get(group, owner?, { fresh? })` | The group's values: the defaults, overlaid with what was stored. `fresh: true` skips the cache |
| `set(group, patch, owner?, { revision? })` | Changes some of the values and returns the new ones. Every key must be declared and valid |
| `forget(group, owner?)` | Clears what was stored, so every field reads its default again |
| `snapshot(group, owner?)` | The values plus their `revision`, `updatedAt` and which secrets are set |

The **owner** says whose values you mean: nothing for an `'app'` group, `{ user }` for a `'user'` group, and `{ tenant }` for a `'tenant'` group. A team group uses the current team when you leave the owner out, and every request with a team runs inside one, so in a controller you rarely pass it:

```ts title="app/services/invoices.ts"
import { app } from '@strutvane/framework'
import { SettingsToken } from '@strutvane/settings'
import { billing } from '../settings/billing.ts'

export async function nextInvoiceSettings() {
  const settings = app().container.make(SettingsToken)
  await settings.set(billing, { currency: 'EUR', dueDays: 14 }) // a partial change
  return settings.get(billing)
}
```

**What you'll see:** `{ currency: 'EUR', invoicePrefix: 'INV-', dueDays: 14, reminderDays: [7], stripeKey: null }` for the current team. Other teams still read `'USD'` and `30`.

Outside a request (a `node strut` command, a scheduled task, a seeder) there is no current team. Wrap the work in `runWithTenant` from `@strutvane/framework/database`, as on [Multi-tenancy](../tenancy/). Without a team, a team group throws: it never reads "every team".

Here's what happens when something is off:

- **An undeclared key or an invalid value** throws the framework's `ValidationError` (422) with every issue at once, and nothing is stored. A typo never looks like a successful save.
- **Someone else saved in between:** the write re-reads and tries again (up to 3 times). Pass the `revision` you last read as the fourth argument (`{ revision: 3 }`) to refuse instead, with a `ConflictError` (409, `stale_record`), so you never overwrite another person's change.
- **A stored value no longer fits** (you tightened a field) **or a stored key is no longer declared:** it's ignored, the default is used, and a warning is logged with the key's name, never its value.
- **Inside team A, `{ tenant: <team B> }` throws.** Crossing teams is always on purpose: call it inside `runWithTenant(<team B>, …)`.

Only keys someone changed are stored. So when you change a default in code, everyone who never changed that setting gets the new default.

## Secret settings

Add `.secret()` to a field that holds something like an API key:

```ts
stripeKey: s.string({ max: 200 }).nullable().secret(),
```

**What you'll see:**

- In server code, `get()` returns the value in clear, because your code needs it to call the service.
- In the database, the value is encrypted with your `APP_KEY` (AES-256-GCM, through the framework's [encrypter](../encryption/)). Each value is bound to its scope, owner, group and key, so a value copied into another team's row, another user's row or another key doesn't decrypt.
- Over HTTP, the value is **never** sent. A read shows only `"secrets": { "stripeKey": { "set": true } }` (or `false`). To set it, send a string; to clear it, send `null`. Field descriptions never include a secret's default, pattern or list of values, and error messages never quote it.
- In the cache, the value stays encrypted.

After you rotate `APP_KEY`, old values still open through `APP_PREVIOUS_KEYS`. A secret that can't be decrypted any more (its key was removed) reads as `null` (or the field's default when it isn't nullable), and a `settings.secret_unreadable` warning is logged. It's never a guess.

:::caution[Secrets need APP_KEY]
A group with a secret field needs the framework's encrypter. If it isn't available, the app stops at start-up with `A settings group has secret fields, but no encrypter is bound.`
:::

## The HTTP API

The provider serves a small JSON API, so a settings screen can read and change a group without you writing any routes:

| Request | Answer |
|---|---|
| `GET /api/_settings` | The groups you may view here: `{ "version": 1, "groups": [{ "name", "label", "description", "scope", "editable" }] }` |
| `GET /api/_settings/general` | The group's values, revision and field descriptions |
| `PATCH /api/_settings/general` | Body `{ "values": { … }, "revision": 3 }` (`revision` optional); answers like `GET` |

`HEAD` is answered like `GET`; any other method answers 405 with an `Allow` header.

**What you'll see** for `GET /api/_settings/general` on the installed example group, before anything was saved (formatted here; on the wire it's one line):

```json
{
  "version": 1,
  "group": "general",
  "scope": "app",
  "label": "General",
  "description": "How the app presents itself.",
  "editable": true,
  "revision": 0,
  "updatedAt": null,
  "values": { "siteName": "My app", "supportEmail": null, "itemsPerPage": 25, "maintenanceBanner": false },
  "secrets": {},
  "fields": [
    { "name": "siteName", "kind": "string", "label": "Site name", "nullable": false, "secret": false, "default": "My app", "min": 1, "max": 100 },
    { "name": "supportEmail", "kind": "string", "label": "Support email", "nullable": true, "secret": false, "default": null, "min": 0, "max": 254, "pattern": "^[^@\\s]+@[^@\\s]+$" },
    { "name": "itemsPerPage", "kind": "integer", "label": "Items per page", "nullable": false, "secret": false, "default": 25, "min": 5, "max": 100 },
    { "name": "maintenanceBanner", "kind": "boolean", "label": "Show the maintenance banner", "nullable": false, "secret": false, "default": false }
  ]
}
```

`editable` tells a screen whether to show a Save button: it's `true` only when you may change the group here. `fields` has what a form needs: the kind, label, help, limits, enum `values` and whether it's nullable or secret.

To change some values, send only those keys:

```http
PATCH /api/_settings/general
Content-Type: application/json

{ "values": { "siteName": "Acme CRM", "itemsPerPage": 50 }, "revision": 0 }
```

**What you'll see:** 200 and the same body as `GET`, now with `"revision": 1`, an `updatedAt` time such as `"2026-12-28T10:00:00.000Z"`, and the new values. Send the `revision` you read so a save never overwrites someone else's: if the group changed in between, you get **409**:

```json
{"type":"about:blank","title":"Changed by someone else","status":409,"code":"stale_record","detail":"These settings were changed by someone else. Reload them and try again."}
```

An invalid value or an undeclared key answers **422** with every issue, each under `values.<key>`. Sending `{ "values": { "itemsPerPage": 500, "theme": "dark" } }`:

```json
{"type":"about:blank","title":"Validation failed","status":422,"code":"validation_failed","detail":"Some settings are not valid.","issues":[{"path":["values","itemsPerPage"],"field":"values.itemsPerPage","code":"too_big","params":{"max":100},"message":"Items per page must be at most 100."},{"path":["values","theme"],"field":"values.theme","code":"unknown_setting","params":{"field":"theme"},"message":"\"theme\" is not a setting of this group."}],"fieldErrors":{"values.itemsPerPage":["Items per page must be at most 100."],"values.theme":["\"theme\" is not a setting of this group."]}}
```

Errors use the same problem format as the rest of your API (see [Errors](../errors/)), with stable codes: `unauthenticated` (401), `forbidden` (403), `not_found` (404), `method_not_allowed` (405), `stale_record` (409), `payload_too_large` (413), `unsupported_media_type` (415, the body must be JSON), `validation_failed` (422), `rate_limited` (429, with `Retry-After`) and `internal_error` (500). The body may only hold `values` and `revision`; anything else is refused with `unknown_parameter`.

Every response carries `Cache-Control: private, no-store`, so no browser or proxy keeps a copy.

### Translating the messages

Every message comes from the package's `settings.*` catalog. To translate some, pass them to the provider:

```ts title="app/providers/settings.provider.ts"
import { createSettingsProvider } from '@strutvane/settings/provider'
import { groups } from '../settings/index.ts'

export default createSettingsProvider({
  groups,
  messages: {
    'settings.problem.forbidden': 'Vous ne pouvez pas modifier ces réglages.',
  },
})
```

**What you'll see:** a 403 from the settings API now has that `detail`. Keys you don't pass keep their English text.

## Who sees what

The API is closed by default, at every step:

1. **Signed-out requests** get **401**.
2. **To see a group** you need its view permission (`settings_billing.view`). Without it, the group is left out of the list and its address answers **404**, exactly like a group that doesn't exist, so nobody can find out which groups you have.
3. **To change a group** you also need its update permission (`settings_billing.update`), or you get **403**.
4. **The owner always comes from the request**, never from the address or the body: a team group uses the request's team, a user group uses the signed-in user's own id. There's no way to name another team or another user in 0.1. A user who belongs to team A never reaches team B's values, whatever team the request names.
5. **An `'app'` group is read-only inside a team.** A team's owner may change their team's settings, never what every team sees, so writes to app groups are accepted only from requests without a team (403 otherwise).
6. **User groups are for people:** an actor that isn't a user (for example a service token) doesn't see them.
7. **Without a permission provider** (for example before `@strutvane/auth` is installed), every group stays closed, and a `settings.no_permission_provider` warning is logged.

Cookie-authenticated `PATCH` requests need the CSRF token like any other form (see [CSRF](../csrf/)); without it the framework answers 419 before the settings code runs. The API also limits each user to `rateLimit` requests a minute and refuses bodies over `maxBodyBytes` (413).

### Granting the permissions

Permissions come from the roles in `config/auth.ts` (see [Authorization](../authorization/#roles)).

In an app **without teams**, the `admin` role's `*` already holds every settings permission. The new app's `member` role has `*.view`, so members can **read** every group (never its secrets) but change none. To let members change their own preferences, add the update permission by name:

```ts title="config/auth.ts (excerpt)"
member: {
  scope: 'global',
  permissions: [
    '*.viewAny',
    '*.view',
    '*.create',
    { action: '*.update', own: true },
    { action: '*.delete', own: true },
    'settings_preferences.update',
  ],
},
```

If a group must stay hidden from members, add its resource name (`settings_billing`) to the `wildcardExclude` list in the same file, then grant its two permissions by name to the roles that should have them. Wildcards never reach a resource on that list, the `admin` role's `*` included.

In an app **with teams**, inside a team a role's wildcards only reach the team's own tables, and a settings group isn't one. So grant every settings permission **by its exact name** to the team roles, for example:

```ts title="config/auth.ts (excerpt)"
owner: {
  scope: 'tenant',
  permissions: [
    '*',
    'settings_billing.view',
    'settings_billing.update',
    'settings_preferences.view',
    'settings_preferences.update',
  ],
},
```

Give `member` `settings_preferences.view` and `settings_preferences.update` too, so every user can change their own preferences inside a team.

## Caching

Each group's stored row is cached in your app's cache store for `cacheTtl` seconds (60 by default, from `SETTINGS_CACHE_TTL`), so reading a setting on every request doesn't mean a query on every request. Secrets stay encrypted in the cache, and each team's entries are kept apart.

A save puts the new row into the cache once its transaction commits, so the next read sees it. With **several processes** (a cluster, several servers), use a shared store such as `database` or [Redis](../redis/) (`cacheStore` in `config/settings.ts`), or set `SETTINGS_CACHE_TTL=0`. A per-process memory cache can serve another process's old values until they expire. For a read that must see the very latest value (a revoked key, a security switch), pass `{ fresh: true }`:

```ts
const { stripeKey } = await settings.get(billing, {}, { fresh: true })
```

A cache that fails is skipped: the value is read from the database instead, and the failure is logged.

## Configuration

`config/settings.ts` holds the package's options. A key the package doesn't know, or a value of the wrong type, stops the app at start-up, so a typo never quietly loosens a limit.

| Setting | Default | What it does |
|---|---|---|
| `http` | `true` | Serve the JSON API (`false`: settings are for server code only) |
| `path` | `/api/_settings` | Where the API lives. Its last part must start with `_`, and it can't be `/api`, `/auth`, `/admin` or another path the app or framework uses |
| `cacheTtl` | `SETTINGS_CACHE_TTL`, else `60` | Seconds a group's stored row stays cached, 0 to 86,400; `0` turns caching off |
| `cacheStore` | the app's default store | A store from `config/cache.ts` (not in the generated file; add it when you need it) |
| `rateLimit` | `120` | API requests per user per minute, 1 to 100,000, or `false` for no limit |
| `maxBodyBytes` | `65536` | The largest `PATCH` body in bytes, 1,024 to 1,048,576 |

| `.env` key | Default | What it does |
|---|---|---|
| `SETTINGS_CACHE_TTL` | `60` | Read by `cacheTtl` above |

## How the values are stored

- `settings` holds app and user rows; `tenant_settings` holds team rows. On PostgreSQL, `tenant_settings` also gets the row-level security policy every team table has, so even a wrong query can't see another team's rows. On SQLite and MySQL, every statement carries the team condition.
- Each row holds one group's changed keys as JSON, plus a `revision` that goes up with every save (also after `forget()`, so an old revision still conflicts).
- Stored payloads are at most 64 KiB. Request bodies are checked before use: keys such as `__proto__`, `constructor` and `prototype` are refused at any depth, and nesting stops at 32 levels.

:::caution[Limits of 0.1]
- **No screens yet.** 0.1 serves the JSON API only; it adds no page or sidebar entry to the admin.
- **No history.** A save replaces the value; the previous one isn't kept, and no event or audit entry is sent.
- **No access to someone else's values** over HTTP: no admin view of another user's or another team's settings.
- **No team overrides of app groups.** An app group has one value for every team.
- **User groups are per user**, the same in every team.
- **Teams on their own database** (a strategy other than `shared`) don't get team groups over HTTP (404). Server code calling the service for such a team writes to the app's default database.
- **The rate limit counts per process**, not across servers.
- **MySQL:** the migration's text columns use the database's default collation, which ignores case, so user ids that differ only in case would share a row. This is untested.
- **With teams on**, an `onUnsafeTenancy` audit hook ([ORM: Tenancy](../orm-tenancy/)) sees one event per uncached team read or write, with the reason `settings: statement pinned to the active tenant`. The statements do pin the team; the framework has no quieter way for a package to say so yet.
:::

## Removing settings

```bash
node strut remove settings
```

**What you'll see:** the provider registration, the `config/index.ts` entry and `SETTINGS_CACHE_TTL` removed, then this message:

```text
config/settings.ts, database/migrations/2026_12_13_000000_create_settings_tables.ts, app/settings/ and app/providers/settings.provider.ts were kept, and so are the stored settings: delete them (and roll the migration back) if you no longer need them.
```

Those kept files still import `@strutvane/settings`, so delete them (and any code that uses `SettingsToken`) before `npm run typecheck`. The tables and their values stay until you roll the migration back, on purpose: removing a package should never delete data by surprise.

## Common mistakes

### The installer refuses: "already declares a settings table"

Something like this, with your own file name:

```text
Nothing was installed: your app already declares a "settings" table in database/migrations/2026_01_10_000000_create_settings_table.ts. @strutvane/settings needs its own settings and tenant_settings tables (fixed names) and never shares or overwrites yours. Rename your table first (a migration with schema.rename('settings', 'app_settings'), and the new name in its model), run node strut migrate, then run node strut install:settings again.
```

**Why:** the package's tables have fixed names. Sharing your table would mix your rows with its rows, and a second `schema.create('settings')` would only fail later, at `node strut migrate`. So the installer checks first and leaves the app exactly as it was.

**Fix:** rename your table in a new migration, use the new name in its model, run `node strut migrate`, then install again:

```ts title="database/migrations/2026_12_29_000000_rename_settings_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.rename('settings', 'app_settings')
  },
  down(schema) {
    schema.rename('app_settings', 'settings')
  },
})
```

If a file in those folders can't be read, the installer refuses too (`could not be read`), because an unchecked file could hold the clash. Make the file readable and run it again.

### Every settings address answers 404

`GET /api/_settings` answers `{"version":1,"groups":[]}`, and a group's address answers:

```text
There is no settings group with this name here.
```

**Why:** the signed-in user doesn't have the group's view permission, the app has no permission provider yet, or the group doesn't exist in this context (a team group in a request without a team, or a user group for a service token). All of them answer the same 404 on purpose.

**Fix:** install `@strutvane/auth` if you haven't, and grant `settings_<group>.view` to the right role, by its exact name in an app with teams (see [Granting the permissions](#granting-the-permissions)).

```bash
node strut add auth
```

### I can't save the general group: 403

```text
You may not change these settings.
```

**Why:** you don't have `settings_general.update`, or the request is inside a team. `general` is an `'app'` group, and app groups are read-only inside a team, so a team's owner can't change what every team sees.

**Fix:** grant `settings_general.update` to a platform role (such as `admin`) and save from a request without a team. If each team should have its own value, give the group `scope: 'tenant'` instead.

### The app won't start: "tenant-scoped, but tenancy is off"

```text
Settings group "billing" is tenant-scoped, but tenancy is off. Turn tenancy on in config/tenancy.ts (enabled: true), or give the group scope 'app' or 'user'.
```

**Why:** a team group needs teams. Without them there's no team to own the values.

**Fix:** change the group's scope, or turn teams on (see [Multi-tenancy](../tenancy/)):

```ts title="app/settings/billing.ts"
export const billing = defineSettings('billing', {
  scope: 'app', // one set for the whole app
  fields: { currency: s.enum(['USD', 'EUR', 'INR']).default('USD') },
})
```

### `get()` throws "belongs to a user"

```text
Settings group "preferences" belongs to a user: pass { user: <the user's id> } (1 to 128 characters).
```

**Why:** a user group has one set of values per user, and the service can't guess which user you mean. (A team group without a team throws a similar `belongs to a tenant` message.)

**Fix:** pass the user's id as a string:

```ts
const { theme } = await settings.get(preferences, { user: String(user.id) })
```

### I turned teams on later, and every team group answers 500

```text
The settings could not be loaded or saved. The error was logged.
```

**Why:** the installer writes its migration once, and in an app without teams it has no `tenant_settings` table. Running the installer again doesn't change a migration that already exists.

**Fix:** add the table in a new migration (name it with today's date), then run `node strut migrate`. If your `config/tenancy.ts` uses another `column` than `tenant_id`, pass it to `t.tenant('team_id')` and use it in `t.unique` too.

```ts title="database/migrations/2026_12_28_000000_create_tenant_settings_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create(
      'tenant_settings',
      (t) => {
        t.string('id', 36).primary()
        t.tenant()
        t.string('group_name', 48)
        t.mediumText('payload')
        t.integer('revision')
        t.bigInteger('updated_at')
        t.unique(['tenant_id', 'group_name'])
      },
      { internal: true },
    )
  },
  down(schema) {
    schema.dropIfExists('tenant_settings')
  },
})
```

## Links

- npm: [@strutvane/settings](https://www.npmjs.com/package/@strutvane/settings)
- Repository: [vishwajit-vm/strutvane-settings](https://github.com/vishwajit-vm/strutvane-settings)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-settings/blob/main/CHANGELOG.md)

## Next steps

- [Configuration](../configuration/): the values that belong in `.env` and `config/*.ts` instead.
- [Authorization](../authorization/): roles and permissions, which decide who sees each group.
- [Multi-tenancy](../tenancy/): teams, and how a request picks its team.
- [@strutvane/settings](../packages/settings/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- **Teams apps:** the installer now sees that teams are on in apps made by `npm create strutvane --teams`, so the team settings table is created. When it can't tell, it asks for `--tenancy` or `--no-tenancy`.

### 0.1.0 (2026-12-29)

- First release: typed settings groups, checked writes, encrypted secrets and the JSON API.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-settings/blob/main/CHANGELOG.md).
