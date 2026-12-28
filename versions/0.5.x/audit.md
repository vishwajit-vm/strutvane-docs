---
title: "Audit"
description: "Keep a permanent record of who did what, when and to which record: recording your own actions with recordAudit(), field-level changes with secrets redacted, the sign-in events you can listen to, and where to store it all."
---

An **audit log** is a permanent list of important things that happened in your app: who signed in, who changed a role, who exported the customer list, who edited invoice 42 and what they changed. When a customer asks "who deleted this?", the audit log answers.

Each entry is an **audit event**: one record with *who* (the actor), *what* (the action), *when*, *which record*, and for changes, *which fields* went from what to what. `@strutvane/auth` gives you `recordAudit()` to build these events, and publishes its own sign-in events for you to record.

:::tip[In short]
Call `recordAudit(sink, { action: 'post.export', resource: { type: 'post' } })` from `@strutvane/auth`. The id, time, actor, team and request id are filled in for you.
Pass `before` and `after` to get a field-by-field list of changes, with secrets already redacted.
:::

## The smallest example

Record that someone exported the posts:

```ts title="app/http/controllers/post-export.controller.ts"
import { recordAudit } from '@strutvane/auth'
import type { HttpContext } from '@strutvane/framework'
import { auditSink } from '../../audit.ts'

export class PostExportController {
  async store(ctx: HttpContext): Promise<Response> {
    // build the CSV here
    await recordAudit(auditSink, { action: 'post.export', resource: { type: 'post' }, reason: 'monthly report' })
    return ctx.json({ data: { rows: 128 } })
  }
}
```

`auditSink` is where events go; you'll write it in [Where events are stored](#where-events-are-stored).

**What you'll see:** one new event, with everything it needs:

```json
{
  "id": "0193a1e0-5c2d-7a4b-9e8f-0a1b2c3d4e5f",
  "occurredAt": "2026-11-15T10:22:01.123Z",
  "actor": { "id": "42", "type": "user" },
  "tenantId": "0193a0b2-0000-7000-8000-00000000000a",
  "action": "post.export",
  "resource": { "type": "post" },
  "reason": "monthly report",
  "requestId": "01JD7Q6Y9X3V2K8M4N5P6R7S8T"
}
```

You passed only the action, resource and reason. The **id** (a time-ordered UUIDv7), the **time** (UTC), the **actor**, the **team** and the **request id** were taken from the current request for you.

## What an audit event holds

| Field | Always there? | What it is |
|---|---|---|
| `id` | yes | unique, sortable by time |
| `occurredAt` | yes | ISO-8601 time in UTC |
| `actor` | yes (may be `null`) | `{ id, type }` of who did it; `null` for anonymous actions such as a failed sign-in |
| `action` | yes | what happened, as `resource.verb`: `invoice.update`, `auth.login.failed`, `role.assign` |
| `tenantId` | with teams | the team the action happened in |
| `resource` | often | `{ type, id? }`: which record |
| `changes` | for updates | `[{ field, from, to, redacted? }]` |
| `reason` | sometimes | why: a comment, or the policy reason for a denial. Never personal data |
| `requestId`, `traceId` | inside a request | to find the matching log lines |
| `ip`, `userAgent` | only if you pass them | store them only where your privacy policy allows; the user agent is cut to 512 characters |

The actor is stored as an id and a type only: no names, emails or roles. That keeps the log small and keeps personal data in one place (the `users` table), so erasing a person doesn't mean rewriting history.

### Action names

`action` must look like `resource.verb`: at least one dot, starting with a lowercase letter, at most 200 characters:

| Good | Refused |
|---|---|
| `post.update`, `post.export`, `auth.login.failed`, `team.member.removed` | `export`, `Post Update`, `post.`, `.update` |

A bad name throws right away, so a typo can't fill the log with junk:

```text
TypeError: audit action must look like "resource.verb" (e.g. "invoice.update")
```

## Recording a change, field by field

Pass the record **before** and **after** the change, and the event gets a list of what changed:

```ts title="app/http/controllers/post.controller.ts"
import { recordAudit } from '@strutvane/auth'
import { authorize, ResourceController, type HttpContext } from '@strutvane/framework'
import { auditSink } from '../../audit.ts'
import { Post } from '../../models/post.ts'

export class PostController extends ResourceController<typeof Post> {
  protected readonly model = Post

  async publish(ctx: HttpContext): Promise<Response> {
    const post = await this.visible(ctx)
    await authorize(await this.resolvedPolicy(), 'update', ctx.user, post)
    const before = post.toJSON()
    await post.update({ status: 'published' })
    await recordAudit(auditSink, { action: 'post.publish', resource: { type: 'post', id: String(post.id) }, before, after: post.toJSON() })
    return ctx.json({ data: post })
  }
}
```

**What you'll see** in the event:

```json
"changes": [
  { "field": "status", "from": "draft", "to": "published" },
  { "field": "updated_at", "from": "2026-11-14T09:00:00.000Z", "to": "2026-11-15T10:22:01.000Z" }
]
```

| You pass | You get |
|---|---|
| `before` and `after` | every field that changed |
| only `after` (`before: null`) | a **create**: every field, from `null` |
| only `before` (`after: null`) | a **delete**: every field, to `null` |
| neither | no `changes` (an action without a diff, like an export) |

Fields that didn't change are left out. `diffChanges(before, after)` gives you the same list without recording anything.

### Leaving noisy fields out

`updated_at` changes every time and tells you nothing. Pass `ignore`:

```ts
await recordAudit(auditSink, { action: 'post.publish', resource: { type: 'post', id: String(post.id) }, before, after }, { ignore: ['updated_at'] })
```

### Secrets are redacted

Fields whose names look secret (`password`, `token`, `secret`, `api_key` and the rest of the shared redaction list) are recorded as **changed**, but both values are replaced:

```json
{ "field": "password", "from": "[REDACTED]", "to": "[REDACTED]", "redacted": true }
```

You still know the password was changed, and when, and by whom; you never store it. Secret keys **inside** JSON values are redacted too. Add your own names:

```ts
await recordAudit(auditSink, { action: 'user.update', resource: { type: 'user', id }, before, after }, { sensitive: ['salary', 'iban'] })
```

### Fields only some people may read

Pass `maskFor: { restrictedFields: ['salary', 'internal_note'] }`, and those fields are redacted the same way. The audit log then never shows a salary or an internal note to someone who later reads the log but may not read that field.

## Testing with an in-memory sink

`memoryAuditSink()` keeps events in a list, for tests:

```ts title="tests/feature/post-publish.test.ts"
import { memoryAuditSink, recordAudit } from '@strutvane/auth'
import { expect, it } from 'vitest'

it('records a publish with the status change', async () => {
  const sink = memoryAuditSink()
  await recordAudit(sink, { action: 'post.publish', resource: { type: 'post', id: '42' }, before: { status: 'draft' }, after: { status: 'published' } }, { now: () => new Date('2026-11-15T10:00:00Z'), id: () => 'evt-1' })

  expect(sink.events).toHaveLength(1)
  expect(sink.events[0]?.changes).toEqual([{ field: 'status', from: 'draft', to: 'published' }])
})
```

**What you'll see:**

```text
 ✓ tests/feature/post-publish.test.ts (1 test) 4ms
```

`now` and `id` make the event predictable in tests.

## Where events are stored

An **audit sink** is where events go: anything with a `write(event)` method. You choose it. Here's a small sink that writes each event to your app's [log](../logging/), a good start while you decide on a table:

```ts title="app/audit.ts"
import type { AuditSink } from '@strutvane/auth'
import { Log } from '@strutvane/framework/facades'

/** Where audit events go. Swap this for a database table or a security tool later. */
export const auditSink: AuditSink = {
  async write(event) {
    Log.info('audit', { event })
  },
}
```

And one that sends each event to two places, where the first one must succeed:

```ts title="app/audit-tee.ts"
import type { AuditSink } from '@strutvane/auth'
import type { AuditEvent } from '@strutvane/framework/contracts'

/** Sends each event to two places; the primary write is the one that must succeed. */
export function teeSink(primary: AuditSink, copy: (event: AuditEvent) => Promise<void>): AuditSink {
  return {
    async write(event) {
      await primary.write(event)
      copy(event).catch(() => undefined)   // an outage of the second place must never block the app
    },
  }
}
```

**The golden rule:** write the event **in the same database transaction** as the change it describes. Then, if the change rolls back, so does its audit event, and if the audit write fails, the change fails too. The data and its record can never disagree. See [Transactions](../orm-transactions/).

:::caution[Not yet available]
A ready-made audit table and sink in the framework aren't built yet. The table name `audit_events` is already reserved as internal, so a table you create with that name never gets an automatic API or admin screen.
:::

## Sign-in events you can record

`@strutvane/auth` publishes these as **domain events** (messages other parts of your app can listen to) on the framework's event bus. They carry ids, methods and counts only: **no password, token, code, cookie, link or two-factor secret** ever reaches an event.

| Area | Event names |
|---|---|
| Sign-in | `auth.login.succeeded`, `auth.login.failed`, `auth.lockout`, `auth.logout`, `auth.user.registered` |
| Passwords | `auth.password.changed`, `auth.password.rehashed` |
| Email | `auth.email.verified` |
| Two-factor and passkeys | `auth.two_factor.enabled`, `auth.two_factor.disabled`, `auth.recovery_codes.regenerated`, `auth.recovery_code.used`, `auth.passkey.added`, `auth.passkey.removed` |
| Sessions and tokens | `auth.session.revoked`, `auth.token.created`, `auth.token.revoked` |
| Roles | `auth.role.assigned` |
| Teams | `tenant.created`, `tenant.switched`, `tenant.invitation.created`, `tenant.invitation.accepted`, `tenant.invitation.revoked` (auth 0.5.3), `tenant.member.changed` |
| Impersonation | `auth.impersonation.started`, `auth.impersonation.stopped` |

To keep them in your audit log, listen and record:

```ts title="app/providers/audit.provider.ts"
import { recordAudit } from '@strutvane/auth'
import { ServiceProvider } from '@strutvane/framework'
import { Event } from '@strutvane/framework/facades'
import { auditSink } from '../audit.ts'

export class AuditServiceProvider extends ServiceProvider {
  override boot(): void {
    for (const name of ['auth.login.failed', 'auth.token.created', 'auth.impersonation.started']) {
      Event.on(name, async () => {
        await recordAudit(auditSink, { action: name, reason: 'recorded from a sign-in event' })
      })
    }
  }
}
```

:::note[Audit log or log file?]
The [log](../logging/) is for developers: lots of lines, kept for days, rotated away. The audit log is for accountability: few, structured records, kept for years, never edited. A failed sign-in goes to both; a slow query only to the log.
:::

## Reading the log

Your audit table is a normal table, so you can read it with the ORM from your own admin screen. Remember that the audit log itself is sensitive (it shows who did what), so guard any screen that reads it with a policy that only admins pass.

:::caution[Not yet available]
A ready-made model, filters by actor, record and action, and an audit explorer screen aren't built yet.
:::

## Tamper evidence: the hash chain

:::caution[Coming after 1.0]
An optional **hash chain** per team is planned: each event would store a SHA-256 of the previous one, so deleting or editing an event breaks the chain, and a command would check it. It isn't scheduled yet, so expect it after 1.0.
:::

## Retention and privacy

- Keep audit events as long as your rules require (often years).
- Don't put personal data in `reason`. Store `ip` and `userAgent` only where your privacy policy allows.
- Erasing a person (GDPR) removes them from `users`; their audit events keep only an id, which then points nowhere.

## The activity-log package

The audit log on this page is the record you build on purpose with `recordAudit()`, for events that matter for security: who signed in, who changed a role, who exported the customer list. **`@strutvane/activity-log`** answers a different one: what changed on a record, field by field, read through your own policies inside each team.

:::caution[Not on npm yet]
`@strutvane/activity-log` 0.1 is built and tested, but it isn't published yet. 0.1 records changes and serves them as JSON; it has no admin screen of its own.
:::

See [Activity Log](../activity-log/) for what it records, how to read it and when to use which.

## With Docker or without Docker

Your audit storage lives wherever your sink writes: the app's database (in the Docker database container or on your machine) or the log files in `storage/logs/`. Nothing changes between the two.

## Common mistakes

### "audit action must look like resource.verb"

```text
TypeError: audit action must look like "resource.verb" (e.g. "invoice.update")
```

**Why:** the action has no dot, starts with a capital or a digit, or has spaces.

**Fix:** name it `resource.verb`:

```ts
await recordAudit(auditSink, { action: 'post.export' })
```

### My event has no actor

**Why:** it was recorded outside a request (a command, a queued job, a test), so there was no signed-in user to take it from.

**Fix:** pass the actor yourself, or `null` on purpose for system actions:

```ts
await recordAudit(auditSink, { action: 'post.prune', actor: null, reason: 'nightly clean-up of old drafts' })
```

### The changes list is full of `updated_at`

**Why:** every save changes `updated_at`.

**Fix:** `{ ignore: ['updated_at'] }`.

### A secret appears in `from` and `to`

**Why:** its column name doesn't look secret (`pin`, `note_private`), so the redaction list didn't catch it.

**Fix:** add it with `sensitive: ['pin']`, and mark the column `.secret()` in its migration so the API never sends it either.

### The audit event was saved but the change wasn't (or the other way round)

**Why:** your sink writes outside the change's transaction.

**Fix:** write both in one transaction. See [Transactions](../orm-transactions/).

## Next steps

- [Authentication](../authentication/): the sign-in events above, and impersonation.
- [Authorization](../authorization/): policies, and why a denial can be audited.
- [Logging](../logging/): the developer log, and how redaction works there.
- [Security Features](../security/): every protection that's on by default.
