---
title: "Comments"
description: "Let people discuss any record: install @strutvane/comments, choose which tables take comments, and decide in your own policies who may read, write, react and moderate."
---

**Comments** (`@strutvane/comments`) add a discussion under any record of your app: the conversation under a post, a ticket or an invoice. People write comments and replies, **mention** a teammate with `<@id>` so they get a notification, and add a **reaction** (a small fixed set such as `thumbs_up` or `heart`). Use it when people need to talk about a record without leaving the app.

:::tip[In short]
`node strut add comments`, then list your table under `subjects` in `config/comments.ts` and add a `comment()` method to that model's policy.
`view()` decides who reads a thread, `comment()` decides who writes, and nothing is allowed until a policy says so.
:::

:::note[Which version you get]
`@strutvane/comments` 0.1.3 is on npm (released 2027-01-01; first released on 2026-12-28). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every 0.5, 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.1.
:::

## What you get

- Threaded comments (one reply level) on any table you list, with edits and soft deletes by the author.
- @mentions that notify the person, and a small set of reactions.
- Plain text only: HTML is never stored or produced.
- Your policies decide who reads, writes and moderates, and each team's comments stay apart.

## The smallest example

Add comments to an existing app, then create the two tables:

```bash
node strut add comments
node strut migrate
```

**What you'll see:** the package installed and these changes to your app:

- `config/comments.ts`, the settings, registered in `config/index.ts`;
- `app/policies/comment.policy.ts`, the **moderation policy** (who may delete other people's comments). It says no to everyone until you change it;
- the migration `database/migrations/2026_12_13_000100_create_comments_tables.ts`, which creates the `comments` and `comment_reactions` tables;
- `COMMENTS_ENABLED=true` and `COMMENTS_MAX_LENGTH=5000` in `.env` and `.env.example`;
- `CommentsServiceProvider` (from `@strutvane/comments/provider`) in `bootstrap/providers.ts`.

The installer ends with these messages, which are your next steps:

```text
Run `node strut migrate` to create the comments tables.
List the tables that take comments under subjects in config/comments.ts, then allow writing in each model policy: comment(user, record) { return this.view(user, record) }
Load those records (and users) with your own models, so their scopes apply: in a provider's register(), app.container.value(SubjectResolverToken, modelResolver({ invoices: Invoice, users: User })).
Mentions follow app/policies/user.policy.ts (view by default, scoped to the team); moderators are set in app/policies/comment.policy.ts.
```

Running the installer twice changes nothing, and it never overwrites a file you already have. In an app with teams (`config/tenancy.ts` says `enabled: true`), both tables get the tenant column, and on PostgreSQL they get row-level security too. `--tenancy` or `--no-tenancy` overrides what the installer detects.

At this point no table takes comments yet, so every comments address answers 404, and the app logs one warning at boot: `comments: no table takes comments`.

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/comments` followed by `node strut install:comments` does the same.
:::

## Allowing comments on posts

It takes three small steps. The examples use the docs' `posts` table and its `Post` model.

### 1. List the table

A **subject** is a record that people can comment on. List its table under `subjects`:

```ts title="config/comments.ts (excerpt)"
  subjects: { posts: {} },
```

The policy that decides is the model's, named from the table: `posts` becomes `Post`, so `app/policies/post.policy.ts`. If your model has another name, say so: `tickets: { model: 'SupportTicket' }`.

### 2. Tell the package how to load your records

The package loads each post with **your own model class**, so its global scopes and accessors apply before your policy is asked. Bind the resolver in a provider's `register()`, with your `Post` model and your `User` model (for mentions):

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { modelResolver, SubjectResolverToken } from '@strutvane/comments/provider'
import { Post } from '../models/post.ts'
import { User } from '../models/user.ts'

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.value(SubjectResolverToken, modelResolver({ posts: Post, users: User }))
  }
}
```

Why this matters: a policy is written against your model. If your `Post` class hides drafts with a global scope, a plain row of the `posts` table wouldn't, and a policy asked about it could allow more than your own API ever shows.

A model with no global scopes or accessors that its policy relies on may skip the resolver with `posts: { plainRows: true }` (and `mentions: { plainRows: true }` for users). A listed table with neither stops the boot (see [Common mistakes](#the-app-wont-boot-cant-be-loaded-the-apps-way)).

### 3. Say who may write

`view()` in the model's policy already decides who may read the thread. Add `comment()` to decide who may write:

```ts title="app/policies/post.policy.ts (excerpt)"
  /** People who can see a post may discuss it, except auditors. */
  comment(user: AuthUser | null, post: Post): boolean {
    return this.view(user, post) && user !== null && !user.roles.includes('auditor')
  }
```

A missing `comment()` method denies, so read-only roles stay read-only until you decide otherwise.

**What you'll see:** after a restart, `GET /api/comments/posts/1` answers the thread of post 1 for everyone whose `view()` allows it, and `POST` to the same address saves a comment for everyone whose `comment()` allows it too.

## The API

Every address lives under `/api/comments` (the `path` setting), in the `api` middleware group. So the app's API rate limit applies, and a write from a browser that signs in with a session cookie needs the CSRF token (see [CSRF Protection](../csrf/)). `{table}` is a table from `subjects`, `{id}` the record's `id`, and `{comment}` a comment's id.

| Request | Who may | Answer |
|---|---|---|
| `GET /api/comments/{table}/{id}?cursor=&limit=` | `view` | `200` with `data`, `next_cursor` and `permissions` |
| `POST /api/comments/{table}/{id}` with `body`, and optionally `parent_id` and `format` | `view` and `comment` | `201` with `data` |
| `PATCH /api/comments/{table}/{id}/{comment}` with `body`, and optionally `format` | the author, with `view` and `comment` | `200` with `data` |
| `DELETE /api/comments/{table}/{id}/{comment}` | the author (with `comment`), or a moderator | `204` |
| `PUT /api/comments/{table}/{id}/{comment}/reaction` with `reaction` | `view` and `comment` | `200` with `data` |
| `DELETE /api/comments/{table}/{id}/{comment}/reaction` | `view` and `comment` | `200` with `data` |

Write requests take a JSON object (`Content-Type: application/json`) with only the members listed above. Any other member is refused with a 422 that names it.

### Posting a comment

```bash
curl -X POST http://localhost:3000/api/comments/posts/1 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"body":"Looks good, thanks <@2>"}'
```

**What you'll see:** something like this (your ids and times differ):

```json
{"data":{"id":"1","parent_id":null,"author":{"type":"user","id":"1"},"body":"Looks good, thanks \u003c@2\u003e","format":"text","mentions":["2"],"reactions":{},"my_reaction":null,"posted_at":"2026-12-13T10:00:00.000Z","edited_at":null,"deleted":false,"deleted_by":null,"own":true}}
```

Every answer writes `<`, `>` and `&` as `\u003c`, `\u003e` and `\u0026`. Any JSON reader turns them back into the same characters (`body` reads `Looks good, thanks <@2>`), but no comment can ever look like an HTML tag in the raw response. `mentions` lists the mentioned people who were kept ([Mentions](#mentions)), and `own` says whether you wrote it.

The body is trimmed, and its line endings become `\n`. `format` is `text` (the default) or `markdown`; it only tells your UI how to show the text ([Showing a comment safely](#showing-a-comment-safely)).

### Reading a thread

```bash
curl http://localhost:3000/api/comments/posts/1?limit=20 \
  -H "Authorization: Bearer $TOKEN"
```

**What you'll see:** something like this:

```json
{"data":[{"id":"1","parent_id":null,"author":{"type":"user","id":"1"},"body":"Looks good, thanks \u003c@2\u003e","format":"text","mentions":["2"],"reactions":{"heart":1},"my_reaction":null,"posted_at":"2026-12-13T10:00:00.000Z","edited_at":null,"deleted":false,"deleted_by":null,"own":false}],"next_cursor":null,"permissions":{"comment":true,"moderate":false}}
```

- The list is flat and oldest first, so a reply never comes before the comment it answers.
- `limit` is 1 to 100 (default 50). When there are more, `next_cursor` holds a value: ask again with `?cursor=<next_cursor>` for the next page. Any other query parameter is a 400, so a typo never quietly changes a page.
- `permissions` tells your UI which buttons to show: `comment` (may write here) and `moderate` (may delete other people's comments).

### Replies

Send `parent_id` to reply. Threads have **one reply level**: replying to a reply joins the same thread, so its `parent_id` becomes the first comment's id. That keeps every thread two levels deep, however a client nests its requests.

```json
{"body":"Agreed","parent_id":"1"}
```

The parent must be a live comment on the same record. A deleted one, or one from another record, is refused with `invalid_parent`.

### Editing and deleting

Only the author may edit, and only while they still have `comment`. An edit replaces the body and its mentions and sets `edited_at`; 0.1 keeps no edit history.

Deleting keeps the comment's place in the thread, so replies stay under it. The comment then shows `"deleted":true`, `"body":null` and who removed it (`"deleted_by":"author"` or `"moderator"`), and its text, mentions and reactions are erased from the database. Deleting twice answers 204 again. A deleted comment can't be edited, reacted to or replied to.

### Reactions

A reaction is one of eight names: `thumbs_up`, `thumbs_down`, `laugh`, `hooray`, `confused`, `heart`, `rocket` and `eyes`. Your UI chooses the picture for each. Each person has at most one reaction per comment: `PUT` sets yours or replaces it, and `DELETE` removes it.

```json
{"reaction":"heart"}
```

**What you'll see:** the comment again, with the counts and your own reaction, such as `"reactions":{"heart":1,"rocket":2},"my_reaction":"heart"`.

### From your own code

App code (a controller, a job, a command) can use the same operations through `CommentsToken`. They run exactly the same checks for the user you pass, so code can't comment where that user couldn't:

```ts title="app/controllers/approve-post.controller.ts (excerpt)"
import { CommentsToken } from '@strutvane/comments/provider'

// inside a handler, with ctx.user the signed-in user
const comments = app.make(CommentsToken)
const comment = await comments.post(ctx.user, 'posts', '1', { body: 'Approved for publishing' })
// comment.id → '2'
```

| Method | Does |
|---|---|
| `thread(user, table, id, { cursor, limit })` | one page of a thread, as `GET` answers it |
| `post(user, table, id, { body, parentId?, format? })` | post a comment or a reply |
| `edit(user, table, id, commentId, { body, format? })` | edit the user's own comment |
| `remove(user, table, id, commentId)` | delete (author or moderator) |
| `react(user, table, id, commentId, reaction)` | set a reaction; `undefined` clears it |

When something is refused, they throw a `CommentsProblem` whose `code` is one of the codes below (for example `comments_not_found`). The per-minute rate limits apply to HTTP requests only.

## Mentions

Write `<@id>` in a body to mention the user with that id: `Thanks <@2>`. Your UI's user picker inserts the token. When the comment is saved, each mentioned user is kept only when **the author may see that user**: the users policy (`app/policies/user.policy.ts`) is asked `view(author, mentionedUser)`.

The app's `UserPolicy.view` lets people see only themselves, so at first nobody but yourself can be mentioned. Either widen `view`, or ask another method: set `ability: 'mention'` under `mentions` in `config/comments.ts`, and write it:

```ts title="app/policies/user.policy.ts (excerpt)"
  /** Anyone signed in may mention any user of this app. */
  mention(actor: AuthUser | null, _user: User): boolean {
    return actor !== null
  }
```

:::caution[Keep mentions inside the team]
The method above suits an app where everyone belongs to the same company. In an app with teams, check that both people share a team, or anyone could mention, and so notify, any user of the platform.
:::

Ids that aren't kept are dropped **silently**, and the comment is saved either way. A user who doesn't exist and a user you may not see look exactly the same, so mentions can't be used to find out who has an account. A comment may mention at most 10 different people (`mentions.max`); more is a 422.

### Who gets told

People mentioned for the first time on a comment get two things (never the author, and never twice for the same comment, even after edits):

- the `comment-mentioned` notification over `notifications.via` (default `database`, the in-app bell; run `node strut notifications:table` and `node strut migrate` once, see [Notifications](../notifications/)). It carries only pointers: `comment_id`, `subject_type`, `subject_id`, `author_type` and `author_id`, never the text, so reading the comment still needs `view` on the record. A person gets at most 20 of these an hour;
- a `comments.mentioned` event on the app's event bus, which you can listen to:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { EventBusToken } from '@strutvane/framework/core'
import { Log } from '@strutvane/framework/facades'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(EventBusToken).on('comments.mentioned', (event) => {
      Log.info('Mentioned in a comment', { payload: event.payload })
    })
  }
}
```

**What you'll see:** the payload `{ commentId, subjectType, subjectId, author, userIds }`, such as `{"commentId":"1","subjectType":"posts","subjectId":"1","author":{"type":"user","id":"1"},"userIds":["2"]}`.

To decide mentions your own way (a directory, team membership), bind your own resolver to `MentionResolverToken` (from `@strutvane/comments/provider`) before boot. It gets the candidate ids and returns the ones to keep.

## Showing a comment safely

Bodies are stored and served as **plain text**. The server never turns them into HTML. To show one, use the package's parser, which turns a body into **tokens** (plain objects such as "a paragraph", "bold text", "a mention"), never into markup:

```ts title="resources/ui/comment-body.ts"
import { parseCommentBody } from '@strutvane/comments'

const blocks = parseCommentBody('Approved, thanks <@9>', { format: 'text', mentions: ['9'] })
```

**What you'll see:**

```ts
// [{ type: 'paragraph', children: [{ type: 'text', text: 'Approved, thanks ' }, { type: 'mention', id: '9' }] }]
```

Pass the comment's own `format` and `mentions`. Create an element or a text node for each token (React does this for you when you render strings); never put a body into `dangerouslySetInnerHTML` or `innerHTML`. That way nothing anyone types can ever run in another person's browser.

| Token | When |
|---|---|
| `paragraph`, `break` | always |
| `mention` (`id`) | `<@id>` whose id is in the comment's `mentions`; any other `<@…>` stays text |
| `strong`, `em`, `code`, `code_block`, `link` (`href`, `text`) | `markdown` only: `**strong**`, `_em_` or `*em*`, `` `code` ``, fenced code blocks and `[label](url)` |

A link keeps only `https:`, `http:` and `mailto:` addresses and app paths such as `/posts/1`. Anything else, such as `javascript:`, stays plain text.

## Configuration

`config/comments.ts` holds the settings. Every key is checked at boot, and an unknown key stops the boot with its name, because a typo in a security setting would otherwise quietly fall back to something you didn't mean.

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `COMMENTS_ENABLED`, else `true` | Serve the API. With `false` there are no routes and no service |
| `subjects` | `{}` | The tables that take comments: `{ posts: {}, tickets: { model: 'SupportTicket', plainRows: true } }`. `comments` and `comment_reactions` can't be listed |
| `maxLength` | `COMMENTS_MAX_LENGTH`, else `5000` | The longest body, in characters (at most 20000) |
| `maxLines` | `500` | The most lines in a body (at most 5000) |
| `maxBodyBytes` | `32768` | The largest request, in bytes (1024 to 262144) |
| `formats` | `['text', 'markdown']` | The formats a comment may declare |
| `mentions` | `{ enabled: true, table: 'users', model: 'User', ability: 'view', max: 10, plainRows: false }` | How `<@id>` mentions are checked ([Mentions](#mentions)); `max` is 0 to 50 |
| `notifications` | `{ mentions: true, via: ['database'] }` | Send the `comment-mentioned` notification, and over which channels |
| `rateLimits` | `{ writes: 30, reactions: 60 }` | Requests per person per minute: posts, edits and deletes; reaction changes |
| `moderationPolicy` | `'Comment'` | The policy asked `moderate()` (`app/policies/comment.policy.ts`) |
| `messages` | `{}` | Your own texts for the `comments.*` messages, for example to translate them |
| `path` | `/api/comments` | Where the API lives (lowercase, no trailing slash) |

| `.env` key | Written as | Meaning |
|---|---|---|
| `COMMENTS_ENABLED` | `true` | Serve the comments API |
| `COMMENTS_MAX_LENGTH` | `5000` | The longest comment, in characters |

## Who sees what

Comments are closed by default and follow your policies. Only a literal `true` from a policy method allows; a missing policy, a missing method or a method that throws means no.

| To | You need |
|---|---|
| Read a thread | `view(user, record)` on the record's policy |
| Post, reply, react, edit or delete your own comment | `view` and `comment(user, record)` |
| Delete anyone's comment (moderate) | `view` and `moderate(user, context)` in `app/policies/comment.policy.ts`. Moderators can't edit other people's comments |

To name moderators, change the installed policy:

```ts title="app/policies/comment.policy.ts"
import type { AuthUser } from '@strutvane/framework'

interface ModerationContext {
  readonly subjectType: string
  readonly subjectId: string
  readonly subject: object
}

export default class CommentPolicy {
  moderate(user: AuthUser | null, context: ModerationContext): boolean {
    void context
    return user !== null && user.roles.includes('moderator')
  }
}
```

`context` names the record whose thread is being moderated (`subjectType` such as `posts`, `subjectId`, and the loaded `subject`), so you can allow moderation on some tables only. With teams, check the role the user holds in the current team.

And the package adds its own rules:

- **One answer for "not here".** A record you may not see, a missing or soft-deleted record, a table that isn't listed and a comment of another record all answer the same `404 comments_not_found`, so nobody can probe what exists. Writing without `comment` is `403`, because you can already read the thread.
- **Signed in only.** Signed-out requests get `401`.
- **Teams.** In an app with teams, every query on the comments tables stays inside the current team, and PostgreSQL enforces it again with row-level security. A team's record isn't found from another team. On a shared record (a table without a tenant column) each team has its own thread and never sees another team's. With no current team, a team's record answers 404, and a request that needs a team answers `403 comments_tenant_required`. See [Multi-tenancy](../tenancy/).
- **Limits.** Request size, body length and lines, mentions per comment and one reply level are all capped. Writes and reactions are limited per person (not per team or address, so switching teams doesn't reset the count), and the count happens before any database work, so a flood of requests costs a counter, not queries. Over the limit you get `429` with a `Retry-After` header.
- **Text only.** No HTML is stored or produced. Bodies with control characters or text-reordering characters (which can make text look different from what it is) are refused when written. Answers carry `nosniff` and a `default-src 'none'` content security policy.
- **Keys.** Subjects and users need an `id` primary key (what `t.id()` or `t.uuid('id')` writes). Comments stay when a record is hard-deleted, so only list tables whose ids are never reused (auto-increment ids, UUIDs).

The comments tables are internal: they get no API resource and no admin screen of their own.

:::caution[Limits of 0.1]
- No UI: there's no comments tab in the admin yet, so you build the screen on the API and `parseCommentBody`.
- No mention autocomplete, no edit history, no resolving or reopening a thread, no attachments and no live updates.
- Hard-deleting a record leaves its comments in the tables.
:::

## Removing comments

```bash
node strut remove comments
```

**What you'll see:** the provider, the `config/index.ts` entry and the two `.env` keys removed, and this message:

```text
Kept config/comments.ts, app/policies/comment.policy.ts, the migration and the comments tables. Remove them yourself if you no longer need them.
```

People's comments are never dropped as a side effect. If you want the tables gone, write a migration that drops `comment_reactions` and `comments`.

## Common mistakes

Every error is a problem response with a stable `code` and a `detail` from the message catalog, like this one:

```json
{"type":"about:blank","title":"Not found","status":404,"code":"comments_not_found","detail":"There is nothing here, or you may not see it."}
```

### Every comments address answers 404

```text
There is nothing here, or you may not see it.
```

**Why:** the table isn't under `subjects` in `config/comments.ts`, the record doesn't exist, or the signed-in user's `view()` on that record says no. All of them look the same on purpose.

**Fix:** list the table, and check the model's policy allows `view` for this user:

```ts title="config/comments.ts (excerpt)"
  subjects: { posts: {} },
```

### I can read the thread but get 403 when I post

```text
You may not do this here.
```

**Why:** the model's policy has no `comment()` method, or it said no. Reading needs only `view`, writing needs `comment` too.

**Fix:** add `comment()` to the policy, as in [Say who may write](#3-say-who-may-write).

### The app won't boot: "can't be loaded the app's way"

```text
config/comments.ts: subjects.posts can't be loaded the app's way: bind SubjectResolverToken with modelResolver({ posts: Post }) in a provider's register(), or set subjects.posts.plainRows: true if Post has no global scopes or accessors its policy relies on
```

**Why:** the package won't guess how to load a post, because your policy must see the record the way your own model loads it.

**Fix:** bind the resolver with your model ([step 2](#2-tell-the-package-how-to-load-your-records)), or, if `Post` has no global scopes or accessors its policy relies on, opt in to plain rows:

```ts title="config/comments.ts (excerpt)"
  subjects: { posts: { plainRows: true } },
```

### My mention isn't kept and nobody is notified

**Why:** the author may not see the mentioned user. The app's `UserPolicy.view` lets people see only themselves, and ids that aren't allowed are dropped without an error. If the boot log says `comments: mentions resolve nobody until users can be loaded`, the package also has no way to load users yet.

**Fix:** add `users: User` to your `modelResolver({ … })`, then widen `view` in `app/policies/user.policy.ts` or write a `mention()` method ([Mentions](#mentions)). For the bell, create the notifications table once:

```bash
node strut notifications:table
node strut migrate
```

### My request answers 415 or 422 before anything is saved

```text
Send the comment as JSON (Content-Type: application/json).
```

**Why:** writes accept only a JSON object, with only the documented members. A form post gets 415, and an extra member (such as `author_id`) gets a 422 issue saying `"author_id" is not allowed here.`

**Fix:** send JSON with only `body`, `parent_id` and `format` (or `reaction`):

```bash
curl -X POST http://localhost:3000/api/comments/posts/1 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"body":"Looks good"}'
```

## Next steps

- [Authorization](../authorization/): policies, which decide every comment.
- [Notifications](../notifications/): the bell that shows mention notifications.
- [Multi-tenancy](../tenancy/): how comments stay inside a team.
- [@strutvane/comments](../packages/comments/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- **Teams apps:** the installer now sees that teams are on in apps made by `npm create strutvane`, so the comment tables get their team column. Before, no comment could be created inside a team.
- Installed 0.1.0 in a teams app? Drop its tables with a migration and create them again, or run `node strut add comments` again on a fresh database.

### 0.1.0 (2026-12-28)

- First release: threaded comments, @mentions, reactions, moderation, rate limits and team isolation.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-comments/blob/main/CHANGELOG.md).
