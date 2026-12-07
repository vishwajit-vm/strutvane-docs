---
title: URL Generation
description: Build links to your own routes with the typed `route()` helper, make signed and expiring links with `url.signedRoute()` and `url.temporarySignedRoute()`, add absolute URLs and query strings, and avoid the mistakes that break links.
---

**URL generation** means letting the framework build addresses for you instead of typing them as strings. You name a route once (`posts.show`) and ask for its URL wherever you need it: in an API response, an email, a redirect. If the route's path changes later, every link follows, and a typo in a route name is a **compile error**, not a broken link in production.

:::tip[In short]
`route('posts.show', { post })` gives you `/api/posts/hello-world`. Add `{ absolute: true }` for links that leave the app, like emails.
For links that must not be tampered with (unsubscribe, download), use `url.signedRoute()` and protect the route with the `signed` middleware.
:::

## The smallest example

Name a route:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { PostController } from '../app/http/controllers/post.controller.ts'

export default defineRoutes([
  Route.apiResource('posts', PostController, { bindBy: 'slug' }),   // posts.index, posts.show, …
])
```

Build its URL anywhere during a request:

```ts title="app/http/controllers/post.controller.ts"
import { Controller, route, type HttpContext } from '@strutvane/framework'
import { Post } from '../../models/post.ts'

export class PostController extends Controller {
  show(ctx: HttpContext): Response {
    const post = ctx.model(Post)
    return ctx.json({ data: post, links: { self: route('posts.show', { post }), all: route('posts.index') } })
  }
}
```

**What you'll see:**

```json
{ "data": { "id": 1, "title": "Hello World", "slug": "hello-world" }, "links": { "self": "/api/posts/hello-world", "all": "/api/posts" } }
```

## `route()`: URLs of named routes

| Call | Result |
|---|---|
| `route('posts.index')` | `/api/posts` |
| `route('posts.show', { post })` | `/api/posts/hello-world` (a model fills `{post:slug}` with its slug) |
| `route('posts.show', { post: 'hello-world' })` | `/api/posts/hello-world` (a string or a number works too) |
| `route('posts.index', { tag: 'news' })` | `/api/posts?tag=news` (parameters the path doesn't use become the query string) |
| `route('posts.index', {}, { query: { sort: '-created_at' } })` | `/api/posts?sort=-created_at` |
| `route('posts.show', { post }, { absolute: true })` | `http://localhost:3000/api/posts/hello-world` |

Values are URL-encoded for you, so a slug or search term with spaces or symbols is safe. `url.route(…)` is the same function, if you prefer to keep all URL helpers on `url`.

### Typed names and parameters

`bootstrap/app.ts` tells TypeScript about your routes once, and from then on:

```ts
route('posts.shwo', { post })         // ✖ compile error: no route has that name
route('posts.show')                   // ✖ compile error: {post} is required
route('posts.show', { pots: post })   // ✖ compile error: wrong parameter name
route('admin.stats')                  // ✔ group name prefixes are typed too
```

When the name comes from a variable (so TypeScript can't check it), the same mistakes are friendly runtime errors (see [Common mistakes](#common-mistakes)).

### Absolute URLs

By default `route()` returns a **path** (`/api/posts`), which is what you want inside your own app. For anything that leaves the app (an email, a webhook, a QR code), ask for an **absolute** URL. It's built from `APP_URL`, never from the request's `Host` header, so a forged header can't end up in a password-reset link:

```ts
route('posts.show', { post }, { absolute: true })   // → 'https://blog.example.com/api/posts/hello-world'
```

Set `APP_URL` to the address people use (with `https://` in production). See [Configuration](../configuration/).

## Signed and expiring links

A **signed URL** carries a signature made from your `APP_KEY`. Anyone can open it, but nobody can change any part of it (the id, the expiry) without breaking the signature. Use it for links you email: unsubscribe, download, confirm.

```ts title="app/http/controllers/report.controller.ts"
import { Controller, url, type HttpContext } from '@strutvane/framework'

export class ReportController extends Controller {
  share(ctx: HttpContext): Response {
    const link = url.signedRoute('reports.download', { report: ctx.param('report') }, { expiresIn: 30 * 60, absolute: true })
    return ctx.json({ link })
  }
}
```

```ts title="routes/api.ts"
Route.get('/reports/{report}/download', [ReportController, 'download']).name('reports.download').middleware('signed'),
```

**What you'll see:** `{ "link": "https://blog.example.com/api/reports/7/download?…&signature=…" }`, a link that works for 30 minutes.

| Helper | Makes |
|---|---|
| `url.signedRoute(name, params)` | A signed link that doesn't expire |
| `url.signedRoute(name, params, { expiresIn: 3600 })` | One that expires after an hour (seconds) |
| `url.signedRoute(name, params, { expiresIn: 3600, oneTime: true })` | One that works once, and expires |
| `url.temporarySignedRoute(name, expiresAt, params)` | One that expires at a given `Date` |

When the link is opened, the route runs. A changed link answers `403 invalid_signature`, an expired or already-used one `403 signature_expired`, so your page can offer "send me a new link". The route needs a name, because a signature belongs to one route name. After `node strut key:rotate`, links made with the old key keep working. See [Routing](../routing/).

## Not yet available

:::caution[Not yet available]
These URL helpers are planned and not built in 0.4:

- `url('/any/path')` for a path that isn't a named route;
- `url.current()`, `url.full()` and `url.previous()` for the current and previous URL;
- `url.defaults({ team })`, to fill a shared parameter like `{team}` once per request.
:::

Until then, build an absolute path from `APP_URL` yourself, and name your routes so `route()` can do the work:

```ts
import { config } from '@strutvane/framework'

const help = new URL('/help/getting-started', String(config('app.url'))).href
```

For "back to where you were going after sign-in", use `redirect().intended(ctx, '/dashboard')` ([Helpers](../helpers/)).

## In the browser

Browser code calls your API by its path (`/api/posts`). The generated screens find each resource's address in the manifest the app serves, so they follow your routes too. See [Frontend](../frontend/).

## With Docker

Nothing changes, except one thing to check: `APP_URL` must be the address **your browser** uses (`http://localhost:3000`), not the container's internal name, or absolute links in emails will point at an address nobody can open.

## Common mistakes

### "No route is named …"

```text
✖ No route is named "post.show".
→ Did you mean "posts.show"?
```

**Why:** the name came from a variable (so it wasn't checked at compile time) and has a typo, or the route has no `.name()`.

**Fix:** use the suggestion, or name the route. `node strut route:list` shows every name:

```bash
node strut route:list
```

### "route('…') needs a value for {post}"

```text
✖ route('posts.show') needs a value for {post}.
→ Pass every parameter of /api/posts/{post:slug}: { post }.
```

**Fix:** pass the parameter:

```ts
route('posts.show', { post })
```

### My email links say `localhost`

**Why:** `APP_URL` on the server is still `http://localhost:3000`, and absolute URLs are built from it.

**Fix:** set the real address in the server's environment:

```ini title=".env"
APP_URL=https://your-domain.example
```

### "route() was called outside a request or console command"

```text
route() was called outside a request or console command, so there is no current app.
→ Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

**Why:** `route()` ran at the top level of a file, before any app was handling a request.

**Fix:** call it inside a function, or wrap it:

```ts
const link = app.run(() => route('posts.index'))
```

### A signed link answers 403 "invalid_signature"

**Why:** something changed the URL after it was signed (an email client re-encoding it, a parameter added by hand), or the checking server has a different `APP_KEY`.

**Fix:** send the link exactly as it was made, and give every server the same `APP_KEY` (keep old ones in `APP_PREVIOUS_KEYS` after a rotation):

```ini title=".env"
APP_PREVIOUS_KEYS=base64:…
```

## Next steps

- [Routing](../routing/): naming routes and binding parameters.
- [Helpers](../helpers/): `redirect()` and the other helpers.
- [Middleware](../middleware/): the `signed` middleware.
