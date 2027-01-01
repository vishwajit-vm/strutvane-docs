---
title: "Querying"
description: "Find exactly the rows you need with typed conditions, grouping, ordering, limits, totals and averages, request-driven search and filters, and safe raw SQL."
---

A **query** is a question you ask the database: "which posts are published, newest first?". In Strutvane you build it with the **query builder**: a chain of methods that starts with `Post.query()` (or a shortcut like `Post.where(...)`) and ends with a method that runs it, such as `get()` or `first()`.

Every column name and value is checked by TypeScript against your migrations, and every value is sent to the database separately from the SQL (a **bound parameter**), so user input can never become SQL.

:::tip[In short]
`await Post.where('status', 'published').orderBy('created_at', 'desc').get()`: chain conditions, then run the query with `get()`, `first()` or `count()`.
Two friendly surprises: `!=` also matches empty (`NULL`) values, the way `!==` does in JavaScript, and "contains" is `whereContains()`, never a `LIKE` with wildcards.
:::

## The smallest query

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { Post } from '../../models/post.ts'

const posts = await Post.where('status', 'published').orderBy('title').get()
console.log(posts.map((post) => post.title))
```

**What you'll see:**

```text
[ 'Alpha', 'Gamma' ]
```

The examples on this page use four posts: **Alpha** (published, with a body), **Beta** (draft), **Gamma** (published) and **Delta 100%** (draft). Only Alpha has a `body`.

## How a query is built and run

1. **Start** a query: `Post.query()`, or a shortcut on the model (`Post.where(...)`, `Post.with(...)`, `Post.withTrashed()`, `Post.onlyTrashed()`).
2. **Add** conditions, ordering, limits, relationships and scopes. Each method returns the same builder, so you can chain them.
3. **Run** it with a terminal method. Nothing is sent to the database before this step.

| Terminal method | Returns | Use it when |
|---|---|---|
| `get()` | `Post[]` (may be empty) | you want a list |
| `first()` | `Post` or `undefined` | you want one row, if any |
| `firstOrFail()` | `Post`, or throws `ModelNotFoundError` | the row must exist (becomes a 404) |
| `find(key)` / `findOrFail(key)` | one row by its key | you know the id |
| `count()` | `number` | you only need how many |
| `sum()`, `avg()`, `min()`, `max()` | one value | you want a total, an average, or the smallest or largest value (see [Totals, averages and groups](#totals-averages-and-groups)) |
| `aggregate()` | one plain row per group | you want numbers per day, per status or per anything (see [Totals, averages and groups](#totals-averages-and-groups)) |
| `exists()` | `boolean` | you only need "any at all?" |
| `paginate()` / `cursorPaginate()` | a page | see [Pagination](../orm-pagination/) |
| `toSql()` | `{ sql, params }`, without running | you want to see the SQL |

## Conditions

### Equal to a value

```ts
await Post.query().where('status', 'published').get()
```

The value is typed by the column: `where('status', 'archived')` doesn't compile when the column only allows `draft` and `published`, and `where('author_id', 'abc')` doesn't compile because `author_id` is a number.

### Comparisons

Pass an operator in the middle. The allowed operators are `=`, `!=`, `<>`, `<`, `<=`, `>` and `>=`:

```ts
await Post.query().where('published_on', '>=', '2026-01-01').where('id', '>', 100).get()
```

Several `where()` calls are joined with **AND**: every condition must match.

### OR

```ts
const rows = await Post.query().where('title', 'Alpha').orWhere('title', 'Beta').orderBy('title', 'desc').get()
// → titles: [ 'Beta', 'Alpha' ]
```

`orWhere()` takes the same forms as `where()`.

### Grouping with parentheses

Pass a function to `where()` (or `orWhere()`) to group conditions, like brackets in maths:

```ts
const rows = await Post.query()
  .where('status', 'published')
  .where((query) => query.where('title', 'Alpha').orWhere('title', 'Beta'))
  .get()
// SQL: WHERE status = ? AND (title = ? OR title = ?)
// → titles: [ 'Alpha' ]
```

Without the group, `status = 'published' AND title = 'Alpha' OR title = 'Beta'` would also return the draft Beta. When in doubt, group.

### In a list, or not

```ts
await Post.query().whereIn('title', ['Gamma', 'Alpha', 'Nope']).get() // → Alpha, Gamma
await Post.query().whereIn('title', []).get()                         // → [] (an empty list matches nothing)
await Post.query().whereNotIn('status', ['draft']).get()              // → Alpha, Gamma
```

### Empty values (NULL)

`NULL` is the database's "no value". These find rows with or without a value:

```ts
await Post.query().whereNull('body').count()     // → 3: posts with no body
await Post.query().whereNotNull('body').get()    // → Alpha
await Post.query().where('body', null).count()   // → 3: the same as whereNull
```

### `!=` includes empty values

In plain SQL, `body <> 'x'` silently skips rows where `body` is `NULL`. Strutvane's `!=`, `<>` and `whereNotIn` include them, the way `!==` works in JavaScript:

```ts
// body is NULL for Beta, Gamma and Delta, and 'has a body' for Alpha.
await Post.query().where('body', '!=', 'has a body').count() // → 3, not 0
await Post.query().where('body', '!=', null).count()         // → 1 (only rows with a body)
```

### Contains and starts with

For "contains" and "starts with" there are two methods instead of a `LIKE` operator. Both ignore upper and lower case, and `%` and `_` are ordinary characters, not wildcards:

```ts
await Post.query().whereContains('title', '100%').get()      // → [ 'Delta 100%' ]
await Post.query().whereStartsWith('slug', 'gam').get()      // → [ 'Gamma' ]
```

Because `%` is literal, a user searching for `100%` finds exactly that, and a search for `%` doesn't match every row.

## Ordering and limiting

```ts
await Post.query().orderBy('title').get()                 // A → Z ('asc' is the default)
await Post.query().orderBy('created_at', 'desc').get()    // newest first
await Post.query().orderBy('status').orderBy('title').get() // by status, then by title
await Post.query().latest().get()                         // newest by created_at
await Post.query().latest('published_on').first()         // newest by another column
await Post.query().orderBy('title').limit(2).offset(1).get()
// → [ 'Beta', 'Delta 100%' ] (skip 1, take 2)
```

`latest()` sorts by `created_at`, newest first. On a table without timestamps, pass a column: `latest('id')`. `limit()` and `offset()` take whole numbers of 0 or more.

## Shortcuts on the model

These start a query for you, so you can skip `.query()`:

```ts
await Post.where('status', 'draft').get()
await Post.with('author').get()          // see Relationships
await Post.withTrashed().find(1)         // see Soft Deletes
await Post.onlyTrashed().get()
```

## Branching a query with `clone()`

The builder changes in place. To build two queries from a common start, `clone()` it:

```ts
const base = Post.query().where('status', 'published')
const total = await base.clone().count()
const newest = await base.clone().latest().limit(5).get()
console.log(total, newest.length)
// → 2 2
```

Without `clone()`, the `latest().limit(5)` would also change `base`.

## Totals, averages and groups

Sometimes you don't want the rows themselves, only a number about them: the total of all paid invoices, the average budget, how many posts went out each day. These numbers are called **aggregates**, and since 0.5 the query builder computes them in the database, in one statement.

The examples in this section use an `invoices` table with a `total` column (`t.decimal('total', 10, 2)`), a `status` column (`t.string('status')`), an optional `notes` column and the usual timestamps.

### One number: `sum`, `avg`, `min`, `max` and `count`

Chain your conditions as usual, then end the query with the aggregate you want:

```ts title="app/http/controllers/report.controller.ts (excerpt)"
import { Invoice } from '../../models/invoice.ts'

const paid = Invoice.query().where('status', 'paid')

const total = await paid.clone().sum('total')       // exact text, such as '1250.50', or null
const average = await paid.clone().avg('total')     // '312.625000', or null
const first = await paid.clone().min('created_at')  // a Date, or null
const howMany = await paid.clone().count()          // every matching row
const withNotes = await paid.clone().count('notes') // rows whose notes column isn't empty
console.log(total, average, first, howMany, withNotes)
```

**What you'll see** (something like this, for four paid invoices):

```text
1250.50 312.625000 2026-12-01T09:30:00.000Z 4 1
```

A few things are worth knowing:

- **Money stays exact.** The sum of an integer or decimal column comes back as **text** at the column's scale (`'1250.50'`), never as a JavaScript number, so nothing is rounded on the way. An average of such a column is exact too, with four more decimals than the column. A `double` column gives a plain `number`.
- **No rows means `null`.** When no row has a value, `sum()`, `avg()`, `min()` and `max()` answer `null`. Write `(await query.sum('total')) ?? '0'` when you'd rather show zero.
- **`min()` and `max()`** take number, date and timestamp columns, and give back the same kind of value a row would (a `Date` for a timestamp).
- **The usual rules apply.** An aggregate sees exactly the rows `get()` would: the team scope, soft deletes and your global scopes are all applied.

### Numbers per group: `aggregate()`

For a chart or a report you usually want one number **per** something: per status, per day, per customer. `aggregate()` does that in one statement. You name the groups in `by` and the numbers in `values`:

```ts title="app/http/controllers/report.controller.ts (excerpt)"
import { bucket, count, sum } from '@strutvane/framework/database'
import { Invoice } from '../../models/invoice.ts'

const rows = await Invoice.query()
  .where('status', 'paid')
  .aggregate({
    by: { day: bucket('created_at', 'day', { timeZone: 'UTC' }) },
    values: { revenue: sum('total'), invoices: count() },
    orderBy: [['day', 'asc']],
  })
```

**What you'll see** (something like this):

```ts
[
  { day: 2026-12-01T00:00:00.000Z, revenue: '800.00', invoices: 2 },
  { day: 2026-12-02T00:00:00.000Z, revenue: '450.50', invoices: 2 },
]
```

- **Groups** in `by` are plain column names (`status: 'status'`) or time buckets: `bucket(column, 'hour' | 'day' | 'week' | 'month', { timeZone: 'UTC' })`. A bucket is the start of its hour, day, week (weeks start on Monday) or month, in UTC.
- **Values** use the helpers `sum`, `avg`, `min`, `max` and `count` from `@strutvane/framework/database`.
- **`orderBy` and `limit`** sort the groups and keep the top N, for a "top 10 customers" table. Groups with empty values come last.
- **Rows are plain and typed.** Each row is a frozen object whose keys are the names you chose, so TypeScript knows that `rows[0].revenue` is text.

**A safety limit.** A grouped aggregate refuses to return more than 10,000 groups instead of quietly cutting the list, so a chart never loses its tail without you knowing. Pass `{ maxGroups }` as the second argument for one query, or set `configureOrm({ maxAggregateGroups })` for the whole app.

:::danger[Column names come from your code]
Write every aggregate column, group and bucket in your own code. Never take them from a request (for example `?groupBy=` or `?sum=`): in 0.8, only hidden columns are refused, and the checks for which fields a person may read come in a later release.
:::

### Just a few columns: `selectRows()`

When a list or a chart needs only a few columns of many rows, `selectRows()` reads just those, as plain frozen objects instead of models:

```ts
const slim = await Post.query().selectRows('id', 'title', 'created_at').latest().limit(50).get()
// → [ { id: 7, title: 'Alpha', created_at: 2026-12-01T09:30:00.000Z }, … ]
```

The values get the same casts as a model's, and hidden columns are refused. Because the rows are plain objects, they carry no relationships: `with()` and `withCount()` can't be combined with `selectRows()`.

### Giving a query a time limit

A slow report shouldn't hold a database connection after the visitor has gone. `timeout(ms)` gives a query a deadline, and `withSignal(signal)` cancels it when an `AbortSignal` fires (for example when the visitor closes the page):

```ts
const total = await Invoice.query().timeout(5_000).sum('total')
const posts = await Post.query().withSignal(controller.signal).get()
```

When the time runs out or the signal fires, the query stops with a `QueryAbortedError` (code `query_timed_out` or `query_aborted`). If it isn't caught, the client gets a 503, so it knows to try again later. The deadline covers every statement of the query, including the relationships `with()` loads, and a cancelled query is never retried for you.

Every statement also gets a time limit on the database server: 5 seconds by default, set with `DB_STATEMENT_TIMEOUT_MS` in `.env` (`0` means no limit). See [Database](../database/) for the other settings.

## Changing the rows a query selects: `update()`

Since framework 0.7.0, `update(values)` changes every row the query selects, in one statement, and returns how many rows **matched**. Use it when the rule "only if it's still in this state" matters, such as claiming a piece of work that two workers might grab at the same time:

```ts title="app/jobs/send-delivery.ts (excerpt)"
import { Delivery } from '../models/delivery.ts'

const won = await Delivery.query().where('id', id).where('state', 'pending').update({ state: 'sending' })
if (won === 0) return // another worker claimed it first
```

**What you'll see:** `1` for the worker that won and `0` for the other one. The database checks the condition and changes the row in one step, so exactly one worker wins. This is called a **compare-and-set**.

It's scoped exactly like `get()`: the team filter, soft deletes, global scopes and `wherePolicy()` all apply, so a tenant can never change another tenant's rows. Values go through the model's casts as `save()` writes them, and `updated_at` is set for you. Because it's one statement, no model events run.

To keep it safe, some shapes are refused before any SQL runs, with an `OrmUsageError`:

| Code | When |
|---|---|
| `update_without_condition` | the query has no `where()` of its own (the team filter doesn't count), so it would change every row |
| `update_forbidden_column` | `values` names the tenant column, the primary key, `created_at`, `updated_at` or `deleted_at` |
| `update_unsupported` | the query has `orderBy()`, `limit()`, `offset()`, `with()`, a join, a `whereHas()` on the same table, or `values` is empty |

`fillable` doesn't apply here: this is your own server code choosing columns, never request input. Don't pass a request body to `update()`.

## Search, filter and sort from a request

Your own conditions use typed column names. When names come from a **request** (a URL like `?search=hello&sort=-title`), they're plain strings, so the builder has three methods that check every name at runtime against the table and refuse anything unknown:

```ts
await Post.query().search('100%', ['title', 'body']).get()   // → [ 'Delta 100%' ]
await Post.query().filter('status', 'in', ['draft']).sort('-title').get()
await Post.query().filter('title', 'startsWith', 'ga').get() // → [ 'Gamma' ]
await Post.query().filter('body', 'null', true).count()      // → 3: posts with no body
await Post.query().filter('body', 'null', false).count()     // → 1: posts with a body
```

- **`search(term, columns, exactColumns?)`**: rows where **any** of the columns contains the term, or any of `exactColumns` (such as `['id']`) equals it when the term is a valid value for that column. Case-insensitive; `%` and `_` are ordinary characters; a blank term adds nothing; at most 200 characters. To require every word, call it once per word: that's what the generated API's `?search=` does (up to 5 words).
- **`filter(column, operator, value)`**: operators are `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in` (a list), `contains`, `startsWith` and `null` (`true` for "is empty", `false` for "has a value").
- **`sort('-created_at,title')`**: comma-separated columns; a minus sign means descending.

A typical controller reads them from the URL:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
const search = ctx.query.get('search') ?? ''
const sort = ctx.query.get('sort') ?? '-created_at'

const posts = await Post.query()
  .search(search, ['title', 'body'])
  .sort(sort)
  .limit(25)
  .get()
return ctx.json({ data: posts })
```

**What you'll see** for `GET /api/posts?search=alp&sort=title`:

```json
{ "data": [ { "id": 1, "title": "Alpha", "status": "published" } ] }
```

(shortened: every column of the post is included).

:::caution[Existing isn't the same as allowed]
These methods only check that a column **exists**. Before passing names from a request, also check that the column may be searched, sorted or filtered (the generated CRUD API checks the lists in `.strutvane/resources.json`; see [Search, Filters & Sorting](../crud-search/)). Otherwise a user could sort by a column you never meant to expose. In the generated API, `filter[status]=draft` means `filter[status][eq]=draft`, and several values repeat the key: `filter[status][in]=draft&filter[status][in]=sent` (see [Query Builder](../queries/#the-same-thing-from-a-url)).
:::

Hostile input stays data:

```ts
await Post.query().where('title', "x' OR '1'='1").count() // → 0, it's only a strange title
Post.query().sort('title; DROP TABLE posts')              // throws OrmUsageError: no such column
```

## Raw SQL, safely

When you need SQL the builder can't express, use `whereRaw` with the `sql` tag. Values inside `${…}` are always bound, and `sql.id()` quotes a column name for the current database:

```ts
import { sql } from '@strutvane/framework/database'

const minimum = 5
const rows = await Post.query()
  .whereRaw(sql`length(${sql.id('title')}) >= ${minimum}`)
  .orderBy('title')
  .get()
// → [ 'Alpha', 'Delta 100%', 'Gamma' ]
```

On tenant tables, raw conditions that name a tenant table are refused inside a tenant, because Strutvane can't check them for the tenant condition, and with no tenant at all they stop with `tenant_required`. See [Tenancy](../orm-tenancy/).

## Seeing the SQL

`toSql()` shows the statement and its values without running it:

```ts
const { sql: text, params } = Post.query().where('status', 'published').orderBy('title').toSql()
console.log(text)
console.log(params)
```

**What you'll see** (something like this; quoting depends on your database, MySQL uses backticks):

```text
SELECT `posts`.* FROM `posts` WHERE `posts`.`status` = ? AND `posts`.`deleted_at` IS NULL ORDER BY `posts`.`title` ASC
[ 'published' ]
```

Notice the `deleted_at IS NULL`: soft-deleted rows are left out automatically. On a tenant table you'd also see the tenant condition.

## Loading relations from a request: `?include=`

The generated API loads relations when a client asks for them with `include`:

```text
GET /api/posts?include=category,tags
```

The names are your model's own relation methods: `Post.category()` is `include=category`, and `Post.tags()` (a `belongsToMany` through the `post_tag` pivot) is `include=tags`. For a method to be includable, it takes no parameters and its whole body is one `return this.belongsTo(…)`, `this.hasMany(…)` or `this.belongsToMany(…)`:

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { Category } from './category.ts'
import { Tag } from './tag.ts'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  category() {
    return this.belongsTo(Category, 'category_id')
  }

  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
}
```

**What you'll see:** after `node strut migrate`, both names are in the allow-list in `.strutvane/resources.json`, and each post in the answer carries its `category` and its `tags`. (A relationship to `users`, such as `author()`, is never included: `users` is one of Strutvane's own tables. See [Relationships](../orm-relationships/#the-allow-list-in-resourcesjson).)

A few things keep this safe and fast:

- **Only allow-listed names work.** Anything else answers `422 include_not_allowed`. Run `node strut migrate` after adding or changing a relation, so the list is up to date; until then, a changed relation is refused and a warning names the fix.
- **Methods that aren't plain relations are skipped**, never run. They're listed under `skippedRelations` with the reason (`chained`, `shape`, `arguments`, `schema`), and `migrate` prints them.
- **The related model's policy decides** which related rows each user sees, and which of their fields.
- **A `belongsToMany` include is capped** at 100 rows per parent by default (`configureOrm({ maxIncludedPerParent })` from `@strutvane/framework/database`). A cut list is reported as `meta.truncated` on a list, and in the `Strutvane-Truncated-Includes` header on one record.

`Post.relationNames()` lists a model's relation methods in your own code. See [Relationships](../orm-relationships/) for every relation type.

## Three queries, from small to advanced

**Small:** one condition.

```ts
const drafts = await Post.where('status', 'draft').get()
```

**Typical:** a page of a list screen, with a scope, a relationship and a count.

```ts
const page = await Post.query()
  .published()
  .with('author')
  .withCount('tags')
  .latest()
  .paginate(25, 1)
```

**Advanced:** a reusable base query, a grouped OR, a relationship filter and a raw condition.

```ts
import { sql } from '@strutvane/framework/database'

const recent = Post.query().where('published_on', '>=', '2026-01-01')

const needsReview = await recent
  .clone()
  .where((query) => query.whereNull('body').orWhere('status', 'draft'))
  .whereHas('tags', (query) => query.where('name', 'news'))
  .whereRaw(sql`length(${sql.id('title')}) < ${10}`)
  .orderBy('published_on', 'desc')
  .get()
```

:::caution[Not yet available]
These aren't built yet: `join`/`leftJoin`, a `select()` that returns models with only some columns (use [`selectRows()`](#just-a-few-columns-selectrows) for plain rows), `having`, `distinct`, `when(condition, fn)`, `lockForUpdate`, `increment`/`decrement` on a query, bulk `update`/`delete`, `pluck`/`value`, and streaming large tables with `cursor()`/`chunkById()`. Until then, use [raw SQL](../database/#running-your-own-sql) through the connection. Totals, averages and groups are built: see [above](#totals-averages-and-groups).
:::

## Common mistakes

### "is not a supported operator"

```text
OrmUsageError: "LIKE" is not a supported operator. Use one of: = != <> < <= > >=. For text search use whereRaw with the sql tag.
```

**Why:** `where()` only accepts comparison operators, so a typo can never turn into SQL.

**Fix:** for "contains" searches, use `whereContains()`, `search()` or `filter(column, 'contains', text)`:

```ts
await Post.query().whereContains('title', 'hello').get()
```

### "whereRaw() needs a sql fragment, not a string"

```text
OrmUsageError: whereRaw() needs a sql`…` fragment, not a string. Strings would let user input become SQL; put values in ${…} inside the sql tag.
```

**Why:** a plain string could contain user input, which is how SQL injection happens.

**Fix:** write `` whereRaw(sql`length(${sql.id('title')}) > ${10}`) `` instead of `whereRaw('length(title) > 10')`.

### A typo in a column name from a request

```text
OrmUsageError: "posts" has no column "titel". Did you mean "title"? Columns come from your migrations.
```

**Why:** `sort()`, `filter()` and `search()` check names at runtime. (In your own code, a typo in `where()` is already a compile error.)

**Fix:** use the real column name. Every column is listed in `.strutvane/types/models.d.ts` (the `Post` interface).

### Sort direction from user input

```text
OrmUsageError: Sort direction must be "asc" or "desc", not "asc; DROP TABLE posts".
```

**Fix:** map user input to `'asc'` or `'desc'` yourself, or use `sort('-title')`, which parses the minus sign safely.

### A filter operator that doesn't exist

```text
OrmUsageError: "like" is not a filter operator. Use one of: eq, ne, gt, gte, lt, lte, in, contains, startsWith, null.
```

**Fix:** use one of the listed operators; for `in`, pass a list: `filter('status', 'in', ['draft', 'published'])`.

### A very long search term

```text
OrmUsageError: Search text is limited to 200 characters.
```

**Why:** long "contains" searches are slow, and a limit keeps one request from tying up the database.

**Fix:** cut the term in your request validation, or tell the user it's too long.

### A negative limit or offset

```text
OrmUsageError: limit() needs a whole number of 0 or more; got -1.
```

**Fix:** check numbers from the URL before using them, or use [pagination](../orm-pagination/), which checks them for you.

### `latest()` on a table without timestamps

```text
OrmUsageError: "tags" has no created_at column; pass the column to sort by, e.g. latest('id').
```

**Fix:** `latest('id')`, or add `t.timestamps()` to the table in a new migration.

### "is not possible: … is a string column"

```text
OrmUsageError: sum("status") is not possible: invoices.status is a string column. sum() and avg() take integer, decimal and double columns.
```

**Why:** you can only add up or average numbers. Your generated types usually catch this when you compile; this message is the safety net when they're out of date.

**Fix:** aggregate a number column, and run `node strut migrate` so the generated types know each column's kind:

```ts
await Invoice.query().sum('total')
```

### "has more than 10000 groups"

```text
AggregateTooManyGroupsError: The aggregate over invoices has more than 10000 groups. Narrow the filters or the grouping, pass a top-N limit, or raise maxGroups.
```

**Why:** the grouping produced more groups than the safety limit, for example one bucket per hour over several years. Strutvane refuses instead of dropping groups silently.

**Fix:** narrow the period, use a bigger bucket, or keep only the top N:

```ts
await Invoice.query().aggregate({ by: { status: 'status' }, values: { revenue: sum('total') }, orderBy: [['revenue', 'desc']], limit: 10 })
```

## Next steps

- [Relationships](../orm-relationships/): load authors and tags with your posts.
- [Scopes](../orm-scopes/): give common conditions a name.
- [Pagination](../orm-pagination/): split results into pages.
