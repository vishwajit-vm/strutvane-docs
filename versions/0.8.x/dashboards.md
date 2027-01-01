---
title: "Dashboards"
description: "Show the numbers that matter as stat cards, trends and top-N tables: install @strutvane/dashboards, declare a dashboard in code, and know exactly who sees which number."
---

**Dashboards** (`@strutvane/dashboards`) turn your models into numbers people can read at a glance. You declare a dashboard in code as a list of **widgets**: a stat card ("revenue in the last 30 days"), a trend ("invoices per day") or a top-N table ("invoices by status"). The server computes each widget from your database, inside the signed-in user's permissions and team, and serves it as JSON.

:::tip[In short]
`node strut add dashboards`, then `node strut make:dashboard sales` and fill in its widgets.
Every dashboard needs a permission, and a widget never counts a row the user couldn't see through the model's own API.
:::

:::note[Which version you get]
`@strutvane/dashboards` 0.3.4 is on npm (released 2027-01-01) and needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0` (framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8); `node strut add dashboards` installs it. It serves every dashboard as JSON and, since 0.2, also as a page in the admin: one page per dashboard at `/dashboards/<name>`, under a **Dashboards** heading in the sidebar, for the people who hold its permission. (Apps on framework 0.4 stay on dashboards 0.1, which serves JSON only.)
:::

## What you get

- Dashboards declared in code, with stat, trend and table widgets.
- One admin page per dashboard, in the sidebar, for the people who hold its permission.
- Numbers computed in the database, inside each person's team and row rules.
- Cached per person, with rate, concurrency and time limits.

## The smallest example

Add dashboards to an existing app:

```bash
node strut add dashboards
```

**What you'll see:** the package installed and these changes to your app:

- `config/dashboards.ts`, the settings, registered in `config/index.ts`;
- `DASHBOARDS_CACHE_TTL=60` in `.env` and `.env.example`;
- `app/dashboards/index.ts`, your list of dashboards. It starts **empty**, with a short commented guide, because a new app has no model of its own yet;
- `app/providers/dashboards.provider.ts`, registered in `bootstrap/providers.ts`.

The app boots as it is, and `GET /api/_dashboards` answers an empty list. Running the installer twice changes nothing, and it never edits your policies (`app/policies/`). Its last message tells you the next step: a dashboard on one of your own models ([below](#declaring-a-dashboard)).

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/dashboards` followed by `node strut install:dashboards` does the same.
:::

## Declaring a dashboard

Create one with the generator. It writes the file and adds it to `app/dashboards/index.ts`:

```bash
node strut make:dashboard projects
```

**What you'll see:**

```text
✔ Created app/dashboards/projects.ts. Grant dashboards.projects to the roles that should see it.
```

The new file has an empty `widgets` list and a commented example. Fill it in. This one reads a `Project` model with a `status` enum and the usual timestamps (the model from [Adding a table in a teams app](../tenancy/#adding-a-table-in-a-teams-app)):

```ts title="app/dashboards/projects.ts"
import { count, type Dashboard, defineDashboard, stat, table, trend } from '@strutvane/dashboards/server'
import { Project } from '../models/project.ts'

export const projects: Dashboard = defineDashboard({
  name: 'projects',
  label: 'Projects',
  permission: 'dashboards.projects', // required: there are no public dashboards
  widgets: [
    stat({
      name: 'new_projects', label: 'New projects', model: Project, aggregate: count(),
      dateField: 'created_at', periods: ['30d', '7d'], compare: true,
    }),
    trend({
      name: 'per_day', label: 'Projects per day', model: Project, aggregate: count(),
      dateField: 'created_at', interval: 'day', periods: ['30d', '90d'], chart: 'bar',
    }),
    table({
      name: 'by_status', label: 'By status', model: Project, aggregate: count(),
      groupBy: 'status', limit: 5,
    }),
  ],
})
```

Then grant its permission (`dashboards.projects`) to the roles that should see it, in `config/auth.ts` (see [Who sees what](#who-sees-what)). After a restart, the dashboard is at `/dashboards/projects` in the admin, and its JSON under `/api/_dashboards/projects`.

A sum needs a number column. For an `Invoice` model with a `total` decimal and an `issued_on` date:

```ts
stat({
  name: 'revenue', label: 'Revenue (EUR)', model: Invoice, aggregate: sum('total'),
  dateField: 'issued_on', periods: ['30d', '7d'], compare: true, format: 'currency',
})
```

### The building blocks

| Part | Choices |
|---|---|
| Widgets | `stat` (one number; with `dateField` and `periods` a rolling window, and `compare: true` adds the previous window and the change), `trend` (one value per `hour`, `day`, `week` or `month`, every bucket included; drawn as a line, or as bars with `chart: 'bar'`), `table` (the top `limit` groups of `groupBy`, 1 to 100, default 10) |
| Aggregates | `count()`, `sum(column)`, `avg(column)`, `min(column)`, `max(column)`. Sums of integer and decimal columns are exact |
| Columns | `sum`, `avg`, `min` and `max` take a number column; `dateField` takes a `date` or `timestamp` column; a table's `groupBy` takes an enum, boolean, foreign id (`foreignId`), number or short string column |
| Periods | `<number><h, d, w, m or y>`, such as `24h`, `30d`, `12w`, `6m`, `1y`, in UTC; weeks start on Monday. The first one listed is the default |
| Every widget also takes | `description`, `span` (grid columns, 1 to 12; default 3 for a stat, 6 for a trend or table), `format` and `resource` (see below) |
| A dashboard also takes | `description`, `icon` (a [Tabler](https://tabler.io/icons) icon name, default `layout-dashboard`) and `order` (its place in the sidebar, default 100) |

`format` is a hint for the screen; the server never rounds. It's `number` (the default), `currency` (2 decimals and **no currency symbol**, so name the currency in the label, as in "Revenue (EUR)") or `percent` (a ratio: `0.25` is shown as 25 %).

Names: a dashboard's `name` is lowercase letters, digits, `_` and `-`, starting with a letter; a widget's `name` is lowercase letters, digits and `_`.

Column names come from your model's generated types, so a typo such as `sum('totl')` doesn't compile. Columns are checked again when the app boots: hidden and secret columns, ids and team columns can never be used.

## The endpoints

| Request | Answer |
|---|---|
| `GET /api/_dashboards` | the dashboards you may open |
| `GET /api/_dashboards/projects` | the layout: the widgets you may see, how to draw each one, their periods and data addresses |
| `GET /api/_dashboards/projects/widgets/new_projects?period=7d` | one widget's data |

**What you'll see** for the dashboard above (recorded with dashboards 0.2.0 on framework 0.5.4; your numbers and times differ). The layout:

```json
{"version":1,"dashboard":{"name":"projects","label":"Projects","description":null,"icon":"layout-dashboard","order":100},"widgets":[
  {"name":"new_projects","kind":"stat","display":"stat","label":"New projects","description":null,"span":3,"fn":"count","periods":["30d","7d"],"interval":null,"format":"number","href":"/api/_dashboards/projects/widgets/new_projects"},
  {"name":"per_day","kind":"trend","display":"bar","label":"Projects per day","description":null,"span":6,"fn":"count","periods":["30d","90d"],"interval":"day","format":"number","href":"/api/_dashboards/projects/widgets/per_day"},
  {"name":"by_status","kind":"table","display":"table","label":"By status","description":null,"span":6,"fn":"count","periods":[],"interval":null,"format":"number","href":"/api/_dashboards/projects/widgets/by_status"}]}
```

The stat for the last 7 days, compared with the 7 days before (`change` is `null` when the previous value is 0):

```json
{"version":1,"dashboard":"projects","widget":"new_projects","fn":"count","period":"7d","computedAt":"2026-12-19T17:42:39.462Z","kind":"stat","window":{"from":"2026-12-12T17:42:39.462Z","to":"2026-12-19T17:42:39.462Z"},"value":7,"previous":0,"previousWindow":{"from":"2026-12-05T17:42:39.462Z","to":"2026-12-12T17:42:39.462Z"},"change":null}
```

The table:

```json
{"version":1,"dashboard":"projects","widget":"by_status","fn":"count","period":null,"computedAt":"2026-12-19T17:42:39.503Z","kind":"table","window":null,"groupBy":"status","rows":[{"key":"active","value":3},{"key":"draft","value":3},{"key":"done","value":1}],"truncated":false}
```

A trend answers `points`, one `{ "start": "2026-11-20T00:00:00.000Z", "value": 0 }` per bucket, empty buckets included.

Errors use the same problem format as the rest of your API, with stable codes such as `validation_failed`, `payload_too_large` and `rate_limited`. A period the widget doesn't offer:

```json
{"type":"about:blank","title":"Validation failed","status":422,"code":"validation_failed","detail":"The dashboard request has invalid parameters.","issues":[{"path":["period"],"field":"period","code":"period_not_allowed","params":{"allowed":"30d, 7d"},"message":"period must be one of: 30d, 7d."}],"fieldErrors":{"period":["period must be one of: 30d, 7d."]}}
```

## The admin page

You don't write any UI. Each dashboard is a page in `@strutvane/ui`'s admin at `/dashboards/<name>`: a grid of cards with a period control, under a **Dashboards** heading in the sidebar, refreshed every `cacheTtl` seconds (at least 30) while it's open. Only people who hold the dashboard's permission get the page; the framework lists it in the admin manifest (`/.well-known/strutvane.json`) like this:

```json
{"id":"dashboards.projects","type":"widget-grid","typeVersion":1,"path":"/dashboards/projects","title":"Projects","nav":{"group":"Dashboards","icon":"layout-dashboard","order":100},"layout":{"endpoint":"/api/_dashboards/projects"},"refresh":{"seconds":60}}
```

Which widgets appear is still decided per person by the layout endpoint. To translate a dashboard's title, define `dashboards.dashboard.<name>.title` (and `.description`) in your app's message catalog; the sidebar heading is `dashboards.nav.group`.

## Who sees what

Dashboards are closed by default, and the numbers follow the same rules as your API:

1. Signed-out requests get **401**.
2. A user sees a dashboard only with its `permission`. Everyone else gets **404**, as if it didn't exist.
3. A user sees a widget only when the model's **policy** allows `viewAny`, its readable fields cover every column the widget reads, and the permission `<model>.viewAny` (for example `invoice.viewAny`) is granted. The policy's list scope and the permission's row filter are **applied to the numbers**, so a widget never counts a row, or adds up a field, the user couldn't see through the API.
4. Every number is computed inside the request's team. Without a team, team-scoped widgets answer **403**.

Without a permission provider (for example before `@strutvane/auth` is installed), every dashboard stays closed. See [Authorization](../authorization/).

The permission name of a model is its class name in lowerCamel case: `Project` → `project`, so its widgets need `project.viewAny`. Set `resource` on a widget to check another name.

### Granting the permissions

Permissions come from the roles in `config/auth.ts`. In an app **without** teams, a role whose list has `*` (the installer's `admin`) already holds every dashboard and model permission.

In an app **with teams**, grant both permissions by their exact names to the team roles. Inside a team, a role's wildcards (`owner: ['*']`, `member: ['*.viewAny', …]`) only reach the team's own tables, and a dashboard isn't one, so in 0.6 the list stays empty (`{"version":1,"dashboards":[]}`) and the layout shows no widget until you name them:

```ts title="config/auth.ts (excerpt)"
"owner": {
  "scope": "tenant",
  "permissions": [
    "*",
    "dashboards.projects",
    "project.viewAny"
  ]
},
```

Add the same two lines to `member` if members should see the dashboard. The model's policy must allow `viewAny` too: the `ProjectPolicy` from [Adding a table in a teams app](../tenancy/#adding-a-table-in-a-teams-app) does. The numbers stay inside the current team.

### A dashboard on users

The app's `app/policies/user.policy.ts` lets nobody list users, admins included, so every widget on `User` stays hidden until you decide otherwise. The installer never makes that decision for you. To let admins count users (everyone else still sees only their own record), add these rules yourself:

```ts title="app/policies/user.policy.ts"
import { type AuthUser, hasAdminRole } from '@strutvane/framework'
import type { User } from '../models/user.ts'

export default class UserPolicy {
  viewAny(actor: AuthUser | null): boolean {
    return hasAdminRole(actor)
  }

  // view() and viewScope() must agree: widgets that read rows ask view() for each one.
  view(actor: AuthUser | null, user: User): boolean {
    return hasAdminRole(actor) || (actor !== null && String(actor.id) === String(user.id))
  }

  viewScope(actor: AuthUser | null): boolean {
    return hasAdminRole(actor)
  }
}
```

**What you'll see:** admins with the `user.viewAny` permission (the `admin` role has it) now see the widgets on `User`.

:::caution[This rule applies everywhere]
The policy isn't only for dashboards. It also answers your own `authorize()` and `allows()` calls, and any users API or screen you add later. Make sure that's what you want.
:::

## Removing dashboards

```bash
node strut remove dashboards
```

**What you'll see:** the provider, the config registration and the `.env` keys removed, and the files the installer wrote deleted while they're still as it wrote them. Files you changed or added (for example from `make:dashboard`) are kept, and the ones that still import `@strutvane/dashboards` are named: delete them, or their imports, before `npm run typecheck`.

## Configuration

`config/dashboards.ts` holds the settings:

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `true` | Serve the endpoints |
| `path` | `/api/_dashboards` | Where the endpoints live; its last part must start with `_` |
| `uiPath` | `/dashboards` | Where the admin shows each dashboard: `<uiPath>/<name>`. Move it if your app already has a page there (the app stops at start-up with `screen_path_conflict`) |
| `navigation` | `true` | One sidebar entry per dashboard, for users who may open it (`false`: reachable by link only) |
| `navigationGroup` | `Dashboards` | The sidebar heading for the dashboard pages |
| `cacheTtl` | `DASHBOARDS_CACHE_TTL`, else `60` | Seconds a widget result is cached, per team, user and row filter; `0` turns caching off |
| `maxGroups` | `10000` | The most groups one table or trend may have (since 0.3); more answers 422 `payload_too_large`, never a shortened table |
| `maxRows` | `20000` | The most rows one widget may read, in the few cases that still read rows (see below) |
| `rateLimit` | `120` | Requests per user per minute, across every endpoint (`false` turns it off) |
| `maxConcurrent` | `4` | Widget computations at once in this process |
| `timeoutMs` | `10000` | Time allowed per request; a slower one answers 503 |

:::note[Computed in the database (since 0.3)]
Every widget is added up in the database with the query builder's totals and groups: a stat is one statement per period, a trend one statement grouped by its time bucket, and a table one statement grouped by its column, ranked on the server. The answers are the same as 0.2's, but large tables no longer hit a row cap. `maxRows` still applies in three cases that read rows: a policy whose `view(user, record)` reads the record, a string table on MySQL or MariaDB (their default collations would merge `Ada`, `ada` and `Adá`), and an exact sum or average of a decimal over 15 digits on SQLite. A request that runs out of time cancels its running statement.
:::

## Common mistakes

### Every dashboard answers 404

`GET /api/_dashboards` answers `{"version":1,"dashboards":[]}` and every dashboard address answers 404.

**Why:** the signed-in user doesn't have the dashboard's permission, or the app has no permission provider yet, so every dashboard stays closed. In an app with teams, a team role's `*` doesn't count for dashboards.

**Fix:** install `@strutvane/auth` if you haven't, and grant the dashboard's permission (for example `dashboards.projects`) to the right role, by its exact name in an app with teams (see [Granting the permissions](#granting-the-permissions)).

```bash
node strut add auth
```

### My dashboard on `User` shows no widget

**Why:** the app's `UserPolicy` lets nobody list users, so widgets on `User` are hidden, and their addresses answer 404.

**Fix:** add `viewAny`, `view` and `viewScope` to `app/policies/user.policy.ts` as shown in [A dashboard on users](#a-dashboard-on-users).

### A widget is missing from the layout

**Why:** the user may open the dashboard but not the model behind that widget: the model's policy or `<model>.viewAny` doesn't allow it. A widget the user may not see is left out on purpose.

**Fix:** grant `invoice.viewAny` (for an `Invoice` model; by its exact name in an app with teams) and check the model's policy in `app/policies/`.

### A widget answers "This widget covers too many records to compute"

```text
This widget covers too many records to compute. Choose a shorter period.
```

**Why:** the widget would read more rows than `maxRows` (in one of the three cases that still read rows), or a table would have more groups than `maxGroups`.

**Fix:** ask for a shorter period (`?period=7d`), or raise `maxRows` in `config/dashboards.ts` if your server can take it.

### The app won't boot: "must be a named class"

```text
model "…" must be a named class so its policy and permissions can be found: export class Invoice extends Model('invoices') {}.
```

**Why:** policies and permissions are found by the model's class name.

**Fix:** export the model as a named class:

```ts title="app/models/invoice.ts"
import { Model } from '@strutvane/framework/database'

export class Invoice extends Model('invoices') {}
```

## Next steps

- [Authorization](../authorization/): policies and permissions, which decide every number.
- [Charts](../charts/): named metrics for your own chart pages.
- [@strutvane/dashboards](../packages/dashboards/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.3.4 (2027-01-01)

- A policy's answer lets rows through only when it is exactly `true`, the same rule the framework uses everywhere.

### 0.3.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.3.2 (2027-01-01)

- Opening a dashboard page no longer trips the rate limit: widgets wait their turn instead of getting "Too many dashboard requests".

### 0.3.1 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.3.0 (2026-12-31)

- Widgets are added up in the database, so big tables load fast. The answers are the same.
- A table with more groups than `maxGroups` answers 422 instead of being cut short, and a request that runs out of time stops its query.

### 0.2.2 (2026-12-27)

- `node strut add dashboards` and `make:dashboard` print the permissions to grant, with a line to paste into `config/auth.ts`.

### 0.2.1 (2026-12-19)

- One widget that doesn't fit its model is switched off with a clear message, instead of stopping the app.
- Stricter rules for which columns and tables a widget may read.

### 0.2.0 (2026-12-13)

- Dashboards appear as pages in the admin, under a "Dashboards" heading in the sidebar, with labels you can translate. Needs framework 0.5.

### 0.1.1 (2026-12-12)

- The installer no longer writes an example dashboard that showed nothing, and `node strut remove dashboards` undoes everything it wrote.

### 0.1.0 (2026-12-08)

- First release: dashboards in code, served as JSON, inside each team and row rules.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-dashboards/blob/main/CHANGELOG.md).
