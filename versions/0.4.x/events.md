---
title: "Events"
description: "Announce that something happened (a post was published) and let other parts of your app react to it, without the two knowing about each other: closures, listener classes found by folder, model events after the commit, and how failures are kept apart."
---

An **event** is a short announcement that something happened: "post 42 was published", "a user signed in". A **listener** is a function that reacts to one kind of event: send the followers a mail, flush a cache tag, write to the audit log.

The point is that the code that **emits** (sends) the event doesn't know who listens. Your `PostController` says "a post was published" and moves on; the mail, the cache and the search index each subscribe on their own. Adding a fourth reaction doesn't touch the controller at all.

:::tip[In short]
Emit with `await Event.emit('post.published', { postId })`, and react in a class in `app/listeners/` with `static readonly event = 'post.published'` and a `handle()` method. It's found for you.
A failing listener never breaks the code that emitted the event, and model events (`post.created`…) arrive only after the database commits.
:::

An event is a **name plus plain data** (`'post.published'`, `{ postId }`), not a class. Names follow `resource.pastTenseVerb`. Every event also carries an id, the time, the team (tenant), the user who caused it and an **idempotency key**, so a listener that runs twice can tell.

## The smallest example

**Step 1: listen.** Create a listener file in `app/listeners/`:

```ts title="app/listeners/log-post-published.listener.ts"
import { Log } from '@strutvane/framework/facades'

/** Notes every published post in the log. */
export class LogPostPublished {
  static readonly event = 'post.published'

  handle(payload: unknown): void {
    Log.info('A post was published', { postId: (payload as { postId: string }).postId })
  }
}
```

**Step 2: emit.** In the controller action that publishes a post:

```ts title="app/http/controllers/post.controller.ts"
import { authorize, ResourceController, type HttpContext } from '@strutvane/framework'
import { Event } from '@strutvane/framework/facades'
import { Post } from '../../models/post.ts'

export class PostController extends ResourceController<typeof Post> {
  protected readonly model: typeof Post = Post

  async publish(ctx: HttpContext): Promise<Response> {
    const post = await this.visible(ctx)
    await authorize(await this.resolvedPolicy(), 'update', ctx.user, post)
    post.fill({ status: 'published' })
    await post.save()
    await Event.emit('post.published', { postId: String(post.id) })
    return ctx.json({ data: post })
  }
}
```

**What you'll see** in `storage/logs/` (something like this):

```text
[2026-12-07 10:22:01.123] local.INFO: A post was published {"postId":"42","requestId":"01JD7Q…"}
```

And `emit` tells you what happened:

```ts
const result = await Event.emit('post.published', { postId: '42' })
// → { event: { id: '01JD7Q…', type: 'post.published', version: 1, payload: { postId: '42' },
//              occurredAt: '2026-12-07T10:22:01.123Z', idempotencyKey: '01JD7Q…' },
//     delivered: 1, errors: [] }
```

(`Event` shadows the browser's built-in `Event` class in that file. If you need both, import it under another name: `import { Event as Events } from '@strutvane/framework/facades'`.)

## What's inside an event

Your listener's `handle(payload, event)` receives your data first, then the whole event:

| Field | What it is | Example |
|---|---|---|
| `id` | a unique, time-sortable id (UUIDv7) | `'01JD7Q6Y9X…'` |
| `type` | the name, `resource.pastTenseVerb` | `'post.published'` |
| `version` | the version of the payload's shape (default 1); raise it when you change the shape in a breaking way | `1` |
| `payload` | your data | `{ postId: '42' }` |
| `occurredAt` | when it was emitted, ISO 8601 in UTC | `'2026-12-07T10:22:01.123Z'` |
| `tenantId` | the team, when you pass it | `'7'` |
| `actor` | who caused it: `{ id, type }`, when you pass it | `{ id: '3', type: 'user' }` |
| `idempotencyKey` | the same for every delivery of one event, so a listener can ignore duplicates | defaults to `id` |
| `correlationId` | links events caused by the same request or workflow | `'01JD7Q…'` |

Pass the optional fields as a third argument:

```ts title="app/http/controllers/post.controller.ts"
await Event.emit(
  'post.published',
  { postId: String(post.id) },
  { tenantId: '7', actor: { id: String(ctx.requireUser().id), type: 'user' }, version: 1 },
)
```

:::danger[Ids, not secrets]
Put **ids and small values** in a payload, never passwords, tokens, mail links or whole records with private columns. Events end up in logs, queues and the audit trail. The auth package follows this strictly: its events carry ids, methods and counts only.
:::

## Every way to listen

### Listener classes in `app/listeners/`

For anything bigger than a line or two, give a listener its own file. Every `app/listeners/*.listener.ts` file that exports a class with `static readonly event` and a `handle()` method is **discovered** at start-up: you don't register it anywhere.

```ts title="app/listeners/notify-followers.listener.ts"
import type { DomainEvent } from '@strutvane/framework/contracts'

/** Mails everyone who follows the author when a post is published. */
export class NotifyFollowers {
  static readonly event = 'post.published'

  async handle(payload: unknown, event: DomainEvent<string, unknown>): Promise<void> {
    // look up the followers, queue one mail each; event.idempotencyKey guards against repeats
  }
}
```

A listener module is loaded the first time its event is delivered, not at start-up, so a big app still boots quickly.

See them all:

```bash
node strut event:list
node strut event:list --event post --json
```

**What you'll see:** every event name with its listeners, from `app/listeners` and from providers.

In production, `node strut event:cache` writes the discovered list to `bootstrap/cache/events.json`, so the app doesn't scan the folder at start-up; `event:clear` removes it. Both are part of `node strut optimize` and `optimize:clear`.

### `on`: a closure, every time

In a [service provider](../providers/)'s `boot()`, a closure is enough for small reactions. `on` returns a function that removes the listener again:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { EventBusToken } from '@strutvane/framework/core'
import { Log } from '@strutvane/framework/facades'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    const events = app.make(EventBusToken)
    const stop = events.on('post.published', (event) => {
      Log.info('Published', { eventId: event.id })
    })
    // later, if it should stop listening: stop()
  }
}
```

### `once`: only the next one

```ts title="app/providers/app.provider.ts"
// inside boot(app), with events = app.make(EventBusToken)
events.once('post.published', () => {
  Log.info('The first post since the app started was published')
})
```

**What you'll see:** the listener runs for the next `post.published`, then removes itself.

### Several listeners for one event

Every listener for the type runs **at the same time** (concurrently), and `emit` waits for all of them to finish:

```ts title="app/providers/app.provider.ts"
import { Cache } from '@strutvane/framework/facades'

// inside boot(app), with events = app.make(EventBusToken)
events.on('post.published', () => Cache.tags(['posts']).flush())          // fresh numbers
events.on('post.published', (event) => notifyFollowers(event.payload))      // mail
events.on('post.published', (event) => reindexForSearch(event.payload))     // search
```

Because they run concurrently, **don't rely on their order**. If one step needs another to finish first, put both in one listener, or chain [queued jobs](../queues/#chains-one-after-another).

### How many listeners are there?

```ts
Event.listenerCount('post.published')   // → 3
```

Handy in tests and when a listener seems not to run.

## When a listener fails

A listener that throws **doesn't** stop the others, and **doesn't** make `emit` throw. The error is collected, logged, and returned:

```ts title="app/http/controllers/post.controller.ts"
const { delivered, errors } = await Event.emit('post.published', { postId: String(post.id) })
// → delivered: 3, errors: [ Error: Search service unreachable ]
```

**What you'll see:** the post is published, the response is `200`, the cache was flushed and the mail sent; only search indexing failed, and the error is in the log with the event's id.

Why this default: an announcement is a side effect. A broken search index must not make "Publish" fail for the person clicking it. When a listener's work matters, have it dispatch a [queued job](../queues/), which gets retries and a failed-jobs list.

### Making failures loud: `throwListenerErrors`

Sometimes a failure **should** stop everything, for example in a unit test. A bus you create with `throwListenerErrors: true` makes `emit` reject with an `AggregateError` naming every failure:

```ts title="tests/unit/events.test.ts"
import { createEventBus } from '@strutvane/framework/core'
import { describe, expect, it } from 'vitest'

describe('post.published', () => {
  it('surfaces listener errors in tests', async () => {
    const events = createEventBus<{ 'post.published': { postId: string } }>({ throwListenerErrors: true })
    events.on('post.published', () => {
      throw new Error('boom')
    })
    await expect(events.emit('post.published', { postId: '42' })).rejects.toThrow('1 listener(s) failed for "post.published"')
  })
})
```

**What you'll see:** the test passes, because `emit` rejected with:

```text
AggregateError: 1 listener(s) failed for "post.published"
```

`createEventBus<E>()` takes a map of event names to payload types, so on your own bus `events.emit('post.publish', …)` (a typo) or a payload of the wrong shape is a compile error. `onListenerError(error, event)` is the option that receives every listener error.

## Model events: after the commit

Every model announces its own changes on the app's event bus, so you can react to anything that changes a row (the generated API, the admin screens, or your own code) without writing a controller:

| What happened | Event | Payload |
|---|---|---|
| `save()` inserted a row | `post.created` | `{ table, model, key, record }` |
| `save()` changed a row | `post.updated` | the same, plus `changed` (the column names) |
| `delete()` or `forceDelete()` | `post.deleted` | the same, plus `soft` (`true` for a soft delete) |
| `restore()` | `post.restored` | the same |

The name comes from the model's table in the singular (`order_lines` → `order_line.deleted`). `record` is the model's `toJSON()`, with hidden columns already removed, so it's safe to log or queue.

```ts title="app/listeners/note-new-post.listener.ts"
import { Log } from '@strutvane/framework/facades'

export class NoteNewPost {
  static readonly event = 'post.created'

  handle(payload: unknown): void {
    const { key, record } = payload as { key: unknown; record: { title?: string } }
    Log.info('Post created', { key, title: record.title })
  }
}
```

**What you'll see:** one log line for every post created, from any screen or API call.

**When they arrive:** inside a `transaction(…)`, model events wait for the commit and are **dropped on a rollback**, so a listener never announces a row that doesn't exist. Outside a transaction, they're emitted right after the statement. Mass updates through the query builder (`Post.query().where(…).delete()`) emit nothing, because there's no model to describe. The event also carries the tenant and the user who made the change. See [ORM: Getting Started](../orm/#model-events-and-observers).

These events are delivered **in the same process**. If the process stops between the commit and the listener (a crash, a deploy), that listener's work is lost. For work that must happen, dispatch a [queued job](../queues/) with `afterCommit` or through the outbox.

## Your own events after the commit

If you emit inside a [transaction](../orm-transactions/) and the transaction rolls back, listeners would react to something that never happened: a "welcome" mail for a user who was never saved. Wrap the emit in `afterCommit()`, which holds it until the commit and drops it on a rollback:

```ts title="app/services/publish-post.ts"
import { afterCommit, transaction } from '@strutvane/framework/database'
import { Event } from '@strutvane/framework/facades'
import { Post } from '../models/post.ts'

export async function publish(postId: string): Promise<void> {
  await transaction(async () => {
    const post = await Post.findOrFail(postId)
    post.fill({ status: 'published' })
    await post.save()
    await afterCommit(() => Event.emit('post.published', { postId }))
  })
}
```

**What you'll see:** listeners run right after the commit. If anything in the transaction throws, nothing is published **and** no listener runs. The same idea exists on [jobs](../queues/#only-after-the-transaction-commits-aftercommit).

## Not yet available

:::caution[Not yet available]
These are planned and not built in 0.4:

- **queued listeners** (a listener that runs on a queue worker, with retries);
- **subscribers** (one class that listens to several events);
- an `afterCommit: true` option on `emit()` itself (use `afterCommit()` above);
- `node strut make:listener`;
- an `Event.fake()` test fake;
- one `model.changed` event for every committed change, with a redacted before/after.
:::

## Events, hooks and model events: which one?

Strutvane has three similar-sounding tools. They do different jobs:

| Tool | Answers | Can it change or stop the action? | Example |
|---|---|---|---|
| **Event** (this page) | "This happened. Anyone interested?" | No. Listeners react afterwards; a failure doesn't undo anything | `post.published` → mail followers |
| **Hook** | "I'm about to do this. Does anyone want to adjust or refuse it?" | Yes. A handler may change the payload, stop the chain, or throw to refuse (fail closed) | the auth package adds a row filter on `resource.beforeQuery` |
| **Model event** | "This model was saved" | No: it's an event, sent after the commit | `post.created` → write an audit entry |

Use an event for reactions, and a hook when packages must take part in a decision.

## With Docker or without Docker

The event bus runs inside your app's process, so it behaves the same with or without Docker and on every operating system.

## Testing

Check that your code emits an event by listening for it in your test:

```ts title="tests/feature/publish.test.ts"
import { Event } from '@strutvane/framework/facades'
import { expect, it } from 'vitest'
import app from '../../bootstrap/app.ts'

it('announces the publication', async () => {
  const seen: unknown[] = []
  await app.run(async () => {
    const stop = Event.on('post.published', (event) => {
      seen.push(event.payload)
    })
    // …publish post 42 here, through your service or the API…
    stop()
  })
  expect(seen).toEqual([{ postId: '42' }])
})
```

**What you'll see:** the test passes once your code emits the event. (The app must be booted first, as in the other feature tests; see [Testing](../testing/).)

## Common mistakes

### My listener never runs

**Why:** the names don't match exactly (`post.publish` vs `post.published`), the file name doesn't end in `.listener.ts`, or a stale `bootstrap/cache/events.json` from `event:cache` doesn't list it yet.

**Fix:** check what the app sees, and clear the cache after adding listeners:

```bash
node strut event:list --event post
node strut event:clear
```

### A listener failed, but my request still answered 200

**Why:** that's on purpose: a listener's failure never breaks the action that emitted the event. The error is in `errors` and in the log.

**Fix:** if the work must succeed, do it in the action itself (inside the transaction), or have the listener dispatch a queued job so it's retried:

```ts
const { errors } = await Event.emit('post.published', { postId })
if (errors.length > 0) Log.warning('Some reactions failed', { postId })
```

### Followers got a mail for a post that was never published

**Why:** the event was emitted inside a transaction that was later rolled back.

**Fix:** emit through `afterCommit()`, or after `transaction()` returns:

```ts
await transaction(async () => {
  post.fill({ status: 'published' })
  await post.save()
})
await Event.emit('post.published', { postId: String(post.id) })
```

### My listeners run in a different order each time

**Why:** listeners for one event run concurrently; there's no order.

**Fix:** put steps that depend on each other in one listener, or chain [queued jobs](../queues/#chains-one-after-another).

### A password ended up in the log

**Why:** a whole record (or a request body) was put in an event payload, and a listener logged the payload.

**Fix:** put ids in payloads, and load what you need in the listener:

```ts
await Event.emit('user.registered', { userId: String(user.id) })
```

## Next steps

- [Queues](../queues/): run slow reactions in the background.
- [Cache](../cache/): flush cache tags when data changes.
- [Service Providers](../providers/): where closure listeners are registered.
- [Audit Log](../audit/): the permanent record of who did what.
