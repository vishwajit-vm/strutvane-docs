---
title: "Activity Log"
description: "Keep a history of who changed what on your records, old and new values included: install @strutvane/activity-log, choose the tables to record, read a record's history or the whole feed, and know what is hidden and who may see it."
---

The **activity log** (`@strutvane/activity-log`) answers "who changed this post, and from what to what?". You list the tables you care about, and every create, update, delete and restore of their records is written to one table, `activity_log`: who did it, when, in which team, and which attributes went from which old value to which new one. Secrets are removed before anything is written. You read the history through two JSON endpoints that follow your app's own policies.

:::tip[In short]
`node strut add activity-log`, `node strut migrate`, then list your tables under `models` in `config/activity.ts`, for example `posts: {}`.
`GET /api/activity/posts/1` shows that post's history to anyone your `PostPolicy` lets `view` it.
:::

:::note
Version 0.1.4 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.4 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

## What you get

- Records who created, changed, deleted or restored a record, with the old and new values.
- Leaves out hidden columns and secrets before anything is stored.
- Serves one record's history, and a feed of everything, as JSON, behind your own policies.
- Keeps each team's entries apart, and deletes old entries on a schedule.

## The smallest example

Add the package and create its table:

```bash
node strut add activity-log
node strut migrate
```

**What you'll see:** the package installed and these changes to your app:

- `config/activity.ts`, the settings, registered in `config/index.ts`;
- `app/policies/activity-log.policy.ts`, which decides who may read the feed. It says **no to everyone** until you change it;
- the migration `database/migrations/2026_12_13_000000_create_activity_log_table.ts`, which `migrate` runs. It creates `activity_log` as an **internal** table, so it never gets an API resource or an admin screen of its own. In an app with teams, the table also gets your tenant column;
- `ACTIVITY_LOG_ENABLED=true` and `ACTIVITY_LOG_RETENTION_DAYS=365` in `.env` and `.env.example`;
- `ActivityLogServiceProvider` in `bootstrap/providers.ts`.

The installer's last messages tell you what to do next (something like this):

```text
Run `node strut migrate` to create the activity_log table.
List the tables to record under models in config/activity.ts, and grant the feed in app/policies/activity-log.policy.ts.
```

Running the installer again changes nothing, and it never overwrites a config or policy file you already have.

:::note
`node strut add` installs the package and runs its installer in one step. `npm install @strutvane/activity-log` followed by `node strut install:activity-log` does the same.
:::

Nothing is recorded yet, because no table is listed. Add `posts`, then restart `npm run dev`:

```ts title="config/activity.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  enabled: env.boolean('ACTIVITY_LOG_ENABLED', true),
  models: {
    posts: {},
  },
  redact: ['email', 'phone'],
  ignore: ['created_at', 'updated_at', 'deleted_at'],
  retentionDays: env.integer('ACTIVITY_LOG_RETENTION_DAYS', 365),
  path: '/api/activity',
}))
```

Now create a post as user 7, change its `status` from `draft` to `published`, and ask for its history:

```text
GET /api/activity/posts/1
```

**What you'll see** (something like this; your ids, request ids and times differ):

```json
{
  "data": [
    {
      "id": "2",
      "log": "default",
      "event": "updated",
      "subject": { "type": "posts", "id": "1" },
      "causer": { "type": "user", "id": "7" },
      "request_id": "5b1f0c9e-2d4a-4c8e-9f1a-7b3c2d1e0f9a",
      "description": null,
      "changes": { "status": { "old": "draft", "new": "published" } },
      "logged_at": "2026-12-28T10:05:00.000Z"
    },
    {
      "id": "1",
      "log": "default",
      "event": "created",
      "subject": { "type": "posts", "id": "1" },
      "causer": { "type": "user", "id": "7" },
      "request_id": "0c7d4e2a-9b1f-4a3c-8d5e-6f7a8b9c0d1e",
      "description": null,
      "changes": {
        "title": { "new": "Hello world" },
        "slug": { "new": "hello-world" },
        "body": { "new": "My first post." },
        "status": { "new": "draft" },
        "author_id": { "new": 7 }
      },
      "logged_at": "2026-12-28T10:00:00.000Z"
    }
  ],
  "next_cursor": null
}
```

Newest first. `id`, `created_at`, `updated_at` and `deleted_at` aren't listed as changes: the id is already the `subject`, and the timestamps are ignored by default because they change every time and tell you nothing. You only see this history if your `PostPolicy` lets you `view` post 1 ([Who sees what](#who-sees-what)).

## Activity log or audit log?

Strutvane has two ways to keep a record of what happened, and they answer different questions. The [Audit](../audit/) page describes `recordAudit()` from `@strutvane/auth`.

| | Activity log (this page) | Audit (`recordAudit()`) |
|---|---|---|
| What it records | every change to the records of the tables you list, automatically | the actions you choose to record, one call each (an export, a role change, a failed sign-in) |
| Where it goes | the `activity_log` table the installer creates | the **sink** you write (a table, a log, a security tool) |
| When it's written | right after the change is saved | where you call it, ideally in the same transaction as the change |
| Who reads it | anyone your policies allow, through two ready-made endpoints | whatever you build on your sink |
| How long it's kept | `retentionDays` (365 by default), then pruned | as long as your sink keeps it |

Use the **activity log** for a record's everyday history: "who set this post to published?". Use the **audit log** for security events that must never be lost and must match the change exactly, such as sign-ins and permission changes. Many apps use both.

## What gets recorded

You opt in per table: only the tables under `models` are recorded. Your models don't change. The package listens to the framework's **model events** (the messages `post.created`, `post.updated`, `post.deleted` and `post.restored` that every `save()`, `delete()` and `restore()` sends, see [ORM Events](../orm-events/)). So a change is recorded wherever it comes from: the generated API, your controllers, commands and queued jobs.

| Event | `changes` holds | Also |
|---|---|---|
| `created` | every recorded attribute, `{ "new": … }` | |
| `updated` | only the attributes that changed, `{ "old": …, "new": … }` | `"old_known": false` when there's no earlier entry for the record |
| `deleted` | every recorded attribute, `{ "old": … }` | `"soft": true` for a soft delete, `false` for a real delete |
| `restored` | nothing (`{}`) | |

An update that only touches ignored or hidden columns (only `updated_at`, or only `password`) writes no entry at all.

**Where old values come from.** A model event carries the record after the change, not before it. So each entry also keeps a hidden copy of the record (the **snapshot**, never served), and an update's `old` value is taken from the previous entry about the same record. For a post that existed before you installed the package, the first update can't know the old values: its `changes` hold only `new`, and the entry says `"old_known": false` rather than guess.

Each entry also stores the **causer** (who did it: the signed-in user's type and id, or `null` for a command or a job), the request id (so you can find the matching lines in your [logs](../logging/)), and, with teams, the team.

### Choosing the attributes per table

Each table under `models` takes these options:

```ts title="config/activity.ts (excerpt)"
models: {
  // Only these attributes are ever stored: nothing else, even columns you add later.
  posts: { only: ['title', 'status', 'author_id'] },
  // Everything except these.
  users: { except: ['last_seen_at'] },
  // Only some events.
  tags: { events: ['created', 'deleted'] },
  // A model class that isn't the table's singular name.
  people: { model: 'Person' },
},
```

| Option | Default | What it does |
|---|---|---|
| `only` | every visible attribute | An **allow-list**: only these attributes are stored. It can't be empty |
| `except` | `[]` | Attributes never stored for this table |
| `events` | all four | Which of `created`, `updated`, `deleted`, `restored` to record |
| `model` | the table's singular name in PascalCase (`posts` → `Post`, `order_lines` → `OrderLine`) | The model class whose policy decides who may read this table's history |

`only` is the safest choice for tables with personal data: a column added next month isn't stored until you add it to the list. `posts: true` means the same as `posts: {}`. Listing `activity_log` itself is refused, because each entry it wrote would write another.

## What is never stored

The log is permanent and readable by others, so values are cleaned **before** they're written, never only on the way out:

1. **Hidden and secret columns never arrive.** The framework leaves them out of every record it sends: columns your migration marks `.hidden()` or `.secret()`, your model's `hidden` list, and columns named like secrets (`password`, `*_token`, `api_key`, …). Their names aren't stored either.
2. **Sensitive keys keep their place and lose their value.** Any key that looks secret (the framework's shared list: `password`, `secret`, `token`, `apikey`, …) and any key in your `redact` list (default `email` and `phone`) is stored as `[REDACTED]`, at any depth inside JSON columns. A key matches when its name contains one of these words, ignoring case, `_` and `-`, so `email` also covers `billing_email`. You still see *that* an email changed, and when, and by whom: `{ "old": "[REDACTED]", "new": "[REDACTED]" }`.
3. **Secrets pasted into text are found.** Strings are scanned for JSON Web Tokens, `Bearer` credentials, passwords in URLs (`postgres://app:…@db`), `password=…`-style pairs, private keys and well-known API key shapes, and those parts become `[REDACTED]`. A body of `password=hunter2` is stored as `password=[REDACTED]`. The words `Basic …` and `Token …` are left alone, because in business data "Basic plan" is a product name.
4. **Sizes are bounded.** A string keeps at most 1,000 characters, a JSON value 4 levels and 50 items, and an entry's changes at most 16,000 characters; past that, values become `[…]`, the attribute names stay, and the entry says `"truncated": true`.

Loaded relations and counts (`author`, `tags_count`) are never stored: they belong to other models and their policies. Neither are the id and the tenant column.

## Logging your own activity

Not everything worth recording is a change to a row: "post shared", "export finished". `activity()` writes one entry, with the current user as causer and the current request id, through the same redaction:

```ts title="app/http/controllers/post-share.controller.ts"
import { activity } from '@strutvane/activity-log'
import type { HttpContext } from '@strutvane/framework'
import { Post } from '../../models/post.ts'

export class PostShareController {
  async store(ctx: HttpContext): Promise<Response> {
    const post = await Post.findOrFail(ctx.param('id'))
    // send the post to the newsletter here
    await activity('post.shared', {
      subject: post,                        // a model instance, or { type: 'posts', id: 1 }
      properties: { channel: 'newsletter' }, // redacted like attributes
      description: 'Shared with the newsletter',
      log: 'marketing',                     // optional; default 'default'
    })
    return ctx.json({ data: { shared: true } })
  }
}
```

**What you'll see** in the post's history (something like this):

```json
{
  "id": "3",
  "log": "marketing",
  "event": "post.shared",
  "subject": { "type": "posts", "id": "1" },
  "causer": { "type": "user", "id": "7" },
  "request_id": "9e2d4c1b-7a3f-4b5e-8c6d-1f2a3b4c5d6e",
  "description": "Shared with the newsletter",
  "changes": {},
  "properties": { "channel": "newsletter" },
  "logged_at": "2026-12-28T10:10:00.000Z"
}
```

| Option | What it is |
|---|---|
| `subject` | What it's about: a model instance, or `{ type: table, id }`. Optional |
| `properties` | Extra data. Keys must be identifiers (letters, digits, `_`) |
| `description` | A short sentence, at most 255 characters, redacted like text |
| `log` | The log to file it under, a lowercase name such as `billing` (default `default`) |
| `causer` | Who did it. By default the current user; pass `null` for a system task, or `{ id, type }` yourself |

The event name is a lowercase name such as `post.shared` (letters, digits, `.`, `_`, `-`). A bad name, log, subject or property key throws `activity_log_invalid_entry` right away, so mistakes surface in development. `activity()` resolves `true` when it wrote the entry, and `false` when the log is switched off (`ACTIVITY_LOG_ENABLED=false`).

Inside a [transaction](../orm-transactions/), the entry is written in that transaction and rolled back with it. (Entries for model events can't be: see the limits box under [Configuration](#configuration).)

## Reading the history

The package adds two read-only endpoints under `path` (default `/api/activity`), in your app's `api` middleware group like the rest of your API. There's no admin screen in 0.1: you read the JSON, or build a page on it.

| Request | Who may | Answer |
|---|---|---|
| `GET /api/activity/{table}/{id}` | whoever the model's policy lets `view` that record | the record's history, newest first |
| `GET /api/activity` | whoever `app/policies/activity-log.policy.ts` lets `viewAny` (nobody, until you change it) | the **feed**: every entry in the team, newest first |

### One record's history

Ask for a table you listed and a record's id, as in [the smallest example](#the-smallest-example). It takes three optional query parameters: `event` (for example `?event=updated`), `limit` and `cursor`.

### The feed

Open the feed to the people who should see it. Edit the policy the installer wrote:

```ts title="app/policies/activity-log.policy.ts"
import type { AuthUser } from '@strutvane/framework'

export default class ActivityLogPolicy {
  viewAny(user: AuthUser | null): boolean {
    // With teams, check the role the user holds in the current team.
    return user !== null && user.roles.includes('auditor')
  }
}
```

Then filter it:

```text
GET /api/activity?subject_type=posts&event=updated&causer_id=7&since=2026-12-01&limit=50
```

**What you'll see:** `{ "data": [ … ], "next_cursor": … }`, with entries shaped like the ones above.

| Parameter | What it filters |
|---|---|
| `subject_type` | one table, such as `posts` |
| `subject_id` | one record (needs `subject_type`) |
| `causer_id` | the person who did it |
| `event` | `created`, `updated`, `deleted`, `restored`, or your own name (`post.shared`) |
| `log` | one log, such as `marketing` |
| `since`, `until` | a time window: an ISO 8601 date or date-time (`2026-12-01`, `2026-12-01T09:00:00Z`) or epoch milliseconds; `since` must be before `until` |
| `limit` | entries per page, 1 to 100 (default 25) |
| `cursor` | the `next_cursor` of the previous page |

### Paging

Each page has at most `limit` entries. When there are more, `next_cursor` holds a value to send back as `cursor`; on the last page it's `null`:

```text
GET /api/activity/posts/1?limit=2
GET /api/activity/posts/1?limit=2&cursor=3
```

### What an entry holds

| Field | What it is |
|---|---|
| `id` | the entry's id (text) |
| `log` | `default`, or the log an `activity()` call named |
| `event` | `created`, `updated`, `deleted`, `restored`, or your own event name |
| `subject` | `{ type, id }` of the record, or `null` |
| `causer` | `{ type, id }` of who did it, or `null` (a command, a job, a system task) |
| `request_id` | the request it happened in, or `null` |
| `description` | an `activity()` description, or `null` |
| `changes` | `{ attribute: { old?, new? } }` |
| `old_known` | `false` when the old values couldn't be known (only present then) |
| `soft` | on `deleted`: `true` for a soft delete |
| `truncated` | `true` when values were too large and replaced by `[…]` |
| `properties` | an `activity()` call's properties |
| `logged_at` | when, as an ISO 8601 time in UTC |

## Who sees what

The activity log is closed by default, and it follows the same rules as your API:

1. Signed-out requests get **401**.
2. **A record's history** needs the model's policy to allow `view` on that record. For a soft-deleted record, `restore` is needed as well, because `view` is often written with live records in mind (see [Soft Deletes](../orm-soft-deletes/)). Everything else answers the **same 404**: a table you didn't list, a missing record, another team's record, a model without a policy, and a policy that says no. That way nobody can find out which records exist, or which tables you record, by trying ids.
3. **The feed** needs `viewAny` on `ActivityLog`. Without it, **403**.
4. **Field rules apply.** If the model's policy has `readableFields(user)`, changes to other fields are left out of every entry, in the history and the feed. For `activity()` entries, properties outside those fields are dropped too, and the description is hidden, because free text could quote anything.
5. **Teams.** Every read and write happens inside the request's team, by the ORM and, on PostgreSQL, by row-level security (see [Tenancy](../tenancy/)). With teams on, a feed request without a team answers **403** `activity_log_tenant_required`.

Every answer is sent with `cache-control: no-store`, so a browser or proxy never keeps a copy.

Here is a `PostPolicy` that lets authors and admins read a post's history, and lets `editor`s see only the `status` changes:

```ts title="app/policies/post.policy.ts"
import { type AuthUser, hasAdminRole } from '@strutvane/framework'
import type { Post } from '../models/post.ts'

export default class PostPolicy {
  view(actor: AuthUser | null, post: Post): boolean {
    return hasAdminRole(actor) || (actor !== null && String(actor.id) === String(post.author_id))
  }

  restore(actor: AuthUser | null): boolean {
    return hasAdminRole(actor)
  }

  readableFields(actor: AuthUser | null): readonly string[] | undefined {
    // undefined: every field. A list: only these.
    return actor !== null && actor.roles.includes('editor') ? ['status'] : undefined
  }
}
```

**What you'll see:** the author of post 1 gets its history; another user gets 404; an editor who may view it sees only `status` in `changes`.

:::caution[The policy reads columns only]
For the history endpoint, the policy receives the record as plain columns (`post.author_id`), not your `Post` class. A policy that calls a method of your model fails there, and a failure denies: the history answers 404. Read columns in `view` and `restore`.
:::

### With teams

The table gets your tenant column, and each entry is filed under the team of the change. Two things follow:

- Changes to **shared tables** (tables without a team column, such as `users` in a teams app) are **not recorded**, because there's no team to file them under. Filing them under whichever team made the request would show one team's readers rows of other teams. You see one warning per table in the log: `activity-log: changes of this table are not recorded, they have no tenant`.
- In the feed policy, check the role the user holds **in the current team**: the feed shows that team's entries, and a role from another team must not open it.

## Retention

Entries older than `retentionDays` (default 365) are deleted, so the table doesn't grow forever. `0` keeps everything. Two things prune:

- **On write:** each time a change to a record is recorded, the package deletes that team's old entries, at most once an hour (`pruneEveryMinutes`, per running process).
- **A daily command**, which the package adds to your [schedule](../scheduling/):

```bash
node strut activity:prune
node strut activity:prune --days=90
```

**What you'll see** (something like this; the number is how many entries were deleted):

```text
Deleted 12 activity log entries.
```

| Flag | What it does |
|---|---|
| `--days=N` | Keep N days (1 to 99999) instead of `retentionDays` |
| `--tenant=<uuid>` | Prune only this team; repeat it for several |

:::note[PostgreSQL with teams]
On PostgreSQL with teams, row-level security hides every team from the app's database role unless one is named, so `activity:prune` without `--tenant` deletes nothing there. Name the teams with `--tenant`. Pruning on write still works per team.
:::

## Configuration

`config/activity.ts` holds the settings. Every value is checked when the app boots, and an unknown setting stops the app with a message naming it, because a typo in an audit trail's settings (`exept`) would otherwise quietly store what you meant to keep out.

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `ACTIVITY_LOG_ENABLED`, else `true` | Record and serve anything at all. `false`: nothing is recorded, no endpoint or command is added, and `activity()` returns `false` |
| `models` | `{}` | The tables to record, keyed by table name ([options](#choosing-the-attributes-per-table)) |
| `redact` | `['email', 'phone']` | More key names whose values are stored as `[REDACTED]`; the framework's secret names always are |
| `ignore` | `['created_at', 'updated_at', 'deleted_at']` | Attributes never stored for any table. Setting it replaces this list |
| `retentionDays` | `ACTIVITY_LOG_RETENTION_DAYS`, else `365` | Days entries are kept, 0 to 36500; `0` keeps them forever |
| `pruneEveryMinutes` | `60` | How often, at most, one team's old entries are pruned on write (1 to 10080) |
| `path` | `/api/activity` | Where the endpoints live: a lowercase path, no trailing slash |
| `routes` | `true` | Serve the endpoints. `false` keeps recording but adds no endpoint |
| `defaultLog` | `default` | The log name of model events and of `activity()` calls without `log` |

The `.env` keys:

| Key | Written as | What it does |
|---|---|---|
| `ACTIVITY_LOG_ENABLED` | `true` | Feeds `enabled` |
| `ACTIVITY_LOG_RETENTION_DAYS` | `365` | Feeds `retentionDays` |

:::caution[Limits of 0.1]
- **Written after the save.** Model-event entries are written right after the change is committed, so a crash between the two can lose an entry. Use the [audit log](../audit/) for events that must never be lost.
- **Mass updates aren't seen.** `Post.where(…).update(…)` and other bulk statements send no model events, so they aren't recorded.
- **Old values across servers.** Writes about one record are handled in order inside one process; two servers updating the same record at the same moment can record `old` values slightly out of order.
- **With teams, shared tables aren't recorded** ([With teams](#with-teams)).
- **No admin screen yet.** There's no History tab or activity page in the admin; you read the JSON endpoints.
- **No tamper evidence.** Entries aren't chained with hashes, so someone with direct database access could edit them unnoticed.
- **A hard-deleted record has no history page**, because there's nothing left to check the policy against. Its entries are still in the feed.
:::

## Removing it

```bash
node strut remove activity-log
```

**What you'll see:** the provider, the `config/index.ts` entry and the two `.env` keys removed, and a message like this:

```text
Kept config/activity.ts, app/policies/activity-log.policy.ts, the migration and the activity_log table. Remove them yourself if you no longer need them.
```

The table and its history stay on purpose: dropping an audit trail should be a decision you make in a migration, never a side effect of removing a package.

## Common mistakes

### Nothing is recorded

At boot, your app log has a warning with this message:

```text
activity-log: no model is recorded
```

**Why:** no table is listed under `models`, so nothing is listened to. (If the table is listed and still nothing appears, check whether the change was a mass update such as `Post.where(…).update(…)`: those send no model events.)

**Fix:** list the table, then restart the app:

```ts title="config/activity.ts (excerpt)"
models: {
  posts: {},
},
```

### The feed answers 403

```json
{"type":"about:blank","title":"Not allowed to see the activity feed","status":403,"code":"activity_log_forbidden","hint":"Grant viewAny in app/policies/activity-log.policy.ts to the people who may read the feed."}
```

**Why:** the installer's feed policy says no to everyone, admins included, so nobody reads every change by accident.

**Fix:** return `true` for the people who should read it, as in [The feed](#the-feed).

### My post's history answers 404, even for me

```json
{"type":"about:blank","title":"Not found","status":404,"code":"activity_log_not_found","detail":"Not found","hint":"The record does not exist, or you may not view it."}
```

**Why:** don't worry, the entries are there. The history is hidden whenever the policy check doesn't pass, and the answer is the same 404 on purpose. Common causes: the model has no policy with `view`; the model class isn't the table's singular name (`people` is looked up as `People`); the post is soft-deleted and you may `view` but not `restore` it; or the policy calls a method of your model, which fails on the plain record it receives.

**Fix:** add `view` (and `restore` for deleted records) to `app/policies/post.policy.ts`, reading columns only, as in [Who sees what](#who-sees-what). If the model has another name, say so:

```ts title="config/activity.ts (excerpt)"
models: {
  people: { model: 'Person' },
},
```

### The app won't start after I edited `config/activity.ts`

```text
models.posts has an unknown setting "exept"
```

**Why:** every setting is checked at boot, and a misspelled one would silently store what you meant to leave out.

**Fix:** correct the name the message gives (`except`). The options of a table are `model`, `only`, `except` and `events`.

### The endpoints answer 503

```json
{"type":"about:blank","title":"Activity data is not available","status":503,"code":"activity_log_unavailable","hint":"Run node strut migrate to create the activity_log table; the app log (module activity-log) has the details."}
```

**Why:** the `activity_log` table doesn't exist yet. Your own saves keep working; the entries can't be written, and the app log says so (at most once a minute).

**Fix:**

```bash
node strut migrate
```

## Links

- npm: [@strutvane/activity-log](https://www.npmjs.com/package/@strutvane/activity-log)
- Repository: [vishwajit-vm/strutvane-activity-log](https://github.com/vishwajit-vm/strutvane-activity-log)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-activity-log/blob/main/CHANGELOG.md)

## Next steps

- [@strutvane/activity-log](../packages/activity-log/): the package page.
- [Audit](../audit/): recording security events with `recordAudit()`, and when to use it instead.
- [Authorization](../authorization/): the policies that decide who reads each history.
- [Tenancy](../tenancy/): how teams keep their entries apart.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.4 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.2 (2026-12-31)

- **Teams apps:** the installer now sees that teams are on in apps made by `npm create strutvane`, so the `activity_log` table gets its team column. Before, nothing could be recorded inside a team.
- Installed 0.1.0 or 0.1.1 in a teams app? That table is empty and has no team column. Drop it with a migration and create it again, or run `node strut add activity-log` again on a fresh database.

### 0.1.1 (2026-12-31)

- `node strut activity:prune` works now (it answered "Unknown command"), so the daily clean-up really runs.

### 0.1.0 (2026-12-28)

- First release: a change history for the tables you list, with the person, the team and the old and new values, secrets left out; a JSON history per record and a feed; automatic clean-up after `retentionDays`.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-activity-log/blob/main/CHANGELOG.md).
