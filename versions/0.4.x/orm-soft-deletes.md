---
title: "Soft Deletes"
description: "Hide deleted rows instead of erasing them, so they can be restored, and erase them for good when you really mean it."
---

A **soft delete** marks a row as deleted instead of removing it. The row stays in the table with a date in its `deleted_at` column, every normal query leaves it out, and you can bring it back with `restore()`. A **force delete** removes the row for good.

Soft deletes are a kind safety net. Use them for anything someone might delete by mistake (posts, customers, invoices), or anything you must keep for a while for legal or audit reasons.

:::tip[In short]
Add `t.softDeletes()` to a table's migration and run `node strut migrate`: the model needs no change.
`delete()` hides a row, `restore()` brings it back, `forceDelete()` erases it, and `withTrashed()` / `onlyTrashed()` let you see the hidden ones.
:::

## Turning it on

Add `t.softDeletes()` to the table's migration. It creates a `deleted_at` timestamp column that can be empty:

```ts title="database/migrations/2026_11_14_093000_create_posts_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create('posts', (t) => {
      t.id()
      t.string('title', 200)
      t.timestamps()
      t.softDeletes()
    })
  },
  down(schema) {
    schema.dropIfExists('posts')
  },
})
```

Run `node strut migrate`. The model needs no change: a table with `deleted_at` *is* soft-deleting.

For an existing table, add it in a new migration:

```ts title="database/migrations/2026_11_15_080000_add_soft_deletes_to_posts_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.table('posts', (t) => t.softDeletes())
  },
  down(schema) {
    schema.table('posts', (t) => t.dropSoftDeletes())
  },
})
```

## Deleting, checking and restoring

```ts
const post = await Post.findOrFail(1)

await post.delete()                  // sets deleted_at; the row stays
console.log(post.trashed())          // → true
console.log(await Post.find(1))      // → undefined: hidden from normal queries

await post.restore()                 // clears deleted_at
console.log(await Post.find(1))      // → the post again
```

## Seeing deleted rows

| Query | Returns |
|---|---|
| `Post.query()…` | only rows that aren't deleted (the default) |
| `Post.withTrashed()…` | deleted and not-deleted rows |
| `Post.onlyTrashed()…` | only deleted rows (a "bin" view) |

```ts
await Post.withTrashed().find(1)                     // finds it even when deleted
const bin = await Post.onlyTrashed().latest('deleted_at').get()
console.log(bin.map((post) => post.title))
// → [ 'Ephemeral' ]
```

They work on `Post.query()` too: `Post.query().withTrashed().where('title', 'Ephemeral').first()`.

## Deleting for good

```ts
const post = await Post.withTrashed().findOrFail(1)
await post.forceDelete()             // DELETE FROM posts WHERE id = ?
console.log(await Post.withTrashed().find(1)) // → undefined
```

:::danger[forceDelete() can't be undone]
A force-deleted row is gone, along with anything your migrations delete with it (`cascadeOnDelete()` foreign keys). A backup is the only way back.
:::

On a table **without** `deleted_at`, `delete()` already removes the row for good.

## Relationships respect soft deletes

Deleted rows are left out everywhere a query reaches them: lists, `find()`, counts, eager-loaded relationships and `whereHas()`.

```ts
const ada = await User.query().where('name', 'Ada').firstOrFail()
for (const post of await ada.posts().get()) await post.delete()

const users = await User.query().withCount('posts').orderBy('name').get()
console.log(users.map((user) => [user.name, user.posts_count]))
// → [ [ 'Ada', 0 ], [ 'Grace', 2 ], [ 'Linus', 2 ] ]

await User.query().whereHas('posts').count() // Ada no longer counts as "has posts"
```

## Soft-deleted rows keep their slug

A deleted post still owns its slug (the unique index covers it), so restoring it can never clash with a newer post. A new post with the same title gets the next number, like `ephemeral-2`. See [Slugs](../orm-slugs/).

## Events

`delete()` announces `post.deleted` with `soft: true`, `forceDelete()` announces `post.deleted` with `soft: false`, and `restore()` announces `post.restored`. Inside a transaction they wait for the commit. See [Events & Observers](../orm-events/).

## Emptying the bin

**Pruning** means removing, on a schedule, rows that were soft-deleted long ago. There's no built-in pruning yet, so write it as a small function and run it every night from the [scheduler](../scheduling/):

```ts title="app/jobs/prune-posts.ts"
import { transaction } from '@strutvane/framework/database'
import { Post } from '../models/post.ts'

/** Removes posts that have been in the bin for more than 30 days. */
export async function prunePosts(): Promise<number> {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const old = await Post.onlyTrashed().where('deleted_at', '<', cutoff).limit(500).get()
  await transaction(async () => {
    for (const post of old) await post.forceDelete()
  })
  return old.length
}
```

**What you'll see:** the function returns how many posts it removed, at most 500 per run, so one run never holds the table for long.

:::caution[Not yet available]
A `prunable()` method on the model and a ready-made `node strut model:prune` command are designed but not built yet.
:::

## In the generated API

For a soft-deleting table, the generated API adds a restore route next to the usual ones:

```text
DELETE /api/posts/7            soft-deletes post 7
POST   /api/posts/7/restore    brings post 7 back
```

**What you'll see** for the restore: `200` with the post, its `deleted_at` back to `null`. It's checked against the post's policy first (`view` and `restore`), so only people allowed to restore can. On a table without soft deletes, there's nothing to restore, and the answer is `404`.

:::caution[Not yet available]
Listing deleted rows through the generated API (a "trashed" filter on the list) isn't built yet. Use `withTrashed()` / `onlyTrashed()` in your own controller when you need a bin view.
:::

## Common mistakes

### "there is nothing to restore"

```text
OrmUsageError: "tags" has no deleted_at column, so there is nothing to restore. Add t.softDeletes() in a migration to enable it.
```

**Why:** the table isn't soft-deleting, so a deleted row is already gone.

**Fix:** add `t.softDeletes()` in a new migration and run `node strut migrate`. Rows deleted before that can't come back.

```ts
schema.table('tags', (t) => t.softDeletes())
```

### "may be soft-deleted" when you know the row exists

```text
ModelNotFoundError: No row in "posts" with key 1. It may not exist, may be soft-deleted, or may belong to another tenant.
```

**Why:** normal queries skip deleted rows, so `findOrFail(1)` can't see it.

**Fix:** to work with a deleted row (to restore it, for example), start with `withTrashed()`:

```ts
const post = await Post.withTrashed().findOrFail(1)
await post.restore()
```

### "that was never saved"

```text
OrmUsageError: Can't delete() a "posts" row that was never saved. Call save() first.
```

**Why:** there's no row in the database yet, so there's nothing to delete.

**Fix:** drop the object, or save it first if you meant to keep it:

```ts
await post.save()
```

### A unique value is "taken" by a deleted row

**Why:** deleted rows still count for unique indexes, which keeps restoring them safe. So a new row can't reuse a deleted row's unique value (an email, for example).

**Fix:** restore the old row instead of creating a new one, or force-delete it first if it should really go:

```ts
const old = await User.onlyTrashed().where('email', 'ada@example.com').first()
await old?.restore()
```

## Next steps

- [Scopes](../orm-scopes/): soft deletes are one of the conditions added automatically.
- [Slugs](../orm-slugs/): why deleted rows keep their slug.
- [Transactions](../orm-transactions/): delete several related rows all or nothing.
