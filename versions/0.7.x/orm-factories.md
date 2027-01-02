---
title: "Factories"
description: "Make realistic fake records for tests and seeders: define a factory once, then create one, ten, or fifty with states, parents, children and shared parents."
---

A **factory** is a recipe for one fake record. Instead of typing out a post with a title, a body and an author every time a test or a seeder needs one, you describe a typical post once. Then you ask for "ten of those", or "three published ones by this user".

Use factories in two places: **tests**, where every test needs its own small set of data, and **seeders**, where you fill a development database with enough realistic rows that the screens look real (see [Seeding](../seeding/)).

:::tip[In short]
A factory file is `export default defineFactory(Post, ({ faker, sequence }) => ({ … }))` in `database/factories/`.
Import it and ask for records: `await PostFactory.count(10).for(ada, 'author_id').create()`.
:::

## What you get today

Ask for a factory when you create a table:

```bash
node strut make:migration create_posts_table --factory
```

**What you'll see** (something like this):

```text
✔ Created database/migrations/2026_11_14_093000_create_posts_table.ts
✔ Created app/models/post.ts
✔ Created database/factories/post.factory.ts
```

`--factory` adds only the factory. `--seeder` adds the seeder **and** its factory, and registers the seeder, because a seeder usually uses the factory (see [Seeding](../seeding/)). `node strut make:factory Post` writes a factory for a model on its own.

The new file starts empty on purpose:

```ts title="database/factories/post.factory.ts"
import { defineFactory } from '@strutvane/framework/database'
import { Post } from '../../app/models/post.ts'

/**
 * Fake `posts` rows for seeders and tests. `node strut migrate` fills this in from the
 * migration's columns while the file is unchanged; after that it is yours. Values come from
 * `({ faker, sequence }) => ({ title: faker.sentence() })`.
 */
export default defineFactory(Post, () => ({}))
```

Add your columns to the migration and run `node strut migrate`. While the factory is still exactly as written, `migrate` fills it in for you: a fake value for every column a row needs, with `sequence` in every unique column, and the parent's factory for a required foreign key. Change one character, and the file is yours: `migrate` never touches it again.

## Defining a factory

```ts title="database/factories/post.factory.ts"
import { defineFactory } from '@strutvane/framework/database'
import { Post } from '../../app/models/post.ts'
import UserFactory from './user.factory.ts'

export default defineFactory(Post, ({ faker, sequence }) => ({
  title: `${faker.sentence()} #${sequence}`,
  body: faker.paragraph(),
  status: faker.pick(['draft', 'published']),
  author_id: UserFactory,   // a new user per post, unless you recycle some (below)
}))
```

- `faker` makes realistic fake values. It has `name()`, `firstName()`, `lastName()`, `email()`, `word()`, `words(n)`, `sentence()`, `paragraph()`, `number({ min, max })`, `decimal(…)`, `boolean()`, `pick([...])`, `uuid()`, `date()` and `pastDate()`.
- `sequence` counts up for values that must be unique. Since framework 0.6.2 it counts for the **whole process**, not per `create()` call, and its first number is above the rows already in the table. So a second seeder, a nested factory chain and a second `db:seed` no longer collide on the slugs and e-mails made from it. `raw()` previews the next numbers without using them up.
- A seeder that stops inside a factory names the chain that was running, such as `ProductDetailSeeder → ProductDetailFactory → CategoryFactory stopped: …`.
- The keys are typed by the table's columns, so a typo or a wrong value type doesn't compile.
- A foreign key may be another factory: then a parent is created for each record.

`sequence` is unique, not a position. Each `create()` call goes on from the last number that factory handed out in this process (and never starts at or below the rows already in its table, soft-deleted ones included), so it is not 1, 2, 3… again for every call. Code that picks from a list with `(sequence - 1) % 12` works for the first call and goes wrong from the second. For a counter that restarts with each call, keep your own variable in a closure:

```ts title="database/seeders/department.seeder.ts"
const NAMES = ['Cardiology', 'Neurology', 'Oncology'] as const

for (const branch of branches) {
  let index = 0 // this call's own counter: 0, 1, 2… again for every branch
  await DepartmentFactory.count(NAMES.length)
    .state(() => ({ branch_id: branch.id, name: NAMES[index++] ?? 'General' }))
    .create()
}
```

## Making records

Import the factory file's default export, and ask:

| You want | Write |
|---|---|
| One saved post | `await PostFactory.create()` |
| Ten saved posts | `await PostFactory.count(10).create()` |
| Some values fixed | `await PostFactory.state({ status: 'published' }).create()` |
| One value overridden | `await PostFactory.create({ title: 'Pinned' })` |
| Values that depend on the row | `.state((attributes, { sequence }) => ({ title: \`Post ${sequence}\` }))` |
| The same fake data every run | `await PostFactory.seed(42).count(5).create()` |
| The values, without saving | `PostFactory.raw()` |

Without `count()`, `create()` returns one model; with it, an array. A **state** is a set of values laid over the definition, like "published" or "featured". Chain several; later ones win.

Factories are **immutable**: every method returns a new factory, so a shared base can't be changed by accident.

```ts
const published = PostFactory.state({ status: 'published' })
await published.count(3).create()   // three published posts
await PostFactory.create()          // still the plain definition
```

### Records that belong to another one: `for()`

```ts
import PostFactory from '../../database/factories/post.factory.ts'
import UserFactory from '../../database/factories/user.factory.ts'

const ada = await UserFactory.create()
await PostFactory.count(5).for(ada, 'author_id').create()   // five posts by Ada
```

`for(model, foreignKey)` fills in the foreign key with the parent's id instead of creating a new parent. Without the second argument it guesses `<parent table in the singular>_id` (`user_id` for a user).

### Records with children: `has()`

```ts
const author = await UserFactory.has(PostFactory.count(3), 'author_id').create()
// one user, three new posts whose author_id is that user
```

### Sharing parents: `recycle()`

Without care, `PostFactory.count(50).create()` creates **50 different authors**, one per post, which makes demo data look odd. `recycle()` hands the factory existing records to reuse whenever it needs a parent:

```ts
const authors = await UserFactory.count(3).create()
await PostFactory.count(50).recycle(authors).create()
// 50 posts, spread over the same 3 authors
```

### Tenant tables

On a tenant table, a factory runs inside the active tenant, like every other write:

```ts
await runWithTenant(teamId, () => ProjectFactory.count(5).create())
```

`node strut db:seed --tenant=<id>` runs your seeders inside a tenant for you.

### In tests

```ts title="tests/feature/published-posts.test.ts (excerpt)"
const ada = await app.run(() => UserFactory.create())
await app.run(() => PostFactory.count(3).for(ada, 'author_id').state({ status: 'published' }).create())
await app.run(() => PostFactory.count(2).for(ada, 'author_id').state({ status: 'draft' }).create())

expect(await app.run(() => Post.query().where('status', 'published').count())).toBe(3)
```

Models use the database of the current app, so test code runs them inside `app.run(…)`. See [Database Testing](../database-testing/).

## Why factories save with `forceCreate()`

A factory is your own trusted code, so it writes through `forceCreate()`: it may set `author_id` and other columns people may not set from a form. Casts, slugs, timestamps and the tenant scope still apply. Never feed request data into a factory (see [Mass Assignment](../orm-mass-assignment/)).

## Common mistakes

### A database error about a missing `author_id`

**Why:** the definition doesn't set a required column that links to another table, so the database refuses the insert.

**Fix:** give the definition a parent factory, or pass the parent when you create:

```ts
await PostFactory.for(author, 'author_id').create()
```

### "needs a definition function"

```text
OrmUsageError: defineFactory(Model, ({ faker, sequence }) => ({ … })) needs a definition function.
```

**Why:** the second argument of `defineFactory` must be a function that returns one record's values.

**Fix:**

```ts
export default defineFactory(Post, ({ sequence }) => ({ title: `Post ${sequence}` }))
```

### Unique values clash

**What you'll see:** a `UniqueViolationError` naming the column, or a `CastError` saying a value "is longer than" its column allows.

**Why:** a fixed value in the definition (or a fake value from a small set) repeats across records, or fake text is longer than its column.

**Fix:** build unique values from `sequence`, and keep fake text within the column's length:

```ts
export default defineFactory(Tag, ({ sequence }) => ({ name: `tag-${sequence}` }))
```

### Fifty posts made fifty users

**Why:** `author_id: UserFactory` makes a new parent for every record.

**Fix:** reuse parents with `recycle()`:

```ts
await PostFactory.count(50).recycle(await UserFactory.count(3).create()).create()
```

## Next steps

- [Seeding](../seeding/): run factories from seeders.
- [Database Testing](../database-testing/): fresh data for every test.
- [Mass Assignment](../orm-mass-assignment/): why factories use `forceCreate()`.
