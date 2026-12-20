---
title: Error Handling
description: What happens when your code throws. The developer error page with "Copy as Markdown for AI", the JSON debug member, plain 500s with a reference id in production, 503 with Retry-After when the database is busy, which errors are logged, and how to customise it all.
---

Sooner or later some code throws an error. Don't worry: Strutvane catches every error thrown while handling a request and decides two things for you:

1. **What to send** to the client: a helpful page while you develop, a safe and plain answer in production.
2. **What to log:** real bugs, with a reference id, but never expected errors like "not found".

You don't have to set anything up. This page shows what you'll see, and how to change it.

:::tip[In short]
In local development with `APP_DEBUG=true`, a bug shows the developer error page, with a **Copy as Markdown for AI** button.
In production, the client gets a plain 500 with a reference id (`traceId`), and the full error goes to your log under the same id.
:::

## The smallest example

A route with a bug:

```ts title="app/http/controllers/diagnostics.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'

export class DiagnosticsController extends Controller {
  boom(_ctx: HttpContext): Response {
    throw new TypeError('Cannot read properties of undefined (reading "title")')
  }
}
```

```ts title="routes/web.ts"
Route.get('/diagnostics/boom', [DiagnosticsController, 'boom']).name('diagnostics.boom'),
```

Open `http://localhost:3000/diagnostics/boom` in your browser with this in `.env`:

```ini title=".env"
APP_ENV=local
APP_DEBUG=true
```

**What you'll see:** the **developer error page**, with

- a header with `TypeError` and the message;
- the **exact line** in your file that threw (`app/http/controllers/diagnostics.controller.ts:5`), with the code around it;
- the stack (the chain of calls that led there), your app's frames only;
- the request: method, URL and headers, with credentials masked;
- a **Copy as Markdown for AI** button.

## The three behaviours

| What was thrown | Logged? | Local/testing + `APP_DEBUG=true` | Production (or `APP_DEBUG=false`) |
|---|---|---|---|
| An HTTP error (`NotFoundError`, `ForbiddenError`, `ValidationError`…) | **No** (it's expected) | problem+json | problem+json |
| Anything else (a bug), for a browser | **Yes**, with a reference id | The developer error page | A plain 500 problem with the reference id |
| Anything else (a bug), for an API client | **Yes**, with a reference id | problem+json with a `debug` member | A plain 500 problem with the reference id |

"For a browser" or "for an API client" is decided by `ctx.wantsJson()`: paths under your API prefix (`/api/...`) and requests whose `Accept` header mentions JSON get JSON.

### A page that doesn't exist, in a browser

Since framework 0.5.7, one 404 is HTML instead of JSON: when a **browser opens** a page that doesn't exist. That's a `GET` or `HEAD` request whose `Accept` header has `text/html` and no `json`, outside your API prefix. It gets a small HTML page with the status, the title and the trace id, and nothing else: no script, and a strict Content Security Policy of its own.

```bash
curl -i http://localhost:3000/no-such-page -H "Accept: text/html"
```

**What you'll see** (something like this):

```text
HTTP/1.1 404 Not Found
content-type: text/html; charset=utf-8
vary: Accept

<!doctype html>
…
<title>404 | Not found</title>
…
```

Everything else keeps getting problem+json: the API (`/api/...`), `fetch()` calls that ask for JSON, scripts and other clients. Because the same URL can now answer either way, every `GET` and `HEAD` 404 carries `Vary: Accept`, so a cache never hands the HTML page to an API client. API-only apps get the same page, so someone who opens a wrong link in a browser sees a page instead of a JSON document. (Pages in your own design are still to come; see [Not yet available](#not-yet-available).)

The API prefix is matched on the decoded path, so `/%61pi/…` counts as `/api/…`.

A **server error you throw on purpose** (`ServiceUnavailableError`, status 503) is logged too, because something on the server side needs attention. The one exception is maintenance mode's 503 (`node strut down`): that's a state you chose, not a fault, so it isn't logged as an error.

## The developer error page

Shown only when **both** are true:

```ini title=".env"
APP_DEBUG=true
APP_ENV=local     # or testing
```

It's built to be safe even on your machine:

- `Authorization`, `Cookie`, `X-CSRF-TOKEN`, `X-API-Key` and similar headers show `[redacted]`;
- query parameters named like `token`, `password`, `secret`, `key`, `signature` or `code` are masked;
- the request **body is never shown**;
- only **your app's own files** are quoted, never `node_modules` or the framework;
- everything is HTML-escaped, and the page's single script (the copy button) is locked down by a Content Security Policy, so an error message containing `<script>` can't run.

### Copy as Markdown for AI

The button copies the whole report as Markdown, ready to paste into an AI assistant or a GitHub issue. Something like this:

````markdown
# TypeError: Cannot read properties of undefined (reading "title")

- **Request:** GET http://localhost:3000/diagnostics/boom
- **Route:** diagnostics.boom
- **Environment:** local, Node v24.21.0

## `app/http/controllers/diagnostics.controller.ts:5` in `DiagnosticsController.boom`

```ts
     3 | export class DiagnosticsController extends Controller {
     4 |   boom(_ctx: HttpContext): Response {
>    5 |     throw new TypeError('Cannot read properties of undefined (reading "title")')
     6 |   }
     7 | }
```

## Stack (your app only)

- DiagnosticsController.boom (app/http/controllers/diagnostics.controller.ts:5:11)

## Request headers (credentials redacted, body never included)

- accept: text/html
- cookie: [redacted]
````

The Markdown is redacted exactly like the page.

## API errors in development: the `debug` member

When an API client hits a bug in local debug mode, it gets problem+json with an extra `debug` member:

```bash
curl -H "Accept: application/json" http://localhost:3000/diagnostics/boom
```

**What you'll see** (something like this):

```json
{
  "type": "https://strutvane.dev/errors/internal-error",
  "title": "Something went wrong",
  "status": 500,
  "code": "internal_error",
  "detail": "An unexpected error happened. Please try again, and contact support with the reference code if it keeps happening.",
  "traceId": "01JD8Q…",
  "instance": "/diagnostics/boom",
  "debug": {
    "exception": "TypeError",
    "message": "Cannot read properties of undefined (reading \"title\")",
    "at": "app/http/controllers/diagnostics.controller.ts:5",
    "route": "diagnostics.boom",
    "frames": ["DiagnosticsController.boom (app/http/controllers/diagnostics.controller.ts:5:11)"]
  }
}
```

## Production: a plain 500 with a reference id

With `APP_ENV=production` (whatever `APP_DEBUG` says), the client learns nothing about your code:

```json
{
  "type": "https://strutvane.dev/errors/internal-error",
  "title": "Something went wrong",
  "status": 500,
  "code": "internal_error",
  "detail": "An unexpected error happened. Please try again, and contact support with the reference code if it keeps happening.",
  "traceId": "01JD8Q…",
  "instance": "/diagnostics/boom"
}
```

The **reference id** is the request id: the problem's `traceId`, the `X-Request-Id` response header and the `traceId` of the log line are the same value. So when someone quotes it, support can find the full error in seconds. The log records the **route template** (`/posts/{post:slug}`) and the path, never the query string, because queries can carry tokens.

### The `APP_DEBUG` safety net

If `APP_DEBUG=true` is left on with `APP_ENV=production`, the app **refuses to start**: failing closed is safer than a debug page on the internet. To start anyway for a short, deliberate investigation, pass `--force-debug` to `node strut start`.

Even then, the debug page itself only ever appears in `local` and `testing`; production errors stay plain.

## A busy database: 503 with `Retry-After`

Sometimes the database is briefly out of reach: every connection in the pool is busy, a query timed out, a lock was waiting, the server restarted, or two transactions deadlocked. Retrying the same request a moment later would work, so Strutvane answers **503** instead of a 500 that says "the app is broken":

```text
HTTP/1.1 503 Service Unavailable
retry-after: 2
content-type: application/problem+json

{"type":"https://strutvane.dev/errors/service-unavailable","title":"Temporarily unavailable","status":503,"code":"service_unavailable","detail":"The service is temporarily unavailable. Your changes are kept; please try again shortly.","traceId":"…","instance":"/api/posts/7"}
```

This works the same on PostgreSQL, MySQL, MariaDB and SQLite (where it means "database busy or locked"). The driver's own message goes only to your server log. Real mistakes (a typo in SQL, a missing permission, an unknown host) stay a 500, because retrying won't fix them.

A client can wait the `Retry-After` number of seconds and try again.

## Customising: `withExceptions()`

All customisation lives in `bootstrap/app.ts`.

### Render one error type your own way

```ts title="app/errors/payment-declined.ts"
/** The payment provider said no. Expected, not a bug. */
export class PaymentDeclined extends Error {
  override readonly name = 'PaymentDeclined'
}
```

```ts title="bootstrap/app.ts"
// …inside Application.configure(…):
  .withExceptions((exceptions) => {
    exceptions.render(PaymentDeclined, (error) => Response.json({ declined: true, reason: error.message }, { status: 402 }))
  })
```

**What you'll see** when a controller throws `new PaymentDeclined('Card expired')`:

```json
{ "declined": true, "reason": "Card expired" }
```

A renderer receives the error and some facts about the request (`info.request`, `info.requestId`, `info.wantsJson`, `info.route`). Return `undefined` to fall back to the default rendering. A renderer that throws is logged and skipped.

### Don't log expected errors

```ts
exceptions.dontReport(PaymentDeclined)
```

HTTP errors (401, 403, 404, 422, 429…) are never logged anyway.

### Send errors to a tracker

```ts
exceptions.report((error, info) => tracker.capture(error, { requestId: info?.requestId }))
```

Return `false` from a reporter to stop the default logging for that error.

### Quieter logs: `throttle()`

When one bug is hit by every request, the log fills with the same error. Throttling logs identical reports (same class, message and first line of your code) at most once per window, and the next report after the window says how many were left out:

```ts
exceptions.throttle({ windowSeconds: 60 })
```

### Decide when errors are JSON

The default is "the client wants JSON". Change it, for example to also send JSON for a webhook path:

```ts
exceptions.shouldRenderJsonWhen((info) => info.wantsJson || new URL(info.request.url).pathname.startsWith('/hooks/'))
```

### Several rules together

All of these can live in one `withExceptions()` call:

```ts title="bootstrap/app.ts"
import { dirname } from 'node:path'
import { Application } from '@strutvane/framework'
import { PaymentDeclined } from '../app/errors/payment-declined.ts'
import config from '../config/index.ts'
import api from '../routes/api.ts'
import web from '../routes/web.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withConfig(config)
  .withProviders(providers)
  .withRouting({ web, api, apiPrefix: '/api', health: '/up' })
  .withExceptions((exceptions) => {
    exceptions.dontReport(PaymentDeclined)
    exceptions.render(PaymentDeclined, (error, info) =>
      info.wantsJson ? Response.json({ declined: true, reason: error.message }, { status: 402 }) : undefined,
    )
    exceptions.throttle({ windowSeconds: 60 })
  })
  .create()
```

**What you'll see:** an API client gets `402` with your JSON; anything else falls back to the default answer (because the renderer returned `undefined`); nothing is logged for a declined payment.

### Which error should I throw?

The classes come from `@strutvane/framework/core`:

| Situation | Throw | Logged? |
|---|---|---|
| The record or page doesn't exist | `NotFoundError` | No |
| Not signed in | `UnauthenticatedError` | No |
| Signed in but not allowed | `ForbiddenError` | No |
| Bad input | `ValidationError([{ path: ['title'], code: 'too_small' }])` | No |
| A business rule said no | `DomainError('invoice_already_paid')` | No |
| A conflict with the current state | `ConflictError('slug_taken')` | No |
| Try again in a moment | `ServiceUnavailableError(5)` | **Yes** |
| Something that should never happen | let it throw (a plain `Error`) | **Yes**, with a reference id |
| An expected failure from a partner | your own error class + `dontReport()` + `render()` | Only if you want |

## Not yet available

:::caution[Not yet available]
These are planned and not built in 0.5:

- **A docs page for every error code**, linked from the problem's `type`.
- **"Why was this denied?" in development**: a `403` that names the policy rule that said no.
- **Your own error pages for browsers**: a 404 or 500 page in your design.
:::

## Errors before the app starts

Mistakes in your setup (a bad `.env` value, a typo in a middleware alias, a missing binding) are caught **when the app boots**, so they show up in `npm run dev`, `node strut …` and your tests, before any request. They print a message and a fix, with no stack trace. Something like:

```text
✖ The app can't start: 1 environment variable needs attention.
  - APP_DEBUG must be true or false (got "yes") (read in config/app.ts)
```

## Common mistakes

### I see a plain 500 locally instead of the error page

**Why:** one of the two conditions is missing.

**Fix:** set both in `.env`, then restart:

```ini title=".env"
APP_ENV=local
APP_DEBUG=true
```

### The app won't start in production: "APP_DEBUG"

```text
The app refuses to start: APP_DEBUG=true with APP_ENV=production.
→ Set APP_DEBUG=false in the production environment. To start anyway for a short investigation, pass --force-debug (debug pages stay off in production either way).
```

**Why:** the app refuses to start so the debug page can never reach the internet.

**Fix:** set `APP_DEBUG=false` in the server's environment:

```ini title=".env"
APP_DEBUG=false
```

### A user reports an error and quotes a reference id

**Why:** in production, a bug answers a plain 500 that names only a reference id; the details are in your log, under the same id.

**Fix:** search the log for the id to find the exception, the route template and the stack:

```bash
node strut log:tail --grep=01JD8Q --no-follow
```

### My 404 is logged as an error

**Why:** you threw a plain `Error('not found')`, which counts as a bug.

**Fix:** throw the HTTP error:

```ts
import { NotFoundError } from '@strutvane/framework/core'

throw new NotFoundError('report')
```

### My API answers 503 under load

**Why:** the database is busy (every pool connection in use, or locks waiting), so requests can't get through in time. Don't worry: nothing was half-saved; the request can be retried.

**Fix:** have clients wait the `Retry-After` seconds and retry, and look at why the database is busy: slow queries, long transactions, or a pool that's too small for your traffic.

### The error page shows no code from my app

**Why:** the error was thrown inside a package and the stack never passed through your files (the page then says `No source from your app is in this stack.`).

**Fix:** use **Copy as Markdown for AI** and read the route shown in the report; the first call from your code is usually one step before it.

## Next steps

- [Responses](../responses/): throwing HTTP errors on purpose.
- [Configuration](../configuration/): `APP_ENV` and `APP_DEBUG`.
- [Logging](../logging/): where the error log goes.
