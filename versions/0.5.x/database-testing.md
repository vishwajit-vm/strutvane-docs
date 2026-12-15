---
title: "Database Testing"
description: "Give your tests their own database on the same engine as production, keep it safe from your local data, create rows with factories, check what was stored, and test soft deletes and tenancy."
---

Most bugs live where your code meets the database: a row that should be soft-deleted but is gone, a slug that isn't unique per team, a query that shows one customer another customer's data. **Database tests** create rows, run your code, and check what's stored. Strutvane runs them against a **real database engine**, never a mock, because a mock can't tell you that MySQL compares `'1abc' = 1` as true.

:::tip[In short]
Tests run with `APP_ENV=testing`, and then the app and every `node strut` database command use `DB_TEST_DATABASE`, never your local database.
Create rows with your factories inside `app.run(…)`, and check them with the ORM.
:::

## The smallest example

```ts title="tests/feature/post-store.test.ts"
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { testClient } from '@strutvane/framework/testing'
import app from '../../bootstrap/app.ts'
import { Post } from '../../app/models/post.ts'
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

it('stores a new post', async () => {
  const admin = { id: '1', type: 'user', roles: ['admin'], attrs: {} }
  const title = `Database testing ${Date.now()}`
  await testClient(app).actingAs(admin).postJson('/api/posts', { title })

  const post = await app.run(() => Post.query().where('title', title).first())
  expect(post?.status).toBe('draft')
})
```

**What you'll see:**

```text
 ✓ tests/feature/post-store.test.ts (1 test) 22ms
```

The ORM is used inside `app.run(…)`, because models use the database of the current app. The unique title keeps this test independent of rows other tests left behind.

## The test database

Under `APP_ENV=testing`, the database is `test_database` from `config/database.ts`, or else `DB_TEST_DATABASE` from `.env`. An extra connection uses `DB_<NAME>_TEST_DATABASE`. The installer writes the key for you:

| Your app uses | `.env` | Notes |
|---|---|---|
| SQLite | `DB_TEST_DATABASE=database/testing.sqlite` | the file is created for you |
| MySQL or PostgreSQL | `DB_TEST_DATABASE=<app name>_test` | create it once on your server: `CREATE DATABASE my_app_test` |

The same switch works for the commands, so you can manage the test database by hand:

```bash
APP_ENV=testing node strut migrate           # bring it up to date
APP_ENV=testing node strut migrate:fresh     # start it again from empty
APP_ENV=testing node strut db:seed           # fill it with your seeders
```

On Windows (PowerShell), set the variable first: `$env:APP_ENV='testing'; node strut migrate`.

### Your local data is protected

Strutvane refuses to run instead of guessing, with `test_database_required` and the key to set:

- When the test database is set but **not really separate** (the same database as `DB_DATABASE`, however the path or name is spelled, or a `DB_URL` / `DB_MIGRATION_URL` that names its own database), every database command refuses.
- When **no** test database is set at all, the commands that delete data (`migrate:fresh`, `migrate:reset`, `migrate:refresh`, `migrate:rollback`) refuse. `migrate`, `migrate:status` and `db:seed` warn and use the database the app itself would use.

The app's `tests/support/test-database.ts` helper checks the same things before `npm test` touches anything, then applies your pending migrations. It never drops a table.

### Which engine?

| Your app uses | Tests use | Why |
|---|---|---|
| MySQL | a MySQL test database | MySQL's type rules, collations and `NULL` sorting differ from SQLite |
| PostgreSQL | a PostgreSQL test database | row-level security (tenancy) only exists there |
| SQLite | a SQLite file | the same engine |

Running a MySQL app's tests on SQLite would pass tests that fail in production.

## Keeping tests apart

All test files share the one test database. Three habits keep them from tripping over each other:

1. **Make data unique per test**, such as a title with `Date.now()` or a factory's `sequence`, and look rows up by that value.
2. **Run test files one after another** when they change the same tables. Add this to the app's `vitest.config.ts`:

   ```ts title="vitest.config.ts"
   import { defineConfig } from 'vitest/config'

   export default defineConfig({
     test: {
       include: ['tests/**/*.test.ts'],
       fileParallelism: false,
     },
   })
   ```

3. **Start from empty** when you want a clean slate: `APP_ENV=testing node strut migrate:fresh` before `npm test`.

:::caution[Not yet available]
A database transaction per test that's rolled back afterwards, a separate copy of the test database per Vitest worker, a helper that seeds from a test, and ready-made assertions such as "this table has a row like…" are designed but not built yet.
:::

## Creating data with factories

A **factory** makes realistic rows: you say what matters, and it fills in the rest (see [Factories](../orm-factories/)). `node strut make:migration create_posts_table --seeder` already wrote one for you.

```ts
import PostFactory from '../../database/factories/post.factory.ts'
import UserFactory from '../../database/factories/user.factory.ts'

const alice = await app.run(() => UserFactory.create({ name: 'Alice' }))

await app.run(() => PostFactory.for(alice, 'author_id').create())                                   // one post by Alice
await app.run(() => PostFactory.count(10).state({ status: 'published' }).for(alice, 'author_id').create())
await app.run(() => PostFactory.create({ title: 'Exactly this title' }))                            // one field fixed
```

**What you'll see:** rows in the test database, returned as `Post` models with ids, slugs and timestamps filled in. Slugs follow the real rules (`-2`, `-3` on a clash), because factories go through the model.

### Sharing parents: `recycle`

```ts
const authors = await app.run(() => UserFactory.count(3).create())
await app.run(() => PostFactory.count(10).recycle(authors).create())   // ten posts, three authors
```

Without `recycle`, a factory that needs a parent makes a **new** parent for every row: ten posts, ten authors. That's rarely what you meant.

## Checking what's stored

Ask the ORM, inside `app.run(…)`:

```ts
const count = await app.run(() => Post.query().where('status', 'published').count())
expect(count).toBe(10)

const exists = await app.run(() => Post.query().where('title', 'Exactly this title').exists())
expect(exists).toBe(true)
```

`first()` and `find()` give `undefined` when nothing matches.

## Soft deletes

```ts
it('soft deletes a post', async () => {
  const admin = { id: '1', type: 'user', roles: ['admin'], attrs: {} }
  const post = await app.run(() => PostFactory.create())
  await testClient(app).actingAs(admin).deleteJson(`/api/posts/${post.id}`)

  const visible = await app.run(() => Post.find(post.id))
  const trashed = await app.run(() => Post.withTrashed().find(post.id))
  expect(visible).toBeUndefined()
  expect(trashed?.deleted_at).not.toBeNull()
})
```

The row still exists with `deleted_at` set; normal queries don't see it. See [Soft Deletes](../orm-soft-deletes/).

## Tenancy

With teams, every query on a tenant table is limited to the current team. Test code has no request, so it must set one, or the ORM refuses (fail closed):

```text
TenantRequiredError: "projects" is tenant-scoped, but no tenant is active. Wrap the work in runWithTenant(tenantId, () => …) (the HTTP layer does this for you per request). Deliberate cross-tenant jobs use .unsafeWithoutTenancy(reason), which is audited.
```

Set the team for a block of code with `runWithTenant()`:

```ts
import { runWithTenant } from '@strutvane/framework/database'

const acme = '0193a0b2-0000-7000-8000-00000000000a'
const globex = '0193a0b2-0000-7000-8000-00000000000b'

await app.run(() => runWithTenant(acme, () => Project.create({ name: 'Secret launch' })))
const seenByGlobex = await app.run(() => runWithTenant(globex, () => Project.query().count()))
expect(seenByGlobex).toBe(0)   // globex sees none of acme's projects
```

On PostgreSQL, the database's row-level security checks this again underneath, so even a raw query can't cross teams. Test on PostgreSQL if that's your production engine. See [Tenancy](../orm-tenancy/).

## Transactions in your own code

When your code uses `transaction()`, it works in tests exactly as in the app: nested calls are savepoints, and a rollback undoes only its own part. Run nested transactions one after another, never side by side with `Promise.all` (see [Transactions](../orm-transactions/)).

## Platform and Docker differences

- **With Docker:** MySQL or PostgreSQL run in the `db` container; run `npm test` inside the `app` container.
- **Without Docker, SQLite:** nothing to set up; the test file is `database/testing.sqlite`.
- **Without Docker, a server database:** create the test database once, give your user rights on it, and set `DB_TEST_DATABASE`.
- **Windows:** a SQLite file can stay locked while a database tool has it open. Close the tool if a command fails with `EBUSY`.

## Common mistakes

### "test_database_required"

**Why:** the test database isn't set, or it isn't really separate from your local one, and the command would change data it shouldn't.

**Fix:** set a database of its own in `.env`:

```bash
DB_TEST_DATABASE=database/testing.sqlite
```

### "no such table: posts"

```text
SqliteError: no such table: posts
```

**Why:** the test database hasn't had your newest migration yet.

**Fix:** call `migrateTestDatabase()` before `app.boot()` (the generated tests do), or migrate it by hand:

```bash
APP_ENV=testing node strut migrate
```

### Tests pass on SQLite but fail in CI on MySQL

**Why:** the engines differ: MySQL compares strings and numbers loosely, sorts `NULL` differently, and its collation decides whether case matters.

**Fix:** run tests locally on the same engine as CI and production.

### A test sees rows from another test

**Why:** all files share one test database, and nothing removed the other test's rows.

**Fix:** make your data unique per test and look it up by that value, or run files one after another (`fileParallelism: false`):

```ts
const title = `Launch ${Date.now()}`
```

### "No database connection is set yet"

**Why:** the ORM ran outside the app, so it has no database to use.

**Fix:** boot the app, then wrap the call:

```ts
await app.run(() => Post.query().count())
```

## Next steps

- [HTTP Tests](../http-tests/): request helpers and assertions.
- [Factories](../orm-factories/): every factory feature.
- [Seeding](../seeding/): seeders and how they're tracked.
- [Mocking](../mocking/): fakes for mail, HTTP and time.
