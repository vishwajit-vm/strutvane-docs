---
title: "Transactions"
description: "Group several database changes so they all succeed or all fail together, with nested transactions as savepoints and work that waits for the commit."
---

A **transaction** groups several database changes into one unit: either all of them are saved (a **commit**), or none of them are (a **rollback**). Reach for one whenever a half-finished job would leave your data wrong, such as moving money between two accounts, or creating an order together with its lines.

In Strutvane you wrap the work in `transaction(async () => { … })`. If the function finishes, everything is committed. If it throws, everything is rolled back, and you get the error back. You never pass a connection object around: any ORM call made inside the function, however deep, runs in the transaction.

:::tip[In short]
`await transaction(async () => { … })` from `@strutvane/framework/database`: all or nothing.
A `transaction()` inside another one is a savepoint, and `afterCommit(() => …)` runs your code only once everything is saved.
:::

## The smallest example

```ts title="app/http/controllers/tag.controller.ts (excerpt)"
import { transaction } from '@strutvane/framework/database'
import { Tag } from '../../models/tag.ts'

await transaction(async () => {
  await Tag.create({ name: 'kept-1' })
  await Tag.create({ name: 'kept-2' })
})

console.log((await Tag.query().orderBy('name').get()).map((tag) => tag.name))
```

**What you'll see:**

```text
[ 'kept-1', 'kept-2' ]
```

## When something fails, nothing is saved

```ts
try {
  await transaction(async () => {
    await Tag.create({ name: 'lost' })
    throw new Error('boom')
  })
} catch (error) {
  console.log((error as Error).message) // → boom
}

console.log(await Tag.query().where('name', 'lost').exists()) // → false
```

The `lost` tag was inserted, then undone when the function threw. You get the original error back, so you can show it, or let the framework turn it into a response.

## Returning a value

`transaction()` returns whatever your function returns:

```ts
const post = await transaction(async () => {
  const created = await user.posts().create({ title: 'Release notes', status: 'draft' })
  await created.tags().attach([news.id])
  return created
})
console.log(post.slug) // → 'release-notes'
```

## Nested transactions are savepoints

Calling `transaction()` inside another one creates a **savepoint**: a bookmark inside the outer transaction. If the inner part fails, only the work since the bookmark is undone, and the outer transaction carries on.

```ts
await transaction(async () => {
  await Tag.create({ name: 'outer' })

  try {
    await transaction(async () => {
      await Tag.create({ name: 'inner-lost' })
      throw new Error('inner failure')
    })
  } catch {
    // handled: only "inner-lost" is undone
  }

  await transaction(async () => {
    await Tag.create({ name: 'inner-kept' })
  })
})
// → tags now: [ 'inner-kept', 'outer' ]   (no 'inner-lost')
```

If the **outer** transaction fails, everything is undone, including inner work that had already finished:

```ts
await transaction(async () => {
  await transaction(() => Tag.create({ name: 'inner' }))
  throw new Error('outer failure')
}).catch(() => undefined)

console.log(await Tag.query().count()) // → 0
```

## Work that waits for the commit: `afterCommit()`

Some things should only happen once the data is really saved: sending an email, pushing a job, calling another service. `afterCommit()` holds a function until the outermost transaction commits, and drops it if the transaction rolls back:

```ts title="app/services/place-order.ts"
import { afterCommit, transaction } from '@strutvane/framework/database'
import { Order } from '../models/order.ts'
import { sendConfirmation } from '../support/send-confirmation.ts'

export async function placeOrder(customerId: number) {
  return transaction(async () => {
    const order = await Order.forceCreate({ customer_id: customerId, status: 'placed' })
    await afterCommit(() => sendConfirmation(order))
    return order
  })
}
```

**What you'll see:** the confirmation goes out after the order is saved. If anything in the transaction throws, there's no order and no email. Outside a transaction, `afterCommit()` runs the function at once.

If a savepoint rolls back, only the functions registered inside it are dropped. Model events (`post.created` and friends) and queued jobs use the same rule, so a listener never sees a row that was rolled back; see [Events & Observers](../orm-events/).

## Am I in a transaction?

`inTransaction()` on the connection tells you, which helps in code that must only run inside one:

```ts
import { defaultConnection, transaction } from '@strutvane/framework/database'

console.log(defaultConnection().inTransaction())                      // → false
await transaction(async () => console.log(defaultConnection().inTransaction())) // → true
```

Relationship helpers that change several rows already use a transaction for you: `attach()` and `sync()` run all their inserts and deletes as one unit, and join yours when you're already in one.

## A bigger example

Create a post and its tags together, and return the post:

```ts title="app/services/create-post.ts"
import { transaction } from '@strutvane/framework/database'
import type { User } from '../models/user.ts'
import { Tag } from '../models/tag.ts'

export async function createPost(author: User, title: string, tagNames: readonly string[]) {
  return transaction(async () => {
    const post = await author.posts().create({ title, status: 'draft' })
    const tags = []
    for (const name of tagNames) tags.push(await Tag.create({ name }))
    await post.tags().attach(tags.map((tag) => tag.id))
    return post
  })
}
```

If any tag fails its checks (say, a name longer than its column allows), the post and every tag before it are rolled back, so you never get a post with half its tags.

An optional step that may fail without spoiling the rest uses a nested transaction as a savepoint:

```ts title="app/services/publish-post.ts"
import { transaction } from '@strutvane/framework/database'
import { Post } from '../models/post.ts'
import { Tag } from '../models/tag.ts'

export async function publish(postId: number, tagName: string) {
  return transaction(async () => {
    const post = await Post.findOrFail(postId)
    post.status = 'published'
    await post.save()

    try {
      await transaction(async () => {
        const tag = await Tag.create({ name: tagName })
        await post.tags().attach([tag.id])
      })
    } catch {
      // the tag couldn't be created (a duplicate name, say): publish anyway, untagged
    }
    return post
  })
}
```

## Who sees what

- **Inside** the transaction, your code sees its own changes immediately.
- **Outside** it, nobody sees them until the commit. On MySQL and PostgreSQL other requests keep reading the committed data; on SQLite (one connection) they wait for the commit.
- Two requests running transactions at the same time never see each other's work: each transaction follows its own chain of `await` calls.

## Steps run one after another

Inside one transaction, run nested transactions one after another, not side by side. A connection can only stack savepoints, so this is refused:

```ts
// ✘ Don't: two nested transactions at the same time
await transaction(async () => {
  await Promise.all([transaction(() => Tag.create({ name: 'a' })), transaction(() => Tag.create({ name: 'b' }))])
})
```

Plain queries can still run side by side with `Promise.all`, but `await` nested transactions one at a time:

```ts
// ✔ Do
await transaction(async () => {
  await transaction(() => Tag.create({ name: 'a' }))
  await transaction(() => Tag.create({ name: 'b' }))
})
```

## Slugs and other retries stay safe

When two rows want the same [slug](../orm-slugs/) at the same moment, Strutvane tries the insert again inside a savepoint, so your surrounding transaction survives the collision:

```ts
await runWithTenant(teamId, () =>
  transaction(async () => {
    const first = await Project.create({ name: 'Same' })
    const second = await Project.create({ name: 'Same' })
    console.log(first.slug !== second.slug) // → true
  }),
)
```

## Locking rows: `lockForUpdate()`

Since framework 0.7.0, `lockForUpdate()` locks the rows a read returns until the transaction ends. Another transaction that wants the same rows waits. Use it for limits such as "at most 50 versions per form": lock the **parent** row, then count and insert.

```ts title="app/services/form-versions.ts"
import { transaction } from '@strutvane/framework/database'
import { Form } from '../models/form.ts'
import { FormVersion } from '../models/form-version.ts'

await transaction(async () => {
  const form = await Form.query().where('id', formId).lockForUpdate().firstOrFail()
  const versions = await FormVersion.query().where('form_id', form.id).count()
  if (versions >= 50) throw new Error('version cap reached')
  await FormVersion.create({ form_id: form.id, version: versions + 1 })
})
```

**What you'll see:** two requests at the same moment can't both see 49 and both insert: the second one waits until the first commits, then counts 50 and stops.

- It works only inside `transaction()` (`lock_outside_transaction` otherwise).
- It works with `get()`, `first()`, `find()`, `exists()` and `selectRows()`. Counts, other totals, pages and joined queries throw `lock_unsupported_query`. Relations loaded with `with()` aren't locked.
- **MySQL and MariaDB** lock every index entry a locking read scans. Lock by primary key, or give tenant tables indexes that start with the tenant column (such as `(tenant_id, status)`), so you don't make other teams' writes wait.
- **SQLite** has no row locks. A transaction whose first query locks starts as `BEGIN IMMEDIATE` and holds the database's write lock; another process waits up to 5 seconds (or the query's `timeout()`) instead of failing at once. The lock must be the transaction's first query (`lock_unsupported` otherwise).

## Database differences

| | MySQL (default) | PostgreSQL | SQLite |
|---|---|---|---|
| Data changes (insert, update, delete) | rolled back | rolled back | rolled back |
| Table changes (migrations) | **not** rolled back: MySQL commits each one immediately | rolled back | rolled back |
| One tenant per transaction | ORM check | ORM check + row-level security | ORM check |

The table-change difference matters for migrations, not for your app code: see [Migrations](../migrations/). A transaction is also tied to one tenant; switching tenant inside one is refused (see [Tenancy](../orm-tenancy/)).

A busy database (a deadlock, or no free connection) answers a request with `503` and a `Retry-After` header, so clients know trying again will work.

:::caution[Not yet available]
Retrying a transaction on deadlocks (`attempts`), optimistic locking with a version column, and `lockForUpdate()` are designed but not built yet.
:::

## Common mistakes

### Running nested transactions side by side

```text
Error: Two nested transactions are running at the same time on one connection (for example inside Promise.all). Savepoints are a stack, so run nested transactions one after another.
```

**Why:** savepoints are a stack, so two of them can't be open next to each other.

**Fix:** `await` each nested `transaction()` in turn:

```ts
await transaction(() => Tag.create({ name: 'a' }))
await transaction(() => Tag.create({ name: 'b' }))
```

### Forgetting `await` inside the transaction

```ts
await transaction(async () => {
  Tag.create({ name: 'oops' }) // ✘ no await: may run after the commit, or fail unseen
})
```

**What you'll see** when the late query arrives:

```text
Error: This transaction has already finished (committed or rolled back), so this statement was not run. Await all work inside transaction(…) before it returns.
```

**Why:** the transaction ends when your function's promise settles, so a query you didn't wait for can arrive after the commit. Strutvane refuses statements on a finished transaction instead of letting them run unprotected.

**Fix:** `await` every database call inside the function. A "floating promise" lint rule catches this for you.

```ts
await transaction(async () => {
  await Tag.create({ name: 'fixed' })
})
```

### Catching the error inside and expecting a rollback

```ts
await transaction(async () => {
  try {
    await Tag.create({ name: 'x' })
    throw new Error('problem')
  } catch {
    // ✘ swallowed: the transaction thinks everything went fine and commits "x"
  }
})
```

**Why:** the transaction only rolls back when the error leaves your function.

**Fix:** let the error escape (throw it again), or wrap the risky part in its own nested `transaction()` so only that part rolls back.

### Switching tenant inside one transaction

```text
TenantMismatchError: Refusing to touch "this transaction": it already belongs to tenant 0193a0b2-0000-7000-8000-0000000000aa, not 0193a0b2-0000-7000-8000-0000000000bb. One unit of work may only ever see one tenant.
```

**Why:** one unit of work may only ever see one team's data.

**Fix:** start a separate transaction per tenant:

```ts
await runWithTenant(a, () => transaction(async () => { /* team a */ }))
await runWithTenant(b, () => transaction(async () => { /* team b */ }))
```

## Next steps

- [Tenancy](../orm-tenancy/): how transactions and teams fit together.
- [Relationships](../orm-relationships/): `attach()` and `sync()` inside a transaction.
- [Events & Observers](../orm-events/): events that wait for the commit.
