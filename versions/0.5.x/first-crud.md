---
title: Your First CRUD in 5 Minutes
description: Build a complete "Posts" feature (a database table, a secured JSON API, admin screens and a sidebar entry) from one migration and two commands, step by step.
---

**CRUD** stands for create, read, update and delete: the four things you do with records in any business app. In this guide you'll add **blog posts** to a new app. You'll write about fifteen lines of code, and at the end you'll have:

- a `posts` table in your database;
- a JSON API to list, search, create, update and delete posts;
- admin screens: a list with search, filters and pages, create and edit forms, and a detail page;
- **Posts** in the sidebar, for everyone who's allowed to see it;
- fake posts to play with.

:::tip[In short]
Run `node strut make:migration create_posts_table --seeder`, add your columns to the migration, then run `node strut migrate`.
That one command builds the table, the types, the API, the screens and the sidebar entry.
Columns live only in the migration, so everything else always matches it.
:::

**Before you start:** create an app and start it, as shown in [Installation](../installation/):

```bash
npm create strutvane@latest my-app
cd my-app
npm run dev
```

Leave `npm run dev` running, and open a **second terminal** in the `my-app` folder for the commands below. (With Docker, type the commands exactly the same way: `node strut` forwards them into the app container.)

:::caution[Did you turn teams on?]
This guide is for an app **without** teams (the installer's default). With teams on, each step needs a little more in 0.5: add `t.tenant()` to the migration yourself (step 2), write a policy that uses your team roles before anyone can use the API (step 5), and seed the table inside a team. [Adding a table in a teams app](../tenancy/#adding-a-table-in-a-teams-app) shows all three.
:::

## Step 1: Make the migration

A **migration** is a small file that describes one change to your database, like "create a posts table". Ask Strutvane to write one:

```bash
node strut make:migration create_posts_table --seeder
```

**What you'll see** (something like this):

```text
  create    database/migrations/2026_11_14_093000_create_posts_table.ts
  create    app/models/post.ts
  create    database/factories/post.factory.ts
  create    database/seeders/post.seeder.ts
  update    database/seeders/database.seeder.ts
✔ migration-first: 5 file(s) written.
Next: node strut migrate
```

Strutvane reads the name `create_posts_table` as "create a table called `posts`". Because it creates a table, it **also writes the model**, `app/models/post.ts`. `--seeder` adds a **seeder** (code that fills the table) and the **factory** it uses (a recipe for one fake post), and adds the seeder to the list in `database.seeder.ts`. `--factory` alone adds only the factory. The date at the start of the file name is the current time in UTC; it keeps migrations in order.

## Step 2: Describe your columns

Open the new migration. It already has an `id` and timestamps. Add the columns a post needs:

```ts title="database/migrations/2026_11_14_093000_create_posts_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create('posts', (t) => {
      t.id()
      t.string('title', 200)
      t.slug('slug').from('title')
      t.text('body').nullable()
      t.decimal('price', 12, 2).default(0)
      t.enum('status', ['draft', 'published']).default('draft')
      t.foreignId('author_id').constrained('users')
      t.timestamps()
      t.softDeletes()
    })
  },
  down(schema) {
    schema.dropIfExists('posts')
  },
})
```

Line by line:

| Line | What it makes |
|---|---|
| `t.id()` | An auto-increment primary key called `id`. |
| `t.string('title', 200)` | Required text, at most 200 characters. Columns are required unless you add `.nullable()`. |
| `t.slug('slug').from('title')` | A URL-friendly copy of the title, filled in for you: "Hello World" becomes `hello-world`. |
| `t.text('body').nullable()` | Long text that may be empty. |
| `t.decimal('price', 12, 2).default(0)` | An exact number with 2 decimals, `0` when not given. |
| `t.enum('status', ['draft', 'published']).default('draft')` | One value from a fixed list. The form shows a select. |
| `t.foreignId('author_id').constrained('users')` | A link to a user. Because `users` is one of Strutvane's own tables, with no screen of its own, the form shows it as a number. |
| `t.timestamps()` | `created_at` and `updated_at`, kept up to date for you. |
| `t.softDeletes()` | `deleted_at`: "delete" hides a post instead of erasing it, so it can be restored. |

`down()` says how to undo `up()`, so `node strut migrate:rollback` can take the change back.

**Leave the model and the factory as they are for now.** While they're still exactly as `make:migration` wrote them, the next step fills them in from your columns for you.

:::tip[Columns live only in migrations]
You never list columns on the command line or repeat them in the model. The migration is the single source of truth, and Strutvane works out everything else from it.
:::

## Step 3: Migrate

```bash
node strut migrate
```

This one command does all of this, in order:

1. **Creates the `posts` table.** On PostgreSQL and SQLite, a failing migration leaves nothing half-done.
2. **Fills in your new model and factory.** The model gets `fillable` (the columns people may set through forms and the API) and an `author()` relation for `author_id`. The factory gets a fake value for each column a row needs.
3. **Regenerates your TypeScript types and metadata** in `.strutvane/`, so `post.title` is a `string` and `post.status` is `'draft' | 'published'`.
4. **Registers the API** for posts in `routes/resources.gen.ts`, and with it the admin screens and the **Posts** sidebar entry.
5. **Seeds** the new `post.seeder.ts` once, so you get fake posts. It remembers that it ran, so it won't add more next time.

**What you'll see** (something like this):

```text
✔ Migrated 2026_11_14_093000_create_posts_table (batch 2)
Filled app/models/post.ts from its migration (fillable and belongsTo relations)
Filled database/factories/post.factory.ts from its migration (fake values for each column a row needs)
Post.author() points to users, an internal table: use it in your code (await post.author().first()). It is not includable through the generated API (?include=author), and admin forms show author_id as a number.
Updated .strutvane/resources.json
Updated .strutvane/types/models.d.ts
Updated routes/resources.gen.ts
✔ registered: API /api/posts · UI /posts · menu "Posts"
✔ Seeded PostSeeder (new; it won't run again)
```

Now open `app/models/post.ts`. It looks something like this:

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { User } from './user.ts'

/**
 * The `posts` table. Its columns come from the migrations (`node strut migrate` regenerates
 * the types), so they are never repeated here. Add relations, scopes and accessors in the class.
 */
export class Post extends Model('posts', {
  // The columns a request may set with Post.create(…) / fill(…), filled in from the migration
  // while this model was new. It is your file now: migrate never rewrites it.
  fillable: ['title', 'slug', 'body', 'price', 'status', 'author_id'],
}) {
  /** The users row this one belongs to (posts.author_id → users.id). */
  author() {
    return this.belongsTo(User, 'author_id')
  }
}
```

From now on the file is yours: Strutvane never rewrites it again. Anything not in `fillable` (like `id` or `created_at`) is refused when someone sends it, so nobody can set a field you didn't mean to expose. Columns that look like privileges (`is_admin`, `role`, `owner_id`, …) and secrets (`password`) are left out on purpose, with a comment saying why.

## Step 4: Look at what you built

Go back to the browser at [http://localhost:3000](http://localhost:3000). **Posts** is in the sidebar. You're signed in as the admin, who may do everything; other users see Posts only once a policy allows it (Step 5). Click it and try:

- **Search** for a word: it looks in the title and other text columns.
- **Sort** by clicking a column header.
- **Filter** by status.
- **Create** a post. Leave the title empty and you'll see a friendly validation message.
- **Open** a post: the address uses its slug, like `/posts/hello-world`.
- **Delete** a post, then show deleted posts and **restore** it.

The same data is available as JSON. While signed in in the browser, open:

```text
http://localhost:3000/api/posts?search=hello&sort=-created_at
```

**What you'll see** (something like this):

```json
{
  "data": [
    { "id": 1, "title": "Hello World", "slug": "hello-world", "status": "draft", "price": "0.00", "author_id": 1,
      "created_at": "2026-11-14T09:31:02.000Z", "updated_at": "2026-11-14T09:31:02.000Z", "deleted_at": null }
  ],
  "meta": { "page": { "number": 1, "size": 25, "hasMore": false } }
}
```

`search` and `sort` work on every list. The `author()` method that `migrate` wrote works in your own code (`await post.author().first()`), but `users` is one of Strutvane's own tables, with no API of its own, so the API doesn't add authors with `?include=author`. Relationships between your own tables can be included, such as a post's tags with `?include=tags` (see [Relationships](../orm-relationships/)). Errors come back in one standard shape (RFC 9457 "problem details") with a stable `code`, and validation errors list every problem field at once. See [Validation](../validation/).

## Step 4b: Use the API from a terminal

Scripts, mobile apps and other servers use the API with an **API token** instead of a browser session. Create one as shown in [API Tokens](../api-tokens/), then keep it in a variable so the commands below stay short:

| Shell | Set the variable |
|---|---|
| macOS / Linux (bash, zsh) | `TOKEN=your_token_here` |
| Windows PowerShell | `$TOKEN = 'your_token_here'` |

In PowerShell, type `curl.exe` instead of `curl` (plain `curl` is a different PowerShell command), and use `$TOKEN` exactly as below.

### Create a post

```bash
curl -X POST http://localhost:3000/api/posts \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Hello World","body":"My first post.","status":"draft","author_id":1}'
```

**What you'll see:** status `201 Created`, a `Location` header pointing at the new post, and the post itself, with the slug filled in from the title (something like this):

```json
{
  "data": { "id": 11, "title": "Hello World", "slug": "hello-world", "body": "My first post.", "price": "0.00", "status": "draft", "author_id": 1,
            "created_at": "2026-11-14T09:40:00.000Z", "updated_at": "2026-11-14T09:40:00.000Z", "deleted_at": null }
}
```

### Send something wrong

Leave out the title and pick a status that doesn't exist:

```bash
curl -X POST http://localhost:3000/api/posts \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"archived"}'
```

**What you'll see:** status `422`, with **every** problem at once, each on its field (something like this):

```json
{
  "type": "https://strutvane.dev/errors/validation-failed",
  "title": "Some fields need attention",
  "status": 422,
  "code": "validation_failed",
  "issues": [
    { "path": ["title"], "code": "invalid_type", "message": "Title is required." },
    { "path": ["status"], "code": "invalid_value", "message": "Status must be one of: draft, published." }
  ]
}
```

Now send a post with one extra field the API doesn't accept:

```bash
curl -X POST http://localhost:3000/api/posts \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Sneaky","author_id":1,"is_admin":true}'
```

**What you'll see:** `422` again, this time for the unknown field:

```text
"is_admin" is not a field you can send here. Remove it from the request body.
```

Unknown fields are refused on purpose: a typo, or an attempt to set `is_admin`, never passes silently.

### Change and delete

```bash
# change only the status (PATCH sends only the fields you change)
curl -X PATCH http://localhost:3000/api/posts/hello-world \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"status":"published"}'

# soft-delete it (it can be restored from the Deleted filter in the UI)
curl -X DELETE http://localhost:3000/api/posts/hello-world -H "Authorization: Bearer $TOKEN"
```

**What you'll see:** `200` with the updated post, then `204 No Content` (an empty answer that means "done"). Notice the address uses the slug, `hello-world`, not the id.

### List, search, sort and filter

| You want | Add to `/api/posts` |
|---|---|
| Page 2, 50 per page | `?page[number]=2&page[size]=50` (at most 100) |
| The total count too | `?page[total]=true` |
| Posts mentioning "launch" | `?search=launch` |
| Newest first, then by title | `?sort=-created_at,title` |
| Only drafts | `?filter[status]=draft` |
| Drafts or published | `?filter[status][in]=draft&filter[status][in]=published` |
| Price of at least 10 | `?filter[price][gte]=10` |
| Each post's tags (once `Post` has a `tags()` relationship) | `?include=tags` |

To ask for several values, repeat the key, as in the "Drafts or published" row: a comma is part of the value, never a separator. A field that can't be sorted or filtered is a `422` that says which ones can. See [Search & Filters](../crud-search/).

## Step 5: Let other people use Posts

Until a table has a policy, only **admins** may use it; everyone else is denied. That's on purpose: a new feature is never open by accident. A **policy** is a small class that says who may do what. Create one:

```bash
node strut make:policy Post
```

It writes `app/policies/post.policy.ts`: admins may still do everything, and other signed-in users may list and view posts. A method that's missing (like `create`) refuses everyone else. Add the rules you want, for example "members may create posts, and change their own":

```ts title="app/policies/post.policy.ts"
import { type AuthUser, hasAdminRole } from '@strutvane/framework'
import type { Post } from '../models/post.ts'

export default class PostPolicy {
  /** Admins may do everything. */
  before(user: AuthUser | null): boolean | undefined {
    return hasAdminRole(user) ? true : undefined
  }

  viewAny(user: AuthUser | null): boolean {
    return user !== null
  }

  view(user: AuthUser | null, _post: Post): boolean {
    return user !== null
  }

  create(user: AuthUser | null): boolean {
    return user !== null
  }

  update(user: AuthUser | null, post: Post): boolean {
    return user !== null && post.author_id === Number(user.id)
  }

  delete(user: AuthUser | null, post: Post): boolean {
    return user !== null && post.author_id === Number(user.id)
  }
}
```

**What you'll see:** a member now finds Posts in the sidebar and can create posts. Edit and Delete appear only on their own posts, and the API answers `403` if they try someone else's. The policy is found by its file name, so there's nothing to register. See [Authorization](../authorization/) for rules that also filter lists in SQL.

## Step 6: Make it yours

The screens follow your migrations: a column you add later shows up by itself after `node strut migrate`. To change how the admin looks, put your brand colour, font and corner radius in `resources/ui/theme.css`, and add pages of your own in `resources/ui/main.tsx`. See [Customising Screens](../crud-customising/) and [Frontend](../frontend/).

## Step 7: Change your mind later

Need a subtitle? Don't edit an old migration that has already run. Add a new one:

```bash
node strut make:migration add_subtitle_to_posts_table
```

The name means "change the `posts` table", so the new file starts with `schema.table('posts', …)`. Add the column:

```ts title="database/migrations/2026_11_14_101500_add_subtitle_to_posts_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.table('posts', (t) => {
      t.string('subtitle').nullable()
    })
  },
  down(schema) {
    schema.table('posts', (t) => {
      t.dropColumn('subtitle')
    })
  },
})
```

```bash
node strut migrate
```

**What you'll see:** the new column in the detail page and the API. Your model is yours now, so `migrate` doesn't touch it: to let people *edit* the subtitle, add `'subtitle'` to `fillable` in `app/models/post.ts`. Until then it's read-only, on purpose. If you had *removed* a column instead, every line of TypeScript that still used it would now be a compile error, so nothing breaks silently.

### Undo the last migration

Made a mistake in a migration you ran a moment ago (and nobody else has it yet)? Roll it back, fix the file, and migrate again:

```bash
node strut migrate:rollback     # runs down() of the last batch
node strut migrate              # runs your corrected up()
```

Once a migration is shared with teammates or deployed, don't edit it: write a new one instead, as above.

### Start again from scratch

While you're experimenting, you can drop every table, migrate and seed again in one go (development only: it deletes all your data):

```bash
node strut migrate:fresh --seed
```

## The same flow with Docker or without

Nothing changes in what you type. With Docker, `node strut make:migration` writes files on your computer (the project folder is shared with the container), and `node strut migrate` runs inside the `app` container, against the database container. Without Docker, both run on your computer against your database. See [Docker](../docker/).

## Common mistakes

### "is required but has no default"

```text
The new column "posts.subtitle" is required but has no default, so existing rows would have no value.
```

**Why:** the table already has rows, and they need a value for the new column.
**Fix:** make it optional or give it a default:

```ts
t.string('subtitle').nullable()
// or
t.string('subtitle').default('')
```

### Saving the form fails with "can't be mass-assigned"

```text
"subtitle" can't be mass-assigned on "posts". If users may set it, add it to `fillable` in Model('posts', { fillable: [...] }). …
```

**Why:** a column is read-only through forms and the API until you list it in `fillable`. Columns you add after the first `migrate` aren't added for you, because the model is your file by then.
**Fix:** add the column to `fillable` in `app/models/post.ts`. See [Mass Assignment](../orm-mass-assignment/).

### My model still says `fillable: []` after migrating

**Why:** `migrate` fills a model only while it's exactly as `make:migration` wrote it. If you changed even one character first, the file counts as yours and is left alone.
**Fix:** list the columns yourself, and add the relation if you want one:

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { User } from './user.ts'

export class Post extends Model('posts', {
  fillable: ['title', 'slug', 'body', 'price', 'status', 'author_id'],
}) {
  author() {
    return this.belongsTo(User, 'author_id')
  }
}
```

### `?include=author` answers 422 `include_not_allowed`

**Why:** `author()` points to `users`, one of Strutvane's own tables, and those are never included through the generated API (`migrate` says so once, when it writes the method). For relationships between your own tables, the cause is usually that the relation was added after the last `migrate`, or isn't written as a single `return this.belongsTo(…)` with no parameters.
**Fix:** read the author in your own code, or include a relationship between your own tables after running `migrate`:

```ts
const author = await post.author().first()
```

```bash
node strut migrate
```

`migrate` prints the relations it couldn't list, with the reason. See [Relationships](../orm-relationships/).

### Posts doesn't appear in the sidebar

**Why:** the sidebar only shows tables you may list. Without a policy, only admins may.
**Fix:** sign in as the admin from the installer's summary, or create a policy that allows `viewAny` (Step 5):

```bash
node strut make:policy Post
```

### The API answers 401

**Why:** the request carried no session and no token, and the API is deny by default. The answer has `"status": 401` and `"code": "unauthenticated"`.
**Fix:** send `-H "Authorization: Bearer $TOKEN"` with a token you created (Step 4b).

### The API answers 415 when I create a post

**Why:** the body was sent without `Content-Type: application/json` (curl's `-d` sends a form type by default). The answer has `"code": "unsupported_media_type"`.
**Fix:** add `-H "Content-Type: application/json"`.

### PowerShell says "A parameter cannot be found that matches parameter name 'X'"

**Why:** in Windows PowerShell, `curl` is a different command (`Invoke-WebRequest`) with other options.
**Fix:** type `curl.exe` instead of `curl`. Everything else stays the same.

### The seeder doesn't add more posts

**Why:** in development each seeder runs once and is remembered in a `seeders` table. The seeder `make:migration` writes also skips a table that already has rows, so a second run never trips a unique column.
**Fix:** to start clean, run this (development only, it deletes your data):

```bash
node strut migrate:fresh --seed
```

## What you learned

- `node strut make:migration create_x_table --seeder` writes the migration, model, seeder and factory.
- Columns go in the migration, and only there. The first `migrate` fills in `fillable` and relations for you.
- `node strut migrate` updates the database, the types, the API and the screens in one go.
- Files you own (models, migrations, policies) are never overwritten.

## Next steps

- [Migrations](../migrations/): every column type and how to change tables safely.
- [Seeding](../seeding/): starting data and fake data.
- [ORM: Getting Started](../orm/): reading and writing posts in your own code.
- [Authorization](../authorization/): decide who may see and change posts.
