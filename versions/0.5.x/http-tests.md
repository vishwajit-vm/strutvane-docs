---
title: "HTTP Tests"
description: "Test your routes end to end without a server: send JSON requests as a guest or a signed-in user, check status codes, JSON paths and error responses, test CSRF, validation and policies, and read failure messages."
---

An **HTTP test** (a feature test) sends a request to one of your routes and checks the response, exactly as a browser or another program would see it: the status code, the JSON body, the headers. It goes through everything on the way: middleware, CSRF, validation, policies, the database. If an HTTP test passes, the feature works.

Requests go **straight into your app** in the same process: no server, no port, no network. A typical test takes a few milliseconds.

:::tip[In short]
`await testClient(app).actingAs(user).postJson('/api/posts', { title: 'Hi' })` sends a request, and `.assertStatus(201)` or `.assertProblem(422, 'validation_failed')` checks it.
Every error is a problem with a stable `code`, so you check the code, not the wording.
:::

## The smallest example

```ts title="tests/feature/posts.test.ts"
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, it } from 'vitest'
import { testClient } from '@strutvane/framework/testing'
import app from '../../bootstrap/app.ts'
import { migrateTestDatabase } from '../support/test-database.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await migrateTestDatabase()
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

it('asks guests to sign in', async () => {
  const response = await testClient(app).getJson('/api/posts')
  response.assertProblem(401, 'unauthenticated')
})
```

**What you'll see:**

```text
 ✓ tests/feature/posts.test.ts (1 test) 18ms
```

`node strut make:test Posts` writes this setup for you; see [Testing](../testing/).

## Sending requests

`testClient(app)` gives you a request builder for one app:

| Method | Sends |
|---|---|
| `getJson(path)` | `GET` with `Accept: application/json` |
| `postJson(path, body)` | `POST` with a JSON body |
| `putJson(path, body)` | `PUT` with a JSON body |
| `patchJson(path, body)` | `PATCH` with a JSON body |
| `deleteJson(path)` | `DELETE` |
| `get(path)` | `GET` as a browser would (`Accept: text/html`), for web routes |
| `postForm(path, fields)` | `POST` as an HTML form does |
| `send(method, path, body)` | any method; a string body is sent as it is |
| `request(new Request(…))` | a request you built yourself |

Paths include the query string:

```ts
await testClient(app).getJson('/api/posts?filter[status]=published&sort=-created_at&search=hello')
```

Each request comes from the address `203.0.113.10`, so rate limits and IP rules behave as for a real visitor. `fromIp('2001:db8::1')` picks another one.

### As a signed-in user: `actingAs()`

`actingAs(user)` hands the user to the request the way sign-in would, so policies see them:

```ts
const alice = { id: '1', type: 'user', roles: ['editor'], attrs: {} }
const asAlice = testClient(app).actingAs(alice)
await asAlice.postJson('/api/posts', { title: 'My second post' })
```

The client is **immutable**: every `actingAs()`, `withHeaders()` or `withCookie()` returns a **new** client, and `testClient(app)` is still a guest after that line. Keep `asAlice` around to make several requests as Alice.

`actingAs()` only works under `APP_ENV=testing`: it's a switch on the test client, never a header, so nothing a real client sends can use it.

### Extra headers and cookies

```ts
await testClient(app).withHeaders({ 'accept-language': 'fr' }).getJson('/api/posts')
await testClient(app).withCookie('strutvane_session', 'abc').getJson('/api/me')
```

## Checking responses

Every response is a test response. Its assertions return the response, so you can chain them:

| Assertion | Fails unless… |
|---|---|
| `assertStatus(code)` | the status is exactly `code` |
| `assertJsonPath(path, value)` | the value at a dot path equals `value` (deep equality) |
| `assertProblem(status, code)` | it's `application/problem+json` with that status and `code` |

And for your own checks:

| Property | What it is |
|---|---|
| `status` | the status code |
| `headers` | a `Headers` object |
| `text` | the raw body |
| `json` | the body parsed as JSON |
| `path('data.0.title')` | the value at a dot path |

```ts title="tests/feature/posts.test.ts (excerpt)"
import { expect, it } from 'vitest'

it('sorts newest first', async () => {
  const response = await asAlice.getJson('/api/posts?sort=-created_at')
  response.assertStatus(200)
  const titles = (response.path('data') as Array<{ title: string }>).map((post) => post.title)
  expect(titles).toEqual(['Third', 'Second', 'First'])
  expect(response.headers.get('content-type')).toContain('application/json')
})
```

Dot paths use numbers for list items: `data.0.title` is the first post's title.

### What a failure looks like

Every failure message includes the body (the first 2,000 characters), so a failing test explains itself:

```text
Error: Expected status 201, got 422. Body: {"type":"https://strutvane.dev/errors/validation-failed","title":"Validation failed","status":422,"code":"validation_failed","issues":[…]}
```

```text
Error: Expected data.0.title to be "Hello", got "Hi". Body: {"data":[…]}
```

```text
Error: Expected problem+json, got text/html.
```

## Typical tests, one per behaviour

### Creating: 201

```ts
it('creates a post', async () => {
  const response = await asAlice.postJson('/api/posts', { title: 'Hello world' })
  response.assertStatus(201).assertJsonPath('data.title', 'Hello world')
})
```

### Validation: 422 with issues

```ts
it('needs a title', async () => {
  const response = await asAlice.postJson('/api/posts', { body: 'No title' })
  response.assertProblem(422, 'validation_failed')
  expect(response.path('issues')).toContainEqual(expect.objectContaining({ path: ['title'] }))
})
```

### Unknown fields are refused

```ts
it('refuses fields that are not fillable', async () => {
  const response = await asAlice.postJson('/api/posts', { title: 'Hi there', author_id: 99 })
  response.assertProblem(422, 'validation_failed')
  expect(response.path('issues')).toContainEqual(expect.objectContaining({ path: ['author_id'], code: 'unknown_field' }))
})
```

A client can't set `author_id` (it comes from the signed-in user), so nobody can post as someone else. Test this for every field that must come from the server.

### Policies: 403 and the invisible 404

```ts
it('hides drafts as missing, and refuses changes', async () => {
  ;(await asBob.getJson(`/api/posts/${aliceDraftId}`)).assertStatus(404)
  ;(await asBob.patchJson(`/api/posts/${alicePublishedId}`, { title: 'Mine now' })).assertProblem(403, 'forbidden')
})
```

Testing the 404 matters: it proves Bob can't even learn that Alice's draft exists. See [Authorization](../authorization/). The leading `;` is only there because the line starts with a bracket; it stops JavaScript from joining it to the line above.

### Guests: 401

```ts
it('asks guests to sign in', async () => {
  ;(await testClient(app).postJson('/api/posts', { title: 'Hello' })).assertProblem(401, 'unauthenticated')
})
```

### CSRF: a cookie request without a token is refused

Real browsers send a session cookie, so a request with one needs the session's CSRF token. A test can check that a forged request is refused:

```ts
it('refuses a cookie request without the token', async () => {
  const response = await testClient(app)
    .withCookie('strutvane_session', 'abc')
    .postJson('/api/posts', { title: 'Hello' })
  response.assertProblem(419, 'csrf_token_mismatch')
})
```

When a test isn't about CSRF but needs a cookie, skip the check for that client only:

```ts
await testClient(app).withCookie('strutvane_session', 'abc').withoutCsrf().postJson('/api/posts', { title: 'Hello' })
```

`withoutCsrf()` isn't a header either: it only works under `APP_ENV=testing`, and the app refuses it anywhere else.

### Rate limits: 429 with Retry-After

```ts
it('throttles a busy client', async () => {
  let response = await asAlice.getJson('/api/posts')
  for (let i = 0; i < 200 && response.status !== 429; i++) response = await asAlice.getJson('/api/posts')
  response.assertStatus(429)
  expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
})
```

### Web routes

`get()` asks the way a browser does (`Accept: text/html`), and `postForm()` posts like an HTML form:

```ts
it('answers a browser on the health route', async () => {
  ;(await testClient(app).get('/up')).assertStatus(200)
})
```

### Tenancy: team A never sees team B

With teams, test isolation from the attacker's side: create a record as one team, then try to reach it as another. Every attempt must answer `404` or an empty list. See [Database Testing](../database-testing/#tenancy) for setting a team in test code.

:::caution[Not yet available]
A helper that picks the current team on the test client, and fluent JSON assertions (checking several paths in one callback), are designed but not built yet. Use `assertJsonPath`, `path()` and Vitest's `expect` until then.
:::

## Platform and Docker differences

HTTP tests never open a port, so they behave the same on Windows, macOS and Linux, with or without Docker. In Docker mode, run `npm test` inside the `app` container next to the test database. The only difference that matters is the database engine: use the same one as production (see [Database Testing](../database-testing/)).

## Common mistakes

### Expected 200, got 404 for a post I created a moment ago

**Why:** the post isn't visible to the user making the request (which looks like a 404 on purpose), or you used a slug where the route expects the id. The generated API addresses records by id.

**Fix:** request by id, and check the policy's `view()` for that user:

```ts
await asAlice.getJson(`/api/posts/${created.path('data.id') as number}`)
```

### Expected 201, got 419

```text
Error: Expected status 201, got 419. Body: {…"code":"csrf_token_mismatch"…}
```

**Why:** the request carries a session cookie, so the CSRF check applies, as it does for a real browser.

**Fix:** use `actingAs()` without a cookie, or skip the check on that client:

```ts
testClient(app).withCookie('strutvane_session', 'abc').withoutCsrf()
```

### `actingAs` didn't stick for my second request

**Why:** the client is immutable. `testClient(app).actingAs(user)` returns a **new** client; calling `testClient(app)` again gives a guest.

**Fix:** keep the returned client:

```ts
const asAlice = testClient(app).actingAs(alice)
```

### `assertJsonPath('data.title', …)` gets `undefined`

**Why:** `data` is a list on list routes. The first item is `data.0`.

**Fix:**

```ts
response.assertJsonPath('data.0.title', 'Hello')
```

### The 422 body is right but `assertProblem` fails

```text
Error: Expected problem+json, got application/json.
```

**Why:** your controller built its own JSON error instead of throwing a framework error.

**Fix:** throw the framework's error, so every error has the same shape:

```ts
import { ValidationError } from '@strutvane/framework/core'

throw new ValidationError([{ path: ['title'], code: 'required' }])
```

## Next steps

- [Database Testing](../database-testing/): factories, seeders and checking rows.
- [Mocking](../mocking/): fake mail, HTTP calls and time.
- [Authorization](../authorization/): what your 403 and 404 tests protect.
- [CSRF Protection](../csrf/): what the 419 test proves.
