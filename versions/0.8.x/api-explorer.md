---
title: "API Explorer"
description: "Browse your API's operations and try them from the browser with your own session: install @strutvane/api-explorer, switch it on for development, and decide who may open it."
---

The **API explorer** (`@strutvane/api-explorer`) is a page in your app that lists every operation of your API: its method, path, parameters, request and response schemas, and an example. Each operation has a **Try it** form that sends a real request from your browser, signed in as you. Use it while you build and test your API, on your own computer or on a staging server. It's a developer tool, so it stays off, and closed, until you decide otherwise.

:::tip[In short]
`node strut add api-explorer`, then `API_EXPLORER_ENABLED=true` and `APP_ENV=local` in `.env`.
Open `http://localhost:3000/_strutvane/api-explorer` on your own computer. Every call it sends can do exactly what you can do, no more.
:::

:::note
Version 0.1.5 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.4 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

## What you get

- A page at `/_strutvane/api-explorer` that lists your API's operations with their parameters, fields and examples.
- Try any request from the browser with your own session, on your own site only.
- Operations the signed-in person may not use are hidden.
- Off until you switch it on, refused in production unless you allow it, and closed until you decide who may open it.

## The smallest example

Add the explorer to an existing app:

```bash
node strut add api-explorer
```

**What you'll see:** the package installed and these changes to your app:

- `config/api-explorer.ts`, the settings (an existing file is kept as it is);
- `API_EXPLORER_ENABLED=false` and `API_EXPLORER_ALLOW_PRODUCTION=false` in `.env` and `.env.example`;
- `ApiExplorerServiceProvider` (from `@strutvane/api-explorer/provider`) listed in `bootstrap/providers.ts`;
- `apiExplorer` listed in `config/index.ts`.

There are no migrations, routes files or screens: the explorer keeps no data. Running the installer twice changes nothing. Its last message tells you what to do next:

```text
Set API_EXPLORER_ENABLED=true in .env, then open /_strutvane/api-explorer. It is closed until you grant access: app.container.value(ApiExplorerGateToken, permissionGate()) in a provider plus the api-explorer.view permission, or APP_ENV=local on localhost.
```

Installing switches nothing on. Turn it on in `.env`, then restart `npm run dev`:

```ini title=".env"
APP_ENV=local
API_EXPLORER_ENABLED=true
```

Sign in to your app in the same browser, then open [http://localhost:3000/_strutvane/api-explorer](http://localhost:3000/_strutvane/api-explorer).

**What you'll see:** a page titled "Blog · API explorer" (your app's `APP_NAME`), a filter box, and your API's operations grouped by their first path segment (`posts`, `health`, …). Above the list are one or two short notices, something like this:

```text
Built from the route table: methods, paths and path parameters. Request and response bodies are not described (the framework does not generate an OpenAPI document for this app yet); resource routes show their fields from the manifest.
0 operation(s) your account can't use are hidden. 1 operation(s) marked "not checked" are listed because the document lists every operation; the API still checks every call you send.
```

Click an operation to open it: you see its parameters, the record fields and an example body for resource routes, and the **Try it** form.

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/api-explorer` followed by `node strut install:api-explorer` does the same.
:::

:::note[Why sign in first]
The page reads your app's per-user **manifest** (`/.well-known/strutvane.json`, the list of what the current user may do) and sends every call with your browser's session. As a guest, you'd see what a guest sees: your generated CRUD routes need a signed-in user, so their calls answer 401.
:::

## Where the operations come from

The page needs a description of your API in the **OpenAPI** format (a standard JSON file that lists an API's paths, parameters and schemas). The explorer finds one of two ways, set by `source` in `config/api-explorer.ts`:

| `source` | What the page reads | How much it shows |
|---|---|---|
| `routes` | A small OpenAPI 3.1 document the explorer builds from your app's route table, served at `/_strutvane/api-explorer/openapi.json` behind the explorer's own access check | Methods, paths, path parameters, route names and middleware. Resource routes also get their fields and an example body from the manifest. Other bodies and responses aren't described |
| `openapi` | The OpenAPI 3.x document your app serves at `specPath` (`/openapi.json`), fetched by your browser with your session, so your app's own rule for that path applies | Everything the document has: parameters, bodies, responses, examples |
| `auto` (the default) | `openapi` when your app has a `GET` route at `specPath`, otherwise `routes` | |

**Why two:** an app made with `npm create strutvane` doesn't serve an OpenAPI document of its own yet, so `auto` picks `routes` there. If you add a `GET /openapi.json` route later, `auto` switches to it by itself after a restart.

### The routes document

In a new app, `auto` builds the document from your route table. You can open it in your browser while the explorer lets you in: [http://localhost:3000/_strutvane/api-explorer/openapi.json](http://localhost:3000/_strutvane/api-explorer/openapi.json).

**What you'll see** for an app with a `posts` table, something like this (shortened to one operation; your route names and middleware come from your own routes):

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "Blog",
    "version": "routes",
    "description": "Built by @strutvane/api-explorer from the route table: methods, paths, path parameters, route names and middleware. Request and response bodies are not described (the framework does not generate an OpenAPI document for this app yet); resource routes get field schemas from the manifest in the explorer."
  },
  "paths": {
    "/api/posts": {
      "get": {
        "operationId": "posts.index.get",
        "summary": "posts.index",
        "tags": ["posts"],
        "responses": {
          "default": { "description": "Not described: the route table has no response schemas." }
        },
        "x-strutvane-route-name": "posts.index",
        "x-strutvane-middleware": ["api", "auth"],
        "x-strutvane-resource-path": "posts",
        "x-strutvane-resource-action": "index"
      }
    }
  },
  "x-strutvane-api-explorer": { "source": "routes", "truncated": 0 }
}
```

A few rules shape it:

- Only routes under `apiPrefix` (`/api`) are listed, because the explorer is about your API, not your web pages. Fallback routes are left out.
- A route placeholder keeps only its name: `/api/posts/{post:slug}` becomes `/api/posts/{post}`, with `post` as a required path parameter.
- A `GET` route doesn't get a separate `HEAD` operation.
- An operation's id is the route name plus the method (`posts.index.get`). A route without a name gets one from its method and path instead, such as `get_api_orders_order_` for `GET /api/orders/{order}`.
- At most 5,000 routes are read; `truncated` counts the rest.

### Using your own OpenAPI document

If your app serves its own OpenAPI document, the explorer shows all of it: request bodies, responses and examples included. Point `specPath` at it if it isn't `/openapi.json`, and set `source` to `openapi` if you want that choice to be explicit:

```ts title="config/api-explorer.ts (excerpt)"
  source: 'openapi',
  specPath: '/openapi.json',
```

The document must be JSON, OpenAPI 3.x, on your own site, and no larger than `maxSpecBytes` (5 MiB). Your browser fetches it with your session, so whoever may open the explorer must also be allowed to read that path.

### Hidden and "not checked" operations

Hiding is a convenience, not a lock: your API still checks every call. The page compares each operation with the manifest:

- An operation on a resource (a model's CRUD route) is **hidden** when the manifest says you can't use it, for example `POST /api/posts` when you can't create posts.
- Every other operation (your own routes, nested resources) is listed with a **not checked** badge, because the manifest has nothing to say about it.
- If the manifest can't be loaded, nothing is hidden, and the page says so.

## Trying an operation

Open an operation, fill in its path parameters (and query or header parameters, if it has any), edit the example body, and click **Send**. Nothing is sent before you click.

For `PATCH /api/posts/{post}` you'd fill in `post` with a post's id, and change the body to something like this:

```json
{ "title": "Hello again" }
```

**What you'll see:** the status line (for example `200 OK · 42 ms`), the response headers, and the response body, pretty-printed when it's JSON. A body longer than `maxResponseBytes` (1 MiB) is cut, and its heading says "Response body (cut at maxResponseBytes)".

How the request is sent, and why:

- **From your browser, to your own site, with your own session.** There is no server in between that could reach other sites, and the explorer adds no credentials of its own. A call can do exactly what you could do in the admin, no more.
- **Only to this site.** The URL is built from the operation's path with every value encoded, `.` and `..` values are refused, and the browser is told to stay on the same origin. A document's `servers` list is ignored. So a strange path or document can't send your session somewhere else.
- **CSRF protection stays on.** For `POST`, `PUT`, `PATCH` and `DELETE`, the page sends the framework's token from the `XSRF-TOKEN` cookie in the `X-XSRF-TOKEN` header, plus your page's real `Origin`, the same way the admin does. The framework's CSRF check (see [CSRF Protection](../csrf/)) then passes for you, and for nobody else.
- **Redirects are shown, never followed:** you see "The API answered with a redirect (302); not followed." This way a route that redirects can't take your request elsewhere.
- **Limits:** bodies up to 1 MiB, and no answer after 30 seconds shows "No answer within 30 seconds."
- **Some headers can't be set,** such as `Cookie`, `Authorization`, `Host`, `Origin` and `X-XSRF-TOKEN`: the browser and the framework must control them.
- **Extra query:** filters and paging written as `filter[status][eq]=draft&page[size]=10` go in the **Extra query** field.

To hide the **Try it** form and keep the page read-only, set `tryItOut: false`.

## Letting your team use it on staging

On your own computer, **local mode** opens the explorer without a gate. Anywhere else, nobody can open it until your app binds a **gate**: a small function that answers yes or no for each visitor. Bind the usual one, `permissionGate()`, in your app's provider:

```ts title="app/providers/app.provider.ts"
import { ApiExplorerGateToken, permissionGate } from '@strutvane/api-explorer/provider'
import { type Application, ServiceProvider } from '@strutvane/framework'

export class AppServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.container.value(ApiExplorerGateToken, permissionGate())
  }

  override boot(_app: Application): void {
    // nothing to do here for the explorer
  }
}
```

`permissionGate()` lets in a signed-in **platform** user (someone not acting inside a team) whom your permissions grant `api-explorer.view` **by its exact name**. Give that permission to a role of its own in `config/auth.ts`:

```ts title="config/auth.ts (excerpt)"
  roles: {
    // the admin and member roles are unchanged
    developer: {
      scope: 'global',
      permissions: ['api-explorer.view'],
    },
  },
```

**What you'll see:** after a restart, a user with the `developer` role opens the explorer; everyone else gets your app's normal 404.

Wildcards don't count, so a developer tool only reaches the people you chose. The gate also asks for two made-up permissions next to the real one. If either is allowed, the person's grant is a wildcard (`*`, `api-explorer.*`, `*.view`), and the gate refuses, **even when `api-explorer.view` is listed too**. That's why the example uses a separate role instead of adding the permission to `admin`, whose list starts with `*`. For the same reason, the person must use an account that holds only wildcard-free roles: an account with both `developer` and `admin` is still refused. To let your administrators in anyway, bind your own gate instead (see the table below), or, since api-explorer 0.1.2, keep `*` away from the explorer with `@strutvane/auth`'s `wildcardExclude` and grant the permission by name:

```ts title="config/auth.ts (excerpt)"
roles: {
  admin: { scope: 'global', permissions: ['*', 'api-explorer.view'] },
},
wildcardExclude: ['api-explorer'],
```

Keep any names your `wildcardExclude` list already has. When the gate refuses someone who holds the permission only through a wildcard, it logs one warning saying why and how to fix it.

A permission provider that matches patterns inside a part of the name (`api-explorer.v*`) or by regular expression can't be detected this way, so with such a provider, grant the exact permission.

Other ways to bind a gate:

| Gate | Who gets in |
|---|---|
| `permissionGate()` | Platform users with exactly `api-explorer.view` |
| `permissionGate({ tenants: true })` | The same, plus people acting inside a team who hold the grant (for example an integrator on a customer's team) |
| `permissionGate({ permission: 'debug.view' })` | Platform users with exactly `debug.view` |
| Your own function, `(context) => boolean \| Promise<boolean>` | Whoever it returns `true` for. It gets `actor` (the signed-in user, or `null`), `ip` and `permissions` |

Only `true` admits; a gate that throws counts as "no". Once a gate is bound, local mode no longer applies, even on your own computer. See [Authorization](../authorization/) for roles and permissions.

## Configuration

`config/api-explorer.ts` holds the settings. The installer writes the first eight; the last three keep their defaults unless you add them:

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `API_EXPLORER_ENABLED`, else `false` | Serve the explorer |
| `allowProduction` | `API_EXPLORER_ALLOW_PRODUCTION`, else `false` | Allow `enabled` when `APP_ENV` isn't a development environment |
| `path` | `/_strutvane/api-explorer` | Where the page lives. It may not be, contain or sit inside `apiPrefix`, `specPath` or `manifestPath`, because the explorer answers everything under its path |
| `local` | `true` | Local mode: open without a gate on your own computer (see [Safe by default](#safe-by-default)) |
| `source` | `auto` | `auto`, `openapi` or `routes` ([above](#where-the-operations-come-from)) |
| `specPath` | `/openapi.json` | Your app's OpenAPI document, for the `openapi` source |
| `apiPrefix` | `/api` | The `apiPrefix` your app's routing uses; the `routes` source lists only routes under it |
| `tryItOut` | `true` | Show the **Try it** form |
| `manifestPath` | `/.well-known/strutvane.json` | The per-user manifest the page reads to hide operations |
| `maxSpecBytes` | 5 MiB (`5242880`) | The largest OpenAPI document the page reads, from 64 KiB to 50 MiB |
| `maxResponseBytes` | 1 MiB (`1048576`) | The most response bytes **Try it** shows, from 1 KiB to 16 MiB |

| `.env` key | Written as | What it does |
|---|---|---|
| `API_EXPLORER_ENABLED` | `false` | Serve the API explorer page (development only) |
| `API_EXPLORER_ALLOW_PRODUCTION` | `false` | Let `API_EXPLORER_ENABLED` work when `APP_ENV=production`. Keep it `false` |

`specPath`, `manifestPath` and `apiPrefix` must be plain paths on your own site: a scheme, `//host`, `..` or a query is refused, so a setting can never point the page at another site. An unknown setting or a wrong value stops the app at start-up with `api_explorer_invalid_config`, naming the setting. While `enabled` is `false`, it only logs a warning, so a typo never breaks an app that doesn't use the explorer.

## The endpoints

Everything lives under `path`, answers only `GET` and `HEAD`, and is behind the explorer's access check:

| Request | Answer |
|---|---|
| `GET /_strutvane/api-explorer` | The page |
| `GET /_strutvane/api-explorer/assets/app.js` and `app.css` | Its script and stylesheet |
| `GET /_strutvane/api-explorer/openapi.json` | The `routes` document; with the `openapi` source, a 404 problem with the code `api_explorer_no_document` |

Errors use the same problem format as the rest of your API. Any other method answers 405 with `Allow: GET, HEAD`:

```json
{"type":"about:blank","title":"Method not allowed","status":405,"code":"api_explorer_method_not_allowed","hint":"The explorer is read-only: use GET. Try-it-out requests go to your API, not here."}
```

An address under `path` that doesn't exist answers 404 with `api_explorer_not_found`. These answers only reach people the explorer lets in; everyone else gets your app's normal 404.

## Safe by default

The explorer lists your whole API, so every default is the careful one:

- **Off** until `API_EXPLORER_ENABLED=true`.
- **Never in production by accident.** It runs only when `APP_ENV` is `local`, `development`, `testing` or `staging`. Anything else (`production`, but also `prod`, `live` or a typo) keeps it off and logs a warning, unless you also set `API_EXPLORER_ALLOW_PRODUCTION=true`. Then it logs a warning at every start, and a gate still decides who gets in.
- **Closed.** Without a gate, only local mode opens it, and local mode needs all of these:
  - `APP_ENV=local` and `local: true`;
  - a request from your own computer (a loopback address such as `127.0.0.1`), asking for `localhost`, `127.0.0.1` or `[::1]` (any port) in its `Host` header;
  - no trusted proxies (`TRUST_PROXY` is 0) and no forwarding headers (`Forwarded`, `X-Forwarded-*`, `X-Real-IP`, `Via`);
  - an `APP_URL` that is empty or points at your own computer. Any other `APP_URL` switches local mode off at start-up, with a warning, because the app is probably reached through a proxy or tunnel.
- **Hidden when refused.** Anyone the explorer doesn't let in gets your app's normal 404, as if the address didn't exist.
- **Same site only.** A request from another website (by `Sec-Fetch-Site`, or an `Origin` that isn't the host asked for) is refused in every mode, so another site can't read the explorer through your browser.
- **Text only.** Every name, description, example and response is shown as plain text, never as HTML (Markdown isn't rendered either). The page has no inline script or style, runs under a strict Content Security Policy with Trusted Types, and loads nothing from other sites.
- **Bounded.** Documents up to `maxSpecBytes`, at most 2,000 operations, responses up to `maxResponseBytes`, and `$ref` links inside the document only, with depth and loop limits. A huge or hostile document can't freeze your browser tab.
- Every answer is `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Resource-Policy: same-origin` and `X-Robots-Tag: noindex, nofollow`, so the page isn't cached, framed or indexed.

:::danger[Never use local mode behind a proxy or tunnel]
nginx, Caddy, ngrok, Cloudflare Tunnel or a forwarded dev-container port all connect to your app from your own computer. One that passes requests on like a local browser can't be told apart from one, so local mode would open the explorer to whoever reaches it. Anywhere but a browser on the same computer, set `local: false` and bind a gate.
:::

In **Docker mode**, local mode doesn't open the explorer to your browser: requests reach the container from Docker's network, not from a loopback address. Bind a gate and sign in instead.

:::caution[Limits of 0.1]
- The `routes` source describes no request or response bodies, apart from the fields of resource routes. Full schemas need an OpenAPI document from your app, which apps made with `npm create strutvane` don't serve yet.
- Routes your packages answer outside the route table, such as `/api/auth/*`, aren't listed by the `routes` source.
- `apiPrefix` isn't read from your app: keep it equal to the prefix your routing uses.
- Not in 0.1: code samples, trying calls with a bearer token, Markdown in descriptions, YAML documents or `$ref` links to other files, comparing API versions, and a page in the admin.
:::

## Removing the explorer

```bash
node strut remove api-explorer
```

**What you'll see:** the provider removed from `bootstrap/providers.ts`, `apiExplorer` removed from `config/index.ts`, and both `.env` keys removed. `config/api-explorer.ts` is kept, with this message:

```text
Kept config/api-explorer.ts. Remove it yourself if you no longer need it.
```

If you bound a gate, also delete the `ApiExplorerGateToken` line and its import from your provider, or `npm run typecheck` fails once the package is gone.

## Common mistakes

### The explorer address answers 404

**Why:** the explorer is off, or it didn't let you in. A refused visitor gets your app's normal 404 on purpose, so nobody can tell the explorer is there.

**Fix:** set both keys, restart `npm run dev`, and open the page at `localhost` on your own computer. On a shared server, bind a gate ([above](#letting-your-team-use-it-on-staging)).

```ini title=".env"
APP_ENV=local
API_EXPLORER_ENABLED=true
```

If it still answers 404 on your own computer, look at the start-up log for this warning:

```text
api-explorer: local mode is off, because APP_URL is not a loopback address
```

Set `APP_URL=http://localhost:3000` if this really is your own computer, or bind a gate.

### The app logs "not started, APP_ENV is not a development environment"

```text
api-explorer: not started, APP_ENV is not a development environment
```

**Why:** `APP_ENV` isn't `local`, `development`, `testing` or `staging`, so the explorer stays off.

**Fix:** use one of those values. Only if you really mean production, set `API_EXPLORER_ALLOW_PRODUCTION=true` as well, and bind a gate first.

### I'm an admin, and I still get 404 with `permissionGate()`

**Why:** your role holds a wildcard such as `*`. `permissionGate()` refuses wildcard grants, even when `api-explorer.view` is listed next to them, so a developer tool is never handed out by accident.

**Fix:** grant `api-explorer.view` through a role without wildcards, as in [Letting your team use it on staging](#letting-your-team-use-it-on-staging), and have the people who need the explorer use an account that holds only roles without wildcards. Or bind your own gate, for example `({ actor }) => actor?.roles.includes('developer') === true`.

```ts title="config/auth.ts (excerpt)"
    developer: {
      scope: 'global',
      permissions: ['api-explorer.view'],
    },
```

### The page says `/openapi.json answered 404`

```text
/openapi.json answered 404: the app does not serve it. Set source to "routes" (or "auto") in config/api-explorer.ts to build one from the route table.
```

**Why:** `source` is `openapi`, but your app serves no OpenAPI document at `specPath`.

**Fix:** let the explorer build one from your routes:

```ts title="config/api-explorer.ts (excerpt)"
  source: 'auto',
```

### Try it answers 419

```text
No XSRF-TOKEN cookie: a signed-in request may be refused with 419 (sign in through the app first).
```

**Why:** `POST`, `PUT`, `PATCH` and `DELETE` need the framework's CSRF token, which comes from the `XSRF-TOKEN` cookie your app sets when you sign in. Without it, the framework refuses the call with 419.

**Fix:** sign in to your app in the same browser, at the same address (`localhost` and `127.0.0.1` count as different sites), reload the explorer, and send again.

## Links

- npm: [@strutvane/api-explorer](https://www.npmjs.com/package/@strutvane/api-explorer)
- Repository: [vishwajit-vm/strutvane-api-explorer](https://github.com/vishwajit-vm/strutvane-api-explorer)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-api-explorer/blob/main/CHANGELOG.md)

## Next steps

- [Authorization](../authorization/): roles and permissions, which decide who opens the explorer and what every call may do.
- [CSRF Protection](../csrf/): the check every **Try it** write passes through.
- [Inspector](../inspector/): see the SQL and exceptions behind each call you send.
- [@strutvane/api-explorer](../packages/api-explorer/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.5 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.4 (2027-01-01)

- `node strut add api-explorer` now registers its provider and config file in apps made by `npm create strutvane`. Before, you had to add both by hand.

### 0.1.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.2 (2026-12-31)

- An admin whose role holds `*` can open the explorer once `config/auth.ts` lists `api-explorer` in `wildcardExclude` and the role is granted `api-explorer.view` by name.
- When the gate still refuses someone because of a wildcard, the log says why and how to fix it, instead of a bare 404.

### 0.1.1 (2026-12-31)

- README only: it now explains why a wildcard grant such as `*` doesn't open the explorer, and the two ways in. The package itself didn't change.

### 0.1.0 (2026-12-28)

- First release: the explorer page, tries with your own session, operations hidden per person, off by default.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-api-explorer/blob/main/CHANGELOG.md).
