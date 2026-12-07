---
title: Upgrade Guide
description: Move an app to the newest Strutvane line, one step at a time. Every change that can affect you, how likely it is, what to do, and why it changed.
---

This guide walks you from one Strutvane line to the next. Each change says how likely it is to affect you, what to do, and why it changed. The newest move, **0.3 to 0.4**, comes first. The move from 0.2 to 0.3 is further down, for apps that are a line behind.

:::tip[In short]
Move `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui` and your design to the new range **together**, run `npm install`, then run `node strut migrate`.
Work from the top of each section: high impact first.
:::

## Upgrading to 0.4 from 0.3

#### Estimated upgrade time: about 10 minutes for a typical app

For most apps, 0.4 is a version bump plus one `node strut migrate`. The bigger change is how relationships reach the generated API: the names you can ask for with `?include=` now come from your models' own relationship methods. If your app never uses `?include=`, you'll likely change nothing else.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Check that you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. Read [What's new in Strutvane 0.4](../releases/#whats-new-in-strutvane-04) for the big picture.

### High impact changes in 0.4

- [Move the core packages to 0.4 together](#move-the-core-packages-to-04-together)
- [Run `node strut migrate` once](#run-node-strut-migrate-once)

### Medium impact changes in 0.4

- [Write relationship methods as one-line returns](#write-relationship-methods-as-one-line-returns)
- [Changing a pivot row needs `update` on both parents](#changing-a-pivot-row-needs-update-on-both-parents)

### Low impact changes in 0.4

- [Add-ons made for 0.3 are refused](#add-ons-made-for-03-are-refused)
- [Pivot tables leave the admin sidebar](#pivot-tables-leave-the-admin-sidebar)

---

### Move the core packages to 0.4 together

**Likelihood of impact: High**

**What changed.** The **core packages** (the framework, auth, ui and the designs, which always release together) moved to the 0.4 line. A new line may contain breaking changes, so a `^0.3.0` range never picks up 0.4 by itself.

**Why.** The framework's relationship rules changed (see below). Auth, ui and the designs have no API changes in 0.4, but each one says which framework line it works with, so they move with it.

**Who is affected.** Every 0.3 app.

Change these ranges in `package.json` at the same time:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.4.0",
    "@strutvane/auth": "^0.4.0",
    "@strutvane/ui": "^0.4.0",
    "@strutvane/design-crisp": "^0.4.0"
  }
}
```

Use `@strutvane/design-vivid` instead of `design-crisp` if that's your design. Then install:

```bash
npm install
```

**What you'll see:** npm installs the 0.4.0 releases. If only some of the packages moved, npm stops with a peer dependency error instead; see [Common mistakes](#npm-says-a-peer-dependency-doesnt-match).

### Run `node strut migrate` once

**Likelihood of impact: High**

**What changed.** `node strut migrate` now writes an **allow-list** of relationships into `.strutvane/resources.json`: the names the generated API accepts in `?include=`. The running app reads that list. Without it, nothing can be included.

**Why.** The list comes from reading your model files, not from guessing names from table names. So `?include=tags` means exactly the `tags()` method you wrote, and a request can never make your app call some other method.

**Who is affected.** Every app. Run it right after `npm install`:

```bash
node strut migrate
```

**What you'll see** (something like this, when there are no new migrations):

```text
✔ Nothing to migrate.
Updated .strutvane/resources.json
```

Commit the updated `.strutvane/resources.json` together with `package.json` and `package-lock.json`. Until you run `migrate`, only relationships already listed in that file, and still matching your model, can be included.

### Write relationship methods as one-line returns

**Likelihood of impact: Medium**

**What changed.** A relationship works with `?include=` only when its method has one plain shape: no parameters, and a body that is exactly one `return this.belongsTo(…)`, `return this.hasMany(…)` or `return this.belongsToMany(…)`. The first argument is a model class from `app/models`, and the others are plain strings. Any other shape still works in your own code, but it isn't includable: `migrate` lists it under `skippedRelations` and prints a warning that says why.

**Why.** Strutvane finds relationships by reading your model file, without running it. A one-line return is something it can read with certainty, so a request can only ever load a relationship.

**Who is affected.** Apps whose API clients use `?include=` on a relationship that has extra calls or extra code in it.

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { Tag } from './tag.ts'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  // Before: a call chained after the relationship, so ?include=tags was refused
  // tags() {
  //   return this.belongsToMany(Tag, 'post_tag').orderBy('name')
  // }

  // After: one plain return, so ?include=tags works
  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
}
```

Then run `node strut migrate` again. Every rule is on [Relationships](../orm-relationships/#using-relationships-in-the-generated-api).

### Changing a pivot row needs `update` on both parents

**Likelihood of impact: Medium**

**What changed.** A **pivot table** links rows of two other tables, like `post_tag` links posts and tags. Creating, changing or deleting one of its rows through the API now needs the pivot's own policy **and** `update` permission on both rows it links. For a `PATCH` both the stored row and the new values are checked, and for a `DELETE` the stored row. Otherwise the answer is `403`.

**Why.** Adding a tag to a post changes the post. Someone who may not edit the post shouldn't be able to change its tags through a side door.

**Who is affected.** Apps where people may write `post_tag` rows without being allowed to update the post or the tag.

```ts title="app/policies/post.policy.ts (excerpt)"
  // Whoever may tag a post now also needs this to say yes for that post.
  update(user: AuthUser | null, post: Post): boolean {
    return user !== null && post.author_id === Number(user.id)
  }
```

### Add-ons made for 0.3 are refused

**Likelihood of impact: Low**

**What changed.** The 0.4 command line refuses an add-on whose declared range doesn't accept 0.4 (for example one that still says `^0.3.0`). It stops with exit code `7` and the code `incompatible_package`.

**Why.** An add-on made for 0.3 hasn't been checked against 0.4's rules. Stopping clearly is safer than running it and hoping.

**Who is affected.** Apps with add-ons (packages outside the core train) that have no 0.4-ready release yet.

**What to do.** Update the add-on to a version that supports 0.4; the [Package Catalogue](../packages/catalogue/) lists them. You can check which framework lines an add-on version accepts:

```bash
npm view @strutvane/files peerDependencies
```

If there's no 0.4-ready version yet, keep the whole app on 0.3 for now.

### Pivot tables leave the admin sidebar

**Likelihood of impact: Low**

**What changed.** A **pure pivot table** (two foreign keys, plus only `id`, timestamps and the tenant column) gets `"pivot": true` in `.strutvane/resources.json`. The admin no longer shows a screen or a sidebar entry for it. Its API is still served.

**Why.** A screen full of `post_id` and `tag_id` numbers helps nobody: those rows belong to their parents.

**Who is affected.** Apps whose people edited links on the pivot's own admin screen. Use the API for that for now: managing a post's tags from the post's own screen isn't available yet. See [The Sidebar](../crud-sidebar/#pivot-tables-have-no-entry).

---

## Upgrading to 0.3 from 0.2

#### Estimated upgrade time: about 15 minutes for a typical app

That estimate assumes an app made by a 0.2 installer, with no API clients outside the app's own UI. Apps with external API clients need extra time to move those clients to the new URLs (or to keep `/api/v1`, see below).

We try to document every breaking change. Work from the top: high impact first.

**Before you start:**

1. Commit your work, so `git diff` shows exactly what the upgrade changed.
2. Make sure you have **Node.js 24.3 or newer** (`node --version`) and **npm 11.19 or newer** (`npm --version`).
3. Read [What's new in Strutvane 0.3](../releases/#whats-new-in-strutvane-03) for the big picture.

### Upgrading with an AI agent

Click **Copy as Markdown** at the top of this page and paste the guide into your coding agent, together with your app's `package.json`, `bootstrap/app.ts` and `config/` folder. Ask it to go through the changes below one at a time.

## High impact changes in 0.3

- [Updating dependencies](#updating-dependencies)
- [The API moves from `/api/v1` to `/api`](#the-api-moves-from-apiv1-to-api)
- [Register `config/auth.ts` in `config/index.ts`](#register-configauthts-in-configindexts)

## Medium impact changes in 0.3

- [Cached values must be plain JSON](#cached-values-must-be-plain-json)
- [The cache is kept per team](#the-cache-is-kept-per-team)
- [Common passwords are refused](#common-passwords-are-refused)

## Low impact changes in 0.3

- [The default queue connection](#the-default-queue-connection)
- [Server limits and new `.env` keys](#server-limits-and-new-env-keys)
- [Private responses get `Cache-Control: no-store`](#private-responses-get-cache-control-no-store)
- [`Mail` and `Notification` work now](#mail-and-notification-work-now)
- [Uppercase error codes](#uppercase-error-codes)

---

## Dependencies

### Updating dependencies

**Likelihood of impact: High**

**What changed.** The core packages left the `0.2.0-next.N` pre-releases behind. From 0.3 every release is a plain version (`0.3.0`, `0.3.1`, …) on npm's `latest` tag.

**Why.** Pre-releases on `latest` confused npm and readers alike. Plain `0.x` versions say exactly what they are.

**Who is affected.** Every 0.2 app.

Update these ranges in `package.json`, together:

```json title="package.json"
{
  "dependencies": {
    "@strutvane/framework": "^0.3.0",
    "@strutvane/auth": "^0.3.0",
    "@strutvane/ui": "^0.3.0",
    "@strutvane/design-crisp": "^0.3.0"
  }
}
```

Use `@strutvane/design-vivid` instead of `design-crisp` if that's your design. Then install and migrate:

```bash
npm install
node strut migrate
```

**What you'll see:** npm installs the newest 0.3 releases, and `migrate` reports nothing to do unless you added migrations.

---

## Routing

### The API moves from `/api/v1` to `/api`

**Likelihood of impact: High**

**What changed.** 0.2 apps served their API under `/api/v1`, and `@strutvane/auth` under `/api/v1/auth`. A 0.3 app serves its API under **`/api`**, and auth under `/api/auth`. `@strutvane/ui` 0.3 calls `/api` by default.

**Why.** A short, predictable address is the friendliest default. A version in the URL is a choice you make when you need it (decision #138).

**Who is affected.** Every app made by a 0.2 installer.

**What to do.** Change three places together. In `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
// 0.2
.withRouting({ web, api, apiPrefix: '/api/v1', health: '/up' })

// 0.3
.withRouting({ web, api, apiPrefix: '/api', health: '/up' })
```

In `config/api.ts`, if your app has one:

```ts title="config/api.ts"
export default {
  prefix: '/api',
  // '' means "add nothing to the prefix", so auth answers at /api/auth
  version: '',
  // the rest of the file is unchanged
}
```

And the UI's `VITE_API_URL`, if you set it (in `.env` or `resources/ui/main.tsx`): `/api`, or remove it, because `/api` is the default.

**What you'll see:**

```bash
curl http://localhost:3000/api/health
```

```json
{ "status": "ok" }
```

**Keeping `/api/v1` instead.** If outside clients already call `/api/v1`, you can keep it: leave `apiPrefix: '/api/v1'`, and set `prefix: '/api/v1'` in `config/api.ts`, so auth follows it at `/api/v1/auth`. Set `VITE_API_URL=/api/v1` for the UI. Everything keeps working; your app differs from the new default, and that's fine. See [Routing](../routing/#versioned-apis).

---

## Configuration

### Register `config/auth.ts` in `config/index.ts`

**Likelihood of impact: High**

**What changed.** `@strutvane/auth` 0.3 reads its settings from the app's config tree. If your app has a `config/auth.ts` that `config/index.ts` doesn't list, the app refuses to start, with the code `auth_config_not_loaded` and this fix.

**Why.** In 0.2, an unlisted `config/auth.ts` was silently ignored, so the features, roles and limits you chose at install time were off at runtime. Failing loudly is safer than running with defaults you didn't pick.

**Who is affected.** Apps whose `config/index.ts` doesn't list `auth`.

```ts title="config/index.ts"
import { type ConfigFiles, defineConfig } from '@strutvane/framework'
import app from './app.ts'
import authSettings from './auth.ts'
// the other imports are unchanged

export default {
  app,
  auth: defineConfig(() => authSettings),
  // the other entries are unchanged
} satisfies ConfigFiles
```

**What you'll see:** the app starts again, and `config/auth.ts` takes effect.

---

## Cache

### Cached values must be plain JSON

**Likelihood of impact: Medium**

**What changed.** The 0.3 cache stores **JSON only**. A value that JSON would silently change (a function, a `BigInt`, `NaN`, a `Map`, a class instance, a cycle) is refused with `cache_value_not_serializable`. A value over the store's `max_value_bytes` (1 MiB by default) is refused with `cache_value_too_large`. Keys starting with `__sv:` are reserved.

**Why.** In 0.2 such values came back changed (a `Date` as a string, a `Map` as `{}`), which caused quiet bugs. Refusing them at `put()` time shows the problem where it happens.

**Who is affected.** Apps that cache anything other than plain objects, arrays, strings, numbers, booleans and `null`.

```ts title="app/http/controllers/stats.controller.ts"
// 0.2: the Date came back as a string
await Cache.put('stats', { total, at: new Date() }, 600)

// 0.3: store plain values, and rebuild rich ones when you read them
await Cache.put('stats', { total, at: new Date().toISOString() }, 600)
```

See [Cache](../cache/).

### The cache is kept per team

**Likelihood of impact: Medium**

**What changed.** Inside a tenant context (a request with a team, or `runWithTenant()`), cache keys, tags and locks belong to that team automatically. `Cache.global()` is the explicit way to share a value between teams; `Cache.forTenant(id)` names a team in jobs and commands.

**Why.** A `Cache.remember('dashboard', …)` in 0.2 could serve one customer's numbers to another. Separating teams by default makes that impossible by accident.

**Who is affected.** Apps with tenancy on that deliberately cached shared data inside requests. Apps without tenancy see no change.

```ts title="app/http/controllers/rates.controller.ts"
// shared by every team on purpose
const rates = await Cache.global().remember('exchange-rates', 3600, fetchRates)
```

---

## Authentication

### Common passwords are refused

**Likelihood of impact: Medium**

**What changed.** `@strutvane/auth` 0.3.1 refuses common passwords wherever a password is set (sign-up, reset, a change in settings, the `auth:user:*` commands). The switch is `passwords.rejectCommon` in `config/auth.ts`, and it defaults to `true`, also in apps whose `config/auth.ts` doesn't mention it.

**Why.** `password1234` passes a length rule. Refusing the obvious ones costs nothing (decision #142).

**Who is affected.** People who pick such a password from now on. Existing passwords keep working.

```ts title="config/auth.ts"
export default {
  // the rest of the file is unchanged
  passwords: {
    rejectCommon: true, // false turns the check off
  },
}
```

See [Passwords](../passwords/#breached-and-common-passwords).

---

## Queues

### The default queue connection

**Likelihood of impact: Low**

**What changed.** 0.3 adds queues. With `QUEUE_CONNECTION` empty or unset, the default is `sync` under `APP_ENV=testing` and `database` everywhere else. The `database` connection needs its tables.

**Why.** `database` needs no extra service: the jobs wait in the database you already have.

**Who is affected.** Apps that start dispatching jobs or queued notifications. Nothing changes for an app that doesn't use the queue.

```bash
node strut queue:table
node strut migrate
```

Or set `QUEUE_CONNECTION=sync` in `.env` to run every job at once, without a worker. See [Queues](../queues/).

---

## The server

### Server limits and new `.env` keys

**Likelihood of impact: Low**

**What changed.** The Node server now has slow-client and connection limits: request headers within 15 seconds, the whole request within 130 seconds, at most 100 headers and at most 1024 open connections. They're set with `SERVER_HEADERS_TIMEOUT_MS`, `SERVER_REQUEST_TIMEOUT_MS`, `SERVER_MAX_HEADERS` and `SERVER_MAX_CONNECTIONS`. A value that isn't a whole number stops the start with `invalid_server_limit`; `0` turns a limit off.

The app also reads `TRUST_PROXY` (the number of proxies in front of it) when `bootstrap/app.ts` doesn't call `trustProxies()`, and an `https://` `APP_URL` makes the `XSRF-TOKEN` cookie `Secure` and turns on HSTS in production.

**Why.** Without limits, a few slow clients can hold every connection open.

**Who is affected.** Apps behind a proxy that already enforces its own limits (you may turn ours off), and apps with uploads that take longer than two minutes.

```ini title=".env"
# A reverse proxy in front enforces its own limits
SERVER_REQUEST_TIMEOUT_MS=0
TRUST_PROXY=1
```

### Private responses get `Cache-Control: no-store`

**Likelihood of impact: Low**

**What changed.** A response for one user (a signed-in actor, an `Authorization` header, or a response that sets a cookie) gets `Cache-Control: no-store` unless the handler set its own `Cache-Control`.

**Why.** A shared cache or a browser's back button must never show one person's data to another.

**Who is affected.** Apps that relied on browsers caching signed-in API answers. Set your own header on the route if you really want caching.

---

## Facades

### `Mail` and `Notification` work now

**Likelihood of impact: Low**

**What changed.** In 0.2 the `Mail`, `Notification`, `Queue` and `Bus` facades threw `facade_not_available`. In 0.3 they work. Mail goes through the mailer `MAIL_MAILER` names (`log` in a new app).

**Who is affected.** Apps that called them inside a `try` to detect "not available yet". Remove that code.

### Uppercase error codes

**Likelihood of impact: Low**

**What changed.** Every Strutvane error code is lowercase `snake_case` (`not_found`, `validation_failed`) since 0.2. The old uppercase names are still accepted in 0.3, with one `DeprecationWarning` per name (code `STRUTVANE_UPPERCASE_ERROR_CODE`), and are going away.

**Who is affected.** Clients that compare `problem.code` with an uppercase name, and code that throws `new StrutvaneError('NOT_FOUND')`.

```ts
// before
if (problem.code === 'NOT_FOUND') showMissing()
// after
if (problem.code === 'not_found') showMissing()
```

---

## Common mistakes

### npm says a peer dependency doesn't match

```text
npm error ERESOLVE could not resolve
npm error While resolving: @strutvane/design-crisp@0.3.0
npm error Found: @strutvane/ui@0.4.0
```

**Why:** some core packages are on 0.4 and others are still on 0.3. Each one works only with its own line, so npm stops rather than install a mix.
**Fix:** put all of them on `^0.4.0` in `package.json` (see [Move the core packages to 0.4 together](#move-the-core-packages-to-04-together)), then run `npm install` again.

### `?include=` answers 422 after the upgrade

```json
{ "status": 422, "code": "validation_failed", "issues": [ { "path": ["query", "include"], "code": "include_not_allowed", "message": "Including \"tags\" is not allowed." } ] }
```

**Why:** the relationship isn't in the allow-list yet. Either `node strut migrate` hasn't run since the upgrade, or the method isn't a one-line return.
**Fix:** run `migrate` and read its warnings. If one names your method, rewrite it as one `return this.…(…)` line and run `migrate` again:

```bash
node strut migrate
```

### A command stops with `incompatible_package`

**Why:** an add-on in your app still declares the 0.3 line.
**Fix:** update that add-on to a 0.4-ready version, or keep the app on 0.3 until one exists (see [Add-ons made for 0.3 are refused](#add-ons-made-for-03-are-refused)).

### The app won't start: `auth_config_not_loaded`

**Why:** `config/auth.ts` exists, but `config/index.ts` doesn't list it.
**Fix:** add `auth: defineConfig(() => authSettings)` as shown in [Register `config/auth.ts`](#register-configauthts-in-configindexts).

### Sign-in answers 404 after the upgrade

**Why:** the UI and auth disagree about the API base. The UI calls `/api/auth/…` (its 0.3 default) while the app still serves `/api/v1`, or the other way round.
**Fix:** change `apiPrefix`, `config/api.ts` and `VITE_API_URL` **together**, as in [The API moves to `/api`](#the-api-moves-from-apiv1-to-api). Check what the app really serves:

```bash
node strut route:list
```

### `cache_value_not_serializable` after the upgrade

**Why:** something you cache isn't plain JSON (often a `Date`, a `Map` or a model instance).
**Fix:** cache plain data (`toISOString()`, `Object.fromEntries(map)`, `model.toJSON()`), and rebuild rich values when you read them.

### Jobs fail with `queue_tables_missing`

```text
node strut queue:table, then node strut migrate
```

**Why:** the app uses the `database` queue connection (the default outside tests), and its tables don't exist yet.
**Fix:** run the two commands above, or set `QUEUE_CONNECTION=sync`.

### npm says no version matches `@next`

**Why:** the `next` dist-tags are gone; every release is on `latest`.
**Fix:** use `@latest` or a plain range such as `^0.4.0`.

## Next steps

- [Release Notes](../releases/): everything new in 0.4, and in 0.3 before it.
- [Relationships](../orm-relationships/): relationship methods and what `?include=` accepts.
- [Queues](../queues/), [Mail](../mail/), [Notifications](../notifications/), [Task Scheduling](../scheduling/) and [Cache](../cache/): the features 0.3 added.
- [Versioning & Support](../versioning/): how versions and support windows work.
