---
title: "Query Builder"
description: "Every method of Strutvane's typed query builder in one place, the SQL each one produces on MySQL, PostgreSQL and SQLite, totals and groups, time limits, safe raw SQL, debugging, and what's coming (joins, chunking)."
---

The **query builder** is the object you get from `Post.query()`: you chain methods onto it (`where`, `orderBy`, `limit`…) to describe the rows you want, and a final method (`get`, `first`, `count`…) runs one SQL statement and gives you the result. It's fully typed from your migrations: a wrong column name, a value of the wrong type or a misspelled enum value is a compile error.

This page is the **reference**: every method, what it produces, and how the three databases differ. For a guided tour with the blog example, start with [ORM: Querying](../orm-querying/).

:::tip[In short]
Start from a model and chain: `await Post.query().where('status', 'draft').latest().limit(10).get()`. Every column name is checked against your migrations, and values are always sent separately from the SQL.
From a URL, the generated API reads `filter[status]=draft` (that means "equals"), `sort=-created_at` and `search=launch` for you.
:::

## The smallest query

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { Post } from '../../models/post.ts'

const drafts = await Post.query().where('status', 'draft').orderBy('created_at', 'desc').limit(10).get()
console.log(drafts.length, drafts[0]?.title)
```

**What you'll see:**

```text
2 A draft
```

`drafts` is a `Post[]`: each item is a model with typed columns.

## How a query becomes SQL

1. **You build.** Each method adds to a plain description of the query. Nothing runs yet, and column names are checked against your schema as you go (a typo fails right here, with a suggestion).
2. **The model adds its own rules.** Soft-deleted rows are left out, the model's global scopes are added, and on team tables the team condition is added. Your conditions are wrapped in brackets first, so an `orWhere` of yours can never escape them.
3. **The grammar writes SQL** for your database, with placeholders instead of values.
4. **A final check** refuses the statement if it could reach another team's rows.
5. **The connection runs it**, sending the values separately, and the rows become models (booleans, dates and decimals converted).

The builder is **mutable**: each method changes the query and returns it. To branch one base query into two, use `clone()`.

## Every method

### Conditions

| Method | Example | SQL (PostgreSQL) |
|---|---|---|
| `where(column, value)` | `where('status', 'draft')` | `"posts"."status" = $1` |
| `where(column, operator, value)` | `where('created_at', '>=', since)` | `"posts"."created_at" >= $1` |
| `where(column, null)` | `where('body', null)` | `"posts"."body" IS NULL` |
| `where((q) => …)` | `where((q) => q.where('a', 1).orWhere('b', 2))` | `("posts"."a" = $1 OR "posts"."b" = $2)` |
| `orWhere(…)` | same forms as `where` | `… OR …` |
| `whereIn(column, values)` | `whereIn('status', ['draft', 'published'])` | `"posts"."status" IN ($1, $2)` |
| `whereNotIn(column, values)` | `whereNotIn('status', ['draft'])` | NULL-safe: rows where `status` is empty also match |
| `whereNull(column)` / `whereNotNull(column)` | `whereNull('published_on')` | `"posts"."published_on" IS NULL` |
| `whereContains(column, text)` | `whereContains('title', '100%')` | case-insensitive "contains"; `%` and `_` are plain text |
| `whereStartsWith(column, text)` | `whereStartsWith('slug', 'how-to')` | case-insensitive "starts with" |
| `whereHas(relation, (q) => …)` | `whereHas('posts', (q) => q.where('status', 'published'))` | `EXISTS (SELECT …)` |
| `whereRaw(fragment)` | ``whereRaw(sql`length(${sql.id('title')}) > ${60}`)`` | your SQL, values bound |

**Operators** are `=`, `!=`, `<>`, `<`, `<=`, `>` and `>=`; anything else (`like`, `ilike`) is refused with a hint. `!=` and `<>` are **NULL-safe**: `where('status', '!=', 'draft')` also returns rows whose status is empty, the way `!==` works in JavaScript. Plain SQL `!=` would silently skip them.

### Requests: search, filter and sort

These take **strings from a request** and check every column name, so they're safe to feed with query-string values (the generated API uses them).

| Method | Example | What it does |
|---|---|---|
| `search(term, columns, exactColumns?)` | `search('hello', ['title', 'body'], ['id'])` | Case-insensitive: rows where **any** of `columns` contains the term, or any of `exactColumns` equals it (an exact column is only compared when the term is a valid value for it, such as `12` for an id). Blank terms are ignored. Call it once per word to require every word. |
| `filter(column, operator, value)` | `filter('status', 'in', ['draft', 'published'])` | One filter. Operators: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `contains`, `startsWith`, `null` (`true` = is empty, `false` = isn't). |
| `sort(spec)` | `sort('-created_at,title')` | Comma-separated columns, `-` for descending. |

A column that exists isn't automatically one users may filter on: the generated API also checks each name against the allow-lists in `.strutvane/resources.json`. Do the same in your own controllers (see [ORM: Querying](../orm-querying/#search-filter-and-sort-from-a-request)).

### Order and size

| Method | Example | Notes |
|---|---|---|
| `orderBy(column, direction = 'asc')` | `orderBy('created_at', 'desc')` | The direction is checked at runtime too, because it often comes from a URL. |
| `latest(column = 'created_at')` | `latest()` | Newest first. |
| `limit(count)` | `limit(10)` | At most this many rows. |
| `offset(count)` | `offset(20)` | Skip this many rows. |

### Relations, scopes and soft deletes

| Method | Example | Guide |
|---|---|---|
| `with(...paths)` | `with('author', 'tags')`, `with('posts.tags')`, `with({ posts: (q) => q.where('status', 'published') })` | [Relationships](../orm-relationships/) |
| `withCount(...relations)` | `withCount('tags')` → `post.tags_count` | [Relationships](../orm-relationships/) |
| your scopes | `published()`, `ofStatus('draft')` | [Scopes](../orm-scopes/) |
| `withoutGlobalScope(name)` | `withoutGlobalScope('visible')` | [Scopes](../orm-scopes/) |
| `withTrashed()` / `onlyTrashed()` | `withTrashed().find(7)` | [Soft Deletes](../orm-soft-deletes/) |
| `unsafeWithoutTenancy(reason)` | `unsafeWithoutTenancy('nightly usage report')` | [ORM: Tenancy](../orm-tenancy/) |

### Running the query

| Method | Returns | Notes |
|---|---|---|
| `get()` | `Post[]` | Every matching row. |
| `first()` | `Post \| undefined` | Adds `LIMIT 1`. |
| `firstOrFail()` | `Post` | Throws `ModelNotFoundError` (a 404 in a controller). |
| `find(id)` / `findOrFail(id)` | `Post \| undefined` / `Post` | By primary key, within the query's conditions. |
| `count()` / `count(column)` | `number` | `SELECT COUNT(*)`, ignoring order, limit and offset. With a column, counts the rows where that column isn't empty. |
| `sum(column)` / `avg(column)` | text, a `number`, or `null` | Exact decimal text (`'1250.50'`) for integer and decimal columns; a `number` for `double` columns; `null` when no row has a value. See [Totals, averages and groups](../orm-querying/#totals-averages-and-groups). |
| `min(column)` / `max(column)` | the column's value, or `null` | Number, date and timestamp columns only. |
| `aggregate({ by, values, orderBy, limit }, { maxGroups })` | plain, typed rows | Numbers per group in one statement, with the helpers `sum`, `avg`, `min`, `max`, `count` and `bucket` from `@strutvane/framework/database`. More than 10,000 groups by default are refused with `aggregate_too_many_groups`. |
| `selectRows(...columns)` | plain, frozen rows | Only these columns, with no model instances. Can't be combined with `with()` or `withCount()`. |
| `exists()` | `boolean` | Whether at least one row matches. |
| `paginate(perPage?, page?)` | `{ data, total, perPage, currentPage, lastPage }` | Numbered pages. See [Pagination](../pagination/). |
| `cursorPaginate(perPage?, cursor?)` | `{ data, perPage, nextCursor }` | Fast pages for long lists. |
| `toSql()` | `{ sql, params }` | The SQL and its values, **without** running it. |
| `clone()` | a new builder | An independent copy of the query so far. |
| `timeout(ms)` / `withSignal(signal)` | the same builder | Stop the query after `ms` milliseconds, or when the signal fires, with `QueryAbortedError` (`query_timed_out` / `query_aborted`, a 503 if it reaches the client). |

### The same thing from a URL

The generated CRUD API turns the query string into these calls for you, after checking every name against the resource's allow-lists in `.strutvane/resources.json`:

| In the URL | Means |
|---|---|
| `filter[status]=draft` | `status` equals `draft` (short for `filter[status][eq]=draft`) |
| `filter[created_at][gte]=2026-11-01` | one filter with an operator, such as `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `contains` or `startsWith` (each column allows the ones that fit its type) |
| `filter[status][in]=draft&filter[status][in]=sent` | several values: **repeat the key**, one value each |
| `search=launch party` | every word must appear, each in any searchable column (at most 5 words, 200 characters) |
| `sort=-created_at,title` | comma-separated columns, `-` for descending (at most 5) |
| `include=category,tags` | load relations (see [ORM: Querying](../orm-querying/)) |

A comma is always part of the value, never a separator, so `filter[title][eq]=Hello, world` looks for exactly "Hello, world".

```bash
curl "http://localhost:3000/api/posts?filter[status][in]=draft&filter[status][in]=published&sort=-created_at"
```

**What you'll see:** drafts and published posts, newest first. A name that isn't allowed, or an unknown parameter, gives one `422 validation_failed` that lists **every** problem at once (`filter_not_allowed`, `operator_not_allowed`, `unknown_parameter`…), so you can fix them all in one go.

## SQL on each database

The same query produces slightly different SQL per database. You never write these differences yourself; they matter when you read `toSql()` output or a slow-query log.

| | MySQL 8.4+ | PostgreSQL | SQLite |
|---|---|---|---|
| Quoting names | `` `posts`.`title` `` | `"posts"."title"` | `"posts"."title"` |
| Placeholders | `?` | `$1`, `$2`, … | `?` |
| NULL-safe `!=` | `NOT (a <=> b)` | `a IS DISTINCT FROM b` | `a IS NOT b` |
| Contains / starts with | a position check on lower-cased text (never `LIKE`) | same | same |
| `offset()` without `limit()` | adds a huge `LIMIT` | fine | adds `LIMIT -1` |
| Reading back a new row | an extra `SELECT` by id (MySQL has no `RETURNING`) | `RETURNING *` | `RETURNING *` |

```ts
const { sql: text, params } = Post.query().where('status', '!=', 'draft').limit(5).toSql()
console.log(text)
console.log(params)
```

**What you'll see** on MySQL (something like this):

```text
SELECT `posts`.* FROM `posts` WHERE NOT (`posts`.`status` <=> ?) AND `posts`.`deleted_at` IS NULL LIMIT ?
[ 'draft', 5 ]
```

On PostgreSQL the same query uses `"posts"."status" IS DISTINCT FROM $1` and `LIMIT $2`.

## Raw SQL, safely

Use `whereRaw` for one hand-written condition inside a model query, and the connection for a whole statement:

```ts title="app/reports/post-stats.ts"
import { defaultConnection, sql } from '@strutvane/framework/database'
import { Post } from '../models/post.ts'

// 1. One raw condition inside a model query: you still get Post models back.
const longTitles = await Post.query().whereRaw(sql`length(${sql.id('title')}) > ${60}`).get()

// 2. A whole statement: you get plain rows back.
const { rows } = await defaultConnection().run(
  sql`SELECT ${sql.id('author_id')}, COUNT(*) AS total FROM ${sql.id('posts')} GROUP BY ${sql.id('author_id')}`,
)
console.log(longTitles.length, rows)
```

**What you'll see** (on MySQL):

```text
1 [ { author_id: 1, total: 4 }, { author_id: 2, total: 1 } ]
```

The rules of the `sql` tag:

- every `${value}` is **bound** (sent separately), never pasted into the SQL;
- `${sql.id('name')}` is a checked, quoted column or table name;
- a `${fragment}` made with the tag is spliced in, so you can build SQL from parts;
- `sql.join(fragments, ' AND ')` joins several fragments;
- plain strings are refused everywhere.

Raw SQL that names a team's table is refused inside a team context; see [Database: Getting Started](../database/#raw-sql-and-teams).

## Three queries, from small to advanced

**Small:** one condition.

```ts
const published = await Post.where('status', 'published').get()
```

**Typical:** a list page with search, a filter, eager loading and pages.

```ts title="app/http/controllers/post.controller.ts (excerpt)"
const page = await Post.query()
  .search('launch', ['title', 'body'])
  .filter('status', 'eq', 'published')
  .with('author')
  .withCount('tags')
  .latest()
  .paginate(25, 1)
console.log(page.total, page.data[0]?.author?.name, page.data[0]?.tags_count)
// → 3 Ada 2
```

**Advanced:** a reusable base query, branched, with a grouped OR and a relation condition.

```ts title="app/http/controllers/dashboard.controller.ts (excerpt)"
import { User } from '../../models/user.ts'
import { Post } from '../../models/post.ts'

const mine = (userId: number) =>
  Post.query().where((q) => q.where('author_id', userId).orWhere('status', 'published'))

const me = await User.findOrFail(1)
const recent = await mine(me.id).clone().latest().limit(5).get()
const draftCount = await mine(me.id).clone().where('status', 'draft').count()
const activeAuthors = await User.query().whereHas('posts', (q) => q.where('status', 'published')).count()
console.log(recent.length, draftCount, activeAuthors)
// → 5 2 3
```

## Coming later

These are planned for the query builder, but not built yet in 0.5. Until then, use [raw SQL](#raw-sql-safely) through the connection. (Totals, averages and numbers per group arrived in 0.5: see `sum`, `avg`, `min`, `max` and `aggregate()` [above](#running-the-query).)

| Feature | Planned name | Status |
|---|---|---|
| Queries without a model | a query on a table name, with no model | Not yet available |
| Models with only some columns | `select('id', 'title')` (for plain rows, use `selectRows()` today) | Not yet available |
| Joins | `join`, `leftJoin` | Not yet available |
| Filtering groups | `having` | Not yet available |
| Counting and summing relations | `withSum`, `withExists` | Not yet available |
| Processing big tables in pieces | `chunk`, `chunkById`, `cursor`, `lazy` | Not yet available (see [Collections](../orm-collections/)) |
| Insert or update in one statement | `upsert` (the conflict columns must include the team column) | Not yet available |
| Changing many rows at once | `update`, `delete`, `increment` on a query | Not yet available |
| Full-text search | `whereFullText` | Not yet available |

## Common mistakes

### "is not a supported operator"

```text
OrmUsageError: "like" is not a supported operator. Use one of: = != <> < <= > >=. For text search use whereRaw with the sql tag.
```

**Why:** `LIKE` treats `%` and `_` in user input as wildcards, which surprises users and can be slow.
**Fix:** use `whereContains('title', text)` or `whereStartsWith('slug', text)`.

### "has no column … Did you mean …?"

```text
OrmUsageError: "posts" has no column "titel". Did you mean "title"? Columns come from your migrations.
```

**Why:** a typo, often in a value that came from a URL (`?sort=titel`), so TypeScript couldn't catch it.
**Fix:** correct the name. In your own controllers, check names from a request against `resources.json` first, as the generated API does.

### "whereRaw() needs a sql fragment, not a string"

```text
OrmUsageError: whereRaw() needs a sql`…` fragment, not a string. Strings would let user input become SQL; put values in ${…} inside the sql tag.
```

**Fix:** ``whereRaw(sql`length(${sql.id('title')}) > ${60}`)``.

### My `!=` query returns rows with empty values

**Why:** `!=` is NULL-safe on purpose: `status != 'draft'` includes rows where `status` is empty, because an empty status isn't `'draft'`.
**Fix:** if you want only rows that have a value, add `.whereNotNull('status')`.

### Two queries share conditions by accident

```ts
const base = Post.query().where('status', 'published')
const recent = base.latest().limit(5)   // changes base too!
const total = await base.count()        // still counts, but `base` now has the order and limit
```

**Why:** the builder is mutable; each method changes the same query.
**Fix:** branch with `clone()`: `const recent = base.clone().latest().limit(5)`.

### "needs a whole number of 0 or more"

```text
OrmUsageError: limit() needs a whole number of 0 or more; got -1.
```

**Fix:** check numbers from a URL before passing them, or use `paginate()`, which validates page and size for you.

## Next steps

- [ORM: Querying](../orm-querying/): the same methods, walked through with the blog example.
- [Pagination](../pagination/): numbered and cursor pages, in the ORM, the API and the screens.
- [Relationships](../orm-relationships/): `with`, `withCount` and `whereHas` in depth.
- [Database: Getting Started](../database/): connections, raw SQL and seeing every query.
