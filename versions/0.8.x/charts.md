---
title: Charts
description: What the charts package does today (named metrics computed on the server), what is still to come, and how to feed a chart from your own endpoint, safely and per team.
---

**Charts** turn your records into pictures: how many posts were written each month, how many are still drafts, which authors write the most. A **KPI card** (a key number, like "42 new posts this month") is the smallest kind of chart.

Strutvane's charts come as an add-on package, `@strutvane/charts`. This page tells you honestly where it stands today, and shows how to build a small chart endpoint of your own when you'd rather not add a package, with the same safety rules the package follows.

:::tip[In short]
`node strut add charts` installs `@strutvane/charts` and writes `app/charts/metrics.ts`, where you name the numbers the server may compute.
Your page reads them as JSON from `/api/_charts/metrics/<name>`; the chart widgets for the admin come later.
:::

## What you get

- Named metrics you define in code: what to count or add up, and which groupings are allowed.
- Computed in the database, inside each person's permissions, the model's policy and their team.
- Small groups hidden for data about people, when you ask for it.
- Rate, concurrency and size limits on every request.

## The package: named metrics

`@strutvane/charts` 0.3.0 is on npm (released 2027-01-01; first released on 2026-12-13) and needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. Since 0.3, a metric also follows its model's own policy (see [What changed](#what-changed-version-by-version)). Since 0.2, grouped charts are added up in the database instead of reading rows first, with the same answers, so large tables no longer hit a row cap; more than `maxGroups` groups (10,000 by default, in `config/charts.ts`) answers 422 `payload_too_large` instead of a shortened chart, and a closed request cancels its statement. It's the **server side**: you name **metrics** in your app (the model, what to count or add up, and the groupings allowed), and one endpoint computes them. Add it with:

```bash
node strut add charts
```

**What you'll see:** the package installed, and these files written (`node strut remove charts` undoes it):

```text
Charts are served at /api/_charts. Add metrics in app/charts/metrics.ts; a metric is visible to users with <resource>.viewAny.
  update       .env
  update       .env.example
  create       app/charts/metrics.ts
  create       app/providers/charts.provider.ts
  update       bootstrap/providers.ts
  create       config/charts.ts
  update       config/index.ts
✔ Added @strutvane/charts (7 file(s) changed).
```

- `config/charts.ts`, the settings (the endpoints live under `/api/_charts`), registered in `config/index.ts`;
- `CHARTS_CACHE_TTL` in `.env` and `.env.example`;
- `app/charts/metrics.ts`, your metrics;
- `app/providers/charts.provider.ts`, registered in `bootstrap/providers.ts`.

If you installed the package with `npm install @strutvane/charts` yourself, `node strut install:charts` runs the same installer.

A metric fixes the model, the function and the groupings, so the browser can only name a metric and pick among the options you allowed. Every number is read through the query builder, so the team scope, soft deletes and the person's `<resource>.viewAny` row filter apply.

:::caution[Replace the starting metric]
In an app with the usual `User` model, the installer writes one example metric, `users.new` (new users per week). In a 0.6 app the `users` table is **internal** (framework and sign-in bookkeeping), and charts never read internal tables, so that metric is switched off when the app starts. `node strut dev` prints:

```text
@strutvane/charts: metric "users.new" is invalid and has been switched off.

  Problem:    Metric "users.new": users is an internal table (framework or identity bookkeeping, such as sessions or tokens). Charts never read internal tables: chart an app table instead.
  Defined at: app/charts/metrics.ts:6:3
  Effect:     This metric is switched off: it answers 404 (401 signed out) and is left out of the manifest. The app and every other metric keep working.
```

Nothing else breaks. Replace it with a metric on one of your own models, as below.
:::

:::caution[0.1 is server-only]
`@strutvane/charts` 0.1 computes numbers; it draws nothing. The chart widgets for the admin (`@strutvane/charts/react`) and `node strut charts:sync` aren't available yet. Until they arrive, your own page reads a metric's JSON (below) and draws it with any chart library.
:::

## Defining metrics

Each metric is one `defineMetric({ … })` in the `metrics` list. These read a `Project` model made by this migration (an enum, an optional string and the timestamps):

```ts title="database/migrations/2026_12_15_100806_create_projects_table.ts (excerpt)"
schema.create('projects', (t) => {
  t.id()
  t.string('name', 120)
  t.enum('status', ['draft', 'active', 'done']).default('draft')
  t.string('owner_name', 80).nullable()
  t.timestamps()
})
```

```ts title="app/charts/metrics.ts"
import { defineMetric, type Metric } from '@strutvane/charts/server'
import { Project } from '../models/project.ts'

export const metrics: readonly Metric[] = [
  // How many projects are in each status (an enum column: one group per declared value)
  defineMetric({ name: 'projects.by-status', label: 'Projects by status', model: Project, aggregate: 'count', groupBy: 'status' }),
  // The 5 owners with the most projects (a string column; charts 0.1.2 and later)
  defineMetric({ name: 'projects.by-owner', label: 'Projects per owner', model: Project, aggregate: 'count', groupBy: 'owner_name', limit: 5 }),
  // New projects per month over the last 12 months, or per status when the page asks for ?groupBy=status
  defineMetric({
    name: 'projects.new',
    label: 'New projects',
    model: Project,
    aggregate: 'count',
    groupBy: [{ field: 'created_at', interval: 'month' }, 'status'],
    range: { last: 12, unit: 'month' },
  }),
]
```

Two more shapes, for a model with a number column (`total`, a `decimal`) and a foreign id (`customer_id`, a `t.foreignId`):

```ts
defineMetric({ name: 'invoices.revenue', model: Invoice, aggregate: { fn: 'sum', field: 'total' }, groupBy: { field: 'issued_on', interval: 'month' } })
defineMetric({ name: 'invoices.by-customer', model: Invoice, aggregate: 'count', groupBy: 'customer_id', limit: 10 })
```

A metric is checked twice:

- **Its shape, when the file is imported:** a name that isn't dot-separated lowercase words (`projects.by-status`), a `limit` outside 1 to 50, or `min`/`max` with `privacy` throws a `ChartsDefinitionError` at once, like a type error.
- **Its columns, against the database schema, when the app starts.** A metric that doesn't fit its model (a misspelled, dropped or unusable column) **never stops the app**: that metric alone is switched off, answers like an unknown name (404, or 401 signed out) and is left out of the manifest, while the app and every other metric keep working. The reason is logged as `charts.metric_invalid`, and with `APP_ENV=local` it's also printed in a frame, like the `users.new` one above. Fix the metric and restart.

### Which columns a metric can use

| Part | Columns it accepts |
|---|---|
| `aggregate` | `'count'` (rows), or `{ fn: 'sum' \| 'avg' \| 'min' \| 'max', field }` on a number column (`integer`, `bigInteger`, `decimal`, `double`) |
| `groupBy` | a **date** column (`date`, `timestamp`) with an `interval` of `day`, `week` or `month`; an **enum** or **boolean** column (every declared value); a **foreign id** (`t.foreignId`) or a **string** column (`t.string`, from charts 0.1.2): the top `limit` values (1 to 50, default 10), the rest folded into `__other__`. A list of options lets the page pick one with `?groupBy=`; the first is the default |
| `splitBy` | an enum or boolean column: a second series per value (stacked bars). Not a string column |
| `dateField` | the date column `from` and `to` limit (default `created_at`) |
| `filterable` | number, date, enum, boolean and foreign id columns a page may filter on with `filter[<column>][<op>]=…` (`eq`, `ne`, `in`, `gt`, `gte`, `lt`, `lte`, `null`); not string columns, and not allowed together with `privacy` |

Never usable, in any part: the id, the team column (`tenant_id`), `deleted_at`, hidden and secret columns, columns named like secrets, internal tables (such as `users`), long text (`t.text`), JSON, slug, UUID and `foreignUuid` columns. A string column with a unique index can't be a group either: every group would be one record.

**String groups hold untrusted text.** Their keys are whatever was stored (a name, but also `<script>`), so a result grouped by a string column carries `meta.openKeys: true`, and the manifest lists that grouping under `openGroupBy`. Show the keys as text, never as HTML. Values are grouped exactly as stored: `Ada` and `ada` are two groups.

### Reading a metric

```bash
curl -b cookies.txt "http://localhost:3000/api/_charts/metrics/projects.by-status"
```

(The cookies come from [signing in with curl](../authentication/#calling-these-routes-from-a-terminal); your own page's `fetch` sends them for you.)

**What you'll see** (recorded with charts 0.1.2 on framework 0.5.4; your numbers and dates differ):

```json
{
  "data": [
    { "key": "draft", "values": { "value": 3 } },
    { "key": "active", "values": { "value": 3 } },
    { "key": "done", "values": { "value": 1 } }
  ],
  "series": [{ "key": "value" }],
  "meta": { "name": "projects.by-status", "label": "Projects by status", "fn": "count", "field": null, "groupBy": "status", "groupKind": "category", "interval": null, "splitBy": null, "dateField": "created_at", "from": "2026-01-01T00:00:00.000Z", "to": "2027-01-01T00:00:00.000Z", "timezone": "UTC", "minGroupSize": null, "suppressedCells": 0, "truncated": false }
}
```

And the string grouping, asking for the top 2 owners:

```bash
curl -b cookies.txt "http://localhost:3000/api/_charts/metrics/projects.by-owner?limit=2"
```

```json
{
  "data": [
    { "key": "Ada", "values": { "value": 2 } },
    { "key": "Grace", "values": { "value": 2 } },
    { "key": "__other__", "values": { "value": 1 } },
    { "key": "__none__", "values": { "value": 2 } }
  ],
  "series": [{ "key": "value" }],
  "meta": { "name": "projects.by-owner", "groupBy": "owner_name", "groupKind": "category", "truncated": true, "openKeys": true, "…": "…" }
}
```

Each point has a `key` (a bucket start such as `2026-12-01`, an enum value, a stored string, a related id, `__other__` for everything past the top N, or `__none__` for empty values) and one value per series. `meta.truncated` is `true` when something was folded into `__other__`. A page may narrow a metric, never widen it:

| Parameter | Example | What it does |
|---|---|---|
| `from`, `to` | `?from=2026-01-01&to=2026-07-01` | The range in UTC (`to` excluded) |
| `interval` | `?interval=day` | Another of the metric's intervals, for a date grouping |
| `groupBy` | `?groupBy=status` | Another of the metric's `groupBy` options |
| `limit` | `?limit=5` | A smaller top N (1 to 50) |
| `filter` | `?filter[status][in]=draft,active` | Only on the metric's `filterable` columns |

An unknown parameter is refused, never ignored, so a typo can't silently change a number:

```json
{"type":"about:blank","title":"Validation failed","status":422,"code":"validation_failed","detail":"The chart request has invalid parameters.","issues":[{"path":["colour"],"field":"colour","code":"unknown_parameter","params":{"parameter":"colour"},"message":"\"colour\" is not a chart parameter. Use from, to, interval, groupBy, limit or filter[field][op]."}]}
```

`GET /api/_charts/manifest` lists the metrics the signed-in person may read, with their `groupByOptions`, `intervals` and `filterable` columns.

### Who may read a metric

A metric is checked against the permission `<table>.viewAny` (`projects.viewAny` for the metrics above; set `permission` to use another resource name). Someone who may not read it gets exactly the answer of a metric that doesn't exist: `401` signed out, `404` signed in, so metric names can't be probed.

Since charts 0.3.0, the model's own **policy** must agree too: a metric shows only when the permission allows it **and** the model's policy allows `viewAny`. The policy's `viewScope` is added to every query, and its `readableFields` narrow the fields a metric may use. A model without a policy shows no chart, so give every model you chart a policy with `viewAny` and `viewScope` (see [Authorization](../authorization/)).

:::caution[In an app with teams, grant it by name]
Inside a team, the wildcard grants of a role (`owner: ['*']`, `member: ['*.viewAny', …]`) only reach resources the sign-in package knows to be team data, and a metric's resource isn't one of them. So in 0.6 every metric answers `404` to a team's owner and members, and the manifest is empty (`{"version":1,"metrics":[]}`), until you add the permission by its exact name to the team roles in `config/auth.ts`:

```ts title="config/auth.ts (excerpt)"
"owner": {
  "scope": "tenant",
  "permissions": [
    "*",
    "projects.viewAny"
  ]
},
```

Add it to `member` too if members should see the numbers. The numbers stay inside the current team either way.
:::

Need stat cards and trends on a page in the admin today? [`@strutvane/dashboards`](../dashboards/) 0.3 has its own admin pages in a 0.6 or 0.7 app.

## A chart endpoint of your own

A donut of posts by status needs one number per status. Write an invokable controller:

```ts title="app/http/controllers/post-stats.controller.ts"
import type { HttpContext } from '@strutvane/framework'
import { Post } from '../../models/post.ts'

/** GET /api/stats/posts-by-status: how many posts there are in each status. */
export class PostStatsController {
  async __invoke(ctx: HttpContext): Promise<Response> {
    const statuses = ['draft', 'published'] as const
    const data = await Promise.all(
      statuses.map(async (status) => ({ key: status, value: await Post.query().where('status', status).count() })),
    )
    return ctx.json({ data })
  }
}
```

Add its route, behind sign-in:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { HealthController } from '../app/http/controllers/health.controller.ts'
import { PostStatsController } from '../app/http/controllers/post-stats.controller.ts'
import resources from './resources.gen.ts'

export default defineRoutes([
  ...resources,
  Route.get('/health', HealthController).name('api.health'),
  Route.get('/stats/posts-by-status', PostStatsController).middleware('auth').name('stats.posts-by-status'),
])
```

**What you'll see** for `GET /api/stats/posts-by-status`:

```json
{ "data": [ { "key": "draft", "value": 13 }, { "key": "published", "value": 22 } ] }
```

Hand `data` to any React chart library in a page of your own (see [Customising Screens](../crud-customising/#pages-of-your-own)).

## What the ORM already does for your numbers

Because the controller counts through the ORM, these rules apply without you writing them:

- **Teams:** on a tenant table, every count is limited to the active team, so team A never sees team B's numbers. See [Tenancy](../tenancy/).
- **Soft deletes:** deleted posts aren't counted.
- **No raw SQL:** values are always sent as bound parameters.

What the ORM can't know is **who** may see the numbers. Check that yourself, the same way your policy guards the list: see [Authorization](../authorization/). A count is still data, so a person who may not list posts shouldn't see how many there are.

## What the package adds

With `@strutvane/charts`, you don't need to write endpoints like the one above:

| You get | Why it helps |
|---|---|
| Named metrics in your app | The browser only names a metric and picks among the options you allowed, so a request can never sum a column you didn't mean to share |
| One endpoint for all of them | Checked against the resource's `viewAny` and its row filter, inside the active team |
| Field rules per person | A metric over a field someone may not read answers exactly like an unknown one |
| Small-group privacy | For data about people, groups too small to be anonymous are hidden |
| Limits | A cap on rows read, a rate limit per person and team, and a cache per tenant |

## Common mistakes

### My chart shows another team's numbers

**Why:** the numbers were computed with hand-written SQL, or the table has no tenant column, so the ORM had nothing to limit.

**Fix:** count through the model (`Post.query()…count()`), and give team tables a tenant column: `t.tenant()` in the migration that creates them (see [Adding a table in a teams app](../tenancy/#adding-a-table-in-a-teams-app)).

### "no tenant is active" when I call my stats endpoint

```text
TenantRequiredError: "posts" is tenant-scoped, but no tenant is active. …
```

**Why:** the request reached the controller without a current team, for example from a script that never picked one.

**Fix:** call it as a signed-in person with a team selected; requests get their team from the session.

### A metric answers 404 for a signed-in user

**Why:** one of three things:

- the metric was switched off when the app started (a column it names doesn't exist or can't be used, or its table is internal, like `users`). The terminal running `node strut dev` shows a framed "is invalid and has been switched off" report, and the logs have `charts.metric_invalid`;
- the person may not `viewAny` the metric's resource (`projects.viewAny` for a metric on `projects`), or may not read a field it uses;
- in an app with teams, the permission isn't granted by its exact name (see [Who may read a metric](#who-may-read-a-metric)).

A metric someone may not see answers exactly like one that doesn't exist, so metric names can't be probed.

**Fix:** read the boot report and fix the metric, or grant the permission in `config/auth.ts`:

```ts title="config/auth.ts (excerpt)"
"member": {
  "scope": "tenant",
  "permissions": [
    "*.viewAny",
    "projects.viewAny"
  ]
},
```

## Next steps

- [Auto CRUD & UI](../crud/): the screens your chart page sits next to.
- [Authorization](../authorization/): who may see which numbers.
- [Designs](../designs/): where colours come from.
- [Dashboards](../dashboards/): stat cards, trends and tables with admin pages.
- [Package Catalogue](../packages/catalogue/): every add-on and its version.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.3.0 (2027-01-01)

- A metric now also asks the model's own policy: it shows only when the permission **and** the policy's `viewAny` allow it, and the policy's row and field rules narrow the numbers. A model without a policy shows no chart.
- **Upgrade step:** give every model you chart a policy with `viewAny` and `viewScope`.
- Works with framework 0.7 as well.

### 0.2.1 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.2.0 (2026-12-31)

- Charts now count rows in the database, so big tables load fast and no longer hit a row cap. The answers are the same.
- More groups than `maxGroups` (10,000 by default) answer 422 instead of a shortened chart.
- A closed browser request stops its query. Needs framework 0.5 or later.

### 0.1.3 (2026-12-27)

- `node strut add charts` prints the permissions charts check, with a line to paste into `config/auth.ts`.

### 0.1.2 (2026-12-15)

- You can group by a text column: the top values, with the rest counted as "other".
- One broken metric is switched off with a clear message, instead of stopping the app from starting.
- Stricter privacy for small groups.

### 0.1.1 (2026-12-14)

- A metric you may not see answers exactly like one that doesn't exist, so nobody can guess metric names.

### 0.1.0 (2026-12-13)

- First release: named metrics computed on the server, field rules per person, privacy metrics and load limits.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-charts/blob/main/CHANGELOG.md).
