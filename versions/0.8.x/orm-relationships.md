---
title: "Relationships"
description: "Connect models (a post's author, a user's posts, a post's tags), load them in a few queries instead of hundreds, and let API clients include them with ?include=."
---

Tables point at each other: a post has an `author_id` that points at a user, and posts and tags are linked through a `post_tag` table. A **relationship** is a method on the model that describes one of those links, so you can write `post.author` instead of looking the user up by hand. The same methods decide what the generated API can include with `?include=`.

Strutvane loads relationships **eagerly**: you say up front which ones you need with `with()`, and it fetches them for the whole list in one extra query per relationship. That avoids the **N+1 problem**: one query for the list, then one more query for every row in it.

:::tip[In short]
A relationship is a method with one line: `return this.belongsTo(…)`, `this.hasMany(…)` or `this.belongsToMany(…)`.
Load it with `with('author')`. Run `node strut migrate`, and API clients can ask for relationships between your own tables with `?include=`, such as `?include=tags`.
:::

## Defining relationships

Relationships are plain methods in the model class that return `this.belongsTo(...)`, `this.hasMany(...)` or `this.belongsToMany(...)`:

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { Tag } from './tag.ts'
import { User } from './user.ts'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  /** The user who wrote the post: posts.author_id → users.id */
  author() {
    return this.belongsTo(User, 'author_id')
  }

  /** Tags, through the post_tag table. */
  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
}
```

```ts title="app/models/user.ts"
import { Model } from '@strutvane/framework/database'
import { Post } from './post.ts'

export class User extends Model('users', { fillable: ['name', 'email', 'password'], hidden: ['password'] }) {
  /** Posts this user wrote: users.id ← posts.author_id */
  posts() {
    return this.hasMany(Post, 'author_id')
  }
}
```

```ts title="app/models/tag.ts"
import { Model } from '@strutvane/framework/database'
import { Post } from './post.ts'

export class Tag extends Model('tags', { fillable: ['name'] }) {
  posts() {
    return this.belongsToMany(Post, 'post_tag')
  }
}
```

| Relationship | Means | Example |
|---|---|---|
| `belongsTo(User, 'author_id')` | this row has a column pointing at one other row | a post's author |
| `hasMany(Post, 'author_id')` | many other rows point at this one | a user's posts |
| `belongsToMany(Tag, 'post_tag')` | rows are linked through a third table (a **pivot** table) | a post's tags |

Keep each method to that one `return` line. It's the shape the generated API can read, so it's what makes `?include=` work (see [Using relationships in the generated API](#using-relationships-in-the-generated-api)).

**Any name works for a `belongsTo`** (since framework 0.6.2). A column that people may fill in from a form, such as `author_id`, needs a `belongsTo` on it, so the API can check that the id names a row the caller may see. The method named like the column (`author()` for `author_id`) is used when there is one; otherwise the **only** `belongsTo` whose key is that column, whatever you called it:

```ts title="app/models/order.ts (excerpt)"
buyer() {
  return this.belongsTo(Customer, 'customer_id') // fine: the only belongsTo on customer_id
}
```

Two `belongsTo` methods on the same column, neither named like it, are reported as ambiguous by `migrate` and stop the app at start (`unresolved_reference`). `migrate` reads the methods from the model file's code, so a comment that mentions `customer(` doesn't count.

### What `migrate` writes for you

When `node strut migrate` creates a new table, it fills the new model's `belongsTo` methods from the table's foreign keys. It also writes the other side, once, into the parent model:

- for a new `posts.category_id`, `Category` gets `posts()`, returning `this.hasMany(Post, 'category_id')`;
- for a new pure pivot table such as `post_tag`, `Post` gets `tags()` and `Tag` gets `posts()`, both `belongsToMany`.

So `?include=posts` and `?include=tags` work after one `migrate`. The method is only ever added at the end of the class, nothing already in your file changes, and a method you delete is never written back. When it can't add one safely (the name is taken, the parent is one of Strutvane's own tables such as `users`, or the file can't be written), `migrate` says so and shows the line to add by hand.

### What Strutvane guesses for you

You can leave out names that follow the usual conventions:

| Relationship | Full form | Guessed when left out |
|---|---|---|
| `belongsTo` | `this.belongsTo(User, 'author_id', 'id')` | foreign key `<other table, singular>_id` (here it would guess `user_id`, so pass `'author_id'`); owner key `id` |
| `hasMany` | `this.hasMany(Post, 'author_id', 'id')` | foreign key `<this table, singular>_id` (here `user_id`); local key `id` |
| `belongsToMany` | `this.belongsToMany(Tag, 'post_tag', 'post_id', 'tag_id')` | pivot table: both singular names in alphabetical order (`post_tag`); keys `post_id` and `tag_id` |

When the names are different, pass them: `this.belongsToMany(Label, 'project_label', 'project_id', 'label_id')`. Every name you pass is a typed column, so a typo doesn't compile.

### The tables behind them

Relationships read the foreign keys your migrations created. The `post_tag` pivot table looks like this:

```ts title="database/migrations/2026_11_14_094000_create_post_tag_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create('post_tag', (t) => {
      t.id()
      t.foreignId('post_id').constrained().cascadeOnDelete()
      t.foreignId('tag_id').constrained().cascadeOnDelete()
      t.unique(['post_id', 'tag_id'])
    })
  },
  down(schema) {
    schema.dropIfExists('post_tag')
  },
})
```

Your own code never needs a model for a pivot table: `belongsToMany()` reads it directly. See [Migrations](../migrations/) for `foreignId()` and `constrained()`.

## Loading relationships with `with()`

```ts title="app/http/controllers/post-report.controller.ts (excerpt)"
const posts = await Post.query().with('author').orderBy('id').get()
for (const post of posts) {
  console.log(post.title, 'by', post.author?.name)
}
```

**What you'll see:**

```text
Ada one by Ada
Ada two by Ada
Grace one by Grace
```

However many posts there are, that's **2 queries**: one for the posts, one for all their authors (`WHERE id IN (…)`). After `with('author')`, `post.author` is typed `User | null`, and `user.posts` would be `Post[]`.

### The N+1 problem, counted

Here is what `with()` saves you, for six posts:

| How | Queries |
|---|---|
| Load the posts, then each post's author one by one | 1 + 6 = **7** (one more for every extra post) |
| `Post.query().with('author').get()` | **2**, for 6 posts or 6,000 |

With 6,000 posts the first way would send 6,001 queries. That's why Strutvane refuses the one-by-one way inside a list (see Common mistakes). Very long lists are loaded in groups of 1,000 keys per query, so the `IN (…)` list never gets too big for the database.

### Several and nested

```ts
await Post.query().with('author', 'tags').get()     // two relationships
await User.query().with('posts.tags').get()          // users → their posts → each post's tags
```

`users → posts → tags` takes 3 queries, one per level, whatever the number of rows.

### Only some related rows

Pass an object whose value narrows the related query:

```ts
const users = await User.query()
  .with({ posts: (query) => query.where('status', 'published') })
  .orderBy('name')
  .get()
console.log(users.map((user) => user.posts.map((post) => post.title)))
// → [ [ 'Ada one' ], [ 'Grace one' ], [ 'Linus one' ] ]
```

## Counting without loading: `withCount()`

```ts
const users = await User.query().withCount('posts').orderBy('id').get()
console.log(users.map((user) => [user.name, user.posts_count]))
// → [ [ 'Ada', 2 ], [ 'Grace', 2 ], [ 'Linus', 2 ], [ 'Zed', 0 ] ]
```

The count is a `<relation>_count` property, computed in the **same** query. Soft-deleted posts don't count.

## Filtering by a relationship: `whereHas()`

"Users who have at least one draft post":

```ts
const users = await User.query()
  .whereHas('posts', (query) => query.where('status', 'draft'))
  .orderBy('name')
  .get()
// SQL: … WHERE EXISTS (SELECT … FROM posts WHERE posts.author_id = users.id AND posts.status = ?)
```

Without the second argument it means "has any": `User.query().whereHas('posts')`. Nothing is loaded; it only filters.

## Querying through a relationship

Calling the method (with brackets) gives you a query limited to related rows:

```ts
const ada = await User.query().where('name', 'Ada').firstOrFail()

await ada.posts().count()                 // → 2
await ada.posts().published().get()       // scopes work too (see Scopes)
const first = await ada.posts().firstOrFail()
const author = await first.author().first() // → the User row for Ada
```

### Creating related rows

`create()` on a `hasMany` sets the foreign key for you, so the owner never comes from user input:

```ts
const post = await ada.posts().create({ title: 'Ada three' })
console.log(post.author_id === ada.id) // → true
```

## Loading for a model you already have

For **one** model, `load()` fetches a relationship afterwards:

```ts
const post = await Post.query().where('title', 'Ada one').firstOrFail()
const loaded = await post.load('author')
console.log(loaded.author?.name) // → Ada
```

Use the value `load()` returns: it's the same post, typed with `author` loaded (`User | null`). The variable `post` keeps its old type, where `author` is still the method.

For a **list**, use `loadMany()`: one query for the whole list. It fills the models in place but can't change their TypeScript type, so prefer `with()` in the query when you can:

```ts
import { loadMany } from '@strutvane/framework/database'

const posts = await Post.query().get()
await loadMany(posts, 'author')
console.log(JSON.stringify(posts[0]))
// → {"id":1,"title":"Ada one",…,"author":{"id":1,"name":"Ada",…}}
```

## Linking rows in a pivot table

```ts
const post = await Post.findOrFail(1)

await post.tags().attach([news.id, tech.id])     // add links (safe to repeat)
await post.tags().detach([tech.id])              // remove some links; returns how many
await post.tags().detach()                       // remove all links
const result = await post.tags().sync([tech.id, ideas.id]) // make the links exactly this set
console.log(result)                              // → { attached: 1, detached: 1 }
```

`attach()` is safe to retry: linking twice doesn't create a duplicate.

## In JSON

Loaded relationships appear nested in `toJSON()`, with each model's hidden fields removed at every level:

```ts
const post = await Post.query().with('author').where('title', 'Ada one').firstOrFail()
console.log(JSON.stringify(post))
// → {"id":1,"title":"Ada one",…,"author":{"id":1,"name":"Ada","email":"ada@example.test",…}}  (no password)
```

## Using relationships in the generated API

Every table with a model gets a CRUD API (see [Resources](../crud/)). Its list and detail endpoints accept `?include=`, which adds related rows to the answer. The names you can use are your model's relationship methods.

```bash
curl "http://localhost:3000/api/posts?include=category,tags" -H "Authorization: Bearer $TOKEN"
```

**What you'll see** (something like this):

```json
{
  "data": [
    {
      "id": 1,
      "title": "Ada one",
      "category_id": 2,
      "category": { "id": 2, "name": "Announcements" },
      "tags": [ { "id": 3, "name": "news" }, { "id": 5, "name": "tech" } ]
    }
  ],
  "meta": { "page": { "number": 1, "size": 25, "hasMore": false } }
}
```

### The allow-list in `resources.json`

`node strut migrate` reads your model files, without running them, and writes every relationship it finds into `.strutvane/resources.json`. That list is the **allow-list**: the only names `?include=` accepts.

```json title=".strutvane/resources.json (excerpt)"
{
  "table": "posts",
  "model": "Post",
  "relations": [
    { "name": "category", "kind": "belongsTo", "resource": "categories", "foreignKey": "category_id", "ownerKey": "id" },
    { "name": "tags", "kind": "belongsToMany", "resource": "tags", "foreignKey": "post_id", "ownerKey": "id", "pivot": { "table": "post_tag", "relatedKey": "tag_id" } }
  ]
}
```

**Relationships to Strutvane's own tables are never included.** `users` and the framework's other internal tables have no API of their own, so `Post.author()` (to `users`) is left off the allow-list on purpose: `?include=author` answers `422 include_not_allowed`. The method works in your own code (`await post.author().first()`), and `migrate` says so once, when it writes it. On the admin form, `author_id` is a plain number.

Strutvane works this way so a request can never run a method you didn't mean as a relationship (`?include=delete` can't delete anything). It also checks again when a request arrives: the method must still have the one-line shape and still describe the same link. If you edit a model and forget `migrate`, the changed relationship is refused, and the app logs one warning that names the fix. A changed model can never make *more* includable.

### Which methods count

A method is includable when all of these are true:

- it has **no parameters**, and isn't `async` or a getter;
- its body is **exactly one** `return this.belongsTo(…)`, `return this.hasMany(…)` or `return this.belongsToMany(…)`;
- the first argument is a model class from `app/models`, and the other arguments are plain strings;
- the tables and key columns exist and aren't internal (like `sessions`).

Any other method still works in your code; it's only left off the allow-list. `migrate` lists it under `skippedRelations` with a reason, and prints a warning:

| Reason | Means | Example |
|---|---|---|
| `chained` | a call follows the relationship | `return this.hasMany(Post, 'author_id').orderBy('created_at')` |
| `shape` | parameters, more statements, `async`, or a getter | `postsFrom(year: number) { … }` |
| `arguments` | the first argument isn't a model class, or a key isn't a plain string | `this.hasMany(models[name])` |
| `schema` | a key column is missing, or a table is internal | a typo in the foreign key name |

```ts title="app/models/user.ts"
import { Model } from '@strutvane/framework/database'
import { Post } from './post.ts'

export class User extends Model('users', { fillable: ['name', 'email', 'password'], hidden: ['password'] }) {
  // Includable: ?include=posts
  posts() {
    return this.hasMany(Post, 'author_id')
  }

  // Works in your code, but not includable (a call is chained after the relationship)
  latestPosts() {
    return this.hasMany(Post, 'author_id').orderBy('created_at', 'desc')
  }
}
```

**What you'll see** when you run `node strut migrate`:

```text
warning: app/models/user.ts: User.latestPosts() is not in .strutvane/resources.json and can't be included: a call is chained after the relation (for example .orderBy()), and chained relations are not includable; declare the plain relation to include it.
Updated .strutvane/resources.json
```

### Who may see included rows

Included rows follow the **related** model's policy, deny by default. `?include=category` needs `viewAny` on the category policy (otherwise the whole request answers `403`), and then shows only the categories that policy lets this person `view`, with only the fields they may read. An include can never show more than the related resource's own API would.

### Limits

| Limit | Value | When it's reached |
|---|---|---|
| Includes per request | 5 | `422` with the code `too_many_includes` |
| Depth | one level: `author`, not `posts.tags` | `422 include_not_allowed` |
| Related rows per parent, for `belongsToMany` | 100 (`configureOrm({ maxIncludedPerParent })`) | the extra rows are left out, and the answer says so |

When a `belongsToMany` include was cut, a list answer names it in `meta.truncated`, and a single record names it in the `Strutvane-Truncated-Includes` header:

```json
{ "data": [ … ], "meta": { "page": { "number": 1, "size": 25, "hasMore": false }, "truncated": ["tags"] } }
```

```text
Strutvane-Truncated-Includes: tags
```

The rows that are shown come in key order. To change the cap, call `configureOrm()` once while your app starts, for example in your service provider:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { configureOrm } from '@strutvane/framework/database'

export class AppServiceProvider extends ServiceProvider {
  override boot(_app: Application): void {
    // At most 250 tags per post in ?include=tags (a whole number, 1 or more)
    configureOrm({ maxIncludedPerParent: 250 })
  }
}
```

### Pivot tables in the API

A **pure pivot table** (two foreign keys, plus only `id`, timestamps and the tenant column) gets `"pivot": true` in `resources.json`. Its API is still served (`/api/post-tag`), but the admin shows no screen for it. Creating, changing or deleting a pivot row needs the pivot's own policy **and** `update` on both rows it links, otherwise `403`: adding a tag to a post changes the post.

## Looking at a model's relationships

Two helpers tell you what Strutvane sees, which is handy in tests and when a relationship isn't includable.

`Model.relationNames()` lists the methods in the one-line relationship shape. It reads the methods' shape only and never runs them:

```ts
console.log(Post.relationNames())
// → [ 'author', 'tags' ]
```

`Model.relation(name).describe()` tells you a relationship's kind, related table and keys:

```ts
console.log(Post.relation('tags').describe())
// → { kind: 'belongsToMany', table: 'tags', foreignKey: 'post_id', ownerKey: 'id', pivot: { table: 'post_tag', relatedKey: 'tag_id' } }

console.log(Post.relation('author').describe())
// → { kind: 'belongsTo', table: 'users', foreignKey: 'author_id', ownerKey: 'id' }
```

`relationNames()` says what your code has in the right shape. What the API accepts is that list narrowed by the allow-list `migrate` wrote.

## Relationships and teams

On tenant tables (see [Tenancy](../orm-tenancy/)), every relationship query, eager load, count and `whereHas()` is limited to the active tenant, the same as a normal query. `attach()` and `sync()` first check that every id belongs to the active tenant, and refuse an id from another team as "not found":

```ts
await runWithTenant(teamA, async () => {
  const project = await Project.query().where('name', 'Apollo').firstOrFail()
  await project.labels().attach([labelOfTeamB.id])
  // ModelNotFoundError: No row in "labels" with key 7. It may not exist, may be soft-deleted, or may belong to another tenant.
})
```

:::caution[Not yet available]
These relationship types and helpers aren't built yet: `hasOne`, `hasManyThrough`, polymorphic relationships (`morphTo`, `morphMany`, `morphToMany`), extra pivot columns (`withPivot`), `withSum` / `withExists`, `ofMany`, and `touches` (updating the parent's `updated_at`).
:::

### Managing links in the admin

Since 0.5, the admin shows a record's many-to-many links on its detail and edit screens: a post's tags, listed by title, with a search box to add one and a Remove button on each. It reads and writes them through the pivot table's own API, so every check above still applies, and it offers only what the person may do. See [A record's many-to-many links](../crud/#a-records-many-to-many-links).

## Common mistakes

### `?include=tags` answers 422

```json
{ "status": 422, "code": "validation_failed", "issues": [ { "path": ["query", "include"], "code": "include_not_allowed", "params": { "relation": "tags" }, "message": "Including \"tags\" is not allowed." } ] }
```

**Why:** `tags` isn't on the allow-list. Usually the method doesn't exist yet (migrate only writes `belongsTo` methods), `migrate` hasn't run since you added it, or the method isn't a one-line return.

**Fix:** add the one-line method, then run `migrate` and read its warnings:

```ts title="app/models/post.ts (excerpt)"
  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
```

```bash
node strut migrate
```

### The log says a relationship "is listed in .strutvane/resources.json, but …"

```text
Post.tags() is listed in .strutvane/resources.json, but it now says belongsToMany tags (article_id → id via post_tag.tag_id) while the allow-list says belongsToMany tags (post_id → id via post_tag.tag_id), so ?include=tags is refused. Run node strut migrate to update the allow-list.
```

(something like this). **Why:** you changed the method after the last `migrate`, so the model and the allow-list disagree. Strutvane refuses the include rather than guess.

**Fix:**

```bash
node strut migrate
```

### Loading a relationship inside a loop

```text
LazyLoadingError: You're loading "author" one "posts" row at a time (an N+1 query). Load it for the whole list instead: Model.query().with('author'), or await loadMany(models, 'author').
```

**Why:** calling `post.load('author')` for each post of a list sends one query per post. Strutvane stops this outside production.

**Fix:** load it for the whole list:

```ts
const posts = await Post.query().with('author').get()
// or, if you already have the list:
await loadMany(posts, 'author')
```

### A relationship method that isn't a relationship

```text
OrmUsageError: Post.summary() is not a relation: it must return this.belongsTo(…), this.hasMany(…) or this.belongsToMany(…).
```

**Why:** `with('summary')` names a method, but that method returns something else. Relationship methods must return one of the three relationship calls, and must not be `async`.

**Fix:** only pass relationship names to `with()`, `withCount()`, `whereHas()` and `load()`.

### `post.author.email` doesn't compile

```text
error TS2339: Property 'email' does not exist on type '() => BelongsTo<typeof User>'.
```

(something like this). **Why:** until you load it, `post.author` is the relation method, not the user.

**Fix:** add `with('author')` to the query, or `await post.load('author')` for a single post.

### "Post has no relation …"

```text
OrmUsageError: Post has no relation "autor". Did you mean "author"? Relations are methods on the model that return this.belongsTo(…), this.hasMany(…) or this.belongsToMany(…).
```

**Why:** the name in `with()` must match a relation method exactly. Strutvane never calls other methods.

**Fix:** use the method's name, `with('author')`.

### Creating a related row before saving the parent

```text
OrmUsageError: Save the User first: it has no id yet, so the new row has nothing to point at.
```

**Why:** a new row needs the parent's id, and an unsaved parent doesn't have one yet.

**Fix:** save the parent first:

```ts
const user = await User.create({ name: 'Ada', email: 'ada@example.test', password: 'a long passphrase' })
await user.posts().create({ title: 'Ada one' })
```

### The pivot table uses different column names

```text
OrmUsageError: The pivot table "project_label" has no column "project_id". Pass the key names: belongsToMany(Label, 'project_label', 'parent_key', 'related_key').
```

**Fix:** pass both key names: `this.belongsToMany(Label, 'project_label', 'project_id', 'label_id')`.

## Next steps

- [Resources](../crud/): the generated API that `?include=` belongs to.
- [Scopes](../orm-scopes/): reusable conditions, which also work through relationships.
- [Pagination](../orm-pagination/): page through posts with their authors.
- [Tenancy](../orm-tenancy/): how relationships stay inside one team's data.
