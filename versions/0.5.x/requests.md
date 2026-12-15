---
title: Requests
description: "Read everything about the current request from one object, ctx: path parameters, the query string, the JSON body, headers, the signed-in user and bound models, plus the 400, 413 and 415 errors you get for bad bodies."
---

Every controller action, middleware and closure route receives one argument: **`ctx`**, the **HTTP context**. It holds everything about the current request: the URL, the parameters, the body, the headers, the signed-in user and the records found by route model binding.

:::tip[In short]
Everything about a request is on `ctx`: `ctx.param('post')`, `ctx.query.get('page')`, `await ctx.body()`, `ctx.user`.
The body arrives as `unknown` on purpose. Pass it through a [form request](../validation/) before you trust it.
:::

## The smallest example

```ts title="routes/api.ts"
Route.get('/echo/{word}', (ctx) =>
  ctx.json({ word: ctx.param('word'), shout: ctx.query.get('shout') === 'yes', method: ctx.method }),
),
```

```bash
curl "http://localhost:3000/api/echo/hello?shout=yes"
```

**What you'll see:**

```json
{ "word": "hello", "shout": true, "method": "GET" }
```

## Everything on `ctx`

| Property or method | Type | What it is |
|---|---|---|
| `ctx.request` | `Request` | The raw Web-standard request |
| `ctx.url` | `URL` | The parsed URL |
| `ctx.method` | `string` | `GET`, `POST`… (upper case) |
| `ctx.query` | `URLSearchParams` | The query string |
| `ctx.params` | `Record<string, string>` | All path parameters, as text |
| `ctx.param(name)` | `string` | One path parameter |
| `ctx.body()` | `Promise<unknown>` | The JSON body, parsed once |
| `ctx.user` | your user type `\| null` | The signed-in user, or `null` |
| `ctx.requireUser()` | your user type | The user, or a `401` |
| `ctx.model(Post)` | `Post` | The record bound from the route |
| `ctx.wantsJson()` | `boolean` | Does the client want JSON? |
| `ctx.ip` | `string` | The client address |
| `ctx.route` | `{ name, method, uri, action }` | The matched route |

## Path parameters: `ctx.param()`

```ts title="routes/api.ts"
Route.get('/reports/{year}/{month}', (ctx) =>
  ctx.json({ year: Number(ctx.param('year')), month: Number(ctx.param('month')) }),
),
```

**What you'll see:** `GET /api/reports/2026/11` → `{ "year": 2026, "month": 11 }`.

Parameters are always **text**, so convert them yourself (`Number(...)`). Asking for a parameter the route doesn't have is a programming mistake, so it throws (see [Common mistakes](#common-mistakes)).

## The query string: `ctx.query`

`ctx.query` is a standard `URLSearchParams`:

```ts
const page = Number(ctx.query.get('page') ?? '1')          // ?page=2 → 2
const tags = ctx.query.getAll('tag')                       // ?tag=a&tag=b → ['a', 'b']
const hasDrafts = ctx.query.has('drafts')                  // ?drafts → true
```

## Headers

Read any header from the raw request:

```ts
const version = ctx.request.headers.get('x-client-version')   // string | null
```

Header names are case-insensitive, so `X-Client-Version` and `x-client-version` are the same header.

## The JSON body: `ctx.body()`

```ts title="app/http/controllers/note.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'

export class NoteController extends Controller {
  async store(ctx: HttpContext): Promise<Response> {
    const body = await ctx.body()                       // unknown: validate before you trust it
    return ctx.json({ received: body }, 201)
  }
}
```

```bash
curl -X POST http://localhost:3000/api/notes \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"text":"Buy milk"}'
```

**What you'll see:**

```json
{ "received": { "text": "Buy milk" } }
```

The body is typed `unknown` on purpose: it came from outside. Use a [form request](../validation/) to turn it into checked, typed values. Calling `ctx.body()` twice is fine; it's parsed once and kept.

### What can go wrong with a body

`ctx.body()` refuses bad bodies with a clear problem+json response:

| Problem | Status | `code` | `detail` |
|---|---|---|---|
| `Content-Type` isn't `application/json` | **415** | `unsupported_media_type` | `Send the request body as application/json.` |
| The JSON doesn't parse | **400** | `invalid_json` | `The request body is not valid JSON. Check for trailing commas and unquoted keys.` |
| Bigger than 1 MiB | **413** | `payload_too_large` | (title `Request too large`) |
| Nested more than 32 levels deep | **413** | `json_too_deep` | `The request body is nested deeper than this server accepts.` |
| More than 1,000 keys in total | **413** | `json_too_many_keys` | `The request body has more keys than this server accepts.` |
| A `__proto__` key or a `constructor.prototype` object (a known attack) | **400** | `forbidden_json_key` | `The request body contains a "__proto__" key or a "constructor.prototype" object, which is never accepted.` |

The size limit holds even when `Content-Length` is missing or wrong: bytes are counted as they arrive, and reading stops at the limit. Change the limits for the whole app in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.limits({ maxBytes: 5 * 1024 * 1024, maxDepth: 64, maxKeys: 5000 })
  })
```

**Why such limits?** A huge or deeply nested body can keep the server busy for seconds; these limits stop that. The `__proto__` check stops **prototype pollution**, a trick that changes every object in your app through one crafted key.

`ctx.body()` reads JSON only. Uploads (checked by their content, not their file name) are covered on [File Storage](../storage/).

## Validating input: form requests

Never use the raw body directly. A **form request** is a small class that says what a valid body looks like, and turns `unknown` into typed, checked values (or a `422` listing every problem). The examples use Zod, a popular schema library; add it with `npm install zod`.

```ts title="app/http/requests/note.request.ts"
import { FormRequest } from '@strutvane/framework'
import { z } from 'zod'

const schema = z.object({ text: z.string().trim().min(1).max(500) })

export class StoreNoteRequest extends FormRequest<z.infer<typeof schema>> {
  rules() {
    return schema
  }
}
```

```ts title="app/http/controllers/note.controller.ts"
import { Controller, type HttpContext } from '@strutvane/framework'
import { StoreNoteRequest } from '../requests/note.request.ts'

export class NoteController extends Controller {
  async store(ctx: HttpContext): Promise<Response> {
    const input = await new StoreNoteRequest().validate(ctx)   // { text: string }
    return ctx.json({ data: input }, 201)
  }
}
```

**What you'll see** for `{"text":"","pinned":true}`: a `422` with one issue for `text`. Once `text` is valid, `pinned` is refused as an `unknown_field`, because fields the schema doesn't list are always rejected. A form request can also say who may send it (`authorize(ctx)`) and tidy input first (`prepareForValidation`). Every option is on [Validation](../validation/).

`node strut make:rule` writes a reusable rule of your own. Live validation in the browser with the same rules is on [Precognition](../precognition/).

## Cookies, the session and request details

| Read | Gives you |
|---|---|
| `ctx.cookie('theme')` | One cookie's value, or `undefined` |
| `ctx.sessionId()` | The session cookie's id, or `undefined`. Always `undefined` when the request carries a `Bearer` token: a token request is never also a cookie session |
| `ctx.method` | `'GET'`, `'POST'`… (upper case) |
| `ctx.url` | The full URL, parsed (`ctx.url.pathname`, `ctx.url.searchParams`) |
| `ctx.params` | Every path parameter as text, before model binding |
| `ctx.route` | The matched route: `{ name, method, uri, action }`, for logging |
| `ctx.nonce` | This response's CSP nonce, for inline `<script nonce="…">` |
| `ctx.request` | The raw Web-standard `Request`, when you need something else |

Sessions themselves (who is signed in, and for how long) are run by `@strutvane/auth`. The React UI keeps form state in the browser, so it needs no flash data or "old input". See [Session](../session/).

## The signed-in user: `ctx.user` and `ctx.requireUser()`

`@strutvane/auth` works out who is signed in for every request and puts them on `ctx.user`. For a guest it's `null`:

```ts title="routes/api.ts"
Route.get('/greeting', (ctx) =>
  ctx.json({ message: ctx.user === null ? 'Hello, guest' : `Hello, ${ctx.user.name}` }),
).middleware('auth:optional'),
```

**What you'll see:** `{ "message": "Hello, guest" }` without signing in, and your name once you have.

`ctx.requireUser()` returns the user, or stops the request with `401` when nobody is signed in. Use it in actions that only make sense with a user:

```ts
const author = ctx.requireUser()      // typed as your user model, never null
```

`ctx.user` is typed as **your** user model, so `ctx.user?.is_admin` is checked by the compiler. Declare it once in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
import type { User } from '../app/models/user.ts'

declare module '@strutvane/framework' {
  interface UserRegistry { user: User }
}
```

## Bound models: `ctx.model()`

When a route has `{post}` and `post` is bound to `Post` in `withRouting({ bindings })`, the record is looked up before your action runs:

```ts title="app/http/controllers/post.controller.ts"
// inside PostController
show(ctx: HttpContext): Response {
  const post = ctx.model(Post)          // typed as Post; a missing post was already a 404
  return ctx.json({ data: post })
}
```

With two models in one path, pass the parameter name:

```ts
// /authors/{author}/posts/{post}
const author = ctx.model(Author, 'author')
const post = ctx.model(Post, 'post')
```

## Does the client want JSON? `ctx.wantsJson()`

`true` for any path under your API prefix (`/api/...`), or when the `Accept` header mentions JSON. The error handler uses it to choose between a problem+json body and an HTML error page, and you can use it too:

```ts
return ctx.wantsJson() ? ctx.json({ data: post }) : ctx.html(`<h1>${post.title}</h1>`)
```

## The client address: `ctx.ip`

`ctx.ip` is the address the server saw on the connection. Headers like `X-Forwarded-For` are **not** trusted by default, because any client can send them.

Behind a load balancer or reverse proxy, the connection comes from the proxy, so every user would share its address (and one rate-limit bucket). Tell Strutvane which proxies to believe:

```ts title="bootstrap/app.ts"
// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.trustProxies({ at: ['10.0.0.0/8'] })   // your load balancer's network
  })
```

**What you'll see:** for requests that arrive **from** those addresses, `ctx.ip` becomes the real client from `X-Forwarded-For`, and HTTPS and the host are read from `X-Forwarded-Proto` and `X-Forwarded-Host`. The same headers from anyone else are still ignored. You can also set `TRUST_PROXY` in `.env` to the number of proxies in front of the app. See [Security Features](../security/).

## Common mistakes

### "The route … has no {…} parameter"

```text
The route "/api/posts/{post:slug}" has no {id} parameter.
→ Parameters here: post.
```

**Why:** the name in `ctx.param()` doesn't match the name in the route path.

**Fix:** use the name from the path:

```ts
ctx.param('post')
```

### "No Post is bound on route …"

```text
No Post is bound on route "/api/posts/{slug}" (bound parameters: none).
→ Add {post} to the route path and register the model in withRouting({ bindings }).
```

**Why:** `ctx.model(Post)` looked for a record, but the route never bound one.

**Fix:** name the parameter after the binding (`{post}` or `{post:slug}`) and register it:

```ts title="bootstrap/app.ts"
.withRouting({ web, api, apiPrefix: '/api', health: '/up', bindings: { post: Post } })
```

### 415 when I post a form

```json
{ "status": 415, "code": "unsupported_media_type", "detail": "Send the request body as application/json." }
```

**Why:** `ctx.body()` reads JSON, and the request said it was something else.

**Fix:** send JSON with the right header:

```bash
curl -X POST http://localhost:3000/api/notes -H "Content-Type: application/json" -d '{"text":"Buy milk"}'
```

### `ctx.user` is always `null`

**Why:** nobody is signed in on this request: no session cookie and no API token arrived, or `@strutvane/auth` isn't installed.

**Fix:** sign in first (or send `Authorization: Bearer <token>`), and add `auth` to routes that need a user, so guests get a clear 401:

```ts
Route.get('/me', (ctx) => ctx.json({ data: ctx.requireUser() })).middleware('auth'),
```

### 413 "json_too_deep" on a big import

**Why:** the body nests deeper than 32 levels or has more than 1,000 keys, the default limits.

**Fix:** raise them for the app, or better, send big imports as a file upload or in batches:

```ts
middleware.limits({ maxDepth: 64, maxKeys: 20000 })
```

### Everyone has the same `ctx.ip` in production

**Why:** the app runs behind a proxy and every connection comes from it.

**Fix:** trust your proxy's network in `bootstrap/app.ts`:

```ts
middleware.trustProxies({ at: ['10.0.0.0/8'] })
```

### Windows: my JSON body arrives broken

**Why:** in PowerShell and cmd, single quotes don't protect the JSON the way they do in bash, so the quotes inside it get lost.

**Fix:** use `curl.exe` and put the body in a file:

```powershell
'{"text":"Buy milk"}' | Out-File -Encoding utf8 body.json
curl.exe -X POST http://localhost:3000/api/notes -H "Content-Type: application/json" --data-binary "@body.json"
```

## Next steps

- [Validation](../validation/): turn `ctx.body()` into checked, typed values.
- [Responses](../responses/): what to send back.
- [Routing](../routing/): parameters and model binding.
