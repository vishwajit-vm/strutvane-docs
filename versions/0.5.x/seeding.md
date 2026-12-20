---
title: Seeding
description: Fill your database with starting data (categories, a list of countries) and with realistic fake data while you build. Create seeders, order them, run one on its own, and know exactly when Strutvane runs them for you.
---

**Seeding** means putting data into your database with code instead of by hand: the categories your app starts with, a list of countries, or a few hundred fake customers so the screens look real while you build. A **seeder** is a small file with a `run()` function that creates those rows. Seeders live in `database/seeders/`, one file per table, named like `post.seeder.ts`.

:::tip[In short]
`node strut make:migration create_posts_table --seeder` gives you a seeder and a [factory](../orm-factories/) that already work. In development, `node strut migrate` runs each new seeder once and remembers it.
Run them again on purpose with `node strut db:seed`, or one of them with `--class=PostSeeder`.
:::

## The commands at a glance

| You want to | Run |
|---|---|
| Create a table with a seeder and a factory | `node strut make:migration create_posts_table --seeder` |
| Create a seeder that isn't about one new table | `node strut make:seeder DemoData` |
| Create a model with its migration, seeder and factory | `node strut make:model Post` |
| Run every seeder | `node strut db:seed` |
| Run one seeder | `node strut db:seed --class=PostSeeder` |
| Seed inside one team | `node strut db:seed --tenant=<team id>` |
| Seed in production, on purpose | `node strut db:seed --force` |
| Migrate, then run every seeder again | `node strut migrate --seed` |
| Start over: drop everything, migrate, seed | `node strut migrate:fresh --seed` |

## The smallest seeder, step by step

1. **Ask for a seeder when you create the table:**

   ```bash
   node strut make:migration create_posts_table --seeder
   ```

   **What you'll see** (something like this):

   ```text
     Created database/migrations/2026_11_15_093000_create_posts_table.ts
     Created app/models/post.ts
     Created database/seeders/post.seeder.ts
     Created database/factories/post.factory.ts

     Next: add your columns to the migration, then run `node strut migrate`.
   ```

   `--seeder` also creates the [factory](../orm-factories/), because seeders usually use one, and registers the seeder in `database/seeders/database.seeder.ts`.

2. **Look at the seeder.** It's ready to use:

   ```ts title="database/seeders/post.seeder.ts"
   import { defineSeeder } from '@strutvane/framework/database'
   import { Post } from '../../app/models/post.ts'
   import PostFactory from '../factories/post.factory.ts'

   /**
    * Seeds the `posts` table. In development `node strut migrate` runs it once (the
    * `seeders` table remembers it); `node strut db:seed` runs it again on purpose. A table that
    * already has rows is left as it is (reported as skipped), so a second run never trips a unique
    * column.
    */
   export default defineSeeder({
     async run({ skip }) {
       if (await Post.query().exists()) return skip('posts already has rows')
       await PostFactory.count(10).create()
     },
   })
   ```

3. **Add your columns to the migration, and run it.** In development, `migrate` runs new seeders for you:

   ```bash
   node strut migrate
   ```

   **What you'll see** (something like this):

   ```text
     ran  2026_11_15_093000_create_posts_table
   Migrations run (1 new, 5 total)
     ✔ Seeded PostSeeder
   ```

   Ten fake posts are in your table, and the screens have something to show.

**Why it works on the first run:** while the factory is still the untouched file `make:migration` wrote, `node strut migrate` fills it in from your migration, with a fake value for every column a row needs. Once you change the factory, it's yours and is never rewritten.

### When the table points at another table

Say your posts belong to a category: the migration has `t.foreignId('category_id').constrained()`, and every post needs one. Since 0.5, `migrate` takes care of that too. If `categories` has no factory yet (but has its model, `app/models/category.ts`), it writes one from the categories migration and fills the posts factory with `category_id: CategoryFactory`, so each fake post gets a real category:

```text
Created database/factories/category.factory.ts from its migration: the posts factory needs a categories row for each row it makes
```

It follows parents of parents too, and never goes round in a circle. When it can't fill a key, the comment in the factory says exactly what to do. A table that points at itself (a `parent_id`) gets `.for(folder, 'parent_id')` in its comment.

A factory that is still exactly as `migrate` wrote it (also one written by 0.4) is written again when this changes it, so an older app gets the fix with its next `migrate`, or after `node strut make:factory Category`.

## Skipping on purpose: `skip(reason)`

Sometimes a seeder has nothing to do, for example because its table already has rows. Call `skip()` with a short reason, then `return`:

```ts
if (await Post.query().exists()) return skip('posts already has rows')
```

**What you'll see:**

```text
Skipped PostSeeder (posts already has rows)
```

A skipped seeder is reported as **skipped**, never as seeded, and it isn't remembered. So `node strut migrate` offers it again next time, for example after `migrate:fresh` emptied the table.

## What `run()` receives

`run()` gets one object. You can ignore it and use your models directly.

| Name | What it is |
|---|---|
| `env` | `APP_ENV` as a string (`local`, `testing`, `staging`, `production`), or `undefined` |
| `skip(reason?)` | Say this seeder did nothing on purpose (above) |
| `call(seeders)` | Run other seeders, in order; each runs at most once per run |
| `faker` | The fake-data generator factories use (`faker.sentence()`, `faker.email()`, `faker.pick([...])`…) |
| `tenantId` | The team this run seeds (`--tenant`), or `undefined` |
| `db` | The database connection, for the rare [raw SQL](../database/#running-your-own-sql) a seeder needs |

```ts title="database/seeders/demo-data.seeder.ts"
import { defineSeeder } from '@strutvane/framework/database'
import PostFactory from '../factories/post.factory.ts'

/** Lots of demo posts, but only on developers' machines. */
export default defineSeeder({
  async run({ env, skip }) {
    if (env !== 'local') return skip('demo data is for local development only')
    await PostFactory.count(200).create()
  },
})
```

## Creating a seeder that isn't about a new table

For a table that already exists, or data that isn't about one table (for example "demo data"), use `make:seeder`:

```bash
node strut make:seeder DemoData
```

**What you'll see:** `database/seeders/demo-data.seeder.ts`, with an empty `run()`. Run it with `node strut db:seed --class=DemoDataSeeder`, or call it from `database.seeder.ts`.

## The order seeders run in

`database/seeders/database.seeder.ts` is the **main seeder**: the one `db:seed` runs. It calls every other seeder, in order:

```ts title="database/seeders/database.seeder.ts"
import { defineSeeder } from '@strutvane/framework/database'
import CategorySeeder from './category.seeder.ts'
import PostSeeder from './post.seeder.ts'
import UserSeeder from './user.seeder.ts'

/**
 * Seeds the database (`node strut db:seed`). `node strut make:migration … --seeder` adds each
 * new seeder to the list between the markers, after the seeders of the tables it depends on.
 * Everything outside the markers is yours.
 */
export default defineSeeder({
  async run({ call }) {
    // strut:seeders:start
    await call([UserSeeder, CategorySeeder, PostSeeder])
    // strut:seeders:end
  },
})
```

`call([...])` runs the seeders you pass, one after another. The list between `// strut:seeders:start` and `// strut:seeders:end` is **maintained by the CLI**: `make:migration --seeder` adds each new seeder there (with its import), after the ones it depends on. Leave the markers in place. You may add your own code **outside** them, for example a seeder you only want in some environments:

```ts title="database/seeders/database.seeder.ts (excerpt)"
  async run({ call, env }) {
    // strut:seeders:start
    await call([UserSeeder, CategorySeeder, PostSeeder])
    // strut:seeders:end
    if (env === 'local') await call([DemoDataSeeder])
  },
```

A seeder may also say which tables' seeders must run before it, with `after`:

```ts
export default defineSeeder({
  after: ['users', 'categories'],
  async run() {
    // the users and categories are there by now
  },
})
```

**What you'll see** for `node strut db:seed` (something like this):

```text
  ✔ Seeded UserSeeder
  ✔ Seeded CategorySeeder
  ✔ Seeded PostSeeder
```

## When seeders run

You rarely run seeders by hand, because `node strut migrate` does it for you:

| Situation | What happens |
|---|---|
| **Development**, a seeder that hasn't run yet | It runs **once**, as part of `node strut migrate`. |
| **Development**, a seeder that already ran | It's skipped. Strutvane remembers it in a `seeders` table, so you never get duplicates. |
| A seeder that called `skip()` | Not remembered, so it's offered again next time. |
| You want them again, on purpose | `node strut migrate --seed` or `node strut db:seed`. |
| **Production** (`APP_ENV=production`) | Nothing is seeded, unless you pass `--force`. |

The `seeders` table is internal, like `migrations`: it never gets an API or a screen.

```bash
node strut migrate                 # migrate, then run seeders that haven't run yet (development)
node strut db:seed                 # run every seeder again
node strut migrate --seed          # migrate, then run every seeder again
node strut migrate:fresh --seed    # start over: drop everything, migrate, seed (development only)
```

### Running one seeder: `--class`

While you work on one seeder, run only that one:

```bash
node strut db:seed --class=PostSeeder
```

It runs `post.seeder.ts` and nothing else, even if it already ran. The seeders it depends on aren't run for you, so their rows must already exist.

### Seeding in production: `--force`

Production data that every installation needs (a list of countries, your plans) can come from a seeder, run on purpose:

```bash
node strut db:seed --class=CountrySeeder --force
```

Without `--force`, `db:seed` refuses in production, so nobody seeds a live server by accident. Write production seeders so they're safe to run twice (see the advanced example below).

### The test database

Under `APP_ENV=testing`, `db:seed` works on the test database (`DB_TEST_DATABASE`), like the other database commands. See [Database: Getting Started](../database/#the-test-database).

### With Docker or without

The commands are the same. With Docker, the database runs in a container and `.env` points the app at it. Without Docker, they run against the database in `.env` (XAMPP, MAMP, Laragon, your own install; see [Database: Getting Started](../database/)). On Windows, macOS and Linux the commands are identical.

## Three seeders, from small to advanced

**Small: fixed starting data.** A list your app needs to work, the same everywhere.

```ts title="database/seeders/category.seeder.ts"
import { defineSeeder } from '@strutvane/framework/database'
import { Category } from '../../app/models/category.ts'

export default defineSeeder({
  async run() {
    for (const name of ['News', 'Guides', 'Releases']) {
      await Category.forceCreate({ name })
    }
  },
})
```

**What you'll see:** three rows in `categories`, with ids, slugs (if the table has one) and timestamps filled in.

`forceCreate()` is for **trusted code** like seeders: it may set any real column, including ones that aren't in the model's `fillable` list (like `author_id`), but never Strutvane's own columns such as `id` or `created_at`. Forms and the API use `create()`, which only accepts `fillable` columns. See [Mass Assignment](../orm-mass-assignment/).

**Typical: data that depends on other rows.** Look the parent up instead of guessing its id, and say you need it with `after`.

```ts title="database/seeders/post.seeder.ts"
import { defineSeeder } from '@strutvane/framework/database'
import { Post } from '../../app/models/post.ts'
import { User } from '../../app/models/user.ts'

export default defineSeeder({
  after: ['users'],
  async run() {
    const author = await User.query().where('email', 'user1@example.test').firstOrFail()
    await Post.forceCreate({ title: 'Welcome', body: 'Hello from the seeder.', status: 'published', author_id: author.id })
  },
})
```

**What you'll see:** one post by the first sample user. If that user doesn't exist, `firstOrFail()` stops the seeder with `No row in "users" matching your query.`

**Advanced: safe to run twice, all or nothing.** Production seeders (run with `--force`) should never create duplicates, and should never stop halfway:

```ts title="database/seeders/country.seeder.ts"
import { defineSeeder, transaction } from '@strutvane/framework/database'
import { Country } from '../../app/models/country.ts'

export default defineSeeder({
  async run() {
    // A transaction: if one insert fails, none of them stay.
    await transaction(async () => {
      for (const [code, name] of [['FR', 'France'], ['DE', 'Germany'], ['IN', 'India']] as const) {
        const exists = await Country.query().where('code', code).exists()
        if (!exists) await Country.forceCreate({ code, name })
      }
    })
  },
})
```

**What you'll see:** the first run creates three countries; a second run changes nothing. See [Transactions](../orm-transactions/).

## Seeding tables that belong to a team

If your app has teams (see [Multi-tenancy](../tenancy/)), a team's tables can only be written **inside** that team. The simplest way is `--tenant`:

```bash
node strut db:seed --class=ProjectSeeder --tenant=0193a0b2-0000-7000-8000-00000000000a
```

Or, to seed every team in one go, wrap the work in `runWithTenant`:

```ts title="database/seeders/project.seeder.ts"
import { defineSeeder, runWithTenant } from '@strutvane/framework/database'
import { Project } from '../../app/models/project.ts'
import { Team } from '../../app/models/team.ts'

export default defineSeeder({
  after: ['teams'],
  async run() {
    for (const team of await Team.all()) {
      await runWithTenant(team.id, async () => {
        await Project.forceCreate({ name: 'Getting started' })
      })
    }
  },
})
```

**What you'll see:** one "Getting started" project per team, each with its team's `tenant_id` filled in for you. Without a team, the ORM stops with `tenant_required` instead of guessing one.

`migrate` seeds with no team active. So a seeder for a team's table should step aside there, and seed on purpose with `--tenant`. Since framework 0.5.6, `node strut make:migration create_projects_table --seeder` in a teams app writes exactly that:

```ts title="database/seeders/project.seeder.ts"
import { defineSeeder } from '@strutvane/framework/database'
import { Project } from '../../app/models/project.ts'
import ProjectFactory from '../factories/project.factory.ts'

export default defineSeeder({
  async run({ tenantId, skip }) {
    if (tenantId === undefined)
      return skip(
        'projects rows belong to a team: run node strut db:seed --class ProjectSeeder --tenant <team id>',
      )
    if (await Project.query().exists()) return skip('projects already has rows in this team')
    await ProjectFactory.count(10).create()
  },
})
```

(The generated file also has a comment on top; it's left out here.) **What you'll see** on `migrate`:

```text
Skipped ProjectSeeder (projects rows belong to a team: run node strut db:seed --class ProjectSeeder --tenant <team id>); migrate offers it again next time
```

## Fake data with factories

A **factory** is a recipe for one realistic fake record. `--seeder` creates one next to your seeder, and the first `migrate` fills it in. You can write your own values too:

```ts title="database/factories/post.factory.ts"
import { defineFactory } from '@strutvane/framework/database'
import { Post } from '../../app/models/post.ts'

export default defineFactory(Post, ({ faker, sequence }) => ({
  title: `${faker.sentence()} (${sequence})`,
  body: faker.paragraph(),
  status: faker.pick(['draft', 'published']),
}))
```

Use it from a seeder:

```ts title="database/seeders/post.seeder.ts (with factories)"
import { defineSeeder } from '@strutvane/framework/database'
import { User } from '../../app/models/user.ts'
import PostFactory from '../factories/post.factory.ts'

export default defineSeeder({
  after: ['users'],
  async run() {
    const users = await User.query().get()
    await PostFactory.count(10).create()                                // 10 saved posts
    await PostFactory.count(3).state({ status: 'published' }).create()  // a state: override some values
    await PostFactory.count(20).recycle(users).create()                 // reuse existing users as authors
  },
})
```

- A **state** overrides some values (`{ status: 'published' }`).
- A **sequence** is the counter your definition receives (1, 2, 3…), so every record can differ.
- `for(parent)` attaches the records to an existing parent; `has(otherFactory)` creates children for each record.
- `recycle(models)` picks parents from a list you pass, instead of creating a new user for every post (a common reason demo databases fill up with thousands of users).

Factories write through `forceCreate()` (trusted code) and run inside the active team on team tables. Every option is on [Factories](../orm-factories/).

## The first admin user

Your **real** first admin is never seeded from a file. With `@strutvane/auth`, `npm run setup` (which the installer runs for you) creates it, and the admin's password is never written to any file. The installer either generates one and shows it **once** in the terminal, or lets you type one.

The new app's `user.seeder.ts` only adds five **sample** users (`user1@example.test` … `user5@example.test`) for local development, and does nothing in `staging` or `production`.

Missed the one-time password? Set a new one:

```bash
node strut auth:user:password admin@my-app.test
```

To make another account from the terminal, use `node strut auth:user:create` (see [Authentication](../authentication/#creating-accounts-from-the-command-line)).

## Common mistakes

### mass_assignment in a seeder

```text
"author_id" can't be mass-assigned on "posts". If users may set it, add it to `fillable` in Model('posts', { fillable: [...] }). If your own code sets it, assign it directly (model.author_id = value) or use forceCreate().
```

**Why:** `create()` only accepts `fillable` columns, even in a seeder.

**Fix:** seeders are trusted code, so use `forceCreate()` (factories already do):

```ts
await Post.forceCreate({ title: 'Hello', author_id: author.id })
```

### "No seeder named … in database/seeders"

```text
No seeder named PostsSeeder in database/seeders. Seeders there: DatabaseSeeder, PostSeeder, UserSeeder.
```

**Why:** the name after `--class` doesn't match a seeder file. The code is `seeder_not_found`.

**Fix:** use one of the names it lists: `node strut db:seed --class=PostSeeder`.

### `db:seed` refuses in production

**Why:** with `APP_ENV=production`, every command that writes needs `--force`, so nobody seeds a live server by accident.

**Fix:** if you really mean it, run one safe-to-repeat seeder: `node strut db:seed --class=CountrySeeder --force`. Create real users with `node strut auth:user:create`.

### "PostSeeder failed and was rolled back: NOT NULL constraint failed: posts.category_id"

```text
PostSeeder failed and was rolled back: NOT NULL constraint failed: posts.category_id
```

**Why:** the posts factory leaves a required foreign key empty. Before 0.5, `migrate` left `category_id` as a comment when `categories` had no factory.

**Fix:** make sure the parent has a model, then let `migrate` write its factory (or write one yourself and fill the key):

```bash
node strut make:factory Category
node strut migrate
```

### "No row in "users" matching your query" from a seeder

```text
ModelNotFoundError: No row in "users" matching your query. It may not exist, may be soft-deleted, or may belong to another tenant.
```

**Why:** the seeder ran before the seeder of the table it depends on, so the parent row isn't there yet.

**Fix:** add the parent's table to `after` (`after: ['users']`), and check the order in `database.seeder.ts`.

### My seeder created the same rows twice

**Why:** you ran it on purpose (`db:seed` or `--seed`) and it doesn't check what's already there.

**Fix:** make it safe to run twice (see the advanced example, or the `skip()` check in the generated seeder), or start over on your machine with `node strut migrate:fresh --seed`.

### My new seeder never ran

**Why:** in development it already ran once (it's remembered in the `seeders` table), or it's outside `database/seeders/`, or its file name doesn't end in `.seeder.ts`.

**Fix:** run it again with `node strut db:seed --class=PostSeeder`; check the file is `database/seeders/<name>.seeder.ts` and default-exports `defineSeeder({ … })`.

### tenant_required in a seeder

```text
"projects" is tenant-scoped, but no tenant is active. Wrap the work in runWithTenant(tenantId, () => …) (the HTTP layer does this for you per request). Deliberate cross-tenant jobs use .unsafeWithoutTenancy(reason), which is audited.
```

**Why:** a seeder runs outside any request, so no team is active. Without `--tenant`, seeders run inside `runWithoutTenant('seeders', …)`, but that only lets hand-written SQL name a team's table: model queries and factories on it still need a team. Since framework 0.5.7 the message goes on to say so, and names `node strut db:seed --class <SeederName> --tenant <tenant id>`; when `migrate` ran the seeder, its warning names that command too instead of "run migrate again".

**Fix:** run it with `--tenant=<team id>`, or wrap the writes in `runWithTenant(team.id, …)`, as in [Seeding tables that belong to a team](#seeding-tables-that-belong-to-a-team). If `migrate` should leave it alone, let it step aside with `skip()` when no team is active, as the same section shows.

## Next steps

- [Factories](../orm-factories/): states, sequences, relations and `recycle()`.
- [Mass Assignment](../orm-mass-assignment/): `create()` versus `forceCreate()`.
- [Migrations](../migrations/): `migrate --seed`, `migrate:fresh --seed` and the other commands.
- [Database Testing](../database-testing/): use seeders and factories to set up each test.
