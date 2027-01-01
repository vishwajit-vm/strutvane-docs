---
title: "Inspector"
description: "See every request your app handles while you develop, with the SQL it ran, its exceptions, queue jobs and notifications: install @strutvane/inspector, switch it on, read its entries and keep it safe."
---

The **inspector** (`@strutvane/inspector`) records what your app does while you develop: each request, the SQL queries it ran, the exceptions it reported, the queue jobs it processed and the notifications it sent. You read those **entries** (one recorded event each) through a small read-only JSON API. It's for your own computer and for staging servers, not for production.

:::tip[In short]
`node strut add inspector`, then `node strut migrate`, then `INSPECTOR_ENABLED=true` in `.env`.
Open `/_strutvane/inspector/api/entries` on your own computer to see the newest entries.
:::

:::note[Which version you get]
`@strutvane/inspector` 0.2.4 is on npm (released 2027-01-01) and needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0` (framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8); `node strut add inspector` installs it. It records and serves entries as JSON, and since 0.2 it also has a page in the admin: a timeline at `/inspector`, under a **Developer** heading in the sidebar. (Apps on framework 0.4 stay on inspector 0.1, which has the JSON API only.)
:::

## What you get

- Records requests, SQL queries, exceptions, queue jobs and notifications while you develop.
- A timeline page in the admin, plus a read-only JSON API.
- Hides secrets before anything is stored, and deletes old entries.
- Off by default, and refused in production unless you allow it.

## The smallest example

Add the inspector to an existing app and create its table:

```bash
node strut add inspector
node strut migrate
```

**What you'll see:** the package installed and these changes to your app (`node strut remove inspector` undoes them):

- `config/inspector.ts`, the settings;
- the `create_inspector_entries_table` migration, which `migrate` runs. It creates `inspector_entries` as an **internal** table, like the framework's own bookkeeping tables, so it never gets an API, a screen or a sidebar entry;
- `INSPECTOR_ENABLED=false` and `INSPECTOR_ALLOW_PRODUCTION=false` in `.env` and `.env.example`;
- the inspector's provider in `bootstrap/providers.ts`.

Installing switches nothing on. Turn it on in `.env`, then restart `npm run dev`:

```ini title=".env"
INSPECTOR_ENABLED=true
```

Visit a page or two of your app, then open [http://localhost:3000/_strutvane/inspector/api/entries](http://localhost:3000/_strutvane/inspector/api/entries) in your browser.

**What you'll see** (something like this, newest first and shortened):

```json
{
  "data": [
    {
      "id": "0193b2c4-8f1e-7a10-9c2d-5e6f7a8b9c0d",
      "type": "request",
      "requestId": "f3a1c9e2",
      "status": "200",
      "durationMs": 14,
      "summary": "GET /api/posts/:id",
      "content": { "method": "GET", "route": "/api/posts/:id" },
      "createdAt": 1765612800000
    }
  ],
  "next_cursor": null
}
```

:::note
`node strut add` installs the package and runs its installer in one step. `npm install @strutvane/inspector` followed by `node strut install:inspector` does the same.
:::

Since 0.2 the list also carries the framework's usual paging block, `"meta": { "page": { "size": 50, "hasMore": false, "nextCursor": null } }`. `next_cursor` is still there for older clients, but new code should read `meta.page.nextCursor`.

## The page in the admin

With the inspector switched on, the admin shows it at `/inspector`: a newest-first table with a tab per entry type, filters for type, status and request id, a details panel with the SQL or the stack, and a **Same request** link that shows everything recorded during that request. It's drawn by `@strutvane/ui` in your design, so the package ships no UI code of its own.

The page is shown only to people the inspector's API would answer anyway: never to someone acting inside a team, and to guests only in local mode. If your app already has a page at `/inspector`, the app stops at start-up with `screen_path_conflict`; move the inspector's page with the `uiPath` setting in `config/inspector.ts`.

In **Docker mode**, local mode doesn't open the inspector to your browser, on purpose: requests reach the container from Docker's network, not from your own computer, so the inspector can't tell they're yours. Bind a gate instead (`permissionGate()` with the `inspector.view` permission) and sign in. `node strut add inspector` and the start-up log both remind you.

## Reading entries

The API has two read-only addresses:

| Request | Answer |
|---|---|
| `GET /_strutvane/inspector/api/entries` | `{ "data": [...], "next_cursor": "…" }`, newest first |
| `GET /_strutvane/inspector/api/entries/<id>` | `{ "data": { ...one entry } }` |

Filter the list with query parameters:

| Parameter | Values |
|---|---|
| `type` | `request`, `query`, `exception`, `job` or `notification` |
| `status` | for example `500` for failed requests, or `slow` for slow queries |
| `request_id` | everything recorded during one request |
| `limit` | 1 to 100 (default 50) |
| `cursor` | the `next_cursor` of the previous page |

Everything recorded during one request shares its `requestId`. So when a request is slow, ask for the queries it ran:

```text
/_strutvane/inspector/api/entries?type=query&request_id=f3a1c9e2
```

**What you'll see:** only the queries of that request, each with its SQL and `durationMs`. A query slower than `slowQueryMs` (100 ms by default) has the status `slow`.

## Recording exceptions too

The inspector records requests, queries, jobs and notifications by itself. For exceptions, add one line to `bootstrap/app.ts`, because a package can't add an exception reporter on its own yet:

```ts title="bootstrap/app.ts (excerpt)"
import { inspectorReporter } from '@strutvane/inspector/provider'

// the rest of the file is unchanged
  .withExceptions((exceptions) => {
    exceptions.report(inspectorReporter)
  })
```

The reporter does nothing while the inspector is off, and never stops the framework's own error logging.

## Letting your team see it on staging

On your own computer, the API opens without signing in. Anywhere else, nobody can read entries until your app says who may. Bind a **gate** (a small function that answers yes or no) in a provider:

```ts title="app/providers/app.provider.ts (excerpt)"
import { InspectorGateToken, permissionGate } from '@strutvane/inspector/provider'

// inside register():
app.container.value(InspectorGateToken, permissionGate())
```

`permissionGate()` lets in a signed-in **platform** user (not a team member: entries cross teams) who has the permission `inspector.view`, granted by name. Wildcards such as `*` or `inspector.*` are not enough, so debug data only reaches the people you chose. Since inspector 0.2.2, a platform admin whose role holds `*` gets in when `config/auth.ts` lists `inspector` in `wildcardExclude` and grants `inspector.view` by name. In a teams app, inspector 0.2.2 and later record again: its `inspector_entries` table is shared bookkeeping (`{ internal: true, global: true }`), because entries cover every team and only platform users may read them.

## Configuration

`config/inspector.ts` holds the settings. The ones you're most likely to change:

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `INSPECTOR_ENABLED`, else `false` | Record and serve entries |
| `allowProduction` | `INSPECTOR_ALLOW_PRODUCTION`, else `false` | Allow `enabled` outside a development environment |
| `path` | `/_strutvane/inspector` | Where the API lives |
| `record` | all `true` | Turn off `requests`, `queries`, `exceptions`, `jobs` or `notifications` one by one |
| `slowQueryMs` | `100` | Queries slower than this get the status `slow` |
| `ignorePaths` | `[]` | Path prefixes never recorded |
| `redact` | `['email', 'phone']` from the installer | Extra keys whose values are hidden |
| `retentionHours` / `maxEntries` | `24` / `10000` | How long, and how many, entries are kept |

## Safe by default

The inspector sees a lot of your app, so every default is the careful one:

- **Off** until `INSPECTOR_ENABLED=true`.
- **Never in production by accident.** It runs only when `APP_ENV` is `local`, `development`, `testing` or `staging`. Anything else (`production`, `prod`, a typo) keeps it off with a warning, unless you also set `INSPECTOR_ALLOW_PRODUCTION=true`.
- **Closed.** Without a gate, only `APP_ENV=local` on your own computer may read entries, with no proxy in between. Everyone else gets your app's normal 404, as if the address didn't exist. Requests from another website are always refused.
- **Redacted when recorded.** Passwords, tokens and your `redact` keys are hidden, and so are secrets inside text (Bearer tokens, passwords in URLs, JWTs). Cookies and `Authorization` headers are never kept, and neither are request bodies, response bodies, SQL bindings or client IP addresses. Paths are stored as their route (`/reset-password/:token`), never with the real token.
- **Bounded.** Old entries are pruned after `retentionHours`, the table never holds more than `maxEntries`, and memory use has a cap too.

:::danger[Keep production off]
Even redacted, entries describe your users' requests. Leave `INSPECTOR_ALLOW_PRODUCTION=false` unless you're chasing one problem, and switch it off again when you're done.
:::

## Common mistakes

### The entries address answers 404

**Why:** the inspector is off, or you're not allowed to read it. A refused caller gets the app's normal 404 on purpose, so nobody can tell the inspector is there.

**Fix:** set `INSPECTOR_ENABLED=true`, make sure `APP_ENV` is `local`, and open the address on your own computer. On a shared server, bind a gate ([above](#letting-your-team-see-it-on-staging)).

```ini title=".env"
APP_ENV=local
INSPECTOR_ENABLED=true
```

### The app logs "not started, APP_ENV is not a development environment"

```text
inspector: not started, APP_ENV is not a development environment
```

**Why:** `APP_ENV` isn't `local`, `development`, `testing` or `staging`, so the inspector stays off.

**Fix:** use one of those values. Only if you really mean production, set `INSPECTOR_ALLOW_PRODUCTION=true` as well.

### I get 503 `inspector_unavailable`

```text
Inspector data is not available
```

**Why:** the `inspector_entries` table doesn't exist yet.

**Fix:**

```bash
node strut migrate
```

### `inspector_entries` is listed as a resource in `.strutvane/resources.json`

**Why:** the app installed 0.1.0, whose migration didn't mark the table as internal yet. Nothing serves it: there's no API, screen or sidebar entry for it.

**Fix:** nothing to do. Update to 0.1.1 or later for new installs; leave the migration that already ran as it is, because editing it would only show up as drift.

```bash
npm install @strutvane/inspector@^0.1.1
```

### My exceptions don't show up

**Why:** exceptions need the one line in `bootstrap/app.ts`.

**Fix:** add `exceptions.report(inspectorReporter)` as shown in [Recording exceptions too](#recording-exceptions-too).

## Next steps

- [Logging](../logging/): the app's own logs, which the inspector never replaces.
- [Observability](../observability/): traces and metrics for production.
- [@strutvane/inspector](../packages/inspector/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.2.4 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.2.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.2.2 (2026-12-31)

- **Teams apps:** entries are recorded again (in 0.2.1 nothing was recorded inside a team). If you installed an earlier version in a teams app, the table is empty: drop it with a migration and create it again with `{ internal: true, global: true }`.
- A platform admin whose role holds `*` can open the inspector once `inspector` is in `wildcardExclude` and `inspector.view` is granted by name.

### 0.2.1 (2026-12-14)

- In a Docker app, the installer and the app warn that local mode doesn't open from the browser, and tell you to grant access through a gate instead.

### 0.2.0 (2026-12-13)

- A timeline page in the admin at `/inspector`, with tabs, filters and a details panel. Labels can be translated. Needs framework 0.5.

### 0.1.2 (2026-12-12)

- Local mode also checks the address you asked for, and warns when `APP_URL` isn't on your own computer.

### 0.1.1 (2026-12-12)

- The inspector's table is framework bookkeeping, so `node strut migrate` no longer lists it as one of your resources.

### 0.1.0 (2026-12-09)

- First release: records requests, queries, exceptions, jobs and notifications, served as JSON behind a closed-by-default gate.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-inspector/blob/main/CHANGELOG.md).
