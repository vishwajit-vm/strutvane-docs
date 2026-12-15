---
title: "Scopes"
description: "Give common conditions a name (Post.query().published()) and add conditions that apply to every query of a model automatically."
---

A **scope** is a named, reusable piece of a query. Instead of writing `.where('status', 'published')` in twenty places, you write it once on the model and then say `.published()`. When the rule changes one day, you change it in one place, and every list in your app follows.

There are two kinds:

- **Local scopes** are the ones you call by name, when you want them: `Post.query().published()`.
- **Global scopes** are added to every query of the model on their own, until you take one off by name.

:::tip[In short]
Put `static readonly scopes = { … } satisfies Scopes<'posts'>` on your model, and each entry becomes a typed method on the query: `Post.query().published()`.
Use `globalScopes` for a rule that should apply everywhere, and `withoutGlobalScope('name')` on the rare query that must skip it.
:::

## Your first local scope

```ts title="app/models/post.ts"
import { Model, type Scopes } from '@strutvane/framework/database'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  static readonly scopes = {
    published: (query) => query.where('status', 'published'),
  } satisfies Scopes<'posts'>
}
```

```ts
const posts = await Post.query().published().orderBy('title').get()
console.log(posts.map((post) => post.title))
```

**What you'll see** (with two published posts and two drafts in the table):

```text
[ 'Alpha', 'Gamma' ]
```

`satisfies Scopes<'posts'>` lets TypeScript check each scope against the columns of `posts`, so `query` inside the function is fully typed and a misspelled column is a compile error.

To add a scope to any model:

1. Add `static readonly scopes = { … } satisfies Scopes<'your_table'>` to the model class. `Scopes` comes from `@strutvane/framework/database`.
2. Give each scope a name and a function. The function receives the query and adds conditions to it.
3. Call it on a query by its name: `Post.query().published()`.

### What a scope can use

Inside a scope, `query` offers the filtering part of the query builder, typed by the table:

| Method | Example |
|---|---|
| `where` / `orWhere` | `query.where('status', 'published')`, `query.where('published_on', '>=', '2026-01-01')` |
| `whereIn` | `query.whereIn('status', ['draft', 'published'])` |
| `whereNull` / `whereNotNull` | `query.whereNotNull('published_on')` |
| `whereRaw` | ``query.whereRaw(sql`length(${sql.id('title')}) > ${10}`)`` |
| `orderBy` | `query.orderBy('published_on', 'desc')` |

A scope sees the **table's** types, not the model class. That keeps the model's own types simple. Relationship methods (`with`, `whereHas`) and grouping with a function aren't part of a scope's query; add those where you call the scope.

## Scopes with arguments

Add parameters after `query`. They become the parameters of the method:

```ts title="app/models/post.ts"
import { Model, type Scopes } from '@strutvane/framework/database'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  static readonly scopes = {
    published: (query) => query.where('status', 'published'),
    ofStatus: (query, status: 'draft' | 'published') => query.where('status', status),
  } satisfies Scopes<'posts'>
}
```

```ts
await Post.query().ofStatus('draft').orderBy('title').get()
// → [ 'Beta', 'Delta 100%' ]

Post.query().ofStatus('archived') // compile error: not 'draft' | 'published'
```

A scope can take several parameters, with defaults, like any function:

```ts title="app/models/post.ts (excerpt)"
static readonly scopes = {
  publishedBetween: (query, from: string, to: string = '9999-12-31') =>
    query.where('status', 'published').where('published_on', '>=', from).where('published_on', '<=', to),
} satisfies Scopes<'posts'>
```

```ts
await Post.query().publishedBetween('2026-01-01').count()
await Post.query().publishedBetween('2026-01-01', '2026-06-30').get()
```

## Combining scopes

Scopes chain with everything else, in any order:

```ts
const latestPublished = await Post.query()
  .published()
  .where('published_on', '>=', '2026-01-01')
  .latest()
  .limit(5)
  .get()
```

They also work through relationships:

```ts
const ada = await User.query().where('name', 'Ada').firstOrFail()
const adasPublished = await ada.posts().published().get()
// → [ 'Ada one' ]
```

## Global scopes

A global scope is added to **every** query of the model: lists, `find()`, counts, relationships, `whereHas()` and pagination. It's the right place for a rule that must never be forgotten.

```ts title="app/models/published-post.ts"
import { Model, type Scopes } from '@strutvane/framework/database'

/** The posts table, seen through a filter: only published posts. */
export class PublishedPost extends Model('posts', { fillable: ['title'] }) {
  static readonly globalScopes = {
    published: (query) => query.where('status', 'published'),
  } satisfies Scopes<'posts'>
}
```

```ts
await PublishedPost.query().orderBy('title').get()          // → [ 'Alpha', 'Gamma' ]
await PublishedPost.query().count()                          // → 2
```

### Your OR conditions can't escape a global scope

Strutvane puts your own conditions in brackets before it adds the global scope. So an `orWhere()` can never bring back rows the scope hides:

```ts
await PublishedPost.query().where('title', 'Beta').orWhere('title', 'Alpha').get()
// SQL: WHERE (title = ? OR title = ?) AND status = ?
// → [ 'Alpha' ]   (Beta is a draft, so it stays hidden)
```

Without the brackets, SQL would read `title = 'Beta' OR (title = 'Alpha' AND status = 'published')`, and the draft would slip through. This is tested on every supported database.

### Taking a global scope off

```ts
await PublishedPost.query().withoutGlobalScope('published').count() // → 4
```

Use the same name you gave the scope in `globalScopes`.

## Built-in automatic conditions

Two conditions behave like global scopes without you writing them:

| Condition | When | How to change it |
|---|---|---|
| Hide soft-deleted rows (`deleted_at IS NULL`) | the table has `t.softDeletes()` | `withTrashed()`, `onlyTrashed()` (see [Soft Deletes](../orm-soft-deletes/)) |
| Only the active tenant's rows | the table has the tenant column | can't be taken off quietly; see [Tenancy](../orm-tenancy/) |

:::caution[Not yet available]
An authorization scope that adds your policy's row rule to any query by name (so a list only ever holds records the user may see) is designed but not built yet. The generated CRUD API already applies your policy's rule to its lists; see [Authorization](../authorization/).
:::

## Common mistakes

### "which clashes with the query method"

```text
OrmUsageError: Post has a scope named "latest", which clashes with the query method latest(). Rename the scope.
```

**Why:** scopes become methods on the query builder, so they can't reuse a built-in name like `where`, `latest` or `count`.

**Fix:** pick a name that says what the scope does:

```ts
static readonly scopes = {
  newestFirst: (query) => query.orderBy('created_at', 'desc'),
} satisfies Scopes<'posts'>
```

### "has no global scope"

```text
OrmUsageError: PublishedPost has no global scope "publish". Global scopes are listed in its static globalScopes.
```

**Why:** the name you passed to `withoutGlobalScope()` doesn't match a key in `static globalScopes`.

**Fix:** use the exact key (here `'published'`):

```ts
await PublishedPost.query().withoutGlobalScope('published').count()
```

### "must be a function"

```text
OrmUsageError: static scopes.published must be a function (query, …args) => …
```

**Why:** each entry must be a function that receives the query.

**Fix:**

```ts
static readonly scopes = {
  published: (query) => query.where('status', 'published'),
} satisfies Scopes<'posts'>
```

### I called the scope on the model

`Post.published()` doesn't exist, because scopes live on the query builder.

**Fix:** start a query first:

```ts
await Post.query().published().get()
```

## Next steps

- [Querying](../orm-querying/): everything you can put inside a scope.
- [Soft Deletes](../orm-soft-deletes/): the built-in "hide deleted rows" condition.
- [Tenancy](../orm-tenancy/): the condition you can't forget.
