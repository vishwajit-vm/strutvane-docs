---
title: Context
description: The request context that follows every request and command through each `await` (the current app, the request id, the user and team), how it flows into log lines and queued jobs, how to add your own log values, and what to do in scripts and tests.
---

When a request comes in, many small pieces of code run for it: middleware, your controller, a model, a helper, a log call. They all need to know a few things about **this** request (which app, which user, which team, its request id) without you passing them from function to function. **Context** is that shared, per-request information.

Strutvane keeps it in Node's **`AsyncLocalStorage`**: a built-in way to attach a value to one request, so that it follows the code across every `await`, and two requests running at the same time never see each other's value.

:::tip[In short]
Inside a request or a `node strut` command, helpers like `config()`, `route()` and `Log` already know which app, user and team they're working for. You pass nothing.
In a script or a test, wrap your code in `app.run(() => …)` to give it that context.
:::

## The smallest example

You already use context every time you call a helper:

```ts title="app/http/controllers/home.controller.ts"
import { config, Controller, type HttpContext } from '@strutvane/framework'

export class HomeController extends Controller {
  async index(ctx: HttpContext): Promise<Response> {
    await new Promise((resolve) => setTimeout(resolve, 10))   // any await…
    return ctx.json({ app: config('app.name') })               // …still knows which app this is
  }
}
```

**What you'll see:** `{ "app": "My App" }`. `config()` found the app through the context, after an `await`, with no app object passed in.

## What's in the context

| Value | Set by | Used by |
|---|---|---|
| The current app (container, config, URLs) | Strutvane, around every request and command | `config()`, `route()`, `now()`, `app()`, models, [facades](../facades/) |
| The request id | Strutvane, for every request | every log line of the request, error reports (`traceId`) |
| The signed-in user | `@strutvane/auth`, for every request | every log line (as an id), policies |
| The current team | tenancy, when teams are on | the ORM's tenant scope, the cache, every log line |
| Your own log values | you, with `Log.withContext()` | every later log line of the request |

Values that are about the **request itself** (the body, the bound models, the route) live on `ctx`, the request object every action receives. Context is for what **all** code should know without being handed `ctx`.

## Context in your logs

Every log line written during a request carries its context, so you can find everything one request did:

```ts title="app/http/controllers/post.controller.ts"
import { Log } from '@strutvane/framework/facades'

Log.info('Post published', { postId: 42 })
```

**What you'll see** in `storage/logs/strutvane-2026-12-07.log` (something like this):

```text
[2026-12-07 10:22:01.123] local.INFO: Post published {"postId":42,"requestId":"01JD7Q6Y9X3V2K8M4N5P6R7S8T","actorId":"1"}
```

Add your own value for the rest of the request with `Log.withContext()`:

```ts
Log.withContext({ orderId: 'ord_123' })
Log.info('Charging the card')     // context: { orderId: 'ord_123', requestId: … }
```

Secrets are redacted from context like from everything else that's logged. See [Logging](../logging/).

## Context in queued jobs

When a request dispatches a [queued job](../queues/), the job remembers the team it was dispatched for, and the worker **restores that team** before your job runs. So the tenant scope protects the job's queries exactly as it protected the request's. `db.afterCommit()` callbacks also run in the context they were registered in (team, request context, locale), even though they run after the transaction finishes.

```ts title="app/http/controllers/report.controller.ts"
// inside a request for team Acme:
await BuildReport.dispatch({ month: '2026-11' })
// …later, in `node strut queue:work`, the job runs for team Acme too.
```

**What you'll see:** the job reads only Acme's rows, with no team id passed by hand.

## Not yet available

:::caution[Not yet available]
A `Context` object for your own values (`Context.add()`, `Context.get()`, and `addHidden()` for values code needs but logs must never show), and carrying the request id and your own values into queued jobs, are planned and not built in 0.4.
:::

Until then:

- for values your log lines need, use `Log.withContext()` (above);
- for values your code needs, pass them as arguments, or put them in a job's payload when you dispatch it.

## Outside a request: scripts and tests

A standalone script or a test isn't a request, so there's no context until you create one. Helpers then stop with a clear message:

```text
✖ config() was called outside a request or console command, so there is no current app.
→ Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

Wrap the code in `app.run()`, which sets the context for everything inside it:

```ts title="tests/feature/context.test.ts"
import { randomBytes } from 'node:crypto'
import { config } from '@strutvane/framework'
import { afterAll, beforeAll, expect, test } from 'vitest'
import app from '../../bootstrap/app.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

test('code inside app.run() sees the app', async () => {
  expect(await app.run(async () => config('app.name'))).toBeTypeOf('string')
})
```

**What you'll see** with `npm test`: the test passes. `node strut` commands get a context automatically, like requests.

## Why not a global?

A global "current user" works when one process handles one request at a time. A Node server handles many requests **at the same time**: while request A waits for the database, request B runs. A global would let B overwrite A's user in the middle of A. `AsyncLocalStorage` gives each request its own value, carried across every `await`, and it's also why two apps in one test file never see each other.

## Common mistakes

### "… was called outside a request or console command"

**Why:** the code ran at the top level of a file (when it was imported), in a timer started before the request, or in a script.

**Fix:** move it into a function that runs during a request, or wrap it:

```ts
const name = await app.run(async () => config('app.name'))
```

### My log lines from a background callback have no request id

**Why:** work started outside the request (for example from a timer created at start-up) has no request context.

**Fix:** do the work inside the request, and add what the later log lines need as context while you're still there:

```ts
Log.withContext({ importId: 'imp_42' })
Log.info('Import started')
```

### I put the user's password in the log context

**Why:** context values are written to every later log line of the request.

**Fix:** never put secrets in context. Redaction catches common secret names and patterns, but it's a safety net, not permission:

```ts
Log.withContext({ userId: user.id })   // an id, never a password or token
```

## Next steps

- [Logging](../logging/): what context looks like in log files.
- [Helpers](../helpers/): the helpers that read the current app.
- [Request Lifecycle](../lifecycle/): where the context is set.
