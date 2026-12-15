---
title: Charts
description: What the charts package does in 0.5 (named metrics computed on the server), what is still to come, and how to feed a chart from your own endpoint, safely and per team.
---

**Charts** turn your records into pictures: how many posts were written each month, how many are still drafts, which authors write the most. A **KPI card** (a key number, like "42 new posts this month") is the smallest kind of chart.

Strutvane's charts come as an add-on package, `@strutvane/charts`. This page tells you honestly where it stands in 0.5, and shows how to build a small chart endpoint of your own when you'd rather not add a package, with the same safety rules the package follows.

:::tip[In short]
`node strut add charts` installs `@strutvane/charts` and writes `app/charts/metrics.ts`, where you name the numbers the server may compute.
Your page reads them as JSON from `/api/_charts/metrics/<name>`; the chart widgets for the admin come later.
:::

## The package: named metrics

`@strutvane/charts` 0.1 is on npm (first released on 2026-12-13) and works with framework 0.4 and 0.5. It's the **server side**: you name **metrics** in your app (the model, what to count or add up, and the groupings allowed), and one endpoint computes them. Add it with:

```bash
node strut add charts
```

**What you'll see:** the package installed, and these files written (`node strut remove charts` undoes it):

- `config/charts.ts`, the settings (the endpoints live under `/api/_charts`), registered in `config/index.ts`;
- `CHARTS_CACHE_TTL` in `.env` and `.env.example`;
- `app/charts/metrics.ts`, your metrics;
- `app/providers/charts.provider.ts`, registered in `bootstrap/providers.ts`.

In an app with the usual `User` model, `app/charts/metrics.ts` starts with one metric:

```ts title="app/charts/metrics.ts"
import { defineMetric, type Metric } from '@strutvane/charts/server'
import { User } from '../models/user.ts'

export const metrics: readonly Metric[] = [
  defineMetric({
    name: 'users.new',
    label: 'New users',
    model: User,
    aggregate: 'count',
    groupBy: { field: 'created_at', interval: 'week' },
  }),
]
```

A metric fixes the model, the function and the groupings, so the browser can only name a metric and pick among the options you allowed. Every number is read through the query builder, so the team scope, soft deletes and the person's `<resource>.viewAny` row filter apply.

:::caution[0.1 is server-only]
`@strutvane/charts` 0.1 computes numbers; it draws nothing. The chart widgets for the admin (`@strutvane/charts/react`) and `node strut charts:sync` aren't available yet. Until they arrive, your own page reads a metric's JSON (below) and draws it with any chart library.
:::

## Defining metrics

Each metric is one `defineMetric({ … })` in the `metrics` list. These four cover the usual shapes; they read a `Post` model with `status` (an enum), `author_id` (a foreign id), `price` (a decimal) and `created_at`:

```ts title="app/charts/metrics.ts"
import { defineMetric, type Metric } from '@strutvane/charts/server'
import { Post } from '../models/post.ts'
import { User } from '../models/user.ts'

export const metrics: readonly Metric[] = [
  // New users per week (a date column, grouped by an interval)
  defineMetric({
    name: 'users.new',
    label: 'New users',
    model: User,
    aggregate: 'count',
    groupBy: { field: 'created_at', interval: 'week' },
  }),
  // How many posts are in each status (an enum column: one group per value)
  defineMetric({ name: 'posts.by-status', label: 'Posts by status', model: Post, aggregate: 'count', groupBy: 'status' }),
  // The 10 authors with the most posts (a foreign id column: the top N, the rest in "__other__")
  defineMetric({ name: 'posts.by-author', label: 'Posts per author', model: Post, aggregate: 'count', groupBy: 'author_id', limit: 10 }),
  // The sum of prices per month for the last 12 months, or per status when the page asks for it
  defineMetric({
    name: 'posts.price',
    label: 'Price total',
    model: Post,
    aggregate: { fn: 'sum', field: 'price' },
    groupBy: [{ field: 'created_at', interval: 'month' }, 'status'],
    range: { last: 12, unit: 'month' },
  }),
]
```

The provider checks every metric against its model when the app starts, so a misspelled or unusable column stops the boot with the fix (see [Common mistakes](#common-mistakes)).

### Which columns a metric can use

| Part | Columns it accepts |
|---|---|
| `aggregate` | `'count'` (rows), or `{ fn: 'sum' \| 'avg' \| 'min' \| 'max', field }` on a number column (`integer`, `bigInteger`, `decimal`, `double`) |
| `groupBy` | a **date** column (`date`, `timestamp`) with an `interval` of `day`, `week` or `month`; an **enum** or **boolean** column; a **foreign id** (`t.foreignId`, the top `limit` related records, 1 to 50, default 10). **String columns** can be a `groupBy` from charts **0.1.2**; in 0.1.1 they're refused. A list of options lets the page pick one with `?groupBy=`; the first is the default |
| `splitBy` | an enum or boolean column: a second series per value (stacked bars) |
| `dateField` | the date column `from` and `to` limit (default `created_at`) |
| `filterable` | the columns a page may filter on with `filter[<column>][<op>]=…` |

Never usable, in any part: the id, the team column (`tenant_id`), `deleted_at`, hidden and secret columns, and columns named like secrets. Text, JSON, slug and UUID columns have no meaningful total or grouping.

### Reading a metric

```bash
curl -b cookies.txt "http://localhost:3000/api/_charts/metrics/posts.by-status"
```

(The cookies come from [signing in with curl](../authentication/#calling-these-routes-from-a-terminal); your own page's `fetch` sends them for you.)

**What you'll see** (something like this):

```json
{
  "data": [
    { "key": "draft", "values": { "value": 13 } },
    { "key": "published", "values": { "value": 22 } }
  ],
  "series": [{ "key": "value" }],
  "meta": { "name": "posts.by-status", "label": "Posts by status", "fn": "count", "field": null, "groupBy": "status", "groupKind": "category", "interval": null, "splitBy": null, "dateField": "created_at", "from": "…", "to": "…", "timezone": "UTC", "minGroupSize": null, "suppressedCells": 0, "truncated": false }
}
```

Each point has a `key` (a bucket start such as `2026-12-01`, an enum value, a related id, `__other__` for everything past the top N, or `__none__` for empty values) and one value per series. A page may narrow a metric, never widen it:

| Parameter | Example | What it does |
|---|---|---|
| `from`, `to` | `?from=2026-01-01&to=2026-07-01` | The range in UTC (`to` excluded) |
| `interval` | `?interval=day` | Another of the metric's intervals, for a date grouping |
| `groupBy` | `?groupBy=status` | Another of the metric's `groupBy` options |
| `limit` | `?limit=5` | A smaller top N (1 to 50) |
| `filter` | `?filter[status][in]=draft,published` | Only on the metric's `filterable` columns |

An unknown parameter is refused with `422`, never ignored, so a typo can't silently change a number. `GET /api/_charts/manifest` lists the metrics the signed-in person may read.

Need stat cards and trends on a page in the admin today? [`@strutvane/dashboards`](../dashboards/) 0.2 has its own admin pages in a 0.5 app.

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

export default defineRoutes([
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

**Fix:** count through the model (`Post.query()…count()`), and give tenant tables a tenant column:

```ts
schema.table('posts', (t) => t.tenant())
```

### "no tenant is active" when I call my stats endpoint

```text
TenantRequiredError: "posts" is tenant-scoped, but no tenant is active. …
```

**Why:** the request reached the controller without a current team, for example from a script that never picked one.

**Fix:** call it as a signed-in person with a team selected; requests get their team from the session.

### A metric answers 404 for a signed-in user

**Why:** the person may not `viewAny` the metric's resource, or may not read a field it uses. A metric someone may not see answers exactly like one that doesn't exist, so metric names can't be probed.

**Fix:** grant that person `viewAny` on the resource (for example `users.viewAny` for `users.new`), in your policy or role map:

```ts title="app/policies/user.policy.ts (excerpt)"
viewAny(user: AuthUser | null): boolean {
  return user !== null && (user.roles ?? []).includes('admin')
}
```

## Next steps

- [Auto CRUD & UI](../crud/): the screens your chart page sits next to.
- [Authorization](../authorization/): who may see which numbers.
- [Designs](../designs/): where colours come from.
- [Package Catalogue](../packages/catalogue/): when charts become installable.
