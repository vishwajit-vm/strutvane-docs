---
title: "Workflows"
description: "Give your records clear states and rules with @strutvane/workflows: state machines checked by your policies with a full history, approvals with deadlines, and long-running workflows that survive crashes and deploys."
---

**Workflows** (`@strutvane/workflows`) help when a record moves through steps and the steps have rules. A post goes from draft to review to published; only an editor may publish it; and you want to know who moved it, when and why. The package gives you three tools for that: **state machines** on a model column, **approvals** that people decide with a comment, and **durable workflows**, step-by-step jobs that keep going after a crash or a deploy. Use it when "who may change this status, and when" matters.

:::tip[In short]
`node strut add workflows`, then `node strut migrate`, and keep a queue worker and the scheduler running.
Describe a column's states with `defineStateMachine({ … })`, register it in a provider's `boot()` with `workflows().register(…)`, and allow each transition in the model's policy: a transition named `submit` needs `transitionSubmit(user, post)`.
Nothing is allowed until a policy says so.
:::

:::note[Which version you get]
`@strutvane/workflows` 0.1.2 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.8 || ^0.6.0 || ^0.7.0`, so it works in 0.5 apps from 0.5.8 on and in every 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.1.
:::

## What you get

- State machines on a model column, checked by your policies, with a full history.
- Approvals to users and roles, with a deadline and one escalation.
- Long-running workflows with steps, waits and retries (experimental in 0.1).
- A JSON API and admin screens for approvals and runs.

## The smallest example

Add workflows to an existing app, then create its tables:

```bash
node strut add workflows
node strut migrate
```

`node strut add` installs the package and runs its installer in one step. You can also do it in two steps:

```bash
npm install @strutvane/workflows
node strut install:workflows
```

If your app queues jobs on the database and has no queue tables yet, run `node strut queue:table` before `node strut migrate`.

**What you'll see:** these changes to your app:

- `config/workflows.ts`, the settings, registered in `config/index.ts`;
- `app/policies/workflow-run.policy.ts`, which says who may see and cancel workflow runs. It **denies everyone** until you edit it;
- the migration `database/migrations/2026_12_28_000000_create_workflow_tables.ts`, which creates five tables: `workflow_runs`, `workflow_events`, `workflow_approvals`, `workflow_transitions` and `workflow_timers`;
- `WorkflowsServiceProvider` (from `@strutvane/workflows/provider`) in `bootstrap/providers.ts`.

No `.env` keys are added. The installer ends with these messages, which are your next steps:

```text
Run `node strut migrate` to create the workflow tables (and `node strut queue:table` first if the app queues on the database).
Run the scheduler every minute (`node strut schedule:run` from cron) and a queue worker (`node strut queue:work`).
Register your state machines and workflows in a provider boot(): workflows().register(...). Keep every state column out of fillable (and readOnly in its resource) with a valid .default(), and say who may see and cancel runs in app/policies/workflow-run.policy.ts.
```

Running the installer twice changes nothing, and it never overwrites a file you already have.

### Keep a worker and the scheduler running

Durable workflows, approval deadlines and approved transitions move forward through background jobs, so run a **queue worker** (a long-running process that takes jobs off the queue and runs them) and the **scheduler** (which runs `workflows:tick` every minute to wake runs and handle deadlines):

```bash
node strut queue:work
```

Call `node strut schedule:run` from cron every minute. See [Queues](../queues/) and [Task scheduling](../scheduling/).

## A state machine for posts

A **state machine** lists the states a column may hold and the **transitions** (named moves) between them. Here, a post's `status` goes from `draft` to `in_review` to `published`:

```ts title="app/workflows/post-status.ts"
import { defineStateMachine } from '@strutvane/workflows'
import { Post } from '../models/post.ts'

export const PostStatus = defineStateMachine({
  name: 'post-status',
  model: Post,
  column: 'status',
  states: ['draft', 'in_review', 'published', 'archived'],
  initial: 'draft',
  transitions: {
    submit: { from: 'draft', to: 'in_review' },
    sendBack: { from: 'in_review', to: 'draft', reason: 'required' },
    publish: { from: 'in_review', to: 'published', guard: ({ record }) => record.title !== '' },
    archive: { from: ['draft', 'published'], to: 'archived' },
  },
})
```

Register it when the app boots:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { workflows } from '@strutvane/workflows'
import { PostStatus } from '../workflows/post-status.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(_app: Application): void {
    workflows().register(PostStatus)
  }
}
```

### Only transitions change the state

The state column must never be written by the generated CRUD API, or anyone allowed to edit a post could jump straight to `published`. So keep `status` out of `fillable`, and give it a default in the migration that is the `initial` state:

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'

export class Post extends Model('posts', {
  fillable: ['title', 'slug', 'body'],
}) {}
```

```ts title="database/migrations/2026_01_01_000000_create_posts_table.ts (excerpt)"
t.string('status', 20).default('draft')
```

`register()` (or the first transition) refuses a machine whose column is fillable or has no valid default, so this mistake can't slip through.

### Saying who may take each transition

Each transition is asked of the model's own policy, as a method named `transition` plus the transition's name: `submit` needs `transitionSubmit`, `publish` needs `transitionPublish`. A missing method denies.

```ts title="app/policies/post.policy.ts (excerpt)"
  /** Authors send their own drafts for review. */
  transitionSubmit(user: AuthUser | null, post: Post): boolean {
    return user !== null && post.author_id === Number(user.id)
  }

  /** Editors publish, send back and archive. */
  transitionPublish(user: AuthUser | null, _post: Post): boolean {
    return user !== null && user.roles.includes('editor')
  }

  transitionSendBack(user: AuthUser | null, post: Post): boolean {
    return this.transitionPublish(user, post)
  }

  transitionArchive(user: AuthUser | null, post: Post): boolean {
    return this.transitionPublish(user, post)
  }
```

On framework 0.6, the policy is the one your app's API serves the `posts` table under, and the machine's `model` must be that same class. On framework 0.5.8 the policy is found by the model's class name.

### Taking a transition

From your own code:

```ts title="app/http/controllers/post-review.controller.ts (excerpt)"
import { workflows } from '@strutvane/workflows'
import { PostStatus } from '../../workflows/post-status.ts'

const result = await workflows().transition(PostStatus, post, 'submit', { actor: ctx.user })
// result → { kind: 'applied', state: 'in_review', entry: { seq: 1, transition: 'submit', from: 'draft', to: 'in_review', … } }
```

Or over HTTP, with the same checks:

```bash
curl -X POST http://localhost:3000/api/_workflows/machines/post-status/1/transitions/submit \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}'
```

**What you'll see:** something like this:

```json
{"data":{"state":"in_review","entry":{"seq":1,"transition":"submit","from":"draft","to":"in_review","actorId":"7","reason":null,"approvalId":null,"at":"2027-01-01T10:00:00.000Z"}}}
```

`sendBack` needs a reason (`reason: 'required'`, at most 500 characters), so send `{"reason":"Please add a summary"}`.

### What a user may do now, and the history

```ts
await workflows().available(PostStatus, post, user)
// → { state: 'in_review', transitions: [{ name: 'publish', to: 'published', label: 'publish', needsReason: false, needsApproval: false }, …] }
await workflows().history(PostStatus, post, user) // newest first
```

Over HTTP, `GET /api/_workflows/machines/post-status/1` answers the state and the transitions you may take now, and `GET /api/_workflows/machines/post-status/1/history` the history. Both need `view` on the post. Every applied transition is a row in `workflow_transitions`: who, when, from, to, the reason and the approval.

### System transitions

A job or a command that acts for nobody in particular can skip the policy with `trusted: true`. The guard still runs:

```ts
await workflows().transition(PostStatus, post, 'archive', { actor: null, trusted: true })
```

### Guards and hooks

A **guard** is a function that must return `true` for the transition to happen (`publish` above needs a title). `before` hooks run inside the transaction and can refuse too; `after` hooks run once the change is saved, and a failure there is logged, never undone:

```ts title="app/workflows/post-status.ts (excerpt)"
  after: {
    publish: async ({ record }) => {
      // tell subscribers, warm a cache… runs after commit
    },
  },
```

## Approvals

An **approval** is a request that one of the assignees decides, with a comment. A transition can require one: it then waits until someone approves.

```ts title="app/workflows/post-status.ts (excerpt)"
    publish: {
      from: 'in_review',
      to: 'published',
      approval: ({ record }) => ({
        title: `Publish "${record.title}"`,
        assignees: { roles: ['editor'] },
        deadline: '2d',
        escalate: { to: { roles: ['editor-in-chief'] }, deadline: '1d' },
      }),
    },
```

**What you'll see:** taking `publish` now answers `202` with `{ "data": { "approval": { … "status": "pending" … } } }`, and the post stays `in_review`.

- **Assignees** are user ids (`users: [7]`) and/or role names (`roles: ['editor']`).
- The **deadline** (`'30m'`, `'12h'`, `'2d'`) is optional. When it passes, the approval **escalates** once to the `escalate` assignees with a new deadline, or, without one, **expires**, which counts as a rejection.
- The person who asked can't decide their own request (unless you set `allowSelfApproval: true`).
- When it's approved, the transition is checked again (state and guard, as the approver). If the post moved meanwhile, the decision stays and the move doesn't happen.

Assignees find and decide their approvals over HTTP:

```bash
curl "http://localhost:3000/api/_workflows/approvals?status=pending" -H "Authorization: Bearer $TOKEN"

curl -X POST http://localhost:3000/api/_workflows/approvals/<id>/approve \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"comment":"Looks great"}'
```

Rejecting (`POST …/reject`) needs a comment, unless you set `approvals.requireRejectComment: false`.

## Durable workflows

:::caution[Experimental in 0.1]
Durable workflows work and are tested, but their API may change in 0.2.
:::

A **durable workflow** is a list of steps that runs in the background and remembers where it is. Each step's result is saved, so after a crash or a deploy the run carries on from the next step instead of starting over. Here's a small one that welcomes a new author, then sends tips three days later:

```ts title="app/workflows/welcome-author.ts"
import { defineWorkflow, sleep, step } from '@strutvane/workflows'
import { sendWelcomeMail, sendTipsMail } from '../mail/author-mails.ts'

export const WelcomeAuthor = defineWorkflow<{ readonly userId: number }>({
  name: 'welcome-author',
  version: 1,
  steps: [
    step('welcome', async ({ input, idempotencyKey }) => {
      await sendWelcomeMail(input.userId, { idempotencyKey })
      return { sent: true }
    }),
    sleep('wait', '3d'),
    step('tips', async ({ input, idempotencyKey }) => {
      await sendTipsMail(input.userId, { idempotencyKey })
      return { sent: true }
    }),
  ],
})
```

Register it next to your machines (`workflows().register(PostStatus, WelcomeAuthor)`), then start a run:

```ts
const run = await workflows().start(WelcomeAuthor, { userId: 7 }, { actor: null })
// run.status → 'running'; later 'sleeping', then 'completed'
```

`sendWelcomeMail` and `sendTipsMail` stand for your own code. What matters is the **idempotency key**: a value that is the same every time this step of this run is tried.

### Steps run at least once

A step can run again after a crash or a timeout, but its result is recorded exactly once. So anything a step does outside your database (a mail, a payment) should pass `idempotencyKey` along, so the other system can drop the repeat.

- A step's result must be plain JSON. Keys that look like secrets (`password`, `token`, `apiKey`…) are refused in inputs, results and event data: pass an id and load the secret inside the step.
- Each step takes options: `tries` (1 to 10, default 3), `backoff` (seconds before each retry, default `[10, 60, 300]`, or `'exponential'`) and `timeout` (1 to 75 seconds, default 30). Pass the step's `signal` to `fetch` and long loops so a timeout really stops them.
- Later steps read earlier results from `results`, by step name.

### Waiting for people and events

`waitForApproval` pauses a run until an approval is decided, and `waitForEvent` until your code sends a **signal** (a named event for one run):

```ts title="app/workflows/guest-post.ts"
import { defineWorkflow, step, waitForApproval, waitForEvent } from '@strutvane/workflows'

export const GuestPost = defineWorkflow<{ readonly postId: number }>({
  name: 'guest-post',
  version: 1,
  steps: [
    waitForApproval('editor', ({ input }) => ({
      title: `Guest post ${input.postId}`,
      assignees: { roles: ['editor'] },
      deadline: '3d',
    })),
    waitForEvent('revised', 'post.revised', { timeout: '7d' }),
    step('publish', ({ input }) => ({ postId: input.postId, published: true }), { tries: 3, timeout: 30 }),
  ],
})
```

```ts
await workflows().signal(run.id, 'post.revised', { revision: 2 })
await workflows().cancel(run.id, user)
```

**Signals are not kept in 0.1:** send one only while the run waits for it (`status` is `waiting` and `waitingFor` is set). Otherwise you get `409 workflows_not_waiting`; retry later.

### Changing a workflow

A run keeps the version it started with. When you change the steps, bump `version` and keep the old definition registered until its runs finish (`workflows().register(GuestPostV1, GuestPostV2)`). A run whose version is missing, or whose steps changed under the same version, is held as `stalled` and resumes once the right definition is back.

### Reading and cancelling runs

`GET /api/_workflows/runs` lists the runs, `GET /api/_workflows/runs/{id}` shows one, and `POST /api/_workflows/runs/{id}/cancel` cancels it. They follow `app/policies/workflow-run.policy.ts`:

```ts title="app/policies/workflow-run.policy.ts"
import type { AuthUser } from '@strutvane/framework'

interface RunRow {
  readonly id: string
  readonly workflow: string
  readonly version: number
  readonly status: string
  readonly startedBy: string | null
}

const isAdmin = (user: AuthUser | null): boolean => user !== null && user.roles.includes('admin')

export default class WorkflowRunPolicy {
  viewAny(user: AuthUser | null): boolean { return isAdmin(user) }
  view(user: AuthUser | null, _run: RunRow): boolean { return isAdmin(user) }
  /** The input and step results can hold personal data. */
  viewResults(user: AuthUser | null, _run: RunRow): boolean { return isAdmin(user) }
  cancel(user: AuthUser | null, _run: RunRow): boolean { return isAdmin(user) }
}
```

## Events

The package emits events on the app's event bus after each change is saved: `workflows.transitioned`, `workflows.approval.requested`, `workflows.approval.escalated`, `workflows.approval.decided`, `workflows.run.started`, `workflows.run.completed`, `workflows.run.failed`, `workflows.run.cancelled`, `workflows.run.rejected` and `workflows.run.stalled`. They never carry inputs or results. Each payload has `version: 1` and an `idempotencyKey`, so a listener can drop repeats. Use them for notifications and audit; see [Events](../events/).

The bus is best effort: a crash between the save and your listener loses the event. For a reaction that must happen, make it a workflow step, or dispatch a job from a `before` hook.

## Admin screens

With `@strutvane/ui`, two screens appear: the approvals inbox (permission `workflows.approvals.view`) and the runs (permission `workflows.runs.view`). Every request they make is checked again. `screens: false` in the config turns them off.

## Configuration

`config/workflows.ts` holds the settings. Every value has a safe default.

| Setting | Default | What it does |
|---|---|---|
| `path` | `'/api/_workflows'` | Where the JSON API lives |
| `routes` | `true` | Serve the JSON API |
| `screens` | `true` | Register the admin screens |
| `queue` | `{ connection: null, queue: 'default' }` | The queue connection (`null`: the app's default) and queue the advance job uses |
| `tick` | `{ schedule: true, batch: 100 }` | Schedule `workflows:tick` every minute, and how many due timers one tick handles |
| `approvals.requireRejectComment` | `true` | Rejecting needs a comment |
| `limits.maxSteps` | `50` | The most steps a workflow may have |
| `limits.maxInputBytes`, `limits.maxResultBytes` | `16384` | The largest input and step result, as JSON bytes |
| `limits.maxContextBytes` | `131072` | The largest whole run, as JSON bytes |
| `limits.maxDuration` | `'365d'` | The longest sleep, wait timeout or deadline |

## Commands

| Command | What it does |
|---|---|
| `node strut workflows:tick` | Wakes due runs and handles approval deadlines. The package schedules it every minute |
| `node strut workflows:prune --days=90 [--tenant=<uuid>] [--dry-run]` | Clears the input, results, event data and approval comments of runs finished more than 90 days ago. The rows stay as the audit trail, and state machine history isn't touched |

Nothing is pruned unless you run or schedule it:

```ts title="routes/console.ts (excerpt)"
schedule.command('workflows:prune --days=90').daily()
```

## Teams

In an app with teams, the workflow tables get your **tenant column** (the column that says which team a row belongs to), and on PostgreSQL row-level security too. The installer reads a literal `enabled: true` or `enabled: false` in `config/tenancy.ts`; if `enabled` is computed, it refuses and asks you to run it with `--tenancy` or `--no-tenancy`.

- Every query stays inside the current team. Without a team, every route answers `403 workflows_tenant_required`.
- A state machine's table must be tenant-scoped too: machines on tables shared by all teams aren't supported in 0.1.
- The app decides tenancy at boot, and it must agree with the workflow tables, or the boot stops and names the fix.

:::caution[Teams and the database queue]
The framework's queue tables aren't shared across teams yet, so a teams app can't move runs forward on the `database` queue; the boot warns. Until that changes, use another connection, such as Redis: `queue: { connection: 'redis', queue: 'default' }`.
:::

See [Multi-tenancy](../tenancy/).

## Databases

0.1 is tested on SQLite and PostgreSQL (with row-level security). **MySQL and MariaDB are not tested in 0.1**: use them at your own risk until the test suite covers them.

:::caution[Limits of 0.1]
- There are no transition or approve buttons in the admin screens yet: use the API.
- App code that writes a state column directly (`post.status = 'published'; await post.save()`) is neither checked nor recorded. Always use `transition()`.
- On framework 0.5.8, route rules on the model's own API (such as `role:` or `can:`) don't apply to `/api/_workflows`, so keep the policy's `view` as strict as that API.
- No parallel branches, child workflows, delegation, or more than one escalation.
:::

## Removing workflows

```bash
node strut remove workflows
```

**What you'll see:** the provider and the config entry removed, and this message:

```text
Kept config/workflows.ts, app/policies/workflow-run.policy.ts, the migrations and the tables. Remove them yourself if you no longer need them.
```

## Common mistakes

Every error is a problem response with a stable `code` and a `hint`, like this one:

```json
{"type":"about:blank","title":"Not found","status":404,"code":"workflows_not_found","hint":"It does not exist, or you may not view it."}
```

### register() refuses my machine: "is fillable"

```text
State machine post-status: posts.status is fillable, so the generated CRUD API could set any state and skip every transition rule. Remove status from fillable in the Post model.
```

**Why:** a fillable state column lets anyone who may edit a post set any state with a plain `PATCH`.

**Fix:** remove it from `fillable`:

```ts title="app/models/post.ts"
export class Post extends Model('posts', {
  fillable: ['title', 'slug', 'body'],
}) {}
```

### register() refuses my machine: "must default to its initial state"

```text
State machine post-status: posts.status must default to its initial state "draft" in the migration (.default('draft')), so a record created through the API starts in a valid state.
```

**Why:** a post created through the API must start in a state the machine knows.

**Fix:** add the default in a migration (see [Migrations](../migrations/)), then `node strut migrate`:

```ts
t.string('status', 20).default('draft')
```

### Taking a transition answers 403

```text
Ask for the permission: transition<Name> on the model's policy, the assignment for an approval, or app/policies/workflow-run.policy.ts for runs.
```

**Why:** the model's policy has no `transition<Name>` method, or it said no. A missing method denies.

**Fix:** add the method, as in [Saying who may take each transition](#saying-who-may-take-each-transition).

### Taking a transition answers 409

**Why:** one of three things, each with its own code:

| Code | Means | Do |
|---|---|---|
| `workflows_invalid_transition` | the post isn't in a `from` state | read it again: its state allows other transitions |
| `workflows_transition_blocked` | the guard or a `before` hook said no | meet the condition first |
| `workflows_state_conflict` | another transition won the race | read it again and retry |

### The installer stops: "computes enabled"

```text
config/tenancy.ts sets enabled from an expression. Run install:workflows --tenancy or --no-tenancy.
```

**Why:** guessing wrong would write tables without a tenant column in a teams app.

**Fix:**

```bash
node strut install:workflows --tenancy
```

### The installer refuses because a table name is taken

```text
install:workflows stopped: the app already has a table "workflow_runs" (database/migrations/…). The workflow table names are fixed; rename the app's table, then run the install again. Nothing was changed.
```

The table and file are the ones it found in your app.

**Why:** the package needs its own fixed table names, and sharing one with your data would mix the two.

**Fix:** rename your table in a migration (and its model), then run `node strut install:workflows` again.

### My runs never move

**Why:** no queue worker or scheduler is running, or, in a teams app, runs are on the `database` queue (the boot log says `workflows: tenancy with the database queue can not advance runs yet`).

**Fix:** start a worker (`node strut queue:work`), call `node strut schedule:run` every minute, and in a teams app set another queue connection in `config/workflows.ts`.

## Next steps

- [Authorization](../authorization/): policies, which decide every transition.
- [Queues](../queues/): run the worker that moves workflows forward.
- [Task scheduling](../scheduling/): run `workflows:tick` every minute.
- [@strutvane/workflows](../packages/workflows/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.2 (2027-01-01)

- `node strut workflows:tick` and `workflows:prune` exist now (they answered "Unknown command"), so deadlines, escalations, waits and timeouts really run on a schedule.
- Works with framework 0.7 as well.

### 0.1.1 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.0 (2026-12-31)

- First release: state machines, approvals, durable workflows (experimental), the JSON API and screens.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-workflows/blob/main/CHANGELOG.md).
