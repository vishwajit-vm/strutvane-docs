---
title: Charts
description: What the charts package will add, where it stands in 0.4, and how to feed a chart from your own endpoint today, safely and per team.
---

**Charts** turn your records into pictures: how many posts were written each month, how many are still drafts, which authors write the most. A **KPI card** (a key number, like "42 new posts this month") is the smallest kind of chart.

Strutvane's charts come as an add-on package, `@strutvane/charts`. This page tells you honestly where it stands in 0.4, and shows how to build a small chart endpoint of your own in the meantime, with the same safety rules the package will follow.

:::tip[In short]
`@strutvane/charts` isn't on npm yet for 0.4, so there's nothing to `node strut add` today.
Until it is, give your chart its numbers from a small controller of your own: the ORM keeps those numbers inside the active team and away from soft-deleted rows.
:::

:::caution[Not yet available]
`@strutvane/charts` is built and tested but not published: npm only holds a reserved placeholder for the name. Its first release is server-side only: **metrics** you name in your app (the model, what to count or add up, and the groupings allowed), one endpoint that computes them, and an installer you run with `node strut add charts`. The React chart widgets come after that. Names may still change before the release, so this page doesn't show the package's code yet. See the [Package Catalogue](../packages/catalogue/) for its status.
:::

Need numbers on a dashboard today? [`@strutvane/dashboards`](../dashboards/) is on npm for 0.4: it computes stat cards, trends and top-N tables on the server, inside each user's permissions, and serves them as JSON.

## The smallest example: a chart endpoint of your own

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

## What the package will add

When `@strutvane/charts` is released, you won't need to write endpoints like the one above:

| You'll get | Why it helps |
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

### `npm install @strutvane/charts` installs an empty package

**Why:** the name is reserved on npm, and the real package isn't published yet.

**Fix:** remove it again, and use your own endpoint until the release:

```bash
npm uninstall @strutvane/charts
```

## Next steps

- [Auto CRUD & UI](../crud/): the screens your chart page sits next to.
- [Authorization](../authorization/): who may see which numbers.
- [Designs](../designs/): where colours come from.
- [Package Catalogue](../packages/catalogue/): when charts become installable.
