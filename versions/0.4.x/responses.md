---
title: Responses
description: Everything a controller action can send back. JSON with any status and headers, HTML, 204 No Content, 201 with a Location header, redirects, the Cache-Control default, and errors as RFC 9457 problem+json by throwing an HTTP error.
---

Every action ends by returning a **response**: a status code (200 OK, 201 Created, 404 Not Found…), some headers, and a body. Strutvane responses are standard Web `Response` objects, the same ones `fetch()` returns, with three friendly helpers on `ctx`.

For errors, you don't build a response at all: you **throw** an HTTP error, and Strutvane turns it into a consistent problem+json body.

:::tip[In short]
Return `ctx.json(data, status?)`, `ctx.html(markup)` or `ctx.noContent()`. To stop with an error, `throw new NotFoundError()` and the right response is built for you.
Responses for a signed-in user get `Cache-Control: no-store`, so no browser or shared cache keeps a copy of someone's data.
:::

## The smallest example

```ts title="routes/api.ts"
Route.get('/ping', (ctx) => ctx.json({ pong: true })),
```

```bash
curl -i http://localhost:3000/api/ping
```

**What you'll see:**

```text
HTTP/1.1 200 OK
content-type: application/json

{"pong":true}
```

## JSON: `ctx.json(data, status?, headers?)`

```ts
return ctx.json({ data: post })                                   // 200
return ctx.json({ data: post }, 201)                              // 201 Created
return ctx.json({ data: post }, 201, { location: route('posts.show', { post }) })
return ctx.json({ queued: true }, 202, { 'retry-after': '30' })
```

`content-type: application/json` is always set for you. Models are turned into JSON through their `toJSON()`, so **hidden columns** (like `password` or `api_token`) never appear.

### Created: 201 with `Location`

When you create something, answer `201` and say where it lives:

```ts title="app/http/controllers/note.controller.ts"
// inside NoteController
async store(ctx: HttpContext): Promise<Response> {
  const input = await new StoreNoteRequest().validate(ctx)
  const note = await Note.create(input)
  return ctx.json({ data: note }, 201, { location: route('notes.show', { note }) })
}
```

**What you'll see:**

```text
HTTP/1.1 201 Created
location: /api/notes/12
content-type: application/json

{"data":{"id":12,"text":"Buy milk", …}}
```

`ResourceController`'s `store` does this for you whenever a `.show` route exists for the resource.

### Lists: the `data` + `meta` envelope

Resource lists use one shape everywhere, so a client can page through any of them the same way:

```json
{
  "data": [{ "id": 1, "title": "Hello World" }],
  "meta": { "page": { "number": 1, "size": 15, "hasMore": false } }
}
```

Ask for `?page[total]=true` to add `"total"` to `meta.page`. When an `?include=` of a many-to-many relation was cut at its per-row limit, `meta.truncated` names it. See [Pagination](../pagination/).

## HTML: `ctx.html(markup, status?, headers?)`

For small server-made pages:

```ts title="app/http/controllers/status.controller.ts"
import { config, Controller, type HttpContext } from '@strutvane/framework'

export class StatusController extends Controller {
  show(ctx: HttpContext): Response {
    // The app name goes into HTML, so strip characters that could break out of the title.
    const title = String(config('app.name')).replace(/[<>&"]/g, '')
    return ctx.html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>All systems normal</h1></body></html>`)
  }
}
```

**What you'll see:** the page in your browser, sent with `content-type: text/html; charset=utf-8`. **Escape anything dynamic** you put into HTML.

## Nothing: `ctx.noContent()`

For a successful delete, answer `204 No Content`:

```ts title="app/http/controllers/post.controller.ts"
// inside PostController
async destroy(ctx: HttpContext): Promise<Response> {
  const post = ctx.model(Post)
  await post.delete()
  return ctx.noContent()
}
```

**What you'll see:**

```text
HTTP/1.1 204 No Content
```

## Anything else: a plain `Response`

`ctx.json`, `ctx.html` and `ctx.noContent` are shortcuts. Any standard `Response` works:

```ts
return new Response('id,title\n1,Hello World\n', {
  headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="posts.csv"' },
})
```

**What you'll see:** the browser offers to save `posts.csv`.

A standard `ReadableStream` as the body works too, when you'd like to send something in pieces.

### Setting a cookie

Use a `set-cookie` header. Mark cookies `HttpOnly` (JavaScript can't read them), `Secure` (HTTPS only) and `SameSite=Lax`:

```ts
const response = ctx.json({ data: { theme: 'dark' } })
response.headers.append('set-cookie', 'theme=dark; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax')
return response
```

Never put secrets in a plain cookie. Sign-in sessions are handled for you by `@strutvane/auth` (see [Session](../session/)).

## Caching: `Cache-Control` for you

A response meant for one person must never be stored by a shared cache (a CDN or a company proxy) and handed to the next person. So Strutvane adds **`Cache-Control: no-store`** by default whenever the response is personal:

- someone was signed in for the request, or
- the request carried an `Authorization` header, or
- the response sets a cookie (the `XSRF-TOKEN` cookie included).

API responses get `no-store` too. A `Cache-Control` you set yourself is never replaced:

```ts
return ctx.json({ data: publicStats }, 200, { 'cache-control': 'public, max-age=60' })
```

To change the default for the whole app, use `securityHeaders` in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
// …inside Application.configure(…):
  .withMiddleware((middleware) => {
    middleware.securityHeaders({ cacheControl: 'private, max-age=30' })
  })
```

**What you'll see:** `cache-control: private, max-age=30` on responses that have none. A value a shared cache may store (`public`, `s-maxage`) is used for anonymous responses only; personal ones still get `no-store`. `cacheControl: false` adds no header at all.

## Redirects: `redirect()`

To send the browser to another page, return a redirect. Strutvane's `redirect()` has three methods, so you always say whether you mean "my own page" or "another site":

```ts title="app/http/controllers/welcome.controller.ts"
import { Controller, redirect, type HttpContext } from '@strutvane/framework'

export class WelcomeController extends Controller {
  afterLogin(ctx: HttpContext): Response {
    return redirect().intended(ctx, '/dashboard')    // where they were going, or /dashboard
  }

  toPosts(): Response {
    return redirect().to('/posts', 303)              // one of your own paths
  }

  toBilling(): Response {
    return redirect().away('https://billing.example.com/portal')  // another site, on purpose
  }
}
```

**What you'll see:**

```text
HTTP/1.1 303 See Other
location: /posts
```

`to()` and `intended()` accept only paths on your own site, so a crafted link (`?intended=//evil.com`) can't turn your app into a springboard for phishing. `intended()` quietly falls back; `to()` throws, because an unsafe target there is a bug in your code. The default status is `302`; pass `301`, `303`, `307` or `308` when you need another. See [Helpers](../helpers/).

## Downloads, files and streams

:::caution[Not yet available]
`ctx.download()`, `ctx.file()`, `stream()` and `eventStream()` (server-sent events) are planned and not built in 0.4. Until then, build the `Response` yourself as in [Anything else](#anything-else-a-plain-response), and serve stored files through [File Storage](../storage/), which already sets safe headers for you.
:::

## No server-side templates

Strutvane doesn't render HTML templates on the server. Pages are the React app (see [Frontend](../frontend/)), and controllers answer JSON. `ctx.html()` is there for small pages, not for building your UI.

## Errors: throw, don't return

To stop with an error, **throw** an HTTP error. The exception handler turns it into a response, so the same error looks the same from every action, middleware and helper. The error classes come from `@strutvane/framework/core`:

```ts title="app/http/controllers/post.controller.ts"
import { ConflictError, ForbiddenError, NotFoundError } from '@strutvane/framework/core'

throw new NotFoundError('post')
throw new ForbiddenError()
throw new ConflictError('slug_taken')
```

| Class | Status | `code` | When |
|---|---|---|---|
| `NotFoundError(resource?)` | 404 | `not_found` | The route or record doesn't exist |
| `UnauthenticatedError()` | 401 | `unauthenticated` | Nobody is signed in |
| `ForbiddenError()` | 403 | `forbidden` | Signed in, but not allowed |
| `ValidationError(issues)` | 422 | `validation_failed` | Input failed validation |
| `DomainError(code, params?)` | 422 | yours | A business rule said no ("the invoice is already paid") |
| `ConflictError(code?, params?)` | 409 | `conflict` or yours | The request clashes with the current state |
| `RateLimitedError(seconds?)` | 429 | `rate_limited` | Too many requests (adds `Retry-After`) |
| `ServiceUnavailableError(seconds?)` | 503 | `service_unavailable` | Try again shortly (adds `Retry-After`) |
| `StrutvaneError(code, { status, params, headers })` | any | yours | Everything else |

The words a person reads come from the **message catalog**, looked up by `code`, never from the error you throw. That keeps wording consistent and translatable. Add your own codes' wording with `errors.<code>.title` and `errors.<code>.detail` (see [Localization](../localization/)).

### The problem+json shape

Every error body is an **RFC 9457 problem** (a standard JSON shape for errors):

```text
HTTP/1.1 404 Not Found
content-type: application/problem+json
x-request-id: 01JD…
```

```json
{
  "type": "https://strutvane.dev/errors/not-found",
  "title": "Not found",
  "status": 404,
  "code": "not_found",
  "detail": "We couldn't find what you were looking for.",
  "traceId": "01JD…",
  "instance": "/api/posts/hello"
}
```

| Field | Meaning |
|---|---|
| `type` | A URL built from `code` |
| `title` | A short, fixed summary of the kind of problem |
| `status` | The HTTP status, repeated in the body |
| `code` | A stable identifier your client can `switch` on |
| `detail` | A sentence for a person, from the catalog |
| `traceId` | The request id: the same value as the `X-Request-Id` header and the `traceId` in your logs |
| `instance` | The path of the request |
| `issues` | Only for validation: one `{ path, field, code, message }` per problem (see below) |

### One validation issue

Each entry in `issues` says where the problem is in two ways, so clients can use whichever is easier:

```json
{ "path": ["items", 0, "title"], "field": "items.0.title", "code": "too_small", "message": "Title must be at least 3 characters." }
```

| Key | Means |
|---|---|
| `path` | The location as a list of keys and array positions |
| `field` | The same location as one dotted string, handy for matching a form field |
| `code` | A stable, lowercase `snake_case` code to `switch` on |
| `message` | A sentence for a person |

Every `code` in Strutvane, for problems and issues alike, is lowercase `snake_case`.

### Extra headers

Pass headers with the error, and they're sent with the problem:

```ts
import { StrutvaneError } from '@strutvane/framework/core'

throw new StrutvaneError('import_running', { status: 409, headers: { 'retry-after': '5' } })
```

**What you'll see:** a `409` problem with `"code":"import_running"`, the title `Import running`, and `retry-after: 5`.

### Unexpected errors in development

Any error that isn't one of these classes is treated as a bug: the client gets a plain `500` with only the `traceId`, and the details go to your log. In local development with `APP_DEBUG=true`, a browser sees the developer error page instead, and a JSON client gets the problem with an extra `debug` member. See [Error Handling](../errors/).

### Answering early from deep code: `ResponseError`

Sometimes a check deep in your code has a whole **response** to send, not an error (a redirect, for example). Throw it wrapped in a `ResponseError`, and the handler sends it unchanged:

```ts
import { ResponseError } from '@strutvane/framework'

throw new ResponseError(new Response(null, { status: 302, headers: { location: '/login' } }))
```

### Every response gets security headers

Whatever you return (JSON, HTML, a 404, an error), Strutvane adds the security headers on the way out: a Content-Security-Policy with this request's nonce, `X-Content-Type-Options: nosniff`, a strict `Referrer-Policy`, `Permissions-Policy`, framing protection, the `Cache-Control` default above and, in production over HTTPS, HSTS. You don't need to set them yourself. See [Security Features](../security/).

## Common mistakes

### My action's response is empty or the request fails

**Why:** the action has no `return`, so it gives back `undefined` instead of a `Response`.

**Fix:** add `return`:

```ts
return ctx.json({ data: post })
```

### My error shows up as a 500

**Why:** you threw a plain `Error`. Only the Strutvane error classes become 4xx responses; anything else is treated as a bug.

**Fix:**

```ts
import { NotFoundError } from '@strutvane/framework/core'

throw new NotFoundError('report')   // not: throw new Error('not found')
```

### My error's `detail` isn't the text I wrote

**Why:** the wording comes from the message catalog by `code`, so every occurrence reads the same and can be translated. The text in your code is never sent to clients.

**Fix:** use your own `code`, and give it wording in your messages:

```ts
throw new DomainError('invoice_already_paid')
// messages: 'errors.invoice_already_paid.detail': 'This invoice has already been paid.'
```

### A secret column appears in my JSON

**Why:** you built the JSON by hand (`{ ...post }`) instead of letting the model serialise itself.

**Fix:** return the model, and its `toJSON()` drops hidden columns:

```ts
return ctx.json({ data: post })
```

### "redirect().to() was given …, which is not a same-origin path"

```text
✖ redirect().to() was given "https://partner.example/page", which is not a same-origin path.
→ Use redirect().away(url) for a deliberate external redirect.
```

**Fix:** use `redirect().away(url)` when leaving your site is what you mean:

```ts
return redirect().away('https://partner.example/page')
```

### My API response is never cached

**Why:** it's personal (a signed-in user, an `Authorization` header or a cookie), so it gets `Cache-Control: no-store`. That's on purpose: a shared cache must never hand one person's data to another.

**Fix:** for data that really is the same for everyone, serve it on a route guests can call, and set your own header:

```ts
return ctx.json({ data: publicStats }, 200, { 'cache-control': 'public, max-age=60' })
```

## Next steps

- [Error Handling](../errors/): what happens to errors you don't catch.
- [Validation](../validation/): the 422 response in detail.
- [Controllers](../controllers/): where responses are returned.
