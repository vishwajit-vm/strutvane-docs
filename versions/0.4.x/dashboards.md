---
title: "Dashboards"
description: "Show the numbers that matter as stat cards, trends and top-N tables: install @strutvane/dashboards, declare a dashboard in code, and know exactly who sees which number."
---

**Dashboards** (`@strutvane/dashboards`) turn your models into numbers people can read at a glance. You declare a dashboard in code as a list of **widgets**: a stat card ("revenue in the last 30 days"), a trend ("invoices per day") or a top-N table ("invoices by status"). The server computes each widget from your database, inside the signed-in user's permissions and team, and serves it as JSON.

:::tip[In short]
`node strut add dashboards`, then `node strut make:dashboard sales` and fill in its widgets.
Every dashboard needs a permission, and a widget never counts a row the user couldn't see through the model's own API.
:::

:::note[What 0.1 has]
`@strutvane/dashboards` 0.1.0 is on npm and works with `@strutvane/framework` 0.4. It serves the dashboards as JSON, with a sidebar entry for each one; the dashboard screen in the admin UI comes in a later release.
:::

## The smallest example

Add dashboards to an existing app:

```bash
node strut add dashboards
```

**What you'll see:** the package installed and these changes to your app (`node strut remove dashboards` undoes the edits and keeps your own files):

- `config/dashboards.ts`, the settings, registered in `config/index.ts`;
- `DASHBOARDS_CACHE_TTL=60` in `.env` and `.env.example`;
- `app/dashboards/index.ts`, your list of dashboards, with an example **Overview** dashboard on your `User` model when the app has one;
- `app/providers/dashboards.provider.ts`, registered in `bootstrap/providers.ts`.

Running it twice changes nothing.

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/dashboards` followed by `node strut install:dashboards` does the same.
:::

## Declaring a dashboard

Create one with the generator. It writes the file and adds it to `app/dashboards/index.ts`:

```bash
node strut make:dashboard sales
```

Then list its widgets. This one reads an `Invoice` model with `total`, `status` and `issued_on` columns:

```ts title="app/dashboards/sales.ts"
import { count, type Dashboard, defineDashboard, stat, sum, table, trend } from '@strutvane/dashboards/server'
import { Invoice } from '../models/invoice.ts'

export const sales: Dashboard = defineDashboard({
  name: 'sales',
  label: 'Sales',
  permission: 'dashboards.sales', // required: there are no public dashboards
  widgets: [
    stat({
      name: 'revenue', label: 'Revenue', model: Invoice, aggregate: sum('total'),
      dateField: 'issued_on', periods: ['30d', '7d'], compare: true, format: 'currency',
    }),
    trend({
      name: 'per_day', label: 'Invoices per day', model: Invoice, aggregate: count(),
      dateField: 'issued_on', interval: 'day', periods: ['30d', '90d'],
    }),
    table({
      name: 'by_status', label: 'By status', model: Invoice, aggregate: count(),
      groupBy: 'status', limit: 5,
    }),
  ],
})
```

**What you'll see:** after a restart, `GET /api/_dashboards/sales/widgets/revenue?period=7d` answers with the revenue of the last 7 days, the 7 days before, and the change between them, for a user who may see it.

### The building blocks

| Part | Choices |
|---|---|
| Widgets | `stat` (one number; with `dateField` and `periods` a rolling window, and `compare: true` adds the previous window), `trend` (one value per `hour`, `day`, `week` or `month`, every bucket included), `table` (the top `limit` groups of `groupBy`) |
| Aggregates | `count()`, `sum(column)`, `avg(column)`, `min(column)`, `max(column)` |
| Periods | `<number><h, d, w, m or y>`, such as `24h`, `30d`, `12w`, `6m`, `1y`, in UTC; weeks start on Monday. The first one listed is the default |

Column names come from your model's generated types, so a typo such as `sum('totl')` doesn't compile. Columns are checked again when the app boots: hidden and secret columns, ids and team columns can never be used.

## The endpoints

| Request | Answer |
|---|---|
| `GET /api/_dashboards` | the dashboards you may open |
| `GET /api/_dashboards/sales` | the layout: the widgets you may see, their periods and data addresses |
| `GET /api/_dashboards/sales/widgets/revenue?period=7d` | one widget's data |

Errors use the same problem format as the rest of your API, with stable codes such as `validation_failed` (issue `period_not_allowed`), `payload_too_large` and `rate_limited`.

## Who sees what

Dashboards are closed by default, and the numbers follow the same rules as your API:

1. Signed-out requests get **401**.
2. A user sees a dashboard only with its `permission`. Everyone else gets **404**, as if it didn't exist.
3. A user sees a widget only when the model's **policy** allows `viewAny`, its readable fields cover every column the widget reads, and the permission `<model>.viewAny` (for example `invoice.viewAny`) is granted. The policy's list scope and the permission's row filter are **applied to the numbers**, so a widget never counts a row, or adds up a field, the user couldn't see through the API.
4. Every number is computed inside the request's team. Without a team, team-scoped widgets answer **403**.

Without a permission provider (for example before `@strutvane/auth` is installed), every dashboard stays closed. See [Authorization](../authorization/).

## Configuration

`config/dashboards.ts` holds the settings:

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `true` | Serve the endpoints |
| `path` | `/api/_dashboards` | Where the endpoints live; its last part must start with `_` |
| `navigation` | `true` | One sidebar entry per dashboard, for users who may open it |
| `cacheTtl` | `DASHBOARDS_CACHE_TTL`, else `60` | Seconds a widget result is cached, per team, user and row filter; `0` turns caching off |
| `maxRows` | `20000` | The most rows one widget may read |
| `rateLimit` | `120` | Requests per user per minute, across every endpoint (`false` turns it off) |
| `maxConcurrent` | `4` | Widget computations at once in this process |
| `timeoutMs` | `10000` | Time allowed per request; a slower one answers 503 |

:::caution[Limits of 0.1]
The framework's query builder can count in SQL but can't add up or group yet. So sums, averages, minimums, maximums, tables and long trends read the matching rows (up to `maxRows`) and add them up on the server. Keep periods short on big tables.
:::

## Common mistakes

### Every dashboard answers 404

**Why:** the signed-in user doesn't have the dashboard's permission, or the app has no permission provider yet, so every dashboard stays closed.

**Fix:** install `@strutvane/auth` if you haven't, and grant the dashboard's permission (for example `dashboards.sales`) to the right role.

```bash
node strut add auth
```

### A widget is missing from the layout

**Why:** the user may open the dashboard but not the model behind that widget: the model's policy or `<model>.viewAny` doesn't allow it. A widget the user may not see is left out on purpose.

**Fix:** grant `invoice.viewAny` (for an `Invoice` model) and check the model's policy in `app/policies/`.

### A widget answers "This widget covers too many records to compute"

```text
This widget covers too many records to compute. Choose a shorter period.
```

**Why:** the widget would read more rows than `maxRows`.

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
- [Charts](../charts/): what's planned for charts.
- [@strutvane/dashboards](../packages/dashboards/): the package page.
