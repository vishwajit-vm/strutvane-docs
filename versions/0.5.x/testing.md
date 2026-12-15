---
title: "Testing: Getting Started"
description: "Run your app's tests with one command, understand the tests a new app comes with, write your first feature test with node strut make:test, and know which kind of test to write for what."
---

A **test** is a small program that uses your app and checks the result: "when Alice sends a title, the API answers 201". You run all of them with one command, before every commit and in CI, so you hear about a broken feature in seconds instead of from a customer.

Strutvane apps use **Vitest**, a fast test runner for TypeScript. Feature tests send requests **straight into your app** (no server, no port, no network) against a **real database** that belongs to the tests alone. That makes them quick, and it means you can trust them.

:::tip[In short]
`npm test` runs every test once. `node strut make:test PostApi` writes a new feature test, and `--unit` writes a unit test.
Tests run with `APP_ENV=testing` on their own database (`DB_TEST_DATABASE`), so your local data is never touched.
:::

## The smallest example

A new app already has tests. Run them:

```bash
npm test
```

**What you'll see** (something like this):

```text
 ✓ tests/unit/health.controller.test.ts (1 test) 2ms
 ✓ tests/feature/health.test.ts (3 tests) 48ms

 Test Files  2 passed (2)
      Tests  4 passed (4)
   Duration  1.32s
```

Every line with a ✓ is a test file; the numbers are its tests and how long they took. If one fails, you see a ✗, the test's name, and what was expected next to what happened.

## The tests a new app comes with

| File | What it is |
|---|---|
| `tests/feature/health.test.ts` | a **feature test**: boots the app in-process and checks `/up`, `/api/health` and a 404 |
| `tests/unit/health.controller.test.ts` | a **unit test**: imports one class and checks it, without booting anything |
| `tests/support/test-database.ts` | a helper that brings the test database up to date before feature tests run |

Here's the feature test, as the app ships it:

```ts title="tests/feature/health.test.ts"
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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

describe('health', () => {
  it('GET /up answers ok (the route hosts and load balancers call)', async () => {
    const response = await app.handle(new Request('http://localhost/up'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })
})
```

Read it top to bottom:

1. `APP_ENV=testing` switches the app to its test settings, and a random `APP_KEY` means tests never need (or see) the key in your `.env`.
2. `migrateTestDatabase()` applies your migrations to the test database. It only ever adds what's missing, and it refuses to run when the test database could be your local one.
3. `app.boot()` starts the app once for the file, and `app.shutdown()` closes it at the end.
4. `app.handle(new Request(…))` sends a request straight into the app and returns the response.

## Your first feature test

Let `node strut` write one for you:

```bash
node strut make:test PostApi --model=Post
```

**What you'll see** (something like this):

```text
✔ Created tests/feature/post-api.test.ts
```

`node strut make:model Post` writes the same kind of test for a new model, `tests/feature/post.test.ts` (since 0.5; `--no-test` leaves it out).

The new file has the same setup as the health test, a first check that the app answers `/up`, and an import of your `Post` model. A trailing `Test` in the name is dropped (`PostApiTest` also gives `post-api.test.ts`), and an existing file is kept unless you add `--force`.

Now write what you want to check. The test client from `@strutvane/framework/testing` makes requests shorter to write:

```ts title="tests/feature/post-api.test.ts (the describe block)"
import { testClient } from '@strutvane/framework/testing'

describe('post API', () => {
  it('asks guests to sign in before writing', async () => {
    const response = await testClient(app).postJson('/api/posts', { title: 'Hello' })
    response.assertProblem(401, 'unauthenticated')
  })

  it('lets a signed-in user list posts', async () => {
    const response = await testClient(app).actingAs({ id: '1', type: 'user', roles: ['admin'], attrs: {} }).getJson('/api/posts')
    response.assertStatus(200)
  })
})
```

**What you'll see:**

```text
 ✓ tests/feature/post-api.test.ts (3 tests) 61ms
```

See [HTTP Tests](../http-tests/) for every request helper and assertion.

## The kinds of tests

| Kind | What it checks | Where | Speed | Page |
|---|---|---|---|---|
| **Unit** | one function or class, no app (a policy, a cast, a price calculation) | `tests/unit/` | microseconds | below |
| **Feature (HTTP)** | a route, end to end: validation, policies, database, response | `tests/feature/` | milliseconds | [HTTP Tests](../http-tests/) |
| **Database** | what's stored: rows, soft deletes, tenancy | `tests/feature/` | milliseconds | [Database Testing](../database-testing/) |
| **Console** | a `node strut` command: output and exit code | `tests/feature/` | milliseconds to a second | [Console Tests](../console-tests/) |
| **Browser** | the real UI in a real browser | `tests/browser/` | seconds | [Browser Tests](../browser-tests/) |

Write mostly feature tests: they catch the most with the least code. Add unit tests for tricky logic, and a few browser tests for the paths that must never break (signing in, checking out).

### A unit test

```bash
node strut make:test PriceRounding --unit
```

```ts title="tests/unit/price-rounding.test.ts"
import { describe, expect, it } from 'vitest'
import { roundToCents } from '../../app/support/money.ts'

describe('price rounding', () => {
  it('rounds half a cent up', () => {
    expect(roundToCents('10.005')).toBe('10.01')
  })
})
```

**What you'll see:** `✓ tests/unit/price-rounding.test.ts (1 test) 2ms`. A unit test boots nothing, so it runs in microseconds.

## Running tests

| Command | What it runs |
|---|---|
| `npm test` | every test once (`vitest run`, as in CI) |
| `npx vitest` | watch mode: re-runs the tests touched by each file you save |
| `npx vitest tests/feature/post-api.test.ts` | one file |
| `npx vitest -t "asks guests"` | tests whose name contains that text |
| `npx vitest --coverage` | with a coverage report |

## The test database

Tests always run with `APP_ENV=testing`, and then the app uses `DB_TEST_DATABASE` instead of `DB_DATABASE`. The installer writes it to `.env` for you:

| Database | `.env` key | Value |
|---|---|---|
| SQLite | `DB_TEST_DATABASE` | `database/testing.sqlite` |
| MySQL or PostgreSQL | `DB_TEST_DATABASE` | `<app name>_test` (create it once on your server) |

The same switch works for commands. `APP_ENV=testing node strut migrate` (and `migrate:status`, `migrate:fresh`, `db:seed` and the rest) work on the test database, so you can reset it by hand. To keep your local data safe, Strutvane refuses with `test_database_required` when the test database isn't set apart. See [Database Testing](../database-testing/) for the exact rules.

Under `APP_ENV=testing`, queued jobs run at once (the `sync` connection; see [Queues](../queues/)), and mail and notifications can be faked (see [Mocking](../mocking/)).

## Platform and Docker differences

- **Docker mode:** run `npm test` inside the `app` container, where the test database is reachable.
- **Without Docker:** tests run on your machine against the test database in `.env`.
- **Setting a variable for one run** looks different on Windows:

  **macOS / Linux:**

  ```bash
  APP_ENV=testing node strut migrate:status
  ```

  **Windows (PowerShell):**

  ```powershell
  $env:APP_ENV='testing'; node strut migrate:status; Remove-Item Env:APP_ENV
  ```

- **CI:** give CI the same database engine as production, so tests see what production will see.

## Common mistakes

### "DB_TEST_DATABASE is empty in .env"

```text
Error: DB_TEST_DATABASE is empty in .env. Set it (for example database/testing.sqlite) so npm test never touches your local database.
```

**Why:** without a test database, the tests could reach your local data, so the helper stops first.

**Fix:** add the key to `.env`:

```bash
DB_TEST_DATABASE=database/testing.sqlite
```

### "DB_TEST_DATABASE is the same as DB_DATABASE"

```text
Error: DB_TEST_DATABASE is the same as DB_DATABASE. Give the tests a database of their own, so npm test never touches your local data.
```

**Why:** the tests would change the same data you work with.

**Fix:** give the tests their own database name, such as `my_app_test`, and create it once on your server (`CREATE DATABASE my_app_test`).

### "was called outside a request or console command"

```text
✖ route() was called outside a request or console command, so there is no current app.
→ Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

**Why:** helpers such as `route()`, `config()` and the facades, and your models, need a current app, and test code runs outside one.

**Fix:** wrap the call:

```ts
const url = await app.run(async () => route('posts.index'))
```

### `npm test` says "No test files found"

**Why:** test files must end in `.test.ts` and live under `tests/` (the app's `vitest.config.ts` looks for `tests/**/*.test.ts`).

**Fix:** rename the file:

```bash
git mv tests/feature/posts.ts tests/feature/posts.test.ts
```

## Next steps

- [HTTP Tests](../http-tests/): every request helper and assertion.
- [Database Testing](../database-testing/): factories, seeders and checking rows.
- [Mocking](../mocking/): fakes for mail, notifications, HTTP calls and time.
- [Browser Tests](../browser-tests/): testing the real UI.
