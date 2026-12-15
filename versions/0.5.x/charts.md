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

:::caution[Not yet available]
The chart widgets for the admin (`@strutvane/charts/react`) and `node strut charts:sync`. Until they arrive, your own page reads a metric's JSON and draws it with any chart library. See the package's README for the endpoint's answer.
:::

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
