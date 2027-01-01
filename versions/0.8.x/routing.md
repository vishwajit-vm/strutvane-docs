---
title: Routing
description: Map URLs to controllers in routes/web.ts and routes/api.ts. Single routes, names and URLs, groups, middleware and opt-outs, signed links, resource and singleton routes, slug binding, fallback routes, spoofed methods, 405s and the /up health check, each with a complete example.
---

A **route** connects a URL and an HTTP method (GET, POST…) to the code that answers it. Your routes live in two files:

- `routes/api.ts`: your JSON API. Every route here is served under `/api` and gets the `api` middleware group (a CSRF check for cookie requests, and a rate limit).
- `routes/web.ts`: routes for the browser. In an app with a UI, the React screens are served next to these, and a route here wins over a UI page.

The CRUD routes for your tables are added for you: `node strut migrate` writes them to `routes/resources.gen.ts`, which `routes/api.ts` imports. This page is about the routes you write yourself.

:::tip[In short]
Write routes as values: `defineRoutes([Route.get('/hello', handler).name('hello')])` in `routes/api.ts`.
Give routes names, and build their URLs with `route('hello')`.
Run `node strut route:list` to see every route, its name and its middleware.
:::

## The smallest example

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'

export default defineRoutes([
  Route.get('/hello', (ctx) => ctx.json({ message: 'Hello!' })).name('hello'),
])
```

Start the app (`npm run dev`) and call it:

```bash
curl http://localhost:3000/api/hello
```

**What you'll see:**

```json
{ "message": "Hello!" }
```

The route was defined as `/hello`, but it's served at `/api/hello`, because everything in `routes/api.ts` gets the `/api` prefix.

## Routes are values

`Route.get()` doesn't register anything. It returns a route object, and `defineRoutes([...])` returns the list. `bootstrap/app.ts` hands the lists to the app:

```ts title="bootstrap/app.ts"
.withRouting({ web, api, apiPrefix: '/api', health: '/up', bindings: { post: Post } })
```

**Why values?** Your routes file can be imported more than once (by the server, `node strut route:list` and your tests) without registering anything twice, and TypeScript can read every name and path from `typeof api`.

### The routes file as a callback

`defineRoutes()` also accepts a callback that receives the router. Inside it, `router.get()` and friends add their routes to the file:

```ts title="routes/web.ts"
import { defineRoutes } from '@strutvane/framework'
import { WelcomeController } from '../app/http/controllers/welcome.controller.ts'

export default defineRoutes((router) => {
  router.get('/', WelcomeController).name('welcome')
})
```

The callback runs only when Strutvane builds the route table, so importing the file still registers nothing. Use whichever form you find easier to read; the builder methods (`get`, `post`, `apiResource`, `group`, `.name()`, `.middleware()`…) are the same in both. The array form keeps route names typed, which is why the examples on this page use it.

## Single routes

There's one method per HTTP verb, plus `match` for several at once and `any` for all of them:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { ReportController } from '../app/http/controllers/report.controller.ts'

export default defineRoutes([
  Route.get('/reports', [ReportController, 'index']),
  Route.post('/reports', [ReportController, 'store']),
  Route.put('/reports/{report}', [ReportController, 'replace']),
  Route.patch('/reports/{report}', [ReportController, 'update']),
  Route.delete('/reports/{report}', [ReportController, 'destroy']),
  Route.match(['GET', 'POST'], '/reports/search', [ReportController, 'search']),
])
```

The second argument is the **action**: either `[ControllerClass, 'methodName']`, or a function `(ctx) => Response` for tiny routes. A method name that doesn't exist on the controller is a compile error.

## Naming routes

Give a route a **name** with `.name()`, then build its URL anywhere with `route()`:

```ts title="routes/api.ts"
Route.post('/posts/{post:slug}/publish', [PostController, 'publish']).name('posts.publish'),
```

```ts title="app/http/controllers/post.controller.ts"
return ctx.json({ links: { publish: route('posts.publish', { post }) } })
```

**What you'll see** in the response:

```json
{ "links": { "publish": "/api/posts/hello-world/publish" } }
```

### Every way to call `route()`

| Call | Result |
|---|---|
| `route('posts.index')` | `/api/posts` |
| `route('posts.show', { post })` | `/api/posts/hello-world` (a model fills the parameter with the field the route binds by) |
| `route('posts.show', { post: 'hello-world' })` | `/api/posts/hello-world` (a plain string or number works too) |
| `route('posts.index', {}, { query: { sort: '-created_at' } })` | `/api/posts?sort=-created_at` |
| `route('posts.show', { post }, { absolute: true })` | `http://localhost:3000/api/posts/hello-world` (prefixed with `APP_URL`) |

### Typed route names

Tell TypeScript about your routes once, at the end of `bootstrap/app.ts`, and these become **compile errors**, caught before you run anything:

```ts title="bootstrap/app.ts"
// at the end of the file; the rest is unchanged
import type { RoutesOf } from '@strutvane/framework'

declare module '@strutvane/framework' {
  interface RouteRegistry extends RoutesOf<[typeof web, typeof api]> {}
}
```

```ts
route('posts.shwo', { post })       // no route has that name
route('posts.show')                 // {post} is required
route('posts.show', { pots: post }) // wrong parameter name
```

Without that block, `route()` still checks names, but when the code runs: an unknown name throws `No route is named "…"` with the closest match.

## Route parameters

A part of the path in braces is a **parameter**: `{report}` matches any value in that position. Read it as a string with `ctx.param()`:

```ts title="routes/api.ts"
Route.get('/reports/{report}', (ctx) => ctx.json({ id: ctx.param('report') })),
```

**What you'll see:** `GET /api/reports/42` answers `{ "id": "42" }`.

Parameter names use letters, digits and underscores, and each name appears once per path.

## Route model binding

Usually a parameter stands for a database record. **Route model binding** looks the record up for you before your controller runs. Register which model a parameter name means, once, in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
.withRouting({ web, api, apiPrefix: '/api', health: '/up', bindings: { post: Post, author: Author } })
```

Now any route with `{post}` gets a `Post`:

```ts title="routes/api.ts"
Route.get('/posts/{post}', [PostController, 'show']),
```

```ts title="app/http/controllers/post.controller.ts"
show(ctx: HttpContext): Response {
  const post = ctx.model(Post)   // typed as Post
  return ctx.json({ data: post })
}
```

**What you'll see:**

| Request | Response |
|---|---|
| `GET /api/posts/1` (exists) | `200` with the post |
| `GET /api/posts/999` (missing) | `404` |

### Binding by slug: `{post:slug}`

Add `:field` to look the record up by another column. `{post:slug}` finds the post whose `slug` matches:

```ts title="routes/api.ts"
Route.get('/posts/{post:slug}', [PostController, 'show']),
```

`GET /api/posts/hello-world` → the post with slug `hello-world`. And `route('posts.show', { post })` builds `/api/posts/hello-world` from the model.

Binding runs **after** middleware, so a guest on an `auth` route gets `401` before they can learn whether a record exists. To include soft-deleted records on one route, add `.withTrashed()`.

## Groups

A **group** shares a path prefix, a name prefix and middleware between routes:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { StatsController } from '../app/http/controllers/stats.controller.ts'
import { UserAdminController } from '../app/http/controllers/user-admin.controller.ts'

export default defineRoutes([
  Route.group({ prefix: 'admin', name: 'admin.', middleware: ['auth', 'admin'] }, [
    Route.get('/stats', [StatsController, 'show']).name('stats'),
    Route.get('/users', [UserAdminController, 'index']).name('users'),
  ]),
])
```

**What you'll see** in `node strut route:list` (something like this):

```text
  Method  URI               Name         Action                     Middleware
  GET     /api/admin/stats  admin.stats  StatsController@show       api, auth, admin
  GET     /api/admin/users  admin.users  UserAdminController@index  api, auth, admin
```

Groups can be nested; prefixes, names and middleware add up.

### Fluent groups: `Route.middleware(...).group(...)`

When all you share is middleware (or a prefix, or a name prefix), the fluent form reads well. `.group()` takes the routes either from a callback or as an array:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { ProfileController } from '../app/http/controllers/profile.controller.ts'
import { StatsController } from '../app/http/controllers/stats.controller.ts'

export default defineRoutes([
  // the callback form: the router adds the routes to the group
  Route.middleware('auth').group((router) => {
    router.get('/me', [ProfileController, 'show']).name('me')
    router.patch('/me', [ProfileController, 'update']).name('me.update')
  }),

  // the array form
  Route.middleware('auth', 'can:view-stats').group([
    Route.get('/admin/stats', [StatsController, 'show']).name('admin.stats'),
  ]),
])
```

The callback runs only when Strutvane builds the route table, never when the file is imported, so loading a routes file twice still registers nothing twice.

### Versioned APIs

Everything in `routes/api.ts` is under `/api`. Versioning is **opt-in**: put the routes of each version in a group with a prefix and a name prefix:

```ts title="routes/api.ts"
Route.group({ prefix: 'v1', name: 'v1.' }, [
  Route.apiResource('posts', PostController),       // /api/v1/posts, named v1.posts.index …
]),
```

The fluent form works too: `Route.prefix('v1').name('v1.').group([…])`.

The `/api` prefix itself is set once, in `bootstrap/app.ts`: `.withRouting({ web, api, apiPrefix: '/api', health: '/up' })`. To move the **whole** API (for example to `/api/v2`), change `apiPrefix` there, `config/api.ts`, and `VITE_API_URL` for the UI, together. `@strutvane/auth` follows the prefix: its routes are always under `<apiPrefix>/auth`.

## Middleware on routes

Add middleware to one route with `.middleware()`:

```ts title="routes/api.ts"
Route.get('/me', (ctx) => ctx.json({ data: ctx.requireUser() })).name('me').middleware('auth'),
```

Middleware can take parameters after a colon: `'auth:optional'` lets guests through, `'throttle:5,1'` allows 5 requests a minute. See [Middleware](../middleware/).

### Opting a route out: `.withoutMiddleware()`

A route can drop middleware its group added. The classic case is a webhook from another service, which can't carry your CSRF token:

```ts title="routes/api.ts"
Route.post('/webhooks/stripe', [StripeWebhookController, 'handle']).withoutMiddleware('csrf'),
```

The same works for whole groups (`Route.withoutMiddleware('csrf').group([...])`) and resources (`.withoutMiddleware('throttle')`). Every opt-out is listed by `node strut route:list --security`, so a reviewer sees it. A webhook still needs **its own** check, usually a signature from the sender. See [CSRF Protection](../csrf/).

To exempt paths app-wide instead, list them in `bootstrap/app.ts`: `.withMiddleware((m) => m.validateCsrfTokens({ except: ['api/webhooks/*'] }))`. Patterns match the **full path** without the leading slash, `api/` prefix included.

### Rate limits on routes

```ts title="routes/api.ts"
Route.post('/import', [ImportController, 'store']).middleware('throttle:5,1'),   // 5 per minute
Route.get('/search', [SearchController, 'index']).middleware('throttle:search'), // a named limiter
```

Every `/api` route already has the `api` limiter (60 requests per minute per user, or per IP for guests). See [Rate Limiting](../rate-limiting/).

## Signed routes

A **signed URL** has a signature on the end, made with your `APP_KEY`. Anyone can open it, but nobody can change it. Use it for links you email: unsubscribe, download, confirm.

1. Protect the route with `signed`:

   ```ts title="routes/api.ts"
   Route.get('/downloads/{file}', [DownloadController, 'show']).name('downloads.show').middleware('signed'),
   ```

2. Make the link with `url` (same arguments as `route()`):

   ```ts
   import { url } from '@strutvane/framework'

   url.signedRoute('downloads.show', { file: 'report-2026.pdf' })
   url.signedRoute('downloads.show', { file: 'report-2026.pdf' }, { expiresIn: 3600, oneTime: true }) // 1 hour, usable once
   url.temporarySignedRoute('downloads.show', new Date(Date.now() + 30 * 60_000), { file: 'report-2026.pdf' }) // 30 minutes
   ```

**What you'll see:**

| Request | Answer |
|---|---|
| The link as made | `200`, your controller runs |
| The link with anything changed | `403` `invalid_signature` |
| A temporary link after it expired | `403` `signature_expired` |

`signed` runs before `auth`, so a bad link is refused whoever you are.

## Resource routes

Most models need the same set of routes. One line gives you all of them, with standard names.

### `Route.resource()`: seven routes (with form pages)

```ts title="routes/web.ts"
Route.resource('posts', PostController),
```

| Method | URI | Name | Action |
|---|---|---|---|
| GET | `/posts` | `posts.index` | `index` |
| GET | `/posts/create` | `posts.create` | `create` |
| POST | `/posts` | `posts.store` | `store` |
| GET | `/posts/{post}` | `posts.show` | `show` |
| GET | `/posts/{post}/edit` | `posts.edit` | `edit` |
| PUT\|PATCH | `/posts/{post}` | `posts.update` | `update` |
| DELETE | `/posts/{post}` | `posts.destroy` | `destroy` |

The parameter name is the singular of the resource name: `posts` → `{post}`.

### `Route.apiResource()`: five routes (no form pages)

APIs don't need `create` and `edit` pages, so `apiResource` leaves them out:

```ts title="routes/api.ts"
Route.apiResource('posts', PostController),
```

You get `index`, `store`, `show`, `update` and `destroy`. Pair it with a controller that extends `ResourceController` (`node strut make:controller PostController --resource`) and every action works with no further code, including `?include=` for the model's relations. See [Controllers](../controllers/).

### Resource options

| Option | What it does | Example |
|---|---|---|
| `only` | Keep only these actions | `{ only: ['index', 'show'] }` |
| `except` | Drop these actions | `{ except: ['destroy'] }` |
| `bindBy` | Bind the parameter by this column | `{ bindBy: 'slug' }` → `/posts/{post:slug}` |
| `parameter` | Rename the parameter (for irregular plurals) | `Route.resource('news', NewsController, { parameter: 'story' })` → `{story}` |
| `shallow` | For nested resources: keep the parent only where it's needed | see below |

And two methods to add middleware to the whole resource or to some actions:

```ts title="routes/api.ts"
Route.apiResource('posts', PostController, { bindBy: 'slug' })
  .middlewareFor(['index', 'show'], 'auth:optional')
  .middlewareFor(['store', 'update', 'destroy'], 'auth'),

Route.apiResource('authors', AuthorController, { only: ['index', 'show', 'store'] })
  .middleware('throttle:30,1'),
```

The controller must have a method for **every** action you keep; if it doesn't, the line doesn't compile.

### Nested and shallow resources: `{ shallow: true }`

A nested resource lives under its parent: the comments of a post. **Shallow** nesting keeps the parent only where it's needed (listing and creating), so a single comment has a short URL:

```ts title="routes/api.ts"
Route.apiResource('posts.comments', CommentController, { shallow: true }),
```

| Method | URI | Name |
|---|---|---|
| GET | `/posts/{post}/comments` | `posts.comments.index` |
| POST | `/posts/{post}/comments` | `posts.comments.store` |
| GET | `/comments/{comment}` | `comments.show` |
| PUT\|PATCH | `/comments/{comment}` | `comments.update` |
| DELETE | `/comments/{comment}` | `comments.destroy` |

### Singleton resources: `Route.singleton()`

Some resources exist **once** per parent: a user's profile, a team's settings. There's no id in the URL and no list:

```ts title="routes/api.ts"
Route.apiSingleton('profile', ProfileController),
```

You get `GET /profile` (`profile.show`) and `PUT|PATCH /profile` (`profile.update`). `Route.singleton()` adds the `edit` page route too, and `.creatable()` adds the routes to create one.

## Fallback route: `Route.fallback()`

One route that answers when nothing else matches, instead of the default `404` problem. Useful for a custom "not found" page:

```ts title="routes/web.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { NotFoundController } from '../app/http/controllers/not-found.controller.ts'

export default defineRoutes([
  Route.fallback(NotFoundController),
])
```

It runs only after every other route failed to match, and it can carry middleware like any route.

## Form method spoofing: `_method`

HTML forms can only send GET and POST. To send PUT, PATCH or DELETE from a plain HTML form, add a hidden `_method` field to a **POST**:

```html
<form method="post" action="/posts/hello-world">
  <input type="hidden" name="_method" value="DELETE">
  <input type="hidden" name="_token" value="…">
  <button>Delete</button>
</form>
```

Only POST can be turned into PUT, PATCH or DELETE (a GET never becomes a write; anything else is a `400 invalid_method_override`), and the **CSRF check still applies** to the spoofed request. The React UI doesn't need this: it sends real methods.

## The health route: `/up`

Every app has `/up`: a route that answers `200` to GET and HEAD when the app is alive, for load balancers, uptime checks and the Docker `HEALTHCHECK`. It stays reachable in [maintenance mode](../maintenance-mode/). It's switched on with `health: '/up'` in `withRouting`, which every new app has.

```bash
curl http://localhost:3000/up
```

**What you'll see:**

```json
{ "status": "ok" }
```

`/up` only says the process is alive. For a detailed health page that also checks the database, add `@strutvane/health`.

## Wrong method: 405 with `Allow`

When the path exists but not for that method, you get `405` and an `Allow` header naming the methods that work:

```bash
curl -i -X DELETE http://localhost:3000/api/hello
```

**What you'll see** (something like this):

```text
HTTP/1.1 405 Method Not Allowed
allow: GET, HEAD

{"type":"https://strutvane.dev/errors/method-not-allowed","title":"Method not allowed","status":405,"code":"method_not_allowed"}
```

A path that doesn't exist at all is a `404` with the code `not_found` (a browser opening it gets a small HTML page instead since framework 0.5.7; see [Errors](../errors/#a-page-that-doesnt-exist-in-a-browser)).

Since framework 0.5.7, `OPTIONS` on a path that has routes answers `204` with the `Allow` header, so a CORS preflight while CORS is off is no longer a `405`. It still carries no CORS headers, so the browser keeps blocking the cross-origin call until you turn CORS on. `OPTIONS` on an unknown path is a `404`.

## Closures or controllers?

| Action | Example | Use it for |
|---|---|---|
| A closure `(ctx) => Response` | `Route.get('/ping', (ctx) => ctx.json({ pong: true }))` | One-liners and quick experiments |
| A controller method `[Controller, 'method']` | `Route.get('/reports', [ReportController, 'index'])` | Everything else: testable, injectable, shows as `ReportController@index` in `route:list` |
| A resource | `Route.apiResource('posts', PostController)` | A model's standard actions |

A closure can also carry protections, with a wrapper: `withAuth(async (ctx) => …)`. See [Middleware](../middleware/).

## Not yet available

:::caution[Not yet available]
- **Subdomain routing** (routes that match a host name, with the subdomain as a parameter). Until it arrives, every route answers on every trusted host.
- **Session blocking** (a second request of the same session waits while the first runs). For API calls, use the `idempotent` middleware: a retry with the same `Idempotency-Key` gets the first response instead of running twice. See [Middleware](../middleware/).
:::

## Checking your routes

```bash
node strut route:list                 # every route
node strut route:list --path posts    # only URIs containing "posts"
node strut route:list --name admin.   # only names containing "admin."
node strut route:list --method POST   # only one HTTP method
node strut route:list --security      # the protections that really apply, opt-outs and warnings
node strut route:list --json          # machine-readable
```

With Docker, type the same commands: `node strut` forwards them into the app container.

**What you'll see** (the example app, shortened; something like this):

```text
  Method     URI                             Name           Action                  Middleware
  GET        /api/posts                      posts.index    PostController@index    api, auth:optional
  POST       /api/posts                      posts.store    PostController@store    api, auth
  GET        /api/posts/{post:slug}          posts.show     PostController@show     api, auth:optional
  PUT|PATCH  /api/posts/{post:slug}          posts.update   PostController@update   api, auth
  DELETE     /api/posts/{post:slug}          posts.destroy  PostController@destroy  api, auth
  POST       /api/posts/{post:slug}/publish  posts.publish  PostController@publish  api, auth
```

`route:list` also names the request hooks that answer some paths before routing (such as the manifest at `/.well-known/strutvane.json`).

## Common mistakes

Strutvane checks every route when the app starts, so these show up in `route:list` and your tests, never as a surprise in production.

### "No middleware is called …"

```text
No middleware is called "auht".
  → Did you mean "auth"?
```

**Fix:** correct the alias:

```ts
Route.get('/me', [ProfileController, 'show']).middleware('auth'),
```

### "… binds {post:slug}, but no model is bound to "post""

```text
/api/posts/{post:slug} binds {post:slug}, but no model is bound to "post".
```

**Why:** the route asks for a `post`, but `bootstrap/app.ts` doesn't say which model that is.
**Fix:**

```ts title="bootstrap/app.ts"
.withRouting({ web, api, apiPrefix: '/api', health: '/up', bindings: { post: Post } })
```

### "Two routes are named …"

```text
Two routes are named "posts.show": /api/posts/{post:slug} and /api/articles/{post}.
```

**Why:** route names must be unique, because `route()` wouldn't know which URL to build.
**Fix:** rename one of them:

```ts
Route.get('/articles/{post}', [ArticleController, 'show']).name('articles.show'),
```

### "… is registered twice"

```text
GET /api/posts is registered twice.
```

**Why:** the second one could never run.
**Fix:** remove it, or change its path or method. If you added your own `posts` routes, remember that `routes/resources.gen.ts` already serves them: give the model a controller of its own instead:

```bash
node strut make:controller PostController --model=Post
```

### "… has an unmatched brace"

```text
The route path "/posts/{post" has an unmatched brace.
```

**Fix:** write parameters as `{post}` or `{post:slug}`:

```ts
Route.get('/posts/{post}', [PostController, 'show']),
```

### "route('…') needs a value for {post}"

```text
route('posts.show') needs a value for {post}.
```

**Why:** the route has a parameter and you didn't pass it. With [typed route names](#typed-route-names) this is a compile error instead.
**Fix:** pass the parameter:

```ts
route('posts.show', { post })
```

### "… both adds "csrf" and opts out of it"

```text
POST /api/import both adds "csrf" and opts out of it (route).
```

**Why:** the same route says `.middleware('csrf')` and `.withoutMiddleware('csrf')`. Strutvane won't guess which one you meant, because guessing could silently remove a protection.
**Fix:** keep one of the two:

```ts
Route.post('/import', [ImportController, 'store']).withoutMiddleware('csrf'),
```

### A signed link answers 403 "invalid_signature"

**Why:** something changed the URL after it was signed: an email client that re-encoded it, a parameter added by hand, or a different `APP_KEY` on the server that checks it.
**Fix:** send the link exactly as `url.signedRoute()` returned it, and make sure every server shares the same `APP_KEY` (after `key:rotate`, the old key stays valid through `APP_PREVIOUS_KEYS`):

```ts
const link = url.signedRoute('downloads.show', { file: 'report-2026.pdf' })
```

## Next steps

- [Controllers](../controllers/): what your routes call.
- [Middleware](../middleware/): `auth`, `throttle` and your own.
- [Requests](../requests/): reading parameters, query strings and bodies.
