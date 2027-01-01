---
title: "Events & Observers"
description: "Run your own code after a model is created, updated, deleted or restored: the model events Strutvane announces, listening to them, what they carry, and how they behave inside transactions."
---

A **model event** is an announcement that something happened to a row: "post 7 was created", "user 3 was deleted". A **listener** is your code that reacts to it, for example "after a post is created, write an audit entry".

Use them for side effects that must happen **every** time, wherever the change came from (the generated API, a controller, a seeder, a job): audit entries, clearing a cache, notifications, re-indexing for search.

:::tip[In short]
Every `save()`, `delete()`, `forceDelete()` and `restore()` on a model announces `post.created`, `post.updated`, `post.deleted` or `post.restored` on the app's event bus.
Listen with a class in `app/listeners/` (or `Event.on('post.created', …)`). Inside a transaction the event waits for the commit, so a rolled-back write never sends anything.
:::

## The smallest example

Create a file in `app/listeners/`. Strutvane finds every `*.listener.ts` file there when the app starts:

```ts title="app/listeners/audit-post-deleted.listener.ts"
import type { ModelEventPayload } from '@strutvane/framework/database'
import { Log } from '@strutvane/framework/facades'

/** Writes one log line for every deleted post. */
export class AuditPostDeleted {
  static readonly event = 'post.deleted'

  handle(payload: unknown): void {
    const deleted = payload as ModelEventPayload
    Log.info('Post deleted', { id: deleted.key, soft: deleted.soft })
  }
}
```

```ts
const post = await Post.findOrFail(7)
await post.delete()
```

**What you'll see:** one `Post deleted` log line for post 7, whether the post was deleted by your controller, the generated API or a job. `node strut event:list` shows the listener next to its event.

## The events

| Event | Announced after | Extra fields |
|---|---|---|
| `post.created` | `save()` on a new model, or `Post.create(…)` | |
| `post.updated` | `save()` on a loaded model that really changed | `changed`: the columns that changed |
| `post.deleted` | `delete()` (soft or real) and `forceDelete()` | `soft`: `true` when only `deleted_at` was set |
| `post.restored` | `restore()` on a soft-deleted model | |

The name is the table in the singular plus the verb: `posts` gives `post.created`, `order_lines` gives `order_line.deleted`. To avoid guessing the spelling, `modelEventName(Post, 'created')` returns it for you.

A `save()` with no changes announces nothing, because nothing happened.

### What a listener receives

The payload is **plain data**, not the live model, so it's safe to log, queue or send:

| Field | What it is |
|---|---|
| `table` | the table, e.g. `posts` |
| `model` | the model class name, e.g. `Post` |
| `key` | the row's primary key |
| `keyText` | the same key as text in one canonical form (since framework 0.6.0): integers in base 10 without leading zeros, UUIDs in lower case. Use it when you store a record's key in a text column, so every database driver's spelling of the same row matches. `canonicalKeyText(value, kind)` from `@strutvane/framework/database` writes a key the same way |
| `record` | the row as the API would show it (`toJSON()`, so hidden columns are already left out) |
| `changed` | `updated` only: the names of the columns that changed |
| `soft` | `deleted` only: `true` for a soft delete, `false` for a real one |

Events are announced only after the transaction commits, and never for a rolled-back change. `delete()` and `forceDelete()` announce one `<model>.deleted` each; removing pivot rows with `detach()` isn't a model delete.

When a listener needs the model itself, it loads it by `key`:

```ts title="app/listeners/notify-on-publish.listener.ts"
import type { ModelEventPayload } from '@strutvane/framework/database'
import { Post } from '../models/post.ts'
import { notifyFollowers } from '../support/notify-followers.ts'

/** When a post's status changes to published, its followers hear about it. */
export class NotifyOnPublish {
  static readonly event = 'post.updated'

  async handle(payload: unknown): Promise<void> {
    const update = payload as ModelEventPayload
    if (!update.changed?.includes('status') || update.record['status'] !== 'published') return
    const post = await Post.find(update.key as number)
    if (post !== undefined) await notifyFollowers(post)
  }
}
```

## Listening in code: `Event.on()`

For a short listener, or one you add from a provider, subscribe on the event bus directly:

```ts title="app/providers/app.provider.ts (excerpt)"
import { Event } from '@strutvane/framework/facades'
import { modelEventName } from '@strutvane/framework/database'
import { Post } from '../models/post.ts'

// inside your provider's boot():
Event.on(modelEventName(Post, 'created'), (event) => {
  // event.payload is the plain data described above; event.tenantId is the team, if any
})
```

`Event.on()` returns a function that removes the listener again. See [Events](../events/) for everything the bus offers.

## Events and transactions

Inside a [transaction](../orm-transactions/), model events wait until the outermost transaction **commits**. If it rolls back, they're dropped:

```ts
import { transaction } from '@strutvane/framework/database'

await transaction(async () => {
  await User.create({ name: 'Ada', email: 'ada@example.com' })
  throw new Error('payment failed')   // rolls everything back
})
```

**What you'll see:** no user in the database, and **no** `user.created` event, so no welcome email goes out for an account that doesn't exist. Outside a transaction, the event goes out right after the statement.

A listener that fails never undoes the write: the bus reports the error, and the other listeners still run.

## Events and teams

On tenant tables, the event carries the team the write happened in, and listeners run in that team. A listener that queries other team tables sees only that team's rows.

## Observers

An **observer** is a class that groups the reactions for one model in one file. `node strut make:observer` writes one for you:

```bash
node strut make:observer PostObserver --model=Post
```

**What you'll see** (something like this):

```text
✔ Created app/observers/post.observer.ts
```

The file has one method per moment (`created`, `updated`, `deleted`, `restored`, `forceDeleted`), each with a comment. Delete the ones you don't need.

:::caution[Not yet available]
There's no built-in call that attaches an observer to a model in 0.8. Until there is, call its methods from listeners (as above) or from `Event.on()` in a provider, loading the model by `key`.
:::

## What isn't there yet

:::caution[Not yet available]
"Before" events (`creating`, `updating`, `saving`, `deleting`) that run inside the write and can change or cancel it, `saveQuietly()`, and a way to switch events off for a block of code are designed but not built yet. Today, check or change values in your own code before you call `save()`.
:::

Writes that never load a model, such as hand-written SQL, can't announce anything, because there's no row to describe. Call your side effect yourself after such a change.

## Common mistakes

### My listener never runs

**Why:** the file isn't in `app/listeners/`, its name doesn't end in `.listener.ts`, or the event name is spelled differently (`posts.created` instead of `post.created`).

**Fix:** check the name with `modelEventName()`, and list what Strutvane found:

```bash
node strut event:list
```

In production, run `node strut event:cache` again after adding a listener, so the cached list includes it.

### My listener gets no model methods

**Why:** the payload is plain data (`record`), not a `Post` instance, on purpose: it's safe to keep and send.

**Fix:** load the model by its key:

```ts
const post = await Post.find(payload.key as number)
```

### An email went out for a change that failed

**Why:** the email was sent from your own code before the transaction committed, not from a listener.

**Fix:** send it from a listener of the matching event. Inside a transaction, events wait for the commit.

### My `updated` listener runs in a loop

**Why:** it calls `save()` on the same model with a change, which announces `post.updated` again.

**Fix:** only save when something really needs to change, and check `changed` first:

```ts
if (!update.changed?.includes('status')) return
```

## Next steps

- [Events](../events/): the event bus, listener discovery and failures.
- [Transactions](../orm-transactions/): why events wait for the commit.
- [Soft Deletes](../orm-soft-deletes/): when `deleted` and `restored` are announced.
