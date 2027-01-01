---
title: "Queues"
description: "Move slow work out of the request into background jobs, with retries, timeouts, unique jobs, chains, batches, the transactional outbox and workers that stop cleanly."
---

Some work is too slow to do while a person waits: sending mail, building a report, calling a partner's API. A **queue** lets you say "do this soon, in the background" and answer the request straight away, so nobody sits watching a spinner.

The piece of work is a **job**: a named handler plus the plain data it needs. **Dispatching** a job writes it to the queue. A **worker** is a separate, long-running process (`node strut queue:work`) that takes jobs off the queue and runs them. A job that throws is **retried**; one that keeps failing lands in the **failed jobs** list, where you can retry it once you've fixed the cause.

:::tip[In short]
Write a job with `defineJob({ name, handle })` in `app/jobs/`, send it with `MyJob.dispatch({ … })`, and run `node strut queue:work` in a second terminal. Pass ids and plain values, and write every job so that running it twice does no harm.
:::

A few things make Strutvane's queue its own:
- A job is found by its **name**, never by file path, and only plain JSON data travels, signed with a key derived from `APP_KEY`. So nothing in a queue row can ever be code.
- The dispatching **team (tenant)** is restored in the worker, so tenant scopes and row-level security apply exactly as in the request.
- Batch callbacks (`onSuccess`, `onFailure`, `onFinish`) are jobs too, never closures.
- A **transactional outbox** (`viaOutbox`) is built in.

## The smallest example

**Step 1: write a job.** Every file in `app/jobs/` is loaded by the worker, and every `defineJob` it exports is registered:

```ts title="app/jobs/send-welcome-email.ts"
import { Mail } from '@strutvane/framework/facades'
import { defineJob } from '@strutvane/framework/queue'
import { User } from '../models/user.ts'

/** Sends the welcome mail in the background, so sign-up answers at once. */
export const SendWelcomeEmail = defineJob({
  name: 'send-welcome-email',
  async handle({ userId }: { userId: string }) {
    const user = await User.findOrFail(userId)
    await Mail.raw(`Welcome aboard, ${user.name}!`, { to: user.email, subject: 'Welcome' })
  },
})
```

**Step 2: dispatch it** wherever the user is created:

```ts title="app/http/controllers/user.controller.ts (excerpt)"
import { SendWelcomeEmail } from '../../jobs/send-welcome-email.ts'

await SendWelcomeEmail.dispatch({ userId: user.id })
return ctx.json({ data: user }, 201)
```

**Step 3: run a worker** in a second terminal (`npm run dev` doesn't start one for you):

```bash
node strut queue:work
```

**What you'll see** in the worker's terminal (the id is a UUID):

```text
Processing default on "database" (1 job types from 1 files).
  ✓ send-welcome-email 0193a7c2-… (412 ms)
```

An app made with `npm create strutvane@latest` uses the `database` connection and already has the queue tables. If your `.env` says `QUEUE_CONNECTION=sync`, there's no worker to run: the job runs at once, inside the request (see [Connections](#connections-where-jobs-wait)).

The data is stored as **JSON**, so pass ids and plain values, never a model. The worker loads a fresh copy when it runs, which may be seconds or hours later, so it always sees the latest data.

## Connections: where jobs wait

A **connection** is where jobs are stored until a worker picks them up. `QUEUE_CONNECTION` in `.env` chooses it.

| Connection | What it does | Good for |
|---|---|---|
| `database` | jobs wait in the `jobs` table; a worker runs them | most apps, and production |
| `sync` | runs each job at once, in the process that dispatched it (no worker, no tables) | trying things out; the default under `APP_ENV=testing` |
| `memory` | jobs wait in the process's memory (gone on restart) | tests that run a worker in the same process; needs `config/queue.ts` |

When `QUEUE_CONNECTION` is empty or missing, the default is `sync` under `APP_ENV=testing` and `database` everywhere else.

### Creating the queue tables

The `database` connection needs its tables once. The installer does this for you; in an app that doesn't have them yet:

```bash
node strut queue:table
node strut migrate
```

**What you'll see:**

```text
✔ Created database/migrations/2026_12_06_101500_create_queue_tables.ts.
Run node strut migrate to create the tables.
```

The migration creates `jobs`, `failed_jobs`, `queue_locks` (unique jobs), `job_batches` and `job_batch_jobs`, `queue_outbox` and `queue_completed` (finished job ids, so a copy of a finished job never runs twice). They are internal tables: no CRUD API and no admin screen.

**In a teams app** they're shared framework tables, because every team's jobs go through them. Since framework 0.6.1, `queue:table` writes them `{ internal: true, global: true }`, and `migrate`, `sync` and the booted app treat the queue's tables as shared even when their migration is older, so jobs dispatched inside a team work on the database queue without a new migration. A queue table that has a tenant column is left as it is, and the app logs a `queue_table_has_tenant_column` warning at boot with the fix; a later framework release will refuse to boot with one.

### `config/queue.ts` (optional)

The skeleton has no `config/queue.ts`: `QUEUE_CONNECTION` is enough for most apps. Create it when you want a `memory` connection, a different `retryAfter`, or `afterCommit` on by default:

```ts title="config/queue.ts"
import { defineConfig } from '@strutvane/framework'
import type { QueueConfig } from '@strutvane/framework/queue'

export default defineConfig(
  (env) =>
    ({
      default: env.string('QUEUE_CONNECTION', 'database'),
      connections: {
        sync: { driver: 'sync' },
        database: { driver: 'database', table: 'jobs', queue: 'default', retryAfter: 90 },
        memory: { driver: 'memory' },
      },
      failed: { driver: 'database', table: 'failed_jobs' },
      completed: { retentionDays: 7 },
    }) satisfies QueueConfig,
)
```

Then list it in `config/index.ts`, or it's never loaded:

```ts title="config/index.ts (excerpt)"
import queue from './queue.ts'

export default {
  // …the other config files…
  queue,
} satisfies ConfigFiles
```

| Key | Meaning | Default |
|---|---|---|
| `default` | the connection used when a job names none | `QUEUE_CONNECTION` |
| `connections.<name>.driver` | `sync`, `database`, `memory`, or one an add-on registered | |
| `connections.<name>.queue` | the connection's default queue | `default` |
| `connections.<name>.retryAfter` | seconds a reserved job is hidden from other workers | `90` |
| `connections.<name>.afterCommit` | push jobs dispatched in a transaction only after it commits | `false` |
| `failed` | where failed jobs go (`database` or `memory`) | `database` |
| `completed.retentionDays` | how long finished job ids are remembered | `7` |
| `maxPayloadBytes` | the largest job payload | 64 KiB |

A mistake here (an unknown driver, a `default` that names no connection) stops the app at boot with the fix, instead of failing on the first job.

## Dispatching in every way

`Job.dispatch(data, options)` resolves to the job's id. `Job.with(data)` gives you the same job as a value, with fluent options:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { RemindAuthor } from '../../jobs/remind-author.ts'

await RemindAuthor.dispatch({ postId: post.id }, { delay: 3600 })              // in an hour
await RemindAuthor.with({ postId: post.id }).delay(3600).onQueue('mail').dispatch()
await RemindAuthor.dispatchSync({ postId: post.id })                            // now, in this process
```

| Option | Fluent form | What it does |
|---|---|---|
| `delay: 60` or a `Date` | `.delay(60)` | not before then (seconds, at most 30 days) |
| `queue: 'mail'` | `.onQueue('mail')` | a named queue on the connection |
| `connection: 'database'` | `.onConnection('database')` | another connection |
| `afterCommit: true` | `.afterCommit()` | wait for the current transaction ([below](#only-after-the-transaction-commits-aftercommit)) |
| `viaOutbox: true` | `.viaOutbox()` | write it in the current transaction ([below](#the-transactional-outbox-viaoutbox)) |

The facades do the same: `Queue.push(Job.with(data))`, `Queue.later(60, Job.with(data))`, `Bus.dispatch(...)` and `Bus.dispatchSync(...)`, all from `@strutvane/framework/facades`. `Queue.size('mail')` counts the jobs waiting on a queue.

### Named queues: priorities

A connection can hold several **queues** (named lines). Put urgent work on its own line, and tell the worker which lines to empty first:

```bash
node strut queue:work --queue=mail,default   # empties "mail" first, then "default"
```

## Retries, backoff and timeouts

You set how often a job is tried, how long to wait between tries and how long one try may take:

```ts title="app/jobs/sync-partner-prices.ts"
import { defineJob } from '@strutvane/framework/queue'

export const SyncPartnerPrices = defineJob({
  name: 'sync-partner-prices',
  tries: 4,                 // attempts in total, the first included (default 1)
  backoff: [10, 60, 300],   // seconds before each retry; the last value repeats
  timeout: 30,              // seconds one attempt may take (default 60)
  async handle({ partnerId }: { partnerId: string }, ctx) {
    const response = await fetch(`https://partner.example.com/prices/${partnerId}`, {
      signal: ctx.signal,   // aborted when the timeout passes
    })
    if (!response.ok) throw new Error(`Partner answered ${response.status}`)
  },
})
```

`backoff` can also be `'exponential'` (up to an hour, with jitter). `retryUntil: 3600` stops retrying an hour after dispatch.

**What you'll see** in the worker when the partner is down for a minute:

```text
  ↻ sync-partner-prices 0193a7c3-… retry in 10s
  ↻ sync-partner-prices 0193a7c3-… retry in 60s
  ✓ sync-partner-prices 0193a7c3-… (830 ms)
```

The handler's second argument, `ctx`, has what you need for the run:

| `ctx.` | What it is |
|---|---|
| `jobId` | the job id, the same on every attempt: use it as an idempotency key |
| `attempt` | 1 on the first try |
| `signal` | aborted on timeout or worker shutdown: pass it to `fetch` and long loops |
| `tenantId` | the team the job runs as, if any |
| `log` | the app logger with `jobId`, `job` and `attempt` attached |
| `release(seconds)` | put the job back for later (it still counts as an attempt) |
| `fail(reason)` | fail now, with no further attempts |
| `batchId`, `batch()` | the batch this job belongs to, and its progress |

**Why timeouts work the way they do:** JavaScript can't kill a running promise. On timeout, `ctx.signal` is aborted and the handler gets 5 seconds to stop. If it doesn't, the job stays reserved (no second copy starts beside it) and the worker exits with code 2, so its supervisor starts a clean process.

A job's `timeout` must stay at least 5 seconds below the connection's `retryAfter` (90 by default). Otherwise a slow job could be handed to a second worker while it still runs, so dispatch refuses it. Since framework 0.6.1 the app also warns about such a job as soon as it knows it: after every provider has booted (jobs that packages register) and when `queue:work` has found `app/jobs`, one warning per job with the code `queue_timeout_not_below_retry_after`, both numbers and the fix. Boot goes on; only dispatch refuses.

:::danger[Make every job safe to run twice]
Delivery is **at least once**: after a crash or a lost reservation, a job can run again. Write `handle()` so that running it twice gives the same result as once (**idempotent**): "set status to published", not "add 1"; check "already sent?" before sending. `ctx.jobId` is a good key for that check.
:::

## When a job fails for good

After the last try, the job moves to the failed jobs, with its error. The worker carries on with the next job. Add `failed()` to react once:

```ts title="app/jobs/export-project-report.ts"
import { defineJob } from '@strutvane/framework/queue'

export const ExportProjectReport = defineJob({
  name: 'export-project-report',
  tries: 3,
  async handle({ projectId }: { projectId: string }, ctx) {
    ctx.log.info('Building report', { projectId })
    // build the file; throw on any error
  },
  /** Called once, after the last attempt failed. */
  async failed({ projectId }, error, ctx) {
    ctx.log.error('Project report failed for good', { projectId, error: error.message })
  },
})
```

**What you'll see** in the worker:

```text
  ✗ export-project-report 0193a7c4-… failed: Error
```

The last word is the error's `code` when it has one, otherwise its class name.

### Looking at, retrying and deleting failed jobs

```bash
node strut queue:failed                 # list them
node strut queue:retry 0193a7c4-…       # push one (or several ids) back onto its queue
node strut queue:retry all              # push every failed job back
node strut queue:forget 0193a7c4-…      # delete one
node strut queue:flush --hours=48       # delete those older than 48 hours (all without --hours)
```

**What you'll see** from `queue:failed` (something like this; the last column is the error's code, or the start of its message):

```text
ID            Connection  Queue    Job                    Failed at                 Error
0193a7c4-…    database    default  export-project-report  2026-12-06T10:30:12.000Z  Template not found
```

`queue:retry` signs the job again as a new job and prints `✔ Pushed <id> again.` A record it can't push again (it no longer verifies, or names a job this app doesn't have) is reported, kept, and the command exits with 1. Errors stored with failed jobs have secret-looking values redacted.

## Unique jobs: never twice in the queue

Mark a job **unique** when two waiting copies would be wasteful, like "recalculate project 7's totals":

```ts title="app/jobs/recalculate-project-totals.ts"
import { defineJob } from '@strutvane/framework/queue'

export const RecalculateProjectTotals = defineJob({
  name: 'recalculate-project-totals',
  unique: { key: (data) => data.projectId, for: 600 },   // one per project, lock at most 10 minutes
  async handle({ projectId }: { projectId: string }) {
    // sum the project's tasks and store the totals
  },
})
```

While the lock is held, `dispatch()` skips the job and resolves to `undefined`. The lock is released right before the handler runs (`until: 'processing'`, the default) or when the job is done (`until: 'completed'`). Locks are per team, and `for` bounds a lock whose job vanished.

## Chains: one after another

A **chain** runs jobs in order, each only after the one before succeeded. If one fails for good, the rest don't run, and the `onFailure` job (if any) is pushed once:

```ts title="app/services/import-tasks.ts"
import { Bus } from '@strutvane/framework/facades'
import { DownloadImport, ImportTasks, NotifyImportFailed, ValidateImport } from '../jobs/import.ts'

export async function startImport(importId: string): Promise<void> {
  await Bus.chain([
    DownloadImport.with({ importId }),
    ValidateImport.with({ importId }),
    ImportTasks.with({ importId }).onQueue('imports'),
  ])
    .onFailure(NotifyImportFailed.with({ importId }))
    .dispatch()
}
```

**What you'll see:** the three jobs run one after the other. If validation fails for good, `ImportTasks` never runs and `NotifyImportFailed` does.

## Batches: many at once, then one callback

A **batch** is a group of jobs that may run in parallel on several workers, with jobs that run once the group is done. Typical: "email 5,000 customers, then tell the admin":

```ts title="app/services/newsletter.ts"
import { Bus } from '@strutvane/framework/facades'
import { NewsletterCleanup, NewsletterDone, NewsletterFailed, SendNewsletterTo } from '../jobs/newsletter.ts'

export async function sendNewsletter(issueId: string, userIds: readonly string[]): Promise<string> {
  return Bus.batch(userIds.map((userId) => SendNewsletterTo.with({ issueId, userId })))
    .name('newsletter')
    .allowFailures()                                  // one bad address doesn't cancel the rest
    .onSuccess(NewsletterDone.with({ issueId }))      // every job succeeded
    .onFailure(NewsletterFailed.with({ issueId }))    // the first job that failed for good
    .onFinish(NewsletterCleanup.with({ issueId }))    // all finished, whatever the result
    .dispatch()                                       // resolves to the batch id
}
```

`Bus.findBatch(id)` returns the progress (`total`, `pending`, `failed`, `progress` in percent, `cancelled`, `finished`), so you can show a progress bar. Inside a member, `await ctx.batch()` gives the same, so a job can stop early when the batch was cancelled.

Without `allowFailures()`, the first job that fails for good cancels the batch. Each callback runs once, even when a member is delivered twice. Clean up old batches with `node strut queue:prune-batches` (keeps the last 24 hours; `--hours=N` to change).

## Only after the transaction commits: `afterCommit`

If you dispatch inside a [transaction](../orm-transactions/) and it rolls back, the job must not run: the row it's about doesn't exist. `afterCommit` holds the job until the commit, and drops it on a rollback:

```ts title="app/services/publish-post.ts"
import { transaction } from '@strutvane/framework/database'
import { NotifyFollowers } from '../jobs/notify-followers.ts'
import { Post } from '../models/post.ts'

export async function publish(postId: string): Promise<void> {
  await transaction(async () => {
    const post = await Post.findOrFail(postId)
    await post.update({ status: 'published' })
    await NotifyFollowers.dispatch({ postId }, { afterCommit: true })
    // If anything after this throws, the update is rolled back AND the job is never pushed.
  })
}
```

**What you'll see:** followers hear about posts that really are published. Without `afterCommit`, a fast worker could pick the job up before the commit and find a draft. Set `afterCommit: true` on the connection in `config/queue.ts` to make it the default. Outside a transaction it changes nothing.

## The transactional outbox: `viaOutbox`

`afterCommit` pushes after the commit, so a crash in that instant loses the job. The **outbox** closes that gap: the job is written into the `queue_outbox` table **inside** your transaction, so it exists exactly when your data committed. Workers move due outbox rows to their queue when idle, and at least every 5 seconds while busy.

```ts title="app/services/place-order.ts (excerpt)"
await transaction(async () => {
  const order = await Order.create({ customer_id: customerId, total })
  await ChargeOrder.with({ orderId: order.id }).viaOutbox().dispatch()
})
```

It needs a queued connection (`database`), not `sync`. Delete relayed rows with `node strut queue:prune-outbox` (schedule it daily).

## What travels with a job: context

When you dispatch inside a team's request, the job carries that **tenant**. The worker restores it around `handle()` and `failed()`, so tenant scopes and PostgreSQL row-level security apply exactly as in the request:

```ts title="app/jobs/export-tasks.ts"
import { defineJob } from '@strutvane/framework/queue'
import { Task } from '../models/task.ts'

export const ExportTasks = defineJob({
  name: 'export-tasks',
  async handle({ projectId, requestedBy }: { projectId: string; requestedBy: string }, ctx) {
    // Runs as the dispatching team: only this team's tasks are read.
    const tasks = await Task.query().where('project_id', projectId).get()
    ctx.log.info('Exported tasks', { count: tasks.length, tenant: ctx.tenantId, requestedBy })
  },
})
```

Only the tenant travels. The signed-in user, the request id and `Log.withContext()` values do **not**: pass what you need (like `requestedBy: user.id`) in the data. Why it matters: without the tenant, a job would run with no team, and the tenant scope would refuse to read tenant tables (fail closed).

**Payload rules,** checked at dispatch:
- plain JSON only: no `Date` (pass `date.toISOString()`), class instances, models or functions;
- at most 64 KiB;
- no secret-looking keys (`password`, `token`, …): pass an id and load the secret in the handler, because jobs tables end up in backups and dashboards.

## Running workers

### `queue:work` and its options

```bash
node strut queue:work                                    # the default connection and queue
node strut queue:work database --queue=high,default      # a connection, queues in priority order
node strut queue:work --once                             # the next job, if there is one, then stop
node strut queue:work --max-time=3600 --max-jobs=1000    # recycle the process regularly
```

| Option | Meaning | Default |
|---|---|---|
| `[connection]` | the connection to work | `QUEUE_CONNECTION` |
| `--queue=a,b` | queues, in priority order | the connection's default queue |
| `--sleep=<s>` | seconds to wait when every queue is empty | `3` |
| `--timeout=<s>` | override every job's timeout | each job's own |
| `--memory=<mb>` | stop between jobs above this memory | `512` |
| `--max-jobs=<n>` | stop after n jobs | no limit |
| `--max-time=<s>` | stop after s seconds (also while waiting for jobs) | no limit |
| `--rest=<s>` | seconds to rest between jobs | `0` |
| `--stop-when-empty` | stop once every queue is empty | off |
| `--once` | one job if one is waiting, then stop (never waits); can't be combined with `--max-jobs` | off |

| Exit code | Why the worker stopped |
|---|---|
| `0` | a normal stop: Ctrl+C / SIGTERM, `queue:restart`, `--max-jobs`, `--max-time`, `--stop-when-empty`, `--once` |
| `2` | a job outlived its timeout and wouldn't stop (or a flag was invalid) |
| `3` | a problem the worker can't wait out, such as `queue_tables_missing` or a `sync` connection |
| `12` | the memory limit was reached |
| `130` / `143` | a second Ctrl+C / SIGTERM: stop at once (the running job comes back later) |

On the first Ctrl+C or SIGTERM the worker **stops taking new jobs, finishes the current one**, then exits. A worker survives bad turns (a database failover, for example): it logs `queue.worker.error`, backs off up to a minute and carries on.

### After every deploy: `queue:restart`

A worker loads your code once. Tell running workers to pick up new code:

```bash
node strut queue:restart
```

**What you'll see:** `✔ Workers will restart after their current job.` Each worker finishes its job, exits, and your process manager starts it again. The signal goes through the default **cache store**, so every worker must share it: on several servers use the `database` cache store (see [Cache](../cache/)).

### In production

A worker is a **long-running process**. Run it next to your web server, under something that restarts it when it stops:

- **A VPS:** a systemd service per worker (`Restart=always`, `ExecStart=/usr/bin/node strut queue:work --max-time=3600`, `WorkingDirectory=` your app).
- **Containers:** the same image as the web app, started with `node strut queue:work`, as its own service.
- **A PaaS:** a "worker" process type next to "web".

Because a worker exits on purpose (`--max-time`, memory, a stuck job, `queue:restart`), the supervisor **must** restart it. Schedule `queue:prune-batches` and `queue:prune-outbox` daily ([Task Scheduling](../scheduling/)).

## With Docker or without Docker

- **With Docker,** `node strut queue:work` typed on your computer is forwarded into the `app` container, like every `node strut` command. Run it in its own terminal.
- **Without Docker,** the same command runs on your machine.
- **Log files:** a worker logs through the app's logger. To give a worker its own file (`strutvane-2026-12-06.worker-1.log`), start it with `LOG_WORKER_ID=1` in its environment; `node strut log:tail` shows them together. See [Logging](../logging/).
- **Windows, macOS and Linux** behave the same. On Windows, stop a foreground worker with Ctrl+C; it still finishes the current job first.

## Testing code that dispatches jobs

Under `APP_ENV=testing` the default connection is `sync`, so a dispatched job runs during the call and your test sees its effects right away. To check *that* a job ran, listen to the queue's events:

```ts title="tests/feature/welcome-email.test.ts"
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { type QueueEvent, QueueManagerToken } from '@strutvane/framework/queue'
import { SendWelcomeEmail } from '../../app/jobs/send-welcome-email.ts'
import app from '../../bootstrap/app.ts'
import { migrateTestDatabase } from '../support/test-database.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await migrateTestDatabase()
  await app.boot()
})
afterAll(() => app.shutdown())

it('runs the welcome email job', async () => {
  const events: QueueEvent[] = []
  const stop = app.make(QueueManagerToken).listen((event) => events.push(event))
  // the user id is a placeholder: create a real user first in your test
  await app.run(() => SendWelcomeEmail.dispatch({ userId: '0193a7c5-0000-7000-8000-000000000001' }))
  stop()
  expect(events.some((e) => e.type === 'queue.job.processed' && e.job === 'send-welcome-email')).toBe(true)
})
```

With `sync`, a job that fails for good throws its error to the code that dispatched it, so a broken job fails the test. Event types: `queue.job.queued`, `.skipped`, `.processing`, `.processed`, `.released`, `.failed`, and `queue.batch.finished`.

:::caution[Not yet available]
- `Queue.fake()` and `assertPushed()`: use the events above, or a `memory` connection with `Queue.size()`.
- Class-based jobs, `maxExceptions`, job middleware and rate-limited jobs.
- `queue:listen`, `queue:monitor` and `make:job` (create the file in `app/jobs/` by hand).
- A Redis queue connection: add-on drivers plug in with `registerQueueDriver()`; check [@strutvane/redis](../packages/redis/) for its status.
:::

## Common mistakes

### `queue:work` says there is nothing to work

```text
error The "sync" connection runs jobs at dispatch; there is nothing to work.
hint: Run the worker on a queued connection, such as database: node strut queue:work database.
```

**Why:** `QUEUE_CONNECTION=sync` (the skeleton's `.env.example` value) runs every job inside the request.
**Fix:** switch to the database queue, create its tables, then work it:

```bash
# in .env: QUEUE_CONNECTION=database
node strut queue:table
node strut migrate
node strut queue:work
```

### The worker stops with `queue_tables_missing`

```text
error The queue tables don't exist in the app's database (no such table: jobs).
hint: Create them: node strut queue:table, then node strut migrate.
```

**Why:** the `database` connection has no tables yet. The worker stops with exit code 3 instead of retrying forever, because waiting won't help. The same goes for `queue:failed`, `queue:forget` and `queue:flush`.
**Fix:** run the two commands from the hint:

```bash
node strut queue:table
node strut migrate
```

### Dispatch fails: the timeout doesn't fit

```text
The "sync-partner-prices" job's timeout (120s) does not stay 5s below the "database" connection's retryAfter (90s).
```

**Why:** a reserved job is hidden from other workers for `retryAfter` seconds; a longer timeout could let a second worker start it while it still runs.
**Fix:** lower the job's `timeout`, or raise `retryAfter` in `config/queue.ts`:

```ts title="config/queue.ts (excerpt)"
database: { driver: 'database', retryAfter: 180 },
```

### I passed a model or a date and dispatch throws

```text
Job data must be plain JSON data, but data.post is a Post.
```

**Why:** only plain JSON travels through the queue.
**Fix:** pass the id (or `date.toISOString()`) and load the rest in `handle()`:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
await PublishPost.dispatch({ postId: post.id })
```

### The worker says no job is called "…"

```text
No job called "send-welcom-email" is registered in this process.
hint: Did you mean "send-welcome-email"? If not: Export the job (defineJob) from a file under app/jobs/, or register it in a provider's boot(): app.make(QueueManagerToken).jobs.register(Job), with QueueManagerToken from @strutvane/framework/queue.
```

**Why:** the worker only knows jobs that are **exported** from files under `app/jobs/`, or registered in a provider. A job defined elsewhere (or not exported) is unknown there, so the job is moved to the failed jobs with `queue_job_unknown`.
**Fix:** move it into `app/jobs/` and export it. For a job kept elsewhere (or a package's job), register it in a provider's `boot()`:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { QueueManagerToken } from '@strutvane/framework/queue'
import { SendWelcomeEmail } from '../services/jobs/send-welcome-email.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(QueueManagerToken).jobs.register(SendWelcomeEmail)
  }
}
```

Then push the failed job again with `node strut queue:retry <id>`.

### After a deploy, workers still run the old code

**Why:** a worker keeps your code in memory.
**Fix:** make this the last step of every deploy, and make sure every worker shares the default cache store:

```bash
node strut queue:restart
```

### My job sees no data, or fails with `tenant_required`

```text
tenant_required
```

**Why:** it was dispatched outside a team's request (a script, a scheduled task), so it runs with no tenant, and the tenant scope refuses tenant tables. This applies only when tenancy is on.
**Fix:** dispatch it from inside the team's context. Never work around the scope with raw SQL:

```ts title="app/console/commands/export-all.command.ts (excerpt)"
import { runWithTenant } from '@strutvane/framework/database'

await runWithTenant(tenantId, () => ExportTasks.dispatch({ projectId, requestedBy }))
```

### Customers got the same email twice

**Why:** the job ran again after a crash or a timeout, and `handle()` isn't idempotent (safe to repeat).
**Fix:** record what was done, keyed by `ctx.jobId` or your own ids, and check it first:

```ts title="app/jobs/send-welcome-email.ts (excerpt)"
if (user.welcomed_at !== null) return   // already sent on an earlier attempt
await Mail.raw(`Welcome aboard, ${user.name}!`, { to: user.email, subject: 'Welcome' })
await user.update({ welcomed_at: new Date().toISOString() })
```

## Next steps

- [Task Scheduling](../scheduling/): queue jobs on a timetable, and prune the queue tables daily.
- [Mail](../mail/) and [Notifications](../notifications/): queued notifications run on these workers.
- [Transactions](../orm-transactions/): what `afterCommit` and `viaOutbox` wait for.
- [@strutvane/queue-dashboard](../packages/queue-dashboard/): jobs, failures and retries in the browser.
