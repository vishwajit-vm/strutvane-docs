---
title: "API Resources"
description: "Decide exactly what a model looks like in your JSON responses: what toJSON(), hidden and secret columns give you, how to write a typed transformer, and how includes and fields are applied to one record."
---

When your API returns a post, it sends JSON. An **API resource** is a small layer between your model and that JSON: it says which fields go out, under which names, and with which related data. Think of it as the public face of a model.

You'll want one as soon as someone outside your team sees the JSON (a mobile app, a partner, the public), because from then on the database and the API change at different speeds. Without a resource, a column you add next month appears in the API on its own, whether you meant it to or not.

:::tip[In short]
`toJSON()` sends every column except `hidden` ones, and `.hidden()` / `.secret()` in a migration keep a column out of every response.
For a public API, return a small typed function's output instead, so new columns only appear when you add them.
:::

## The starting point: `toJSON()` and `hidden`

Every model turns itself into JSON with `toJSON()`, and `JSON.stringify(post)` or `ctx.json(post)` call it for you. You get:

- every column, except those listed in `hidden`;
- dates as ISO strings (`'2026-11-14T09:30:00.000Z'`);
- loaded relationships nested, each with its **own** `hidden` columns removed;
- `withCount()` counts as `<relation>_count`.

```ts title="app/models/user.ts"
import { Model } from '@strutvane/framework/database'

export class User extends Model('users', {
  fillable: ['name', 'email'],
  hidden: ['password', 'remember_token'],
}) {}
```

```ts
const user = await User.findOrFail(1)
console.log(JSON.stringify(user))
```

**What you'll see:**

```text
{"id":1,"name":"Ada","email":"ada@example.test","is_admin":false,"created_at":"2026-11-14T09:30:00.000Z","updated_at":"2026-11-14T09:30:00.000Z"}
```

No `password`. The TypeScript type of `user.toJSON()` (`JsonOf<User>`) has no `password` key either, so code that tries to read it doesn't compile.

### Hidden and secret columns in the migration

You can also mark a column in its migration, so it stays out everywhere, whatever any model says:

```ts title="database/migrations/2026_11_15_090000_add_notes_to_posts_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.table('posts', (t) => {
      t.text('internal_note').nullable().hidden()       // never in API output or toJSON()
      t.string('webhook_key', 64).nullable().secret()   // hidden, redacted in logs, never in hints
    })
  },
  down(schema) {
    schema.table('posts', (t) => t.dropColumn('internal_note', 'webhook_key'))
  },
})
```

A hidden column can't be filtered, sorted or searched through the API either, because each of those would reveal its value one request at a time. Columns named `password`, or ending in `_token` or `_secret`, are secret automatically.

## A typed transformer

When you want control over the output (a renamed field, a computed value, only some columns), write a plain function. It's fully typed, and new columns only appear when you add them:

```ts title="app/http/resources/post.resource.ts"
import type { WithRelations } from '@strutvane/framework/database'
import type { Post } from '../../models/post.ts'

/** A post as the public API shows it. */
export interface PostResource {
  id: number
  title: string
  slug: string
  status: 'draft' | 'published'
  isPublished: boolean
  publishedOn: string | null
  author: { id: number; name: string } | null
}

/** Turns a post (with its author loaded) into its public JSON shape. */
export function postResource(post: WithRelations<Post, 'author'>): PostResource {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    status: post.status,
    isPublished: post.isPublished,
    publishedOn: post.published_on,
    author: post.author === null ? null : { id: post.author.id, name: post.author.name },
  }
}
```

Use it in a controller:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { postResource } from '../resources/post.resource.ts'

const post = await Post.query().with('author').findOrFail(1)
return ctx.json({ data: postResource(post) })
```

**What you'll see:**

```json
{
  "data": {
    "id": 1,
    "title": "Hello world",
    "slug": "hello-world",
    "status": "published",
    "isPublished": true,
    "publishedOn": "2026-11-14",
    "author": { "id": 1, "name": "Ada" }
  }
}
```

`WithRelations<Post, 'author'>` is the type of a post with `author` loaded, so forgetting `with('author')` is a compile error, not a quiet `null`.

### A list with page details

```ts title="app/http/controllers/post.controller.ts (excerpt)"
const page = await Post.query().published().with('author').latest().paginate(25, Number(ctx.query.get('page') ?? '1'))
return ctx.json({
  data: page.data.map(postResource),
  meta: { total: page.total, page: page.currentPage, perPage: page.perPage, lastPage: page.lastPage },
})
```

**What you'll see** (shortened):

```json
{ "data": [ { "id": 7, "title": "Newest post", "author": { "id": 2, "name": "Grace" } } ], "meta": { "total": 31, "page": 1, "perPage": 25, "lastPage": 2 } }
```

### Fields only some people may see

Pass what you know about the viewer, and add fields only when they may see them:

```ts title="app/http/resources/user.resource.ts"
import type { User } from '../../models/user.ts'

export function userResource(user: User, viewerIsAdmin: boolean) {
  return {
    id: user.id,
    name: user.name,
    ...(viewerIsAdmin ? { email: user.email, isAdmin: user.is_admin } : {}),
  }
}
```

## Includes and fields on one record: `present()`

The generated CRUD API lets a client ask for related rows (`?include=author`) and a subset of fields (`?fields=title,slug`). A model class does that work with `present()`: give it a record and the request's query string, and it loads the allowed includes and trims the fields, following the same allow-list as the API (`.strutvane/resources.json`).

```ts title="app/http/controllers/post.controller.ts (excerpt)"
const post = await Post.findOrFail(7)
const shown = await Post.present(post, ctx.query)   // ?include=tags&fields=title,slug
return ctx.json({ data: post })
```

`present()` returns `{ truncated }`: the names of the many-to-many includes it had to cut short. Each parent shows at most 100 related rows by default (`configureOrm({ maxIncludedPerParent })` changes that), so one post with thousands of tags can't make a response huge.

**What you'll see** for a post with 140 tags and `?include=tags`:

```ts
shown.truncated // → [ 'tags' ]
```

If you write your controller on top of `ResourceController` (`node strut make:controller PostController --resource`), this is done for you: the response gets a `Strutvane-Truncated-Includes: tags` header, and a list names the cut includes in `meta.truncated`. An include that isn't on the allow-list is refused with 422 `include_not_allowed`; see [Relationships](../orm-relationships/) for which relation methods can be included.

:::caution[Not yet available]
A `defineResource()` helper with "only when loaded" and "only when counted" fields, a `node strut make:resource` command that writes one, and model options to add computed values to `toJSON()` are designed but not built yet. Today, `node strut make:resource` points you to `make:controller <Name>Controller --resource`, and a typed transformer (above) covers the rest.
:::

## Common mistakes

### A new column suddenly appears in the API

**Why:** `toJSON()` includes every column that isn't hidden, so a column added by a later migration is sent too.

**Fix:** return a transformer's output for public endpoints, or hide the column if it must never leave the server:

```ts
t.text('internal_note').nullable().hidden()
```

### A getter is missing from the JSON

**Why:** getters (accessors) such as `isPublished` aren't part of `toJSON()`.

**Fix:** add them in a transformer:

```ts
return { ...post.toJSON(), isPublished: post.isPublished }
```

### Passing a post without its author to the transformer

**What you'll see:** a compile error on the call `postResource(post)`, something like "Argument of type 'Post' is not assignable to parameter of type 'WithRelations<Post, "author">'".

**Why:** the transformer expects the author to be loaded, but the query didn't load it.

**Fix:** load it in the query:

```ts
const post = await Post.query().with('author').findOrFail(1)
```

### "hides … but … has no such column"

```text
OrmUsageError: User hides "passwd", but "users" has no such column.
```

**Why:** `hidden` names must be columns from your migrations.

**Fix:** use the migration's column name:

```ts
hidden: ['password', 'remember_token'],
```

## Next steps

- [Serialization](../orm-serialization/): every rule `toJSON()` follows.
- [Responses](../responses/): sending JSON from a controller.
- [Relationships](../orm-relationships/): which relations a client may include.
