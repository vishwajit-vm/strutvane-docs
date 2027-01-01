---
title: "Privacy"
description: "Let people download a copy of their personal data, ask for its erasure and grant or withdraw consent: install @strutvane/privacy, declare where personal data lives, and know exactly what is erased and when."
---

**Privacy** (`@strutvane/privacy`) gives your app the mechanics that data-protection laws expect: a person can download a copy of the personal data you hold about them (an **export**), ask you to erase it (an **erasure**), and grant or withdraw **consent** for things like a newsletter. You also decide how long data is kept (**retention**). Use it when your app stores data about people and you need to answer those requests without hand-written SQL.

:::tip[In short]
`node strut add privacy`, then `node strut migrate`.
Declare every table that holds personal data in `app/providers/privacy-sources.provider.ts`, and check the list with `node strut privacy:sources`.
Nothing is guessed: a table is exported or erased only because you declared it.
:::

:::note
Version 0.2.0 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.4 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

:::note[Not legal advice]
The package gives you the tools: exports, erasures, consent records and retention. Whether your app complies with a law depends on what you declare as personal data, why you keep it and for how long. Those are your decisions (ask a lawyer); the package can't make them for you.
:::

## What you get

- People can download a copy of their personal data, encrypted and for them only.
- People can ask for their data to be erased, after a cooling-off period, with an audit trail that holds no personal data.
- Consent purposes, with a history of every grant and withdrawal.
- Retention rules that delete old personal data on a schedule.

## The smallest example

Add privacy to an existing app and create its tables:

```bash
node strut add privacy
node strut migrate
```

**What you'll see:** the package installed and these changes to your app:

- `config/privacy.ts`, the settings, registered in `config/index.ts`;
- `app/providers/privacy-sources.provider.ts`, where you declare your personal data. It starts with one **source** (a named place that holds personal data): `account`, the `users` table;
- `app/policies/privacy-request.policy.ts`, which decides who may handle requests for other people. It says **nobody** until you change it;
- the `create_privacy_tables` migration, which `migrate` runs. It creates `privacy_requests`, `privacy_consents` and `privacy_audit` as **internal** tables, so they never get an API or a screen of their own. In an app with teams, each table gets the team column (and row-level security on PostgreSQL), and the installer says `Tenancy is on: the privacy tables get a tenant column (and row-level security on PostgreSQL).`;
- `PRIVACY_ENABLED=true`, `PRIVACY_EXPORT_DISK=local` and `PRIVACY_COOLING_OFF_HOURS=72` in `.env` and `.env.example`;
- `PrivacyServiceProvider` and your `PrivacySourcesProvider` in `bootstrap/providers.ts`.

The installer ends with what's left to do:

```text
Run `node strut migrate` to create the privacy tables.
Declare every table that holds personal data in app/providers/privacy-sources.provider.ts, then check `node strut privacy:sources`.
Decide who administers requests in app/policies/privacy-request.policy.ts, and declare consent purposes in config/privacy.ts.
This package is not legal advice: retention periods, lawful bases and what you keep are your decisions.
```

Running it twice changes nothing: it never overwrites a file you already have.

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/privacy` followed by `node strut install:privacy` does the same.
:::

### What it needs from your app

- **A queue.** Exports are built by a queued job (`privacy.export`) and erasures run as one (`privacy.erase`). Run `node strut queue:work` beside your app (see [Queues](../queues/)).
- **The scheduler.** `privacy:process` runs every 15 minutes and picks up anything the queue didn't run; `privacy:prune` runs daily. Both only run when `node strut schedule:run` runs every minute (see [Scheduling](../scheduling/)).
- **A mailer.** Confirmation codes are mailed to the person who asks, so `MAIL_MAILER` must reach real inboxes outside development (see [Mail](../mail/)).
- **A private storage disk.** Exports are written encrypted to `exports.disk` (the `local` disk by default). A public disk stops the app at start-up (see [Storage](../storage/)).

## Declaring where personal data lives

A **source** says three things: where the data is, how to find one person's rows, and what erasure does to them. The installer's file declares the account. Add one source for every other table that holds data about a person. This app has a `posts` table whose `author_id` points at the user:

```ts title="app/providers/privacy-sources.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { PrivacyRegistryToken, tableSource } from '@strutvane/privacy'

export class PrivacySourcesProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(PrivacyRegistryToken).register(
      // The posts the user wrote. Erasure deletes them; tables that point at users come before the account.
      tableSource({
        name: 'posts',
        description: 'The posts you wrote.',
        table: 'posts',
        match: (user) => ({ author_id: user.id }),
        columns: ['id', 'title', 'slug', 'body', 'status', 'created_at'],
        erase: { strategy: 'delete' },
      }),
      // The account itself, deleted last. Only the listed columns are exported.
      tableSource({
        name: 'account',
        description: 'Your account: name, email address and settings.',
        table: 'users',
        scope: 'global',
        order: 1000,
        match: (user) => ({ id: user.id }),
        columns: ['id', 'name', 'email', 'email_verified_at'],
        erase: { strategy: 'delete' },
      }),
    )
  }
}
```

Then check what's registered:

```bash
node strut privacy:sources
```

**What you'll see** (something like this): every source in erasure order, including the package's own two (your consent history and your privacy requests):

```text
Source            Scope   Erasure       Retention  Description
posts             tenant  delete        -          The posts you wrote.
privacy.consents  tenant  pseudonymise  -          Your consent choices: what you agreed to or withdrew, and when.
privacy.requests  tenant  retain        -          Your privacy requests (exports and erasures) and their status.
account           global  delete        -          Your account: name, email address and settings.
```

### What erasure does to a source

Every source must say what erasure does, because a missing rule found on the day someone asks would be too late. A source without one is refused when it's defined.

| Strategy | What happens |
|---|---|
| `delete` | The matching rows are deleted |
| `anonymise` | `set` replaces the personal columns with fixed values; the row stays, but no longer points at anyone |
| `pseudonymise` | The listed `columns` get the user's **pseudonym**, a keyed code derived from `APP_KEY`: rows stay linked to each other, not to the person |
| `retain` | The rows are kept, for the `reason` you give. The reason appears in the export and the erasure report |

```ts title="app/providers/privacy-sources.provider.ts (more sources)"
// Keep the row, but no longer about anyone.
tableSource({
  name: 'orders',
  table: 'orders',
  match: (user) => ({ customer_id: user.id }),
  erase: { strategy: 'anonymise', set: { customer_name: '[erased]', customer_email: null } },
}),
// Data you must keep: say why.
tableSource({
  name: 'invoices',
  table: 'invoices',
  match: (user) => ({ customer_id: user.id }),
  erase: { strategy: 'retain', reason: 'Invoices are kept for 10 years under tax law.' },
}),
// The framework's in-app notifications.
tableSource({
  name: 'notifications',
  table: 'notifications',
  match: (user) => ({ notifiable_type: 'users', notifiable_id: user.id }),
  erase: { strategy: 'delete' },
}),
```

### The `tableSource` options

| Option | Default | What it does |
|---|---|---|
| `name` | required | Unique: lowercase letters, digits, `_`, `.` and `-`. It's the key in the export and the report |
| `description` | empty | What the data is, in words the person understands (shown in the export) |
| `table` | required | The table name |
| `match(user)` | required | The columns that pick out the person's rows: 1 to 8 columns, each equal to a value. Values are always bound as parameters |
| `columns` | everything the model would show | The columns that go into the export |
| `scope` | `tenant` | `tenant` runs inside the request's team; `global` runs outside any team (for tables with no team column, such as `users`) |
| `order` | `100` | Erasure order, lowest first. Put the account last, and tables that point at it with a foreign key before it |
| `key` | `id` | The column used to read rows in a stable order, page by page |
| `maxRows` | `10000` | The most rows one export takes from this table; more fails the export instead of cutting it short |
| `erase` | required | One of the four strategies above |
| `retention` | none | `{ column, days, unit }`: rows older than `days` are deleted by `privacy:prune`, for everyone. `unit` is `ms`, `seconds` or `date`, the way the column stores time |

A few rules, and why:

- **Columns marked `.hidden()` or `.secret()` in the migration are never exported**, so password hashes stay out. A `hidden` list on your model class is **not** seen here, so list `columns` for any table that holds secrets (the installer's `account` source does).
- **Erasure runs direct `DELETE` and `UPDATE` statements**, not model saves, so no model events fire. An activity log listening to `post.updated` would otherwise store the erased values as the "before" side.
- **In an app with teams, a `tenant` source over a table with no team column is refused when it runs**, because it would reach every team's rows. Give it `scope: 'global'`.

### Data that isn't in a table

For anything else (an outside service, a search index), write the source yourself with `definePrivacySource`. `collect` returns plain JSON data about the person; `erase.run` erases it and must be safe to run twice:

```ts title="app/providers/privacy-sources.provider.ts (a custom source)"
import { definePrivacySource } from '@strutvane/privacy'

// Register it with the others: app.make(PrivacyRegistryToken).register(newsletterList, …)
export const newsletterList = definePrivacySource({
  name: 'newsletter-list',
  description: 'Your entry on our newsletter mailing list.',
  scope: 'global',
  collect: async (user, ctx) => {
    const response = await fetch(`https://lists.example.com/members/${user.id}`, { signal: ctx.signal })
    return response.ok ? await response.json() : null
  },
  erase: {
    strategy: 'delete',
    run: async (user, ctx) => {
      await fetch(`https://lists.example.com/members/${user.id}`, { method: 'DELETE', signal: ctx.signal })
    },
  },
})
```

`ctx.signal` is aborted when the source's time is up (`exports.sourceTimeoutSeconds`), so pass it on. A custom source with `scope: 'tenant'` must keep to `ctx.tenantId` itself.

## Exports: a copy of someone's data

There's no screen in 0.1: your app calls the API, under `/api/privacy`, for the signed-in user. Every route uses your app's API middleware, so a browser with a session cookie sends the CSRF token too (see [CSRF protection](../csrf/)).

**Step 1: ask.** The body names only the kind, never a user, because a person can only ask about themselves:

```http
POST /api/privacy/requests
Content-Type: application/json

{ "kind": "export" }
```

**What you'll see** (`202`, something like this). A 10-character code goes to the user's email address:

```json
{"data":{"id":"1","kind":"export","status":"awaiting_confirmation","requested_by":"self","requested_at":"2026-12-28T10:00:00.000Z","confirmed_at":null,"scheduled_for":null,"finished_at":null,"expires_at":null,"downloaded_at":null,"report":null}}
```

The mail says `Confirm your personal data export` and holds the code, which expires after 30 minutes. Why a code? An export is everything about a person, so a stolen session alone must not be enough.

**Step 2: confirm** with the code from the mail (spaces, dashes and lowercase letters don't matter):

```http
POST /api/privacy/requests/1/confirm
Content-Type: application/json

{ "code": "K7Q2M9XC4D" }
```

The request becomes `pending`, and the queue builds the export: every source is asked about this user only, the result is one JSON document, encrypted with your app key and stored on the private disk. The user gets an in-app notification ("Your data export is ready").

**Step 3: download.** While the export is `ready`, `GET /api/privacy/requests/1` adds a `download_url`:

```json
{"data":{"id":"1","kind":"export","status":"ready","requested_by":"self","requested_at":"2026-12-28T10:00:00.000Z","confirmed_at":"2026-12-28T10:02:00.000Z","scheduled_for":null,"finished_at":"2026-12-28T10:02:01.000Z","expires_at":"2026-12-31T10:02:01.000Z","downloaded_at":null,"report":{"sources":[{"name":"posts","status":"exported"},{"name":"privacy.consents","status":"exported"},{"name":"privacy.requests","status":"exported"},{"name":"account","status":"exported"}]},"download_url":"/api/privacy/requests/1/download?expires=…&signature=…"}}
```

Opening that link returns the file `personal-data-<date>.json`, something like this (shortened):

```json
{
  "format": "strutvane.privacy.export/1",
  "generated_at": "2026-12-28T10:02:00.000Z",
  "subject": { "type": "user", "id": "1" },
  "tenants": [],
  "sources": {
    "posts": { "description": "The posts you wrote.", "scope": "tenant", "data": [{ "id": 4, "title": "Hello world", "slug": "hello-world", "body": "…", "status": "published", "created_at": "2026-12-20T09:00:00.000Z" }] },
    "privacy.consents": { "description": "Your consent choices: what you agreed to or withdrew, and when.", "scope": "tenant", "data": [] },
    "privacy.requests": { "description": "Your privacy requests (exports and erasures) and their status.", "scope": "tenant", "data": [{ "id": "1", "kind": "export", "status": "running", "requested_by": "self", "requested_at": "2026-12-28T10:00:00.000Z", "finished_at": null }], "retained": "The record of each privacy request is kept as proof that it was handled; your user id is removed from it when the erasure completes, only a pseudonym stays." },
    "account": { "description": "Your account: name, email address and settings.", "scope": "global", "data": [{ "id": 1, "name": "Ada", "email": "ada@example.com", "email_verified_at": null }] }
  }
}
```

The download link is strict on purpose, because the file is someone's whole personal record:

- it works for **10 minutes** (`exports.linkMinutes`) and only for that request;
- only the signed-in person the data is about may use it (not even an admin who asked for it);
- it works **once**: the first download deletes the file, and the request becomes `downloaded`. A ready export nobody downloads is deleted after **72 hours** (`exports.keepHours`).

:::caution[One download only]
If the download breaks halfway, the file is already gone. Ask for a new export.
:::

**When a source fails:** a source that throws, takes longer than `exports.sourceTimeoutSeconds`, or returns something that isn't plain data fails the whole export, because a partial copy must never be handed over as "your data". The package tries again (up to 3 runs, a few minutes apart), then marks the request `failed`, with the source's name and an error code in `report`. An export bigger than `exports.maxBytes` (25 MiB) fails the same way, and nothing is stored.

## Erasures: deleting someone's data

**Step 1: ask** with `{ "kind": "erasure" }`, exactly like an export. A code is mailed (subject `Confirm the erasure of personal data`).

**Step 2: confirm** with the code. Five wrong codes cancel the request, and codes expire after 30 minutes.

**What you'll see** (something like this): the erasure is **scheduled**, not run, 72 hours later:

```json
{"data":{"id":"2","kind":"erasure","status":"scheduled","requested_by":"self","requested_at":"2026-12-28T11:00:00.000Z","confirmed_at":"2026-12-28T11:03:00.000Z","scheduled_for":"2026-12-31T11:03:00.000Z","finished_at":null,"expires_at":null,"downloaded_at":null,"report":null}}
```

The user gets a notification ("Your data will be erased"). This waiting time, the **cooling-off period** (`erasure.coolingOffHours`), gives them the chance to change their mind:

```http
POST /api/privacy/requests/2/cancel
```

**Step 3: the erasure runs.** When the time comes, every source erases in `order`, each in its own database transaction. When all of them succeed, the package also:

- cancels the person's open exports and deletes their files, so no copy outlives the erasure;
- removes their user id from their privacy requests (only the pseudonym stays);
- pseudonymises their consent records, so the proof of consent survives without naming them;
- writes `erasure.completed` to the audit trail, and the request becomes `completed`, with a report like `{"sources":[{"name":"posts","status":"erased","strategy":"delete","count":3}, …]}`.

:::danger[Erasure can't be undone]
Once an erasure starts running, it can't be cancelled, and the data its sources delete is gone. There's no rollback across sources: each one commits on its own. If one source fails, the others still run, the request reports a **partial erasure** (never "completed") and is retried; after 3 runs it is `failed` for an admin to look at. Test your sources on a copy of your data before you go live, and keep `coolingOffHours` above `0` so people can cancel.
:::

### Confirming with your own "signed in again" check

Instead of a mailed code, both kinds can use your app's own re-authentication check (for example "the user typed their password again in the last 15 minutes"). Set `confirmation: 'reauth'` in `config/privacy.ts` (under `exports`, `erasure`, or both) and bind the check in a provider's `register()`. Only a literal `true` confirms:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { PrivacyReauthToken } from '@strutvane/privacy'

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.value(PrivacyReauthToken, {
      recentlyAuthenticated: async (ctx) => {
        // Return true only when this request's user re-entered their password recently.
        void ctx
        return false
      },
    })
  }
}
```

The check itself is yours to write: `@strutvane/privacy` ships none, because an add-on never imports another add-on, so it can't read `@strutvane/auth`'s session. Any answer other than a literal `true`, or a check that throws, refuses the request with `privacy_reauth_required`.

With `reauth`, there's no separate confirm step: the check runs when the request is made, before anything is written, and answers `403` when it isn't `true`. An erasure is then scheduled at once (the cooling-off period still applies), and an export goes straight to the queue. An export confirmed this way asks the check again on download, which makes `reauth` the stronger choice when your app has such a check. With `reauth` and nothing bound, the app stops at start-up.

## Consent

Declare the things people can agree to in `config/privacy.ts`. Each **purpose** has a version: change it when the wording changes, and earlier grants stop counting, so people are asked again.

```ts title="config/privacy.ts (excerpt)"
consent: {
  purposes: {
    newsletter: { version: '2026-12', description: 'Product news by email' },
  },
},
```

The signed-in user reads and changes their choices through the API:

```http
PUT /api/privacy/consents/newsletter
Content-Type: application/json

{ "granted": true }
```

**What you'll see** (something like this). `GET /api/privacy/consents` lists every purpose the same way:

```json
{"data":{"purpose":"newsletter","description":"Product news by email","version":"2026-12","granted":true,"current":true,"recorded_at":"2026-12-28T12:00:00.000Z","recorded_version":"2026-12"}}
```

Every change is a new record (the history is never edited), so you can show when someone agreed or withdrew. An unknown purpose answers `404`.

In your own code, ask the service before you act. `hasConsent()` is `true` only for a grant of the purpose's current version:

```ts title="app/http/controllers/newsletter.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { type PrivacyService, PrivacyToken } from '@strutvane/privacy'

export class NewsletterController extends Controller {
  static readonly inject = [PrivacyToken] as const
  readonly #privacy: PrivacyService

  constructor(privacy: PrivacyService) {
    super()
    this.#privacy = privacy
  }

  async status(ctx: HttpContext): Promise<Response> {
    const subscribed = await this.#privacy.hasConsent(ctx.user, 'newsletter')
    return ctx.json({ data: { subscribed } })
  }
}
```

To react when someone changes their mind (stop a mailing list), listen to `privacy.consent.changed`:

```ts title="app/listeners/sync-newsletter-consent.listener.ts"
import type { ConsentChangedPayload } from '@strutvane/privacy'
import { Log } from '@strutvane/framework/facades'

/** Notes every newsletter consent change; replace the log line with your mailing-list call. */
export class SyncNewsletterConsent {
  static readonly event = 'privacy.consent.changed'

  handle(payload: unknown): void {
    const change = payload as ConsentChangedPayload
    if (change.purpose === 'newsletter') Log.info('Newsletter consent changed', { granted: change.granted })
  }
}
```

The package also emits `privacy.request.changed` (`{ requestId, kind, status }`) when a request changes status.

## Retention

A source can carry a retention rule: `privacy:prune` deletes its rows older than `days`, for every user. Here, posts are kept for two years after they were written:

```ts title="app/providers/privacy-sources.provider.ts (excerpt)"
tableSource({
  name: 'posts',
  table: 'posts',
  match: (user) => ({ author_id: user.id }),
  erase: { strategy: 'delete' },
  retention: { column: 'created_at', days: 730, unit: 'date' },
}),
```

`retention.sources` in `config/privacy.ts` overrides a source's days, and `null` turns its rule off. `privacy:prune` also deletes ready exports past their time, cancels erasures whose code expired unconfirmed, and deletes finished requests after `retention.requestsDays` (365). It's scheduled daily; you can run it yourself:

```bash
node strut privacy:prune
```

**What you'll see** (something like this):

```text
Pruned 12 source record(s), 0 expired export(s), 1 expired confirmation(s) and 0 old request(s).
```

:::caution[Retention deletes for everyone]
A retention rule deletes every row older than the cutoff, whoever it belongs to. Check the column and the unit before the first scheduled run.
:::

## The commands

| Command | What it does |
|---|---|
| `node strut privacy:sources` | Lists every registered source: scope, erasure strategy, retention, description |
| `node strut privacy:process` | Runs due exports and erasures the queue didn't run (a stopped worker, an outage). Scheduled every 15 minutes |
| `node strut privacy:prune` | Applies retention (above). Scheduled daily |
| `node strut privacy:audit-verify` | Checks the audit trail (below) |

`privacy:process`, `privacy:prune` and `privacy:audit-verify` take `--tenant=<uuid>`, which you can repeat. You need it in an app with teams, because the privacy tables are kept per team ([below](#in-an-app-with-teams)).

### The audit trail

`privacy_audit` records every step (`request.created`, `request.confirmed`, `request.cancelled`, `export.completed`, `export.failed`, `export.downloaded`, `export.expired`, `erasure.completed`, `erasure.failed`) with pseudonyms and counts only, never personal data. Each row is chained to the one before it with a keyed hash, so an edited, deleted or reordered row shows:

```bash
node strut privacy:audit-verify
```

**What you'll see** (something like this):

```text
The audit chain is intact: 42 row(s), head 42 9f2c…. Keep the head elsewhere: a shorter chain also verifies.
```

A broken chain prints `The audit chain is broken at row 7 (hash): rows were changed, removed or reordered.` and exits with code 3. Rows cut off the **end** leave a shorter chain that still checks out, which is why the command prints the head: write it down somewhere else (a ticket, logs kept off the server) and compare. On PostgreSQL, grant your app's database role `INSERT` but not `UPDATE` or `DELETE` on `privacy_audit`.

To find one person's records, an auditor computes their pseudonym: `app.make(PrivacyToken).privacyRef('user', '42')`.

## The admin side

Someone who handles requests for other people (a privacy officer answering an email) uses `/api/privacy/admin/requests`, once your policy allows it. The installer's policy denies everyone. This one lets users with the `privacy-officer` role in, in an app **without** teams:

```ts title="app/policies/privacy-request.policy.ts"
import type { AuthUser } from '@strutvane/framework'

interface CreateContext {
  readonly kind: 'export' | 'erasure'
  readonly userId: string
}

const isOfficer = (user: AuthUser | null): boolean => (user?.roles ?? []).includes('privacy-officer')

export default class PrivacyRequestPolicy {
  /** List and read requests (statuses and reports; never data or download links). */
  viewAny(user: AuthUser | null): boolean {
    return isOfficer(user)
  }

  /** File a request for someone. In an app with teams, also check that userId is in the officer's team. */
  create(user: AuthUser | null, context: CreateContext): boolean {
    void context
    return isOfficer(user)
  }

  /** Cancel a request before it runs. */
  cancel(user: AuthUser | null, context: { readonly request: object }): boolean {
    void context
    return isOfficer(user)
  }
}
```

| Request | Needs |
|---|---|
| `GET /api/privacy/admin/requests?status=&cursor=&limit=` | `viewAny`. `limit` is 1 to 100 (default 25); the answer has `next_cursor` |
| `GET /api/privacy/admin/requests/{id}` | `viewAny` |
| `POST /api/privacy/admin/requests` `{ "kind": "erasure", "user_id": "42" }` | `create` |
| `POST /api/privacy/admin/requests/{id}/confirm` `{ "code": "…" }` | the admin who asked, with `viewAny` and `create` |
| `POST /api/privacy/admin/requests/{id}/cancel` | `cancel` |

An admin's request works like the user's own: the code goes to the **admin's** address, and an erasure still waits for the cooling-off period. An export an admin asked for can only be downloaded by the person it's about. The admin views add `user: { "type": "user", "id": "42" }`, but never data or a download link.

## Who sees what

- **Signed out:** every route answers `401`.
- **Only your own requests:** no self-service route takes a user from the body. Another user's request, another team's and one that doesn't exist all answer the same `404`, so nobody can probe ids.
- **One open request per kind:** a second export while one is open answers `409 privacy_request_open`.
- **Rate limits per user:** 5 per hour for creating, confirming, cancelling and downloading together, and 30 consent changes per minute (`rateLimits`). Past the limit: `429` with `Retry-After`.
- **Strict bodies:** JSON only, at most 4 KiB, and unknown members are refused with `422`.
- **At rest:** exports are encrypted with keys derived from `APP_KEY`, on a private disk. Answers are never cached (`Cache-Control: no-store`).
- **Logs** carry error names, codes and request ids, never messages or data, because a database error can quote personal data.

### In an app with teams

Requests, consents and the audit trail are kept per team. `tenant` sources run inside the team the request was made in; `global` sources (like `users`) run only for a person's own request, so a team admin can never erase an account that may belong to other teams too.

If your users belong to several teams, bind `PrivacyTenantsToken` so a person's own export or erasure covers all of them:

```ts title="app/providers/app.provider.ts (excerpt)"
import { PrivacyTenantsToken } from '@strutvane/privacy'

// in register(app):
app.container.value(PrivacyTenantsToken, {
  // Return the team ids (UUIDs) this user belongs to, from your own memberships table.
  tenantsOf: async (user) => {
    void user
    return []
  },
})
```

The framework can't list teams yet, so with teams on, `privacy:process` isn't scheduled for you and the scheduled `privacy:prune` covers global sources only. The app warns at start-up until you schedule both per team:

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule.command('privacy:process', ['--tenant=6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f']).everyFifteenMinutes()
  schedule.command('privacy:prune', ['--tenant=6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f']).daily()
})
```

## Configuration

`config/privacy.ts` holds the settings. Every key is checked at start-up, and an unknown key stops the app, because a typo in a privacy setting (`coolingOff`) must never fall back to something you didn't mean.

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `PRIVACY_ENABLED`, else `true` | Serve the API and run the jobs. `false`: no routes, no jobs |
| `path` | `/api/privacy` | Where the API lives |
| `users` | `{ type: 'user', table: 'users', emailColumn: 'email' }` | Who can file requests, and where their email address is (for codes) |
| `exports.disk` | `PRIVACY_EXPORT_DISK`, else `local` | The private disk exports go to. A disk with public visibility or a `url` stops the app |
| `exports.confirmation` | `code` | `code` (mailed), `reauth` (your check) or `none` |
| `exports.linkMinutes` | `10` | How long a download link works (1 to 60) |
| `exports.keepHours` | `72` | How long a ready export is kept (1 to 720) |
| `exports.maxBytes` | 25 MiB | The largest export (up to 512 MiB) |
| `exports.sourceTimeoutSeconds` | `60` | The longest one source may take, for exports and erasures (1 to 600) |
| `erasure.confirmation` | `code` | `code` or `reauth` |
| `erasure.codeMinutes` | `30` | How long a mailed code works, for both kinds (5 to 1440) |
| `erasure.maxAttempts` | `5` | Wrong codes before the request is cancelled, for both kinds (1 to 10) |
| `erasure.coolingOffHours` | `PRIVACY_COOLING_OFF_HOURS`, else `72` | Hours between confirming and erasing (0 to 720; `0` runs at once) |
| `erasure.mailer` | the default mailer | The mailer codes are sent with |
| `consent.purposes` | `{}` | `{ name: { version, description } }`, at most 50 |
| `retention.requestsDays` | `365` | Days a finished request is kept |
| `retention.sources` | `{}` | Days per source, overriding its own rule (`null` turns it off) |
| `notifications.via` | `['database']` | Channels for "export ready", "erasure scheduled" and "request cancelled" (`[]` for none) |
| `rateLimits` | `{ requests: 5, consents: 30 }` | Per user: requests per hour, consent changes per minute |
| `adminPolicy` | `PrivacyRequest` | The policy the admin side asks (not in the installed file) |
| `maxBodyBytes` | `4096` | The largest request body (1024 to 65536; not in the installed file) |
| `messages` | `{}` | Your own wording for any `privacy.*` message, for example to translate it |

| `.env` key | Written as | What it sets |
|---|---|---|
| `PRIVACY_ENABLED` | `true` | `enabled` |
| `PRIVACY_EXPORT_DISK` | `local` | `exports.disk` |
| `PRIVACY_COOLING_OFF_HOURS` | `72` | `erasure.coolingOffHours` |

### Request statuses

| Status | Meaning |
|---|---|
| `awaiting_confirmation` | Waiting for the code (or your re-authentication check) |
| `pending` | An export waiting for the queue |
| `running` | Being built or erased right now |
| `ready` | An export waiting to be downloaded |
| `downloaded`, `expired` | An export that was downloaded, or deleted unused |
| `scheduled` | A confirmed erasure waiting out the cooling-off period |
| `completed` | An erasure that finished |
| `failed`, `cancelled` | Gave up after 3 runs, or was cancelled |

:::caution[Limits of 0.1]
- **No screens yet:** no "Download my data" or "Delete my account" pages, no admin page and no cookie banner. Your app calls the API.
- **One JSON document:** files the person uploaded aren't inside the export.
- **Sources are declared by hand:** there's no list generated from column markers, and no warning when a new personal column has no source.
- **No encryption-key-per-person erasure, and no legal holds** beyond the `retain` strategy.
- **Teams:** the commands need `--tenant` for each team, because the framework can't list teams yet.
:::

## Removing it

```bash
node strut remove privacy
```

**What you'll see:** the providers, the `config/index.ts` entry and the three `.env` keys removed. Everything else is kept on purpose, and the remover says so: `config/privacy.ts`, the policy, the sources provider, the migration and the tables, because deleting consent proofs and the audit trail must be your decision, never a side effect. `app/providers/privacy-sources.provider.ts` still imports `@strutvane/privacy`: delete it before `npm run typecheck`.

## Common mistakes

### Asking for a request answers 503

```text
Privacy requests are not available right now. The error was logged.
```

**Why:** the confirmation code couldn't be mailed (no mailer, or the user has no address in `users.emailColumn`). Without the code nobody could confirm, so the request is cancelled at once.

**Fix:** set up a mailer and check the column:

```ini title=".env"
MAIL_MAILER=smtp
```

Run `node strut mail:test you@example.com` to check it (see [Mail](../mail/)). In development the `log` mailer works: the code appears in the log.

### I get "A request of this kind is already open"

```text
A request of this kind is already open (request 1). Wait for it to finish, or cancel it.
```

**Why:** a person can have one open export and one open erasure at a time, so two clicks never make two copies.

**Fix:** wait for request 1, or cancel it first:

```http
POST /api/privacy/requests/1/cancel
```

### The download link answers 410

```text
This export was already downloaded or has expired. Ask for a new export.
```

**Why:** a link works once, and a ready export is deleted after `exports.keepHours`. A link preview or a second tab may have used it up. (An old link answers `403` with `This download link is not valid any more. Open the request again for a new link.`: `GET /api/privacy/requests/1` gives a fresh one while the export is still ready.)

**Fix:** ask for a new export with `{ "kind": "export" }`.

### `privacy:prune` fails in my app with teams

```text
config/privacy.ts: the privacy tables are kept per tenant: name the tenants with --tenant=<uuid> (repeatable)
```

**Why:** with teams on, the privacy tables are per team, and the framework can't list teams yet.

**Fix:** name each team:

```bash
node strut privacy:prune --tenant=6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f
```

### The app won't start after I set `confirmation: 'reauth'`

```text
config/privacy.ts: confirmation is 'reauth', but nothing is bound to PrivacyReauthToken: bind your re-authentication check in a provider's register(), or use confirmation: 'code'
```

**Why:** with `reauth`, the package asks your check before anything is confirmed, and failing at start-up is safer than an erasure nobody can confirm.

**Fix:** bind `PrivacyReauthToken` as shown in [Confirming with your own "signed in again" check](#confirming-with-your-own-signed-in-again-check), or go back to `confirmation: 'code'`.

## Links

- npm: [@strutvane/privacy](https://www.npmjs.com/package/@strutvane/privacy)
- Repository: [vishwajit-vm/strutvane-privacy](https://github.com/vishwajit-vm/strutvane-privacy)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-privacy/blob/main/CHANGELOG.md)

## Next steps

- [Queues](../queues/): the worker that builds exports and runs erasures.
- [Tenancy](../tenancy/): how teams keep their data apart, which the privacy tables follow.
- [Authorization](../authorization/): policies, which decide who handles requests for others.
- [@strutvane/privacy](../packages/privacy/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.2.0 (2027-01-01)

- Erasure and export now reach what other packages keep about a person, through two new hooks (`privacy.collect` and `privacy.erase`).
- `privacy:process` and `privacy:audit-verify` without `--tenant` in a teams app are clear usage errors with the fix.
- The README explains what an erasure leaves behind. Works with framework 0.7 as well.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- The `privacy:*` commands work now, so the scheduled processing and clean-up really run.
- **Teams apps** get the team column, and a confirmed export no longer stays "pending" forever there.

### 0.1.0 (2026-12-29)

- First release: data export, erasure with a cooling-off period, consent, retention and an audit chain. Not legal advice.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-privacy/blob/main/CHANGELOG.md).
