---
title: Upgrade Guide
description: Move an app to the newest Strutvane line, one step at a time. Every change that can affect you, how likely it is, what to do, and why it changed.
---

This guide walks you from one Strutvane line to the next. Each change says how likely it is to affect you, what to do, and why it changed. The newest move, **0.7 to 0.8**, comes first; since 2027-01-02 auth, ui and every add-on have releases that accept framework 0.8, so every app can make it. The moves from 0.6 to 0.7, 0.5 to 0.6, 0.4 to 0.5, 0.3 to 0.4 and 0.2 to 0.3 are further down, for apps that are a line or two behind: do them in order.

:::tip[In short]
Move `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui` and your design to the new range **together**, run `npm install`, then run `node strut migrate`.
Work from the top of each section: high impact first.
:::

## Upgrading to 0.8 from 0.7

#### Estimated upgrade time: about 10 minutes for a typical app

0.8 adds a lot and breaks little: new API routes are opt-in, and file storage gains many operations. Two things can affect a running app: **local files get tighter permissions**, and the generated API **answers nested includes, `*` and counts** by default, behind your policies.

:::note[Which releases accept 0.8]
On 2027-01-02 `@strutvane/auth` 0.5.11, `@strutvane/ui` 0.6.3 and **every add-on** got a release that accepts framework 0.8, in both places that count:

- their npm peer range, so `npm install` puts them next to framework `^0.8.0`;
- their `strutvane.compat` (ui has none, and a first-party package needs none), so the 0.8 command line loads them.

Each one is a patch inside the line you already have, so `npm update` finds it. The three designs had no new release: they work in a 0.8 app, with two small catches described in [Designs on framework 0.8](#designs-on-framework-08).
:::

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Check that every Strutvane package in your `package.json` has a release that accepts framework 0.8: `npm view @strutvane/<name> peerDependencies` lists the range.
3. If another account on the server reads your `storage/` folder (a backup agent, a second service), read [Local files get tighter permissions](#local-files-get-tighter-permissions) first.
4. Read [What's new in Strutvane 0.8](../releases/#whats-new-in-strutvane-08) for the big picture.

### High impact changes in 0.8

- [Move the framework to 0.8](#move-the-framework-to-08)

### Medium impact changes in 0.8

- [Update your add-ons to a release that accepts 0.8](#update-your-add-ons-to-a-release-that-accepts-08)
- [Local files get tighter permissions](#local-files-get-tighter-permissions)
- [Nested includes, `*` and counts are on by default](#nested-includes--and-counts-are-on-by-default)

### Low impact changes in 0.8

- [Designs on framework 0.8](#designs-on-framework-08)
- [Storage messages name `@strutvane/storage`](#storage-messages-name-strutvanestorage)
- [For add-on authors: widen the range, and disk drivers](#for-add-on-authors-widen-the-range-and-disk-drivers)

---

### Move the framework to 0.8

**Likelihood of impact: High**

**What changed.** `@strutvane/framework` moved to the 0.8 line. A `^0.7.0` range never picks up 0.8 by itself. Auth and ui didn't need a new line, but they need a release that **accepts** 0.8: **auth 0.5.11** and **ui 0.6.3**.

**Why.** 0.8 adds new public routes, options and exports (the API extras, related data and the storage operations), so it's a new line, even though nothing changes for an existing app until it opts in.

**Who is affected.** Every 0.7 app. Change these ranges in `package.json` at the same time:

```json title="package.json (excerpt)"
{
  "dependencies": {
    "@strutvane/framework": "^0.8.0",
    "@strutvane/auth": "^0.5.11",
    "@strutvane/ui": "^0.6.3"
  }
}
```

Keep your design's range as it is (Crisp `^0.5.2`, Strata `^0.5.3` or Vivid `^0.6.0`). Then take the add-on releases that accept 0.8, install, and refresh the generated files:

```bash
# the newest release inside each line you already have, add-ons included
npm update
npm install
node strut migrate
```

**What you'll see:** npm installs framework 0.8.0, auth 0.5.11 and ui 0.6.3 (on 2027-01-02), and `migrate` says there is nothing to migrate. No route is added and no generated file changes until you turn on an extra. If npm stops with `ERESOLVE` naming an add-on, that add-on is still on a release made for 0.7: see [Update your add-ons](#update-your-add-ons-to-a-release-that-accepts-08).

### Update your add-ons to a release that accepts 0.8

**Likelihood of impact: Medium**

**What changed.** Every add-on on npm has a release that accepts framework 0.8. Each one is a patch inside the line that accepted 0.7, so `npm update` finds them all. Only backup's also changes something you can see: the `config/backup.ts` file it writes names the cloud-disk add-on `@strutvane/storage` (it was `@strutvane/files`, never released). The others change nothing else.

The lowest release of each add-on that accepts 0.8:

| Add-on | Accepts 0.8 from | Add-on | Accepts 0.8 from |
|---|---|---|---|
| activity-log | 0.1.5 | media-library | 0.1.6 |
| agent-tools | 0.1.3 | notification-channels | 0.1.4 |
| api-explorer | 0.1.6 | oauth-server | 0.1.4 |
| backup | 0.1.4 | observability | 0.1.6 |
| charts | 0.3.1 | pdf | 0.1.5 |
| comments | 0.1.4 | privacy | 0.2.1 |
| dashboards | 0.3.5 | queue-dashboard | 0.1.4 |
| feature-flags | 0.1.4 | redis | 0.2.5 |
| form-builder | 0.1.3 | search | 0.2.3 |
| health | 0.2.4 | settings | 0.1.4 |
| import-export | 0.2.1 | social-login | 0.3.5 |
| inspector | 0.2.5 | tags | 0.1.4 |
| log-viewer | 0.1.4 | translations | 0.1.3 |
| mail-templates | 0.1.4 | webhooks | 0.1.5 |
| | | workflows | 0.1.3 |

**Why.** The same rule as the core packages: an add-on runs only on framework lines it says it was tested against.

**Coming from an older add-on line?** If `package.json` still says `@strutvane/charts` `^0.2.0`, `@strutvane/import-export` `^0.1.0` or `@strutvane/privacy` `^0.1.0` (the ranges before 0.7), `npm update` can't reach the new line. Move them first, as [Upgrading to 0.7 from 0.6](#update-your-add-ons-to-a-release-that-accepts-07) explains:

```bash
npm install @strutvane/charts@^0.3.1 @strutvane/import-export@^0.2.1 @strutvane/privacy@^0.2.1
```

Install only the ones your app has.

### Designs on framework 0.8

**Likelihood of impact: Low**

**What changed.** Nothing in the designs. Crisp 0.5.2, Strata 0.5.3 and Vivid 0.6.0 depend on ui, not on the framework, so npm installs them next to framework 0.8, and your admin looks the same. Their list of framework lines (`strutvane.compat`) still stops at 0.7, though, and two commands read that list:

- `node strut doctor` prints a `framework-range` warning for each design;
- `node strut add` and `node strut remove` with a design's package name stop with `incompatible_package` (exit code 7).

**What to do.** Nothing for a running app. To add or switch a design, use `node strut design:use <name>`, which doesn't check that list; to take one out, `npm uninstall` it. The warning goes away once a design release lists 0.8. See [Designs](../designs/#upgrading-a-design).

### Local files get tighter permissions

**Likelihood of impact: Medium** (servers where another account reads `storage/`)

**What changed.** Local disks now set file modes by default: private files `0600` and private folders `0700` (only the app's own account can read them), public files `0644` and public folders `0755`. Files already on disk keep their modes until they are written again or their visibility changes.

**Why.** Private files are private: on a shared server, another account shouldn't be able to read your users' uploads.

**Who is affected.** Servers where another account reads the storage folder, such as a backup agent or a second service. Give that account a group, and open private files to the group:

```ts title="config/filesystems.ts (excerpt)"
local: { driver: 'local', root: 'storage/app/private', permissions: { file: { private: 0o640 }, dir: { private: 0o750 } } },
```

The app refuses to start with a mode anyone can write, or a private mode that gives anything to accounts outside the group. On Windows, modes only set the read-only flag, so nothing changes there. See [File Storage](../storage/#file-permissions-on-local-disks).

### Nested includes, `*` and counts are on by default

**Likelihood of impact: Medium** (public or partner APIs)

**What changed.** Every generated resource now answers `?include=orders.items`, `?include=*` and `?withCount=orders`. Each hop follows the related model's own policy (`viewAny`, its list scope, `view` and readable fields), and the costs are capped (two levels deep, 100 rows per parent, 5,000 rows in total, five counts).

**Why.** Screens and clients often need a record with its related rows in one request, and asking for them the safe way beats many small requests.

**Who is affected.** Apps whose API is used by outside clients that should not get these forms. Nothing opens that the policies don't allow, but to keep a resource without them, say so on its controller:

```ts title="app/http/controllers/customer.controller.ts"
import { ResourceController } from '@strutvane/framework'
import { Customer } from '../../models/customer.ts'

export class CustomerController extends ResourceController<typeof Customer> {
  protected readonly model: typeof Customer = Customer
  protected override readonly relatedQueries = false // *, nested paths and withCount answer 422
}
```

One-level includes keep working as before. A related model is reached by these forms only when its own API lists it under its policy alone (an `index` route, no `indexConstraints()` override); otherwise only admins get it that way. See [Related data](../crud/#related-data-nested-includes--related-lists-and-counts).

### Storage messages name `@strutvane/storage`

**Likelihood of impact: Low**

The cloud-disk add-on was renamed from `@strutvane/files` to `@strutvane/storage` before its first release. Framework 0.8 names it that way in the unknown-driver message, the `invalid_filesystems_config` hint and the `add` command's help. A script that matched the old name in those messages needs the new one. `@strutvane/storage` itself isn't on npm yet.

### For add-on authors: widen the range, and disk drivers

**Likelihood of impact: Low** (package authors only)

Widen your package's range in **both** places once it's tested on 0.8, so it installs next to 0.8 and the 0.8 command line loads it:

```json title="package.json (of an add-on)"
{
  "peerDependencies": { "@strutvane/framework": "^0.7.0 || ^0.8.0" },
  "strutvane": { "compat": "^0.7.0 || ^0.8.0" }
}
```

What's new for packages:

- **Disk drivers:** register one in your provider's `register()` with `app.make(StorageDriverRegistryToken).extend('gcs', factory)`; disks in `config/filesystems.ts` can then use it. New members of `StorageDisk` are optional: the framework falls back to the basic methods, and uses your disk's own `copy` and `move` when it has them.
- **API extras:** the extras have their own `ResourceExtraAction` type, so `Ability` and `ResourceAction` didn't change. `csvCell()` is exported for packages that write CSV themselves.
- **Manifest:** new optional capabilities (`options`, `count`, `bulkCreate`, `bulkUpdate`, `bulkDelete`, `trash`, `bulkRestore`, `forceDelete`), `limits` and `relationRoutes`. `manifestVersion` stays 1, so older clients ignore them.

## Upgrading to 0.7 from 0.6

#### Estimated upgrade time: about 15 minutes for a typical app

For most apps, 0.7 is a version bump. The change most likely to stop you: **outgoing requests now reach only ports 80 and 443** unless you allow more. If your app calls a partner or an internal service on another port (`:8080`, `:8443`…), read that section first. Everything else either adds something new or touches code that few apps write themselves, mostly tests.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Check that you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. Search your code for outgoing requests to a port other than 80 or 443: `Http` calls, `safeFetch`, and webhook or Slack log channels pointed at an address with a port.
4. Check that every add-on you use has a release that accepts 0.7 (the table [below](#update-your-add-ons-to-a-release-that-accepts-07)). On 2027-01-02 every add-on on npm has one.
5. Read [What's new in Strutvane 0.7](../releases/#whats-new-in-strutvane-07) for the big picture.

:::caution[New apps start on 0.5]
`npm create strutvane@latest` (installer 0.5.8) still writes the 0.5 ranges (`@strutvane/framework` `^0.5.7`, `@strutvane/ui` `^0.5.0`), so a brand-new app starts on framework 0.5.9 and ui 0.5.2. A fresh app can jump straight to the 0.7 ranges below. Before you deploy it, also read the 0.6 section's [production `https` `APP_URL`](#production-needs-an-https-app_url) change, because 0.6 and 0.7 both have it.
:::

### High impact changes in 0.7

- [Move the core packages to 0.7 together](#move-the-core-packages-to-07-together)
- [Outgoing requests reach ports 80 and 443 only](#outgoing-requests-reach-ports-80-and-443-only)

### Medium impact changes in 0.7

- [Update your add-ons to a release that accepts 0.7](#update-your-add-ons-to-a-release-that-accepts-07)
- [Coming from a 0.6 release before 0.6.3](#coming-from-a-06-release-before-063)

### Low impact changes in 0.7

- [Query events carry `startedAt` and `connection`](#query-events-carry-startedat-and-connection)
- [Row timestamps follow the app's clock](#row-timestamps-follow-the-apps-clock)
- [SQLite transactions, query listeners and MySQL row counts](#sqlite-transactions-query-listeners-and-mysql-row-counts)
- [The `resource.beforeWrite` type for renamed tables](#the-resourcebeforewrite-type-for-renamed-tables)
- [For add-on authors: more shared helpers](#for-add-on-authors-more-shared-helpers)

---

### Move the core packages to 0.7 together

**Likelihood of impact: High**

**What changed.** `@strutvane/framework` moved to the 0.7 line. A `^0.6.0` range never picks up 0.7 by itself. The other core packages didn't need a new line, but they need a release that **accepts** 0.7: **auth 0.5.10**, **ui 0.6.1** (0.6.3 is the newest), **Crisp 0.5.2**, **Strata 0.5.3** and **Vivid 0.6.0**.

**Why.** Each package says which framework lines it works with, in two places: its npm peer range (checked by `npm install`) and its `strutvane.compat` (checked by `node strut`, which refuses a package whose range doesn't include its version with `incompatible_package`, exit code 7). So a design that installs fine but doesn't list 0.7 would still have its commands refused.

**Who is affected.** Every 0.6 app.

Change these ranges in `package.json` at the same time:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.7.0",
    "@strutvane/auth": "^0.5.10",
    "@strutvane/ui": "^0.6.1",
    "@strutvane/design-crisp": "^0.5.2"
  }
}
```

Use `@strutvane/design-strata` `^0.5.3` or `@strutvane/design-vivid` `^0.6.0` instead of `design-crisp` if that's your design. Vivid 0.6 needs ui 0.6, so this is also the moment a Vivid app moves to ui 0.6. Then install and refresh the generated files:

```bash
npm install
node strut migrate
```

**What you'll see:** npm installs framework 0.7.1, auth 0.5.11, ui 0.6.3 and your design (the newest releases in those ranges on 2027-01-02), and `migrate` says there is nothing to migrate. If only some packages moved, npm stops with a peer dependency error instead; see [Common mistakes](#npm-says-a-peer-dependency-doesnt-match). Commit `package.json`, `package-lock.json` and the updated `.strutvane/` files together.

:::note[Going on to 0.8]
Framework 0.8.0 is on npm too, and since 2027-01-02 auth 0.5.11, ui 0.6.3 and every add-on accept it. Once your app runs on 0.7, continue with [Upgrading to 0.8 from 0.7](#upgrading-to-08-from-07).
:::

### Outgoing requests reach ports 80 and 443 only

**Likelihood of impact: High** (apps that call services on other ports)

**What changed.** The `Http` client, `safeFetch`, and the webhook and Slack log channels became the checked way to fetch any address, including ones users type:

| | 0.6 | 0.7 |
|---|---|---|
| A URL on a port other than 80 or 443 | sent, if the address passed the checks | refused with `port_not_allowed` before anything is sent (on every redirect too), unless you allow it |
| Looking up the name | not counted in `timeoutMs` | counted: one deadline covers the lookup, connecting, redirects and the body |
| Error messages | named the address a name resolved to | name the host and the reason; the address is in `error.cause` |
| Webhook and Slack log channels | the system resolver | ask DNS servers directly, cancelled at the deadline |

**Why.** Other ports are where databases, caches and admin panels listen. A link someone types with `:6379` in it shouldn't reach them. Counting the name lookup in the deadline means a DNS server that never answers can't hold a request forever.

**What you'll see** when a call is refused:

```text
HttpClientError [port_not_allowed]: billing.partner.example.com on port 8443 is not reached: only ports 80, 443 are allowed. Pass ports (or allow the exact host) to reach it.
```

**Who is affected.** Code that calls an address on another port. Allow the port for that call, or allow your own service's exact host (an exact host, or a name whose addresses are all in an allowed range, keeps every port):

```ts title="app/services/billing.ts (excerpt)"
import { Http } from '@strutvane/framework/facades'

await Http.acceptJson().ports([80, 443, 8443]).get('https://billing.partner.example.com:8443/status')
```

- If a slow resolver sometimes uses most of your `timeoutMs`, raise the timeout.
- Code that read the address from an `ssrf_blocked` message reads `error.cause` instead.
- New and optional: `config/http.ts` sets `allow`, `ports`, `resolver`, `timeoutMs` and `maxBytes` for the whole app, and `Http.untrusted()` sends a URL a user typed without your app's allow list. See [HTTP Client](../http-client/#app-wide-settings-confighttpts).

### Update your add-ons to a release that accepts 0.7

**Likelihood of impact: Medium**

**What changed.** Every add-on on npm has a release that accepts framework 0.7. Most are a patch inside the line you already have, so `npm update` finds them. Three need a new minor line, because a `^0.2` or `^0.1` range never moves to the next `0.x`:

```bash
npm update
npm install @strutvane/charts@^0.3.0 @strutvane/import-export@^0.2.0 @strutvane/privacy@^0.2.0
```

Install only the ones your app has. The lowest release of each add-on that accepts 0.7:

| Add-on | Accepts 0.7 from | Add-on | Accepts 0.7 from |
|---|---|---|---|
| activity-log | 0.1.4 | media-library | 0.1.5 |
| agent-tools | 0.1.2 | notification-channels | 0.1.3 |
| api-explorer | 0.1.5 | oauth-server | 0.1.3 |
| backup | 0.1.3 | observability | 0.1.5 |
| charts | 0.3.0 | pdf | 0.1.4 |
| comments | 0.1.3 | privacy | 0.2.0 |
| dashboards | 0.3.3 | queue-dashboard | 0.1.3 |
| feature-flags | 0.1.3 | redis | 0.2.4 |
| form-builder | 0.1.2 | search | 0.2.2 |
| health | 0.2.3 | settings | 0.1.3 |
| import-export | 0.2.0 | social-login | 0.3.4 |
| inspector | 0.2.4 | tags | 0.1.3 |
| log-viewer | 0.1.3 | translations | 0.1.2 |
| mail-templates | 0.1.3 | webhooks | 0.1.4 |
| | | workflows | 0.1.2 |

**Why.** The same rule as the core packages: an add-on runs only on framework lines it says it was tested against.

**Worth knowing about the three new lines:**

- **Charts 0.3** asks the model's own policy too. A chart shows only when the `<resource>.viewAny` permission allows it **and** the model's policy allows `viewAny`; the policy's `viewScope` narrows every chart's rows. A model without a policy shows no chart (deny by default), and a policy with `view()` but no `viewScope()` hides its charts and logs `charts.policy_needs_view_scope` once. Give every charted model a policy with `viewAny` and `viewScope`. See [Charts](../charts/).
- **Import and export 0.2** apply the model's policy the way its API does: `viewAny` and `viewScope` decide what's exported, `create` and `update` each written row. A model without a policy can no longer be imported or exported by a user. Its installer (since 0.1.2) writes `config/import-export.ts` and the job tables for you.
- **Privacy 0.2** lets other packages add their data to an export and erase it, through two hooks, and reports a missing `--tenant` in a teams app as a usage error (exit code 2) with the fix. See [Privacy](../privacy/).

Dashboards 0.3.4 also treats only a literal `true` from a policy's `before()` as "every row", exactly as the framework's own check does.

### Coming from a 0.6 release before 0.6.3

**Likelihood of impact: Medium** (PostgreSQL apps with cross-team reports)

0.6.2 and 0.6.3, the last 0.6 releases, changed a few things on purpose, even though they were patches. If your app is on 0.6.1 or older, you get them now too:

- **A cross-team bypass with no team set is refused on PostgreSQL.** `unsafeWithoutTenancy()` and `unsafeRaw()` used to return nothing there without a word (row-level security hides every row when no team is set), so a report counted 0. They now stop with `TenantBypassBlockedError`. Work one team at a time instead, as [Tenancy](../orm-tenancy/#on-postgresql-one-pass-per-tenant) shows. MySQL, MariaDB and SQLite are unchanged.
- **Factory sequences never repeat** in one process, and start above the rows already in the table, so seeders no longer collide on unique values. A test that expected `sequence` to restart at 1 on every `create()` needs updating.
- **`node strut help <planned command>` exits 1** (`framework_command_planned`), as running it does, and applications no longer list `make:resource`, `registry:build` or `registry:watch` (they're for `strutvane.config.ts` projects).
- **The `page_too_deep` message** now says to narrow the list with filters or a search. An app that overrides `validation.page_too_deep` in its own catalog is unaffected.

### Query events carry `startedAt` and `connection`

**Likelihood of impact: Low** (tests that build query events by hand)

**What changed.** Each event passed to `onQuery()` has two new fields: `startedAt` (when the statement was sent, in epoch milliseconds) and `connection` (the connection's name, such as `default`). A connection you build yourself with `new Connection(driver)` reports `unnamed` unless you pass `{ name }`.

**Who is affected.** Code that builds `QueryEvent` objects by hand, usually test fakes: both fields are required, so add them. See [Seeing every query](../database/#seeing-every-query).

### Row timestamps follow the app's clock

**Likelihood of impact: Low** (tests only)

**What changed.** `created_at`, `updated_at` and `deleted_at` now come from the app's clock (`ClockToken`). Production is unchanged, because the default clock is the system clock.

**Who is affected.** A test that binds a test clock now sees that time in the rows it writes. An assertion that expected the real time there needs updating. The ORM has one clock per process, so two apps booted in one test worker share the clock of the one booted last. See [Mocking](../mocking/#the-clock).

### SQLite transactions, query listeners and MySQL row counts

**Likelihood of impact: Low**

These came with the new safe writes (`update()` and `lockForUpdate()`, see [What's new](../releases/#new-in-07)):

| | 0.6 | 0.7 |
|---|---|---|
| SQLite `BEGIN` | sent when `transaction()` starts | sent with the first statement; an empty transaction sends nothing |
| A `db.onQuery()` listener that throws | failed the statement, which had already run | the statement succeeds; the error becomes one process warning, `STRUTVANE_QUERY_LISTENER_FAILED` |
| MySQL and MariaDB "affected rows" | as configured | always the rows that **matched** |

**Who is affected.** Tests that count statements inside a SQLite transaction, and listeners that threw on purpose to stop a statement (they never could undo one).

### The `resource.beforeWrite` type for renamed tables

**Likelihood of impact: Low** (models whose table doesn't match their class name)

**What changed.** The `type` in the `resource.beforeWrite` hook's payload is now derived from the model's **table**, like permission names already were. For class `Staff` with table `employees`, it is now `employee`, where 0.6 said `staff`.

**Who is affected.** Hook handlers that compare `type` for such a model. Compare with the table's name instead.

### For add-on authors: more shared helpers

**Likelihood of impact: Low** (package authors only)

Framework 0.7 adds shared versions of helpers several add-ons used to copy, so every package gives the same answer:

- `resourceTypeOf(table)` (`/core`): a table's permission name (`invoice_lines` → `invoiceLine`);
- `compareSecret(presented, expected)` (`/core`): constant-time token checks that never match an empty expected value;
- `replaceEnvSecret(root, key)` (`/devkit`): writes a new random secret over one `.env` key safely, and returns it to show once;
- `encrypter.decryptStringWithKeyInfo()`: tells you when an old key opened a value, so you can re-seal it lazily;
- `parseJsonSafely` and `ipBucket` (root), `relationSingular` (`/database`): the framework's own JSON guard, rate-limit key and relation naming rule;
- `installTenancy(ctx)` (`/devkit`): the tenant column an installer gives a new table, or `undefined` without teams;
- `ResourceDescription.global` (`/contracts`): tells a permission provider which tables every team shares.

Widen your package's range in **both** places, so it installs next to 0.7 and the 0.7 command line loads it:

```json title="package.json (of an add-on)"
{
  "peerDependencies": { "@strutvane/framework": "^0.6.0 || ^0.7.0" },
  "strutvane": { "compat": "^0.6.0 || ^0.7.0" }
}
```

If you send URLs your users typed, use `Http.untrusted()` (or `safeFetch`) and check them with `check(url)` when they're saved.

## Upgrading to 0.6 from 0.5

#### Estimated upgrade time: about 15 minutes for a typical app

For most apps, 0.6 is a version bump plus one look at the production `.env`. The change most likely to stop you is in production only: **the app now refuses to start there when `APP_URL` isn't an `https://` address.** Everything else either adds something new or touches code that few apps write themselves.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Check that you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. While you're still on 0.5 (0.5.7 or later), run `node strut doctor` or `node strut security:check` with your **production** `.env`. They fail on exactly the setups that 0.6 refuses to start, so you find out now instead of on deploy day.
4. Read [What's new in Strutvane 0.6](../releases/#whats-new-in-strutvane-06) for the big picture.

:::caution[Two things that aren't on 0.6 yet]
- **New apps.** `npm create strutvane@latest` (installer 0.5.8) still writes the 0.5 ranges (`@strutvane/framework` `^0.5.7`, `@strutvane/ui` `^0.5.0`), so a brand-new app starts on 0.5.9 and ui 0.5.2. Follow this guide right after creating it to move it to 0.6.
- **The Vivid design.** `@strutvane/design-vivid` 0.5.2 still accepts only `@strutvane/ui` 0.5, so an app on Vivid can't install ui 0.6 yet. Stay on the 0.5 core packages until a Vivid release accepts ui 0.6, or switch to Crisp or Strata with `node strut design:use crisp`.
:::

### High impact changes in 0.6

- [Move the core packages to 0.6 together](#move-the-core-packages-to-06-together)
- [Production needs an `https` `APP_URL`](#production-needs-an-https-app_url)

### Medium impact changes in 0.6

- [Update your add-ons to a release that accepts 0.6](#update-your-add-ons-to-a-release-that-accepts-06)
- [Coming from a 0.5 release before 0.5.9](#coming-from-a-05-release-before-059)
- [drizzle-kit is no longer installed for you](#drizzle-kit-is-no-longer-installed-for-you)
- [List rules compare text exactly on MySQL and MariaDB](#list-rules-compare-text-exactly-on-mysql-and-mariadb)
- [Phone photos are images now](#phone-photos-are-images-now)

### Low impact changes in 0.6

- [`config/tenancy.ts` must say its values plainly](#configtenancyts-must-say-its-values-plainly)
- [`--dry-run` is refused by commands that can't preview](#--dry-run-is-refused-by-commands-that-cant-preview)
- [Design packages must say they're a design](#design-packages-must-say-theyre-a-design)
- [For add-on authors: the framework's new shared answers](#for-add-on-authors-the-frameworks-new-shared-answers)

---

### Move the core packages to 0.6 together

**Likelihood of impact: High**

**What changed.** `@strutvane/framework` and `@strutvane/ui` moved to the 0.6 line. A `^0.5.0` range never picks up 0.6 by itself. For this release, auth and the designs didn't need a new line: **auth 0.5.9**, **Crisp 0.5.1** and **Strata 0.5.1** accept both 0.5 and 0.6.

**Why.** Each package says which framework line it works with. The framework's command line refuses a package whose range doesn't include its version (`incompatible_package`, exit code 7), so that package's commands and installer stay away until it's updated, instead of running half-working.

**Who is affected.** Every 0.5 app.

Change these ranges in `package.json` at the same time:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.6.0",
    "@strutvane/auth": "^0.5.9",
    "@strutvane/ui": "^0.6.0",
    "@strutvane/design-crisp": "^0.5.1"
  }
}
```

Use `@strutvane/design-strata` `^0.5.1` instead of `design-crisp` if that's your design (Vivid: see the box above). Then install and refresh the generated files:

```bash
npm install
node strut migrate
```

**What you'll see:** npm installs framework 0.6.1, auth 0.5.9, ui 0.6.0 and your design (on 2027-01-01), and `migrate` says there is nothing to migrate. If only some packages moved, npm stops with a peer dependency error instead; see [Common mistakes](#npm-says-a-peer-dependency-doesnt-match). Commit `package.json`, `package-lock.json` and the updated `.strutvane/` files together.

### Production needs an `https` `APP_URL`

**Likelihood of impact: High** (production only)

**What changed.** `node strut start` and `node strut dev` now **stop** when `APP_ENV` is `production` (or not set, which counts as production) and `APP_URL` isn't an `https://` address. In 0.5.7 to 0.5.9 the app only logged an error line and started anyway.

| | 0.5 | 0.6 |
|---|---|---|
| Production and an `APP_URL` that isn't `https://` (or no `APP_URL` at all) | one error line, the server starts | the start stops with `app_url_not_https` (exit code 3), before the port opens |
| `http://localhost` and other local addresses in production | error line | refused like any other `http://` address |
| `APP_REQUIRE_HTTPS` | off unless `true` | **on** unless `false`, `0`, `no` or `off` |
| `local`, `testing`, `development`, `staging` and other environments | not checked | not checked |
| `migrate`, `db:seed` and other commands | run | run |

**Why.** Sign-in and the CSRF check rely on cookies marked `Secure`, which browsers only send over `https://`. An `http://` address in production means those cookies can't be protected, so it's safer to refuse than to run unprotected.

**What you'll see** when the check stops the start:

```text
The app refuses to start: APP_ENV=production with an APP_URL that is not https (http://shop.example.com): session and CSRF cookies can't be Secure.
```

**Who is affected.** Deployments whose production `.env` has an `http://` `APP_URL`, or none. Fix `APP_URL`:

```ini title=".env (production)"
APP_ENV=production
APP_URL=https://shop.example.com
```

- **Behind a load balancer or proxy that handles TLS:** `APP_URL` is still the `https://` address people open, and `TRUST_PROXY` is the number of proxies in front. No opt-out is needed.
- **Only when a proxy rewrites the scheme and makes the cookies `Secure` itself**, so the app must keep an `http://` `APP_URL`: set `APP_REQUIRE_HTTPS=false`. The app starts and logs one warning on every start, and `doctor` and `security:check` keep failing, as a reminder.
- **Trying a production build on your own computer:** use an `https://localhost` address, or the opt-out above.
- **Deploy scripts that look for the error code:** with `APP_REQUIRE_HTTPS=true` the code was `insecure_configuration`; it's `app_url_not_https` now.

See [Deployment](../deployment/#step-2-production-settings) and [Security](../security/).

### Update your add-ons to a release that accepts 0.6

**Likelihood of impact: Medium**

**What changed.** Every add-on on npm has a release that accepts framework 0.6. Most are a patch inside the line you already have, so `npm update` finds them. Three need a new minor line, because a `^0.1` or `^0.2` range never moves to the next `0.x`:

```bash
npm update
npm install @strutvane/charts@^0.2.1 @strutvane/dashboards@^0.3.1 @strutvane/search@^0.2.1
```

Install only the ones your app has. The lowest release of each add-on that accepts 0.6:

| Add-on | Accepts 0.6 from | Add-on | Accepts 0.6 from |
|---|---|---|---|
| activity-log | 0.1.3 | media-library | 0.1.3 |
| agent-tools | 0.1.1 | notification-channels | 0.1.2 |
| api-explorer | 0.1.3 | oauth-server | 0.1.2 |
| backup | 0.1.2 | observability | 0.1.4 |
| charts | 0.2.1 | pdf | 0.1.3 |
| comments | 0.1.2 | privacy | 0.1.2 |
| dashboards | 0.3.1 | queue-dashboard | 0.1.2 |
| feature-flags | 0.1.2 | redis | 0.2.3 |
| form-builder | 0.1.1 | search | 0.2.1 |
| health | 0.2.2 | settings | 0.1.2 |
| import-export | 0.1.1 | social-login | 0.3.3 |
| inspector | 0.2.3 | tags | 0.1.2 |
| log-viewer | 0.1.2 | translations | 0.1.1 |
| mail-templates | 0.1.2 | webhooks | 0.1.3 |
| | | workflows | 0.1.1 |

**Why.** The same rule as the core packages: an add-on runs only on framework lines it says it was tested against.

**Worth knowing.** Charts 0.2 and dashboards 0.3 add up numbers in the database instead of reading rows first, with the same answers; a chart or table with more than 10,000 groups now answers 422 `payload_too_large` instead of a shortened list (see [Charts](../charts/) and [Dashboards](../dashboards/)). Search 0.2 lets your model's policy decide what `.for(user)` finds, exactly as the model's API does. Several 0.1 add-ons fixed their installer for teams apps in these releases: if one of them wrote a table without a tenant column, its release notes say how to put that right ([Release Notes](../releases/#add-ons-on-the-06-line)).

### Coming from a 0.5 release before 0.5.9

**Likelihood of impact: Medium**

0.5.9, the last 0.5 release, changed a few things on purpose, even though it was a patch. If your app is on 0.5.8 or older, you get them now too:

- **The admin is never served without sign-in outside your own computer.** An app that serves the admin UI with no sign-in package (no `PermissionProvider`) now stops at boot with `admin_requires_auth` unless `APP_ENV` is `local` or `testing`. In those two environments the admin answers only a browser on the same machine. Install `@strutvane/auth`, or serve no UI. See [Security](../security/).
- **MySQL needs `mysql2` 3.27 or newer.** The framework asks for `mysql2` `^3.27.0` because of a security advisory in older releases. Run `npm install mysql2@^3.27.0`.
- **MySQL 8 without TLS may refuse the sign-in.** `mysql2` 3.26 and later no longer ask the server for its public key over a plain connection, which MySQL 8's default sign-in needs after a server restart. Use TLS (`DB_SSLMODE=verify-full`), pin the key with `DB_SERVER_PUBLIC_KEY`, or, for a database on your own computer only, set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`. A MySQL `DB_URL` may no longer carry extra parameters such as `charset`: drop them. See [Database](../database/#mysql-8-without-tls).
- **A missing database is named.** `migrate` and `db:seed` report `database_missing` (exit code 5, was 1) with the `CREATE DATABASE` statement for your database administrator to run.
- **Wildcard hosts in the HTTP client's `allow` list no longer open private addresses.** `allow(['*.internal'])` lets the names through, but the addresses they point to are checked like any other. Add the range next to the wildcard: `allow(['*.internal', '10.20.0.0/16'])`. See [HTTP Client](../http-client/).

### drizzle-kit is no longer installed for you

**Likelihood of impact: Medium** (older projects only)

**What changed.** `drizzle-kit` is now an optional peer of the framework instead of a dependency. Apps made with `npm create strutvane` write their migrations in `database/migrations` and never run it, so they no longer download it, and `npm audit --omit=dev` comes back clean.

**Who is affected.** Only projects that still plan migrations from `app/models/*.model.ts` files (the first, models-first way) or use `createTestApp` from `@strutvane/framework/testing`. Without drizzle-kit they stop with `drizzle_kit_missing`, whose hint is the command to run:

```bash
npm install --save-dev drizzle-kit@0.31.11
```

### List rules compare text exactly on MySQL and MariaDB

**Likelihood of impact: Medium** (MySQL and MariaDB only)

**What changed.** A list rule from a policy's `viewScope`, a controller's `indexConstraints` or the role map now compares text columns exactly (upper and lower case, accents) on MySQL and MariaDB, the same way the policy's own `view` check already did. PostgreSQL and SQLite already compared exactly and are unchanged.

**Why.** These servers fold case and accents by default, so `title = 'a'` also listed rows titled `A` or `á`. The policy's `view` then refused those rows, so lists came back shorter than their page size.

**Who is affected.** Apps on MySQL or MariaDB whose own `viewScope` or `indexConstraints` compares a text column with a value in another case. Compare with the value as it is stored, or store it in lower case. Request filters (`?filter[...]`) and your own `where()` calls are unchanged.

### Phone photos are images now

**Likelihood of impact: Medium** (apps that accept uploads)

**What changed.** When Strutvane looks at an uploaded file to find its type, it now reads the brand inside MP4-family files instead of calling them all `video/mp4`:

| File | 0.5 | 0.6 |
|---|---|---|
| HEIC / HEIF photo (most phones) | `video/mp4` | `image/heic` / `image/heif` |
| AVIF image | `video/mp4` | `image/avif` |
| MP4 video | `video/mp4` | `video/mp4` |
| QuickTime (`.mov`) | `video/mp4` | `video/quicktime` |
| 3GP / 3G2 | `video/mp4` | `video/3gpp` / `video/3gpp2` |
| M4A / M4B audio | `video/mp4` | `audio/mp4` |
| an unknown or broken file | `video/mp4` | `application/octet-stream` |

**Why.** A photo that passed as a video skipped the checks your app runs on images.

**Who is affected.** Upload rules that list types. A rule such as `video/*` no longer accepts phone photos, and `image/*` now does. If you listed only `video/mp4` for `.mov`, 3GP or M4A files, add `video/quicktime`, `video/3gpp` or `audio/mp4`. HEIC and HEIF files are served as downloads, not shown in the browser; AVIF is shown.

### `config/tenancy.ts` must say its values plainly

**Likelihood of impact: Low**

**What changed.** The `make:*` generators read `config/tenancy.ts` as text and never run it. When `enabled` is computed (for example from `env(...)`) or the file has another shape than `export default { enabled: …, column: … }`, they now stop with `tenancy_unreadable` (exit code 3) instead of guessing "tenancy off". `db:seed` and `migrate --seed` now read tenancy the way the running app does, so `enabled: false` turns tenancy off for the seeders too.

**Why.** Guessing "off" in a teams app wrote tables without a tenant column, which the ORM then refused at runtime.

**Who is affected.** Apps that compute tenancy in code. Write the values as plain text:

```ts title="config/tenancy.ts"
export default {
  enabled: true,
  column: 'tenant_id',
}
```

Keep `config/index.ts` as the plain `export default { … }` object the new app came with.

### `--dry-run` is refused by commands that can't preview

**Likelihood of impact: Low**

**What changed** (framework 0.6.1). A command now gets `--dry-run` only when it can really preview. Every other command refuses the flag before it runs, with `dry_run_unsupported` (exit code 2), and nothing changes. Before, `migrate:rollback`, `migrate:reset`, `migrate:refresh`, `migrate:fresh` and `db:seed` ignored the flag and changed the database.

**Who is affected.** Scripts that passed `--dry-run` to one of those commands. To preview database changes, use `node strut migrate --pretend` or `node strut migrate:rollback --pretend`. `node strut help <command>` says whether a command accepts `--dry-run`. A command you wrote yourself that honours the flag adds `supportsDryRun: true` to its definition.

### Design packages must say they're a design

**Likelihood of impact: Low** (design authors only)

**What changed.** `node strut design:use <name>` now finds designs in the package catalogue instead of a fixed list. A design is a package `@strutvane/design-<name>` whose `package.json` says so:

```json title="package.json (of a design package)"
{
  "strutvane": { "kind": "design", "id": "<name>" }
}
```

Without that block, `design:use` refuses the package (`design_not_declared`, exit code 3) before it installs or changes anything. Apps need no change: Crisp, Vivid and Strata carry the block, and switching to the design you already use is never refused. See [Designs](../designs/).

### For add-on authors: the framework's new shared answers

**Likelihood of impact: Low** (package authors only)

Framework 0.6 adds shared answers that several add-ons used to copy, such as reading the app's tenancy (`tenantColumn()`, `tenantMode(table)`), one `TenantRequiredError` class, redaction profiles for stored records, whether a disk is public (`Storage.isPrivate(name)`), the model class and policy the API serves a table under (`ModelCatalogToken`), and a canonical key text on model events (`payload.keyText`). A few existing APIs changed with them:

- the root `TenantRequiredError` is the ORM's class: it has no `.status`, and its constructor takes the table name;
- `createEmitter()` in `@strutvane/framework/log` takes sanitize options instead of a function, and logs always use the strict redaction;
- a class that implements `StorageManager` itself must add `isPrivate()`;
- a test that starts a server with `APP_ENV=production` needs an `https://` `APP_URL` or `APP_REQUIRE_HTTPS=false`.

Accept 0.6 in both your peer range and `strutvane.compat`, for example `"^0.5.8 || ^0.6.0"`, and run your tests against 0.6 and against the lowest version you still accept. The framework's own upgrade notes list every change with what an add-on has to do: [docs/upgrading.md](https://github.com/vishwajit-vm/strutvane-framework/blob/main/docs/upgrading.md).

## Upgrading to 0.5 from 0.4

#### Estimated upgrade time: about 10 minutes for a typical app

For most apps, 0.5 is a version bump plus one `node strut migrate`. 0.5 adds things (many-to-many links on the admin screens, totals and groups in the query builder, admin pages from add-ons) rather than changing how you write an app. The change most likely to need a line of code is the stricter CSRF check for front ends served from another origin.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Check that you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. Read [What's new in Strutvane 0.5](../releases/#whats-new-in-strutvane-05) for the big picture.

### High impact changes in 0.5

- [Move the core packages to 0.5 together](#move-the-core-packages-to-05-together)
- [Run `node strut migrate` after installing](#run-node-strut-migrate-after-installing)

### Medium impact changes in 0.5

- [Front ends on another origin need `csrf.origins`](#front-ends-on-another-origin-need-csrforigins)
- [Statements get a 5-second limit on the server](#statements-get-a-5-second-limit-on-the-server)
- [Update the inspector and dashboards add-ons](#update-the-inspector-and-dashboards-add-ons)

### Low impact changes in 0.5

- [A link that already exists is refused](#a-link-that-already-exists-is-refused)
- [`app.navigation.add()` must run before the app boots](#appnavigationadd-must-run-before-the-app-boots)
- [Keys to `users` are a number on the form](#keys-to-users-are-a-number-on-the-form)

---

### Move the core packages to 0.5 together

**Likelihood of impact: High**

**What changed.** The **core packages** (the framework, auth, ui and the designs, which always release together) moved to the 0.5 line. A `^0.4.0` range never picks up 0.5 by itself.

**Why.** ui 0.5 draws what framework 0.5 adds to the manifest (many-to-many links and add-on pages), and the designs style it. Auth has no API changes, but each package says which framework line it works with, so they move together: auth 0.4 is refused by the 0.5 command line (exit code 7, `incompatible_package`), and a 0.4 design with ui 0.5 fails `npm install`.

**Who is affected.** Every 0.4 app.

Change these ranges in `package.json` at the same time:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.5.0",
    "@strutvane/auth": "^0.5.0",
    "@strutvane/ui": "^0.5.0",
    "@strutvane/design-crisp": "^0.5.0"
  }
}
```

Use `@strutvane/design-vivid` instead of `design-crisp` if that's your design. Then install:

```bash
npm install
```

**What you'll see:** npm installs the newest 0.5 releases (framework 0.5.8, auth 0.5.7, ui 0.5.2 and the designs 0.5.0 on 2026-12-28). With auth 0.5.3 or later, also run `node strut auth:migration` before `migrate`: it adds the columns that bind API tokens to a team ([Release Notes](../releases/#auth-053)) and, from auth 0.5.7, the columns that let a password change or a sign-out everywhere end older sessions and tokens ([Release Notes](../releases/#auth-057)). auth 0.5.4 needs framework 0.5.6 or newer, so keep the two on the newest 0.5 release together. If only some of the packages moved, npm stops with a peer dependency error instead; see [Common mistakes](#npm-says-a-peer-dependency-doesnt-match).

### Run `node strut migrate` after installing

**Likelihood of impact: High**

**What changed.** The generated types in `.strutvane/types/models.d.ts` now record each column's kind, so `sum('title')` or a text column in `bucket()` fails to compile. `migrate` also refreshes `.strutvane/resources.json`, which the manifest reads to describe many-to-many links for the admin.

**Why.** The types are what let TypeScript catch an aggregate on the wrong kind of column before your code runs. Older generated types keep compiling, and the columns are checked again when the query runs.

**Who is affected.** Every app. Run it right after `npm install`:

```bash
node strut migrate
```

**What you'll see** (something like this, when there are no new migrations):

```text
✔ Nothing to migrate.
Updated .strutvane/types/models.d.ts
Updated .strutvane/resources.json
```

It may also warn about a pure pivot table without a unique index on its two keys, with the line to add (see [below](#a-link-that-already-exists-is-refused)). Commit the updated `.strutvane/` files together with `package.json` and `package-lock.json`.

### Front ends on another origin need `csrf.origins`

**Likelihood of impact: Medium**

**What changed.** The CSRF check now also compares the `Origin` header of every signed-in write (POST, PUT, PATCH, DELETE that carries the session cookie), API writes included. The origin must be your app's own (`APP_URL`, or the address the request came in on) or one listed in `csrf.origins`; anything else gets 419 `csrf_token_mismatch`.

**Why.** Before, a write from a page on another origin could pass the API's CSRF check as long as it carried a token. Now the browser's own word about where a request comes from is checked on every write.

**Who is affected.** Apps whose front end is served from another origin than the API, such as `https://spa.example.com` talking to `https://api.example.com`. Apps whose UI is served from `APP_URL` (the default), requests without an `Origin` header, and bearer-token clients need no change.

List the front end's origin in `config/session.ts` (framework 0.5.1 or later; make sure `config/index.ts` lists `session`):

```ts title="config/session.ts (excerpt)"
csrf: {
  origins: ['https://spa.example.com'],
},
```

If you use `@strutvane/auth`, keep the same origin in `auth.trustedOrigins` too, so it can sign in. Behind a proxy that rewrites the `Host` header, set `APP_URL` to the address the browser uses. See [CSRF Protection](../csrf/#app-wide-settings-in-configsessionts-smallest).

### Statements get a 5-second limit on the server

**Likelihood of impact: Medium**

**What changed.** A new `.env` key, `DB_STATEMENT_TIMEOUT_MS` (default `5000`), sets a server-side time limit for statements that don't set their own with `timeout(ms)`. On PostgreSQL it applies to every statement of the pool; on MySQL and MariaDB to statements that carry a signal or time limit. A statement that runs out of time fails with `query_timed_out` (a 503 if it reaches the client).

**Why.** A runaway query used to hold a database connection until it finished, however long that took, and could starve every other request.

**Who is affected.** Apps with reports or exports that run single statements longer than 5 seconds, mainly on PostgreSQL.

Give that query its own limit, or raise the default:

```ts
const rows = await Invoice.query().timeout(30_000).aggregate({ by: { status: 'status' }, values: { revenue: sum('total') } })
```

```ini title=".env"
DB_STATEMENT_TIMEOUT_MS=30000
```

`0` turns the limit off, and the app warns about that at start-up. See [Database](../database/#time-limits-and-cancelled-queries).

### Update the inspector and dashboards add-ons

**Likelihood of impact: Medium**

**What changed.** `@strutvane/inspector` 0.1 and `@strutvane/dashboards` 0.1 accept only framework 0.4. Their 0.2 releases need framework 0.5, and each adds a page to the admin. Observability 0.1.2 and the other add-ons published so far (health, redis, social login, charts, search, import and export, the log viewer, the queue dashboard) accept both 0.4 and 0.5.

**Why.** Each add-on says which framework lines it works with, so it never runs half-working on a line it wasn't tested against.

**Who is affected.** Apps that have the inspector or dashboards installed.

```bash
npm install @strutvane/inspector@^0.2.0 @strutvane/dashboards@^0.2.0
```

**What you'll see:** the inspector's timeline at `/inspector` and one page per dashboard under `/dashboards/<name>`, for the people allowed to open them. If your app already has a page at one of those addresses, the app stops at start-up with `screen_path_conflict`; move the add-on's page with `uiPath` in its config file.

### A link that already exists is refused

**Likelihood of impact: Low**

**What changed.** Creating a link that already exists in a pure pivot table (the same post and tag twice), or moving a link onto one that exists, now answers 422 `validation_failed` with one `unique_combination` issue naming both keys, even without a unique index. Before, a pivot without that index stored the link twice.

**Why.** A link is either there or not; two copies of it only cause confusion.

**Who is affected.** API clients that relied on adding the same link twice. Add the unique index anyway, because only the index settles two requests that add the same link at the same moment:

```ts title="database/migrations/2026_12_15_090000_add_unique_to_post_tag_table.ts (excerpt)"
schema.table('post_tag', (t) => {
  t.unique(['post_id', 'tag_id'])
})
```

### `app.navigation.add()` must run before the app boots

**Likelihood of impact: Low**

**What changed.** Sidebar links added with `app.navigation.add()` are now served in the manifest, so they're fixed once the app has booted. Adding one later stops with `navigation_frozen`.

**Who is affected.** Code that added navigation entries after boot, for example from a route handler. Move the call into a service provider's `register()` or `boot()`:

```ts title="app/providers/app.provider.ts (excerpt)"
override boot(app: Application): void {
  app.navigation.add({ name: 'billing', label: 'Billing', path: '/billing', icon: 'card', group: 'Account', order: 50, permission: null })
}
```

### Keys to `users` are a number on the form

**Likelihood of impact: Low**

**What changed.** A foreign key to `users` under a name other than `user_id` or `owner_id` (such as `posts.author_id`) is shown on the admin form as a plain number instead of an empty picker, and `migrate` no longer warns on every run that `Post.author()` can't be included. A required `user_id` or `owner_id` key to `users` is now filled with the signed-in user when the generated API creates a row (0.5.3).

**Why.** `users` is one of Strutvane's own tables, with no screen to pick from and no API to include it through, as before.

**Who is affected.** Nobody needs to change code. Read the author in your own code with `await post.author().first()`.

## Upgrading to 0.4 from 0.3

#### Estimated upgrade time: about 10 minutes for a typical app

For most apps, 0.4 is a version bump plus one `node strut migrate`. The bigger change is how relationships reach the generated API: the names you can ask for with `?include=` now come from your models' own relationship methods. If your app never uses `?include=`, you'll likely change nothing else.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Check that you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. Read [What's new in Strutvane 0.4](../releases/#whats-new-in-strutvane-04) for the big picture.

### High impact changes in 0.4

- [Move the core packages to 0.4 together](#move-the-core-packages-to-04-together)
- [Run `node strut migrate` once](#run-node-strut-migrate-once)

### Medium impact changes in 0.4

- [Write relationship methods as one-line returns](#write-relationship-methods-as-one-line-returns)
- [Changing a pivot row needs `update` on both parents](#changing-a-pivot-row-needs-update-on-both-parents)

### Low impact changes in 0.4

- [Add-ons made for 0.3 are refused](#add-ons-made-for-03-are-refused)
- [Pivot tables leave the admin sidebar](#pivot-tables-leave-the-admin-sidebar)

---

### Move the core packages to 0.4 together

**Likelihood of impact: High**

**What changed.** The **core packages** (the framework, auth, ui and the designs, which always release together) moved to the 0.4 line. A new line may contain breaking changes, so a `^0.3.0` range never picks up 0.4 by itself.

**Why.** The framework's relationship rules changed (see below). Auth, ui and the designs have no API changes in 0.4, but each one says which framework line it works with, so they move with it.

**Who is affected.** Every 0.3 app.

Change these ranges in `package.json` at the same time:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.4.0",
    "@strutvane/auth": "^0.4.0",
    "@strutvane/ui": "^0.4.0",
    "@strutvane/design-crisp": "^0.4.0"
  }
}
```

Use `@strutvane/design-vivid` instead of `design-crisp` if that's your design. Then install:

```bash
npm install
```

**What you'll see:** npm installs the 0.4.0 releases. If only some of the packages moved, npm stops with a peer dependency error instead; see [Common mistakes](#npm-says-a-peer-dependency-doesnt-match).

### Run `node strut migrate` once

**Likelihood of impact: High**

**What changed.** `node strut migrate` now writes an **allow-list** of relationships into `.strutvane/resources.json`: the names the generated API accepts in `?include=`. The running app reads that list. Without it, nothing can be included.

**Why.** The list comes from reading your model files, not from guessing names from table names. So `?include=tags` means exactly the `tags()` method you wrote, and a request can never make your app call some other method.

**Who is affected.** Every app. Run it right after `npm install`:

```bash
node strut migrate
```

**What you'll see** (something like this, when there are no new migrations):

```text
✔ Nothing to migrate.
Updated .strutvane/resources.json
```

Commit the updated `.strutvane/resources.json` together with `package.json` and `package-lock.json`. Until you run `migrate`, only relationships already listed in that file, and still matching your model, can be included.

### Write relationship methods as one-line returns

**Likelihood of impact: Medium**

**What changed.** A relationship works with `?include=` only when its method has one plain shape: no parameters, and a body that is exactly one `return this.belongsTo(…)`, `return this.hasMany(…)` or `return this.belongsToMany(…)`. The first argument is a model class from `app/models`, and the others are plain strings. Any other shape still works in your own code, but it isn't includable: `migrate` lists it under `skippedRelations` and prints a warning that says why.

**Why.** Strutvane finds relationships by reading your model file, without running it. A one-line return is something it can read with certainty, so a request can only ever load a relationship.

**Who is affected.** Apps whose API clients use `?include=` on a relationship that has extra calls or extra code in it.

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { Tag } from './tag.ts'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  // Before: a call chained after the relationship, so ?include=tags was refused
  // tags() {
  //   return this.belongsToMany(Tag, 'post_tag').orderBy('name')
  // }

  // After: one plain return, so ?include=tags works
  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
}
```

Then run `node strut migrate` again. Every rule is on [Relationships](../orm-relationships/#using-relationships-in-the-generated-api).

### Changing a pivot row needs `update` on both parents

**Likelihood of impact: Medium**

**What changed.** A **pivot table** links rows of two other tables, like `post_tag` links posts and tags. Creating, changing or deleting one of its rows through the API now needs the pivot's own policy **and** `update` permission on both rows it links. For a `PATCH` both the stored row and the new values are checked, and for a `DELETE` the stored row. Otherwise the answer is `403`.

**Why.** Adding a tag to a post changes the post. Someone who may not edit the post shouldn't be able to change its tags through a side door.

**Who is affected.** Apps where people may write `post_tag` rows without being allowed to update the post or the tag.

```ts title="app/policies/post.policy.ts (excerpt)"
  // Whoever may tag a post now also needs this to say yes for that post.
  update(user: AuthUser | null, post: Post): boolean {
    return user !== null && post.author_id === Number(user.id)
  }
```

### Add-ons made for 0.3 are refused

**Likelihood of impact: Low**

**What changed.** The 0.4 command line refuses an add-on whose declared range doesn't accept 0.4 (for example one that still says `^0.3.0`). It stops with exit code `7` and the code `incompatible_package`.

**Why.** An add-on made for 0.3 hasn't been checked against 0.4's rules. Stopping clearly is safer than running it and hoping.

**Who is affected.** Apps with add-ons (packages outside the core train) that have no 0.4-ready release yet.

**What to do.** Update the add-on to a version that supports 0.4; the [Package Catalogue](../packages/catalogue/) lists them. You can check which framework lines an add-on version accepts:

```bash
npm view @strutvane/storage peerDependencies
```

If there's no 0.4-ready version yet, keep the whole app on 0.3 for now.

### Pivot tables leave the admin sidebar

**Likelihood of impact: Low**

**What changed.** A **pure pivot table** (two foreign keys, plus only `id`, timestamps and the tenant column) gets `"pivot": true` in `.strutvane/resources.json`. The admin no longer shows a screen or a sidebar entry for it. Its API is still served.

**Why.** A screen full of `post_id` and `tag_id` numbers helps nobody: those rows belong to their parents.

**Who is affected.** Apps whose people edited links on the pivot's own admin screen. Use the API for that for now: managing a post's tags from the post's own screen isn't available yet. See [The Sidebar](../crud-sidebar/#pivot-tables-have-no-entry).

---

## Upgrading to 0.3 from 0.2

#### Estimated upgrade time: about 15 minutes for a typical app

That estimate assumes an app made by a 0.2 installer, with no API clients outside the app's own UI. Apps with external API clients need extra time to move those clients to the new URLs (or to keep `/api/v1`, see below).

We try to document every breaking change. Work from the top: high impact first.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Make sure you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. Read [What's new in Strutvane 0.3](../releases/#whats-new-in-strutvane-03) for the big picture.

### Upgrading with an AI agent

Click **Copy as Markdown** at the top of this page and paste the guide into your coding agent, together with your app's `package.json`, `bootstrap/app.ts` and `config/` folder. Ask it to go through the changes below one at a time.

## High impact changes in 0.3

- [Updating dependencies](#updating-dependencies)
- [The API moves from `/api/v1` to `/api`](#the-api-moves-from-apiv1-to-api)
- [Register `config/auth.ts` in `config/index.ts`](#register-configauthts-in-configindexts)

## Medium impact changes in 0.3

- [Cached values must be plain JSON](#cached-values-must-be-plain-json)
- [The cache is kept per team](#the-cache-is-kept-per-team)
- [Common passwords are refused](#common-passwords-are-refused)

## Low impact changes in 0.3

- [The default queue connection](#the-default-queue-connection)
- [Server limits and new `.env` keys](#server-limits-and-new-env-keys)
- [Private responses get `Cache-Control: no-store`](#private-responses-get-cache-control-no-store)
- [`Mail` and `Notification` work now](#mail-and-notification-work-now)
- [Uppercase error codes](#uppercase-error-codes)

---

## Dependencies

### Updating dependencies

**Likelihood of impact: High**

**What changed.** The core packages left the `0.2.0-next.N` pre-releases behind. From 0.3 every release is a plain version (`0.3.0`, `0.3.1`, …) on npm's `latest` tag.

**Why.** Pre-releases on `latest` confused npm and readers alike. Plain `0.x` versions say exactly what they are.

**Who is affected.** Every 0.2 app.

Update these ranges in `package.json`, together:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.3.0",
    "@strutvane/auth": "^0.3.0",
    "@strutvane/ui": "^0.3.0",
    "@strutvane/design-crisp": "^0.3.0"
  }
}
```

Use `@strutvane/design-vivid` instead of `design-crisp` if that's your design. Then install and migrate:

```bash
npm install
node strut migrate
```

**What you'll see:** npm installs the newest 0.3 releases, and `migrate` reports nothing to do unless you added migrations.

---

## Routing

### The API moves from `/api/v1` to `/api`

**Likelihood of impact: High**

**What changed.** 0.2 apps served their API under `/api/v1`, and `@strutvane/auth` under `/api/v1/auth`. A 0.3 app serves its API under **`/api`**, and auth under `/api/auth`. `@strutvane/ui` 0.3 calls `/api` by default.

**Why.** A short, predictable address is the friendliest default. A version in the URL is a choice you make when you need it (decision #138).

**Who is affected.** Every app made by a 0.2 installer.

**What to do.** Change three places together. In `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
// 0.2
.withRouting({ web, api, apiPrefix: '/api/v1', health: '/up' })

// 0.3
.withRouting({ web, api, apiPrefix: '/api', health: '/up' })
```

In `config/api.ts`, if your app has one:

```ts title="config/api.ts"
export default {
  prefix: '/api',
  // '' means "add nothing to the prefix", so auth answers at /api/auth
  version: '',
  // the rest of the file is unchanged
}
```

And the UI's `VITE_API_URL`, if you set it (in `.env` or `resources/ui/main.tsx`): `/api`, or remove it, because `/api` is the default.

**What you'll see:**

```bash
curl http://localhost:3000/api/health
```

```json
{ "status": "ok" }
```

**Keeping `/api/v1` instead.** If outside clients already call `/api/v1`, you can keep it: leave `apiPrefix: '/api/v1'`, and set `prefix: '/api/v1'` in `config/api.ts`, so auth follows it at `/api/v1/auth`. Set `VITE_API_URL=/api/v1` for the UI. Everything keeps working; your app differs from the new default, and that's fine. See [Routing](../routing/#versioned-apis).

---

## Configuration

### Register `config/auth.ts` in `config/index.ts`

**Likelihood of impact: High**

**What changed.** `@strutvane/auth` 0.3 reads its settings from the app's config tree. If your app has a `config/auth.ts` that `config/index.ts` doesn't list, the app refuses to start, with the code `auth_config_not_loaded` and this fix.

**Why.** In 0.2, an unlisted `config/auth.ts` was silently ignored, so the features, roles and limits you chose at install time were off at runtime. Failing loudly is safer than running with defaults you didn't pick.

**Who is affected.** Apps whose `config/index.ts` doesn't list `auth`.

```ts title="config/index.ts"
import { type ConfigFiles, defineConfig } from '@strutvane/framework'
import app from './app.ts'
import authSettings from './auth.ts'
// the other imports are unchanged

export default {
  app,
  auth: defineConfig(() => authSettings),
  // the other entries are unchanged
} satisfies ConfigFiles
```

**What you'll see:** the app starts again, and `config/auth.ts` takes effect.

---

## Cache

### Cached values must be plain JSON

**Likelihood of impact: Medium**

**What changed.** The 0.3 cache stores **JSON only**. A value that JSON would silently change (a function, a `BigInt`, `NaN`, a `Map`, a class instance, a cycle) is refused with `cache_value_not_serializable`. A value over the store's `max_value_bytes` (1 MiB by default) is refused with `cache_value_too_large`. Keys starting with `__sv:` are reserved.

**Why.** In 0.2 such values came back changed (a `Date` as a string, a `Map` as `{}`), which caused quiet bugs. Refusing them at `put()` time shows the problem where it happens.

**Who is affected.** Apps that cache anything other than plain objects, arrays, strings, numbers, booleans and `null`.

```ts title="app/http/controllers/stats.controller.ts"
// 0.2: the Date came back as a string
await Cache.put('stats', { total, at: new Date() }, 600)

// 0.3: store plain values, and rebuild rich ones when you read them
await Cache.put('stats', { total, at: new Date().toISOString() }, 600)
```

See [Cache](../cache/).

### The cache is kept per team

**Likelihood of impact: Medium**

**What changed.** Inside a tenant context (a request with a team, or `runWithTenant()`), cache keys, tags and locks belong to that team automatically. `Cache.global()` is the explicit way to share a value between teams; `Cache.forTenant(id)` names a team in jobs and commands.

**Why.** A `Cache.remember('dashboard', …)` in 0.2 could serve one customer's numbers to another. Separating teams by default makes that impossible by accident.

**Who is affected.** Apps with tenancy on that deliberately cached shared data inside requests. Apps without tenancy see no change.

```ts title="app/http/controllers/rates.controller.ts"
// shared by every team on purpose
const rates = await Cache.global().remember('exchange-rates', 3600, fetchRates)
```

---

## Authentication

### Common passwords are refused

**Likelihood of impact: Medium**

**What changed.** `@strutvane/auth` 0.3.1 refuses common passwords wherever a password is set (sign-up, reset, a change in settings, the `auth:user:*` commands). The switch is `passwords.rejectCommon` in `config/auth.ts`, and it defaults to `true`, also in apps whose `config/auth.ts` doesn't mention it.

**Why.** `password1234` passes a length rule. Refusing the obvious ones costs nothing (decision #142).

**Who is affected.** People who pick such a password from now on. Existing passwords keep working.

```ts title="config/auth.ts"
export default {
  // the rest of the file is unchanged
  passwords: {
    rejectCommon: true, // false turns the check off
  },
}
```

See [Passwords](../passwords/#breached-and-common-passwords).

---

## Queues

### The default queue connection

**Likelihood of impact: Low**

**What changed.** 0.3 adds queues. With `QUEUE_CONNECTION` empty or unset, the default is `sync` under `APP_ENV=testing` and `database` everywhere else. The `database` connection needs its tables.

**Why.** `database` needs no extra service: the jobs wait in the database you already have.

**Who is affected.** Apps that start dispatching jobs or queued notifications. Nothing changes for an app that doesn't use the queue.

```bash
node strut queue:table
node strut migrate
```

Or set `QUEUE_CONNECTION=sync` in `.env` to run every job at once, without a worker. See [Queues](../queues/).

---

## The server

### Server limits and new `.env` keys

**Likelihood of impact: Low**

**What changed.** The Node server now has slow-client and connection limits: request headers within 15 seconds, the whole request within 130 seconds, at most 100 headers and at most 1024 open connections. They're set with `SERVER_HEADERS_TIMEOUT_MS`, `SERVER_REQUEST_TIMEOUT_MS`, `SERVER_MAX_HEADERS` and `SERVER_MAX_CONNECTIONS`. A value that isn't a whole number stops the start with `invalid_server_limit`; `0` turns a limit off.

The app also reads `TRUST_PROXY` (the number of proxies in front of it) when `bootstrap/app.ts` doesn't call `trustProxies()`, and an `https://` `APP_URL` makes the `XSRF-TOKEN` cookie `Secure` and turns on HSTS in production.

**Why.** Without limits, a few slow clients can hold every connection open.

**Who is affected.** Apps behind a proxy that already enforces its own limits (you may turn ours off), and apps with uploads that take longer than two minutes.

```ini title=".env"
# A reverse proxy in front enforces its own limits
SERVER_REQUEST_TIMEOUT_MS=0
TRUST_PROXY=1
```

### Private responses get `Cache-Control: no-store`

**Likelihood of impact: Low**

**What changed.** A response for one user (a signed-in actor, an `Authorization` header, or a response that sets a cookie) gets `Cache-Control: no-store` unless the handler set its own `Cache-Control`.

**Why.** A shared cache or a browser's back button must never show one person's data to another.

**Who is affected.** Apps that relied on browsers caching signed-in API answers. Set your own header on the route if you really want caching.

---

## Facades

### `Mail` and `Notification` work now

**Likelihood of impact: Low**

**What changed.** In 0.2 the `Mail`, `Notification`, `Queue` and `Bus` facades threw `facade_not_available`. In 0.3 they work. Mail goes through the mailer `MAIL_MAILER` names (`log` in a new app).

**Who is affected.** Apps that called them inside a `try` to detect "not available yet". Remove that code.

### Uppercase error codes

**Likelihood of impact: Low**

**What changed.** Every Strutvane error code is lowercase `snake_case` (`not_found`, `validation_failed`) since 0.2. The old uppercase names are still accepted in 0.3, with one `DeprecationWarning` per name (code `STRUTVANE_UPPERCASE_ERROR_CODE`), and are going away.

**Who is affected.** Clients that compare `problem.code` with an uppercase name, and code that throws `new StrutvaneError('NOT_FOUND')`.

```ts
// before
if (problem.code === 'NOT_FOUND') showMissing()
// after
if (problem.code === 'not_found') showMissing()
```

---

## Common mistakes

### Calls to a partner fail with `port_not_allowed` after the upgrade

```text
HttpClientError [port_not_allowed]: billing.partner.example.com on port 8443 is not reached: only ports 80, 443 are allowed. Pass ports (or allow the exact host) to reach it.
```

**Why:** since 0.7 outgoing requests reach only ports 80 and 443 unless you allow more.
**Fix:** allow the port for that call, as in [Outgoing requests reach ports 80 and 443 only](#outgoing-requests-reach-ports-80-and-443-only):

```ts
await Http.acceptJson().ports([80, 443, 8443]).get(url)
```

### A report fails with `tenant_bypass_blocked_by_rls`

**Why:** on PostgreSQL, a cross-team bypass with no team set would see no rows at all, so since 0.6.3 it's refused instead of silently counting 0.
**Fix:** run the work once per team:

```ts
for (const id of teamIds) total += await runWithTenant(id, () => Project.query().count())
```

### Production won't start after the upgrade: `app_url_not_https`

```text
The app refuses to start: APP_ENV=production with an APP_URL that is not https (http://shop.example.com): session and CSRF cookies can't be Secure.
```

**Why:** since 0.6 the app refuses to run in production without an `https://` `APP_URL`, because its sign-in and CSRF cookies can't be protected over `http://`.
**Fix:** set `APP_URL` to the `https://` address people open (behind a proxy too), then start again. See [Production needs an `https` `APP_URL`](#production-needs-an-https-app_url).

```ini title=".env (production)"
APP_URL=https://shop.example.com
```


### npm says a peer dependency doesn't match

```text
npm error ERESOLVE could not resolve
npm error While resolving: @strutvane/auth@0.5.10
npm error Found: @strutvane/framework@0.8.0
```

**Why:** some core packages are on the new line and others are still on the old one. Each one works only with its own line, so npm stops rather than install a mix.
**Fix:** put all of them on the new range in `package.json` (see [Move the core packages to 0.7 together](#move-the-core-packages-to-07-together)), then run `npm install` again. If npm names `@strutvane/framework@0.8.0`, a package in your app is still on a release made for 0.7: move it to the release that accepts 0.8 (auth 0.5.11, ui 0.6.3, and the add-on table in [Update your add-ons](#update-your-add-ons-to-a-release-that-accepts-08)).

```bash
npm install @strutvane/framework@^0.8.0 @strutvane/auth@^0.5.11 @strutvane/ui@^0.6.3 @strutvane/design-crisp@^0.5.2
```

### `?include=` answers 422 after the upgrade

```json
{ "status": 422, "code": "validation_failed", "issues": [ { "path": ["query", "include"], "code": "include_not_allowed", "message": "Including \"tags\" is not allowed." } ] }
```

**Why:** the relationship isn't in the allow-list yet. Either `node strut migrate` hasn't run since the upgrade, or the method isn't a one-line return.
**Fix:** run `migrate` and read its warnings. If one names your method, rewrite it as one `return this.…(…)` line and run `migrate` again:

```bash
node strut migrate
```

### A command stops with `incompatible_package`

```text
@strutvane/charts@0.2.1 requires Strutvane ^0.5.0 || ^0.6.0, but this CLI is 0.7.1.
```

**Why:** an add-on in your app still declares only the previous line.
**Fix:** update that add-on to a version made for your line, or keep the app on the previous line until one exists (see [Update your add-ons to a release that accepts 0.7](#update-your-add-ons-to-a-release-that-accepts-07), [… that accepts 0.6](#update-your-add-ons-to-a-release-that-accepts-06), [Update the inspector and dashboards add-ons](#update-the-inspector-and-dashboards-add-ons) and [Add-ons made for 0.3 are refused](#add-ons-made-for-03-are-refused)):

```bash
npm install @strutvane/charts@^0.3.0
```

### Signed-in writes from my front end get 419 after the upgrade

**Why:** the front end is served from another origin, and 0.5 compares the `Origin` header of every signed-in write.
**Fix:** list that origin in `csrf.origins`, as in [Front ends on another origin need `csrf.origins`](#front-ends-on-another-origin-need-csrforigins):

```ts title="config/session.ts (excerpt)"
csrf: { origins: ['https://spa.example.com'] },
```

### Reports fail with `query_timed_out` after the upgrade

**Why:** a statement ran longer than `DB_STATEMENT_TIMEOUT_MS` (5 seconds by default).
**Fix:** give that query its own `timeout(ms)`, or raise the limit in `.env`, as in [Statements get a 5-second limit on the server](#statements-get-a-5-second-limit-on-the-server):

```ini title=".env"
DB_STATEMENT_TIMEOUT_MS=30000
```

### The app won't start: `auth_config_not_loaded`

**Why:** `config/auth.ts` exists, but `config/index.ts` doesn't list it.
**Fix:** add `auth: defineConfig(() => authSettings)` as shown in [Register `config/auth.ts`](#register-configauthts-in-configindexts).

### Sign-in answers 404 after the upgrade

**Why:** the UI and auth disagree about the API base. The UI calls `/api/auth/…` (its 0.3 default) while the app still serves `/api/v1`, or the other way round.
**Fix:** change `apiPrefix`, `config/api.ts` and `VITE_API_URL` **together**, as in [The API moves to `/api`](#the-api-moves-from-apiv1-to-api). Check what the app really serves:

```bash
node strut route:list
```

### `cache_value_not_serializable` after the upgrade

**Why:** something you cache isn't plain JSON (often a `Date`, a `Map` or a model instance).
**Fix:** cache plain data (`toISOString()`, `Object.fromEntries(map)`, `model.toJSON()`), and rebuild rich values when you read them.

### Jobs fail with `queue_tables_missing`

```text
node strut queue:table, then node strut migrate
```

**Why:** the app uses the `database` queue connection (the default outside tests), and its tables don't exist yet.
**Fix:** run the two commands above, or set `QUEUE_CONNECTION=sync`.

### npm says no version matches `@next`

**Why:** the `next` dist-tags are gone; every release is on `latest`.
**Fix:** use `@latest` or a plain range such as `^0.4.0`.

## Next steps

- [Release Notes](../releases/): everything new in 0.8, and in 0.7, 0.6, 0.5, 0.4 and 0.3 before it.
- [File Storage](../storage/): the new operations, disks and permissions.
- [HTTP Client](../http-client/): ports, `untrusted()` and `config/http.ts`.
- [Deployment](../deployment/): the production settings, including the `https` `APP_URL`.
- [Relationships](../orm-relationships/): relationship methods and what `?include=` accepts.
- [Queues](../queues/), [Mail](../mail/), [Notifications](../notifications/), [Task Scheduling](../scheduling/) and [Cache](../cache/): the features 0.3 added.
- [Versioning & Support](../versioning/): how versions and support windows work.
