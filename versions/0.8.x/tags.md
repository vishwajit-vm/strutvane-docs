---
title: "Tags"
description: "Put typed tags on any record: install @strutvane/tags, make a table taggable, attach and query tags in code or over a JSON API, and know who may see and change which tag."
---

**Tags** (`@strutvane/tags`) let people label records: a post tagged `Security` and `Release notes`, a project tagged `Urgent`. A tag has a **name**, a **slug** (the name in a fixed, comparable form, such as `release-notes`), an optional **type** (`topic`, `priority`, …) and an **order**. In an app with teams, every team has its own tags. Use it when people need to group and find records by labels they choose themselves.

:::tip[In short]
`node strut add tags`, then `node strut tags:pivot posts` and list `posts` in `config/tags.ts`.
In code, `tags().attach(post, ['Security'])` and `withAnyTags(Post.query(), ['security'])`.
Nothing is visible over HTTP until you say who may see tags in `app/policies/tag.policy.ts`.
:::

:::note
Version 0.1.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.5 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

## What you get

- Typed tags (a name, a slug, an optional type and an order) on any model.
- Attach, detach and sync tags in code, and filter queries by tags.
- A JSON API behind your policies; tags stay inside each team.
- Slugs made the same way every time, refusing lookalike letters.

## The smallest example

Add tags to an existing app:

```bash
node strut add tags
```

**What you'll see:** the package installed and these changes to your app:

- `config/tags.ts`, the settings, registered in `config/index.ts`;
- `app/policies/tag.policy.ts`, which says who may see and manage tags. It **denies everyone** until you edit it;
- `database/migrations/2026_12_13_000000_create_tags_table.ts`, the `tags` table;
- `TagsServiceProvider` from `@strutvane/tags/provider`, registered in `bootstrap/providers.ts`.

No `.env` keys are added: nothing about tags depends on the machine the app runs on. The installer never overwrites a file you already have, and running it twice changes nothing. Its last messages look something like this:

```text
Tenancy is off: tags are shared by the whole app. If the app has teams, run install:tags --tenancy before migrating.
Run `node strut migrate` to create the tags table.
Make a table taggable with `node strut tags:pivot <table>` and list it under models in config/tags.ts; say who may manage tags in app/policies/tag.policy.ts.
```

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/tags` followed by `node strut install:tags` does the same.
:::

### Teams: decide before you migrate

The installer looks at `config/tenancy.ts`. When it says `enabled: true`, the `tags` table gets your **tenant column** (the column that says which team a row belongs to, `tenant_id` by default), and the message says so:

```text
Tenancy is on: tags get the tenant column tenant_id (and row-level security on PostgreSQL).
```

You can also decide yourself with a flag. Do it before `node strut migrate`, because the migration file is written once and isn't rewritten on a second install:

```bash
node strut add tags --tenancy      # every team gets its own tags
node strut add tags --no-tenancy   # one set of tags for the whole app
```

### Making posts taggable

Each taggable table gets its own link table, a **pivot** (`post_tag` for `posts`), with real foreign keys. Create the `tags` table first, then write the pivot:

```bash
node strut migrate              # creates the tags table
node strut tags:pivot posts     # writes the post_tag migration
node strut migrate              # creates post_tag
```

**What you'll see** from `tags:pivot`, something like this (the timestamp is the current time):

```text
✔ Wrote database/migrations/2026_12_28_101500_create_post_tag_table.ts. Run node strut migrate.
Add posts: {} under models in config/tags.ts.
For withAnyTags / withAllTags, add to the posts model: tags() { return this.belongsToMany(Tag, 'post_tag') }
```

The pivot's two keys point at `posts.id` and `tags.id`, and both **cascade on delete**: deleting a post or a tag removes its links, so nothing is left behind. In an app with teams, the pivot gets the tenant column too, and the database itself refuses a link from one team's post to another team's tag. A trashed (soft-deleted) post keeps its links, and gets them back when you restore it.

Then list the table in the config:

```ts title="config/tags.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig(() => ({
  models: { posts: {} },
  types: ['topic', 'priority'],
  scripts: null,
  maxTagsPerRecord: 50,
  path: '/api/_tags',
}))
```

After a restart, posts can carry tags from app code. For the HTTP API you also need a policy ([below](#who-sees-what)).

`tags:pivot` reads the table from your schema, so `posts` must exist first. It takes the key type from the table (`t.id()` or `t.uuid('id').primary()`; a table without an `id` key can't be tagged) and never overwrites a migration: if a `create_post_tag_table` migration already exists, it says so and stops. Use `--pivot` for another pivot name, and name the same pivot in the config:

```bash
node strut tags:pivot deals --pivot=deal_labels
```

```ts title="config/tags.ts (excerpt)"
models: { deals: { pivot: 'deal_labels' } },
```

## Configuration

`config/tags.ts` holds the settings. Every value has a safe default, and the app refuses to boot when a setting is wrong or unknown, naming the setting, so a typo can't quietly make nothing taggable.

| Setting | Default | What it does |
|---|---|---|
| `models` | `{}` | The taggable tables, such as `{ posts: {} }` |
| `types` | `null` | The tag types allowed besides untyped tags, such as `['topic', 'colour']`; `null` allows any type name |
| `scripts` | `null` | The alphabets slugs may use, such as `['Latin']`; `null` allows any single alphabet (see [Names and slugs](#names-and-slugs)) |
| `maxTagsPerRecord` | `50` | The most tags one record may carry (1 to 500) |
| `path` | `/api/_tags` | Where the JSON API lives; its last part must start with `_`, so it never meets one of your resource routes |
| `routes` | `true` | Serve the JSON API. It isn't in the written file; add `routes: false` to keep tags in app code only |

Each entry under `models` may also take:

| Key | Default | What it is |
|---|---|---|
| `model` | the table's singular in PascalCase (`posts` → `Post`, `order_lines` → `OrderLine`) | The model name whose policy decides who may read and change a record's tags |
| `pivot` | the two singulars in alphabetical order (`post_tag`) | The pivot table |
| `foreignKey` | `<singular>_id` (`post_id`) | The pivot's column that points at the record |

Framework and identity tables (`users`, `sessions`, `teams`, `team_*` and the like) can't be listed: their own packages own them, and in an app with teams most of them are shared by every team. The `tags` table can't be tagged either.

## Tagging records in your code

`tags()` returns the app's tag service. Use it anywhere in your code that runs after the app has booted: a controller, a job, a seeder. App code is trusted like the ORM, so these calls check your input but **not your policies**. They always run inside the current team.

A record is a saved model instance of a listed table, or `{ table, id }`. Tags are given as names or as ids, not both in one call.

### Attaching, detaching and syncing

```ts
import { tags } from '@strutvane/tags'

// Missing names are created. Already-linked tags are skipped, so a retry changes nothing.
const result = await tags().attach(post, ['Security', 'News'], { type: 'topic' })
// → { attached: 2, detached: 0, tags: [{ id: 1, type: 'topic', name: 'Security', slug: 'security', order: 0 }, …] }

await tags().attach({ table: 'posts', id: 42 }, [1, 2])     // by id
await tags().detach(post, ['Security'], { type: 'topic' })  // one tag
await tags().detach(post, undefined, { type: 'topic' })     // every topic tag
await tags().detach(post)                                    // every tag

// Make the post's priority tags exactly these; tags of other types stay.
await tags().sync(post, ['Urgent'], { type: 'priority' })

const list = await tags().of(post)
// → [{ id: 1, type: 'topic', name: 'Security', slug: 'security', order: 0 }, …]
```

Every link method answers `{ attached, detached, tags }`: how many links it added and removed, and the record's tags afterwards. The changes, and any tags created for them, are written in one transaction: if one step fails (for example the record would carry more than `maxTagsPerRecord` tags), nothing is kept.

Names match by slug, so `'security'`, `'Security'` and `'SECURITY'` are the same tag. Without `type`, a name means an **untyped** tag, which is a different tag from a `topic` tag with the same name.

### Managing tags

```ts
import { tags } from '@strutvane/tags'

const tag = await tags().create({ name: '  Release   Notes ', type: 'topic', order: 1 })
// → { id: 3, type: 'topic', name: 'Release Notes', slug: 'release-notes', order: 1 }

await tags().update(tag.id, { name: 'Changelog' })  // → slug 'changelog': the slug follows the name
await tags().update(tag.id, { order: 9 })           // reorder

await tags().find(tag.id)                           // the tag, or undefined
await tags().findOrCreate(['Security', 'News'], { type: 'topic' })

const page = await tags().list({ type: 'topic', search: 'sec', limit: 25 })
// → { data: [...], limit: 25, nextCursor: null }
const next = await tags().list({ limit: 25, cursor: page.nextCursor ?? undefined })

await tags().delete(tag.id)                         // → true; removed from every record
```

`list` returns tags in `order`, then `id` order. `search` is the start of a name; `type: null` lists only untyped tags. `nextCursor` is `null` on the last page; pass it back as `cursor` for the next one. A tag's type can't be changed after it's created.

### Finding records by tag

`withAnyTags` and `withAllTags` filter a query in the database. They need a `tags()` relation on your model, once, because a package can't add a relation to your model class. Add a `Tag` model for the relation:

```ts title="app/models/tag.ts"
import { Model } from '@strutvane/framework/database'

export class Tag extends Model('tags') {}
```

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { Tag } from './tag.ts'

export class Post extends Model('posts', { fillable: ['title', 'slug', 'body', 'status'] }) {
  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
}
```

Then:

```ts
import { withAllTags, withAnyTags } from '@strutvane/tags'
import { Post } from '../models/post.ts'

// Posts with at least one of these topic tags. Names and slugs match alike.
await withAnyTags(Post.query(), ['security', 'Release Notes'], { type: 'topic' }).get()

// Posts with every one of these tags, of any type.
await withAllTags(Post.query(), ['Security', 'News']).get()

// By id, through a relation with another name.
await withAnyTags(Post.query(), [3, 7], { relation: 'labels' }).get()
```

**What you'll see:** the matching posts, like any other query. An empty list in `withAnyTags` matches no post; an empty list in `withAllTags` adds no condition, so every post matches. `type: null` matches only untyped tags. The filter runs through the ORM, so it stays inside the current team.

:::caution[Read through the model, write through `tags()`]
Use the `Tag` model for relations and reads only. Create, rename and link tags through `tags()` or the API, because they are the ones that check names and derive slugs. The `tags` and pivot tables are marked internal, so the generated CRUD API and the admin never serve them.
:::

### Using your own model class

When your model has global scopes or its own database connection, register it, so the package loads records through your class and its rules:

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { TagServiceToken } from '@strutvane/tags'
import { Post } from '../models/post.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(TagServiceToken).register(Post)
  }
}
```

**Why:** without it, the package reads `posts` through a plain model over the table, so a global scope of your class isn't applied, and the post's policy (`view` and `update`) must enforce everything on its own.

## Tag types

A **type** groups tags: `topic`, `priority`, `colour`. Type names are lowercase letters, digits, `_` and `-`, starting with a letter. Untyped tags are always allowed; `types` in the config limits which other types exist.

- The same name in two types is two tags: `Urgent` as a `priority` and `Urgent` as a `topic`.
- With `type`, `sync` and `detach` without a list only touch tags of that type, and every id you pass must be of that type (otherwise the issue `wrong_type`).
- In the API, an untyped tag has `"type": null`, and `?type=` with no value lists untyped tags.

## Names and slugs

You never send a slug: it's always made from the name, on create and again on every rename, so a name and its slug can never disagree.

- **Names** are kept as typed, with spaces trimmed and collapsed, at most 100 characters. Names with invisible, control or text-direction characters are refused, because names are shown to other people and those characters can hide or reorder text.
- **Slugs** are lowercase; full-width letters fold (`ＰａｙＰａｌ` → `paypal`); accents on Latin letters fold (`Sécurité` → `securite`); punctuation and emoji become `-` (`x'); DROP TABLE tags; --` → `x-drop-table-tags`).
- **One alphabet per slug:** `pаypal` with a Cyrillic `а` is refused (`mixed_scripts`) instead of becoming a second "paypal". Tags in other alphabets keep their letters (`работа`). Set `scripts: ['Latin']` to allow Latin slugs only.
- **The same slug in the same type is the same tag.** Creating it again answers `409 tags_duplicate`; attaching by that name reuses the tag.

## The endpoints

The JSON API is mounted in your app's `api` group, so its [CSRF protection](../csrf/) and rate limiting apply. Every answer is `no-store`.

| Request | Body | Needs |
|---|---|---|
| `GET /api/_tags?type=&q=&cursor=&limit=` | | `viewAny` on `Tag`; each listed tag also `view` |
| `POST /api/_tags` | `{ name, type?, order? }` | `create` on `Tag`, for that tag |
| `GET /api/_tags/{tag}` | | `view` on the tag |
| `PATCH /api/_tags/{tag}` | `{ name?, order? }` | `view` and `update` on the tag |
| `DELETE /api/_tags/{tag}` | | `view` and `delete` on the tag |
| `GET /api/_tags/{table}/{id}?type=` | | `view` on the record |
| `PUT /api/_tags/{table}/{id}` | `{ tags: [ids or names], type? }` | `view` and `update` on the record; `create` on `Tag` for new names |
| `POST /api/_tags/{table}/{id}/attach` | `{ tags, type? }` | the same as `PUT` |
| `POST /api/_tags/{table}/{id}/detach` | `{ tags, type? }` | `view` and `update` on the record |

`PUT` makes the record's tags exactly the list (within `type`, when given). `q` is the start of a name, `limit` is 1 to 100 (default 25), and `order` is 0 to 1,000,000. Each request takes at most 50 tags.

**What you'll see** (ids and names are examples). The list:

```json
{"data":[{"id":1,"type":"topic","name":"Security","slug":"security","order":0}],"meta":{"limit":25,"next_cursor":null}}
```

`POST /api/_tags` answers `201` with `{"data":{…}}`, the new tag. `DELETE` answers `204` with no body. Attaching to post 42:

```http
POST /api/_tags/posts/42/attach
Content-Type: application/json

{"tags":["Brand new","Security"],"type":"topic"}
```

```json
{"data":[{"id":1,"type":"topic","name":"Security","slug":"security","order":0},{"id":4,"type":"topic","name":"Brand new","slug":"brand-new","order":0}],"meta":{"attached":1,"detached":0}}
```

Problems use the same format as the rest of your API, with stable `tags_*` codes. A body with mistakes lists every issue at once. Attaching a tag id that doesn't exist:

```json
{"type":"about:blank","title":"The tags request is invalid","status":422,"code":"tags_validation_failed","detail":"The tags request is invalid","hint":"Fix every issue listed in issues.","issues":[{"path":["tags",0],"field":"tags.0","code":"unknown_tag","message":"This tag does not exist."}],"fieldErrors":{"tags.0":["This tag does not exist."]}}
```

Unknown query parameters, a parameter given twice, a `limit` out of range or a malformed cursor answer `400 tags_invalid_query`. A key the body doesn't accept (`slug`, `id`, `tenant_id`, …) is the issue `unknown_key`, never a column.

## The admin

0.1 has no screens. The tag input, filter and Tags page aren't built yet, and the `tags` and pivot tables never appear in the generated admin or CRUD API. Use the endpoints above, or `tags()` in your own code.

## Who sees what

Tags are closed by default, and the rules follow your policies:

1. Signed-out requests get **401**.
2. The tag policy decides who may list, see, create, rename and delete tags. `app/policies/tag.policy.ts` starts by denying everything. No policy, a missing method, an error or any answer other than exactly `true` means **no**.
3. Reading a record's tags needs `view` on the record; changing them needs `view` and `update`, under the record's own policy (`app/policies/post.policy.ts` for posts). See [Authorization](../authorization/).
4. In an app with teams, every request runs inside the current team, and a request without one answers **403** `tags_tenant_required`. On PostgreSQL, row-level security guards the table as well. See [Multi-tenancy](../tenancy/).

Here's a tag policy where signed-in users see tags, editors create them (except `priority` tags) and admins rename and delete them:

```ts title="app/policies/tag.policy.ts"
import { type AuthUser, hasAdminRole } from '@strutvane/framework'

interface TagRow {
  readonly id: number
  readonly type: string | null
  readonly name: string
  readonly slug: string
}

interface TagDraft {
  readonly type: string | null
  readonly name: string
  readonly slug: string
}

export default class TagPolicy {
  viewAny(user: AuthUser | null): boolean {
    return user !== null
  }

  view(user: AuthUser | null, tag: TagRow): boolean {
    void tag
    return user !== null
  }

  // `create` sees the tag about to be created, so you can limit who creates which type.
  create(user: AuthUser | null, tag: TagDraft): boolean {
    if (hasAdminRole(user)) return true
    return user !== null && user.roles.includes('editor') && tag.type !== 'priority'
  }

  update(user: AuthUser | null, tag: TagRow): boolean {
    void tag
    return hasAdminRole(user)
  }

  delete(user: AuthUser | null, tag: TagRow): boolean {
    void tag
    return hasAdminRole(user)
  }
}
```

With teams, check the role the user holds in the current team, for example `hasTeamRole(user, 'owner')` from `@strutvane/framework`.

What the API does to keep hidden things hidden:

- **The same 404 for everything it won't show:** a table that isn't listed, a malformed id, a missing, trashed or other team's record, a record you may not view, and a missing, other team's or hidden tag. In a body, such a tag is the issue `unknown_tag`.
- **Hidden tags stay put:** `PUT` and `detach` only change links to tags you may `view`, so a sync from someone who can't see a tag doesn't remove it.
- **Lists page over visible tags only:** a page and its `next_cursor` never reveal a tag you may not view.
- **A tag its creator couldn't view is never kept**, and attaching a hidden tag by name answers like a missing one.

:::caution[Keep `view` and `create` consistent per type]
Someone who may create tags of a type learns which names of that type are taken, even names `view` hides from them, because a taken name answers `409`. Give hidden tags their own type.
:::

:::danger[Deleting a tag removes it everywhere]
`delete` on `Tag` removes the tag from every record, including records the person can't change. Grant it only to people who should have that power.
:::

## Limits of 0.1

:::caution[Limits of 0.1]
- No screens: the tag input, filter, list cell and Tags page aren't built.
- The generated CRUD API has no `?include=tags` and no `filter[tags]`; use `withAnyTags` / `withAllTags` in your own controller.
- No `withoutTags` (records without a tag), no translated tag names, no merging tags, no counts per tag, and a tag's type can't change.
- Changing a record's tags fires no events, so the activity log can't record it.
- `maxTagsPerRecord` counts every link, and two people changing one record at the same moment can pass it by a little.
- A list request reads at most 1,000 tags while skipping ones you may not view; after more hidden tags than that in a row, the list ends early. Narrow it with `type` or `q`.
- 0.1's tests run on SQLite and PostgreSQL (in process); MySQL hasn't been tested yet.
:::

## Removing tags

```bash
node strut remove tags
```

**What you'll see:** the provider removed from `bootstrap/providers.ts` and the `tags` entry from `config/index.ts`, then the package uninstalled, with this message:

```text
Kept config/tags.ts, app/policies/tag.policy.ts, the migrations and the tables. Remove them yourself if you no longer need them.
```

Your tags and links stay in the database: dropping data is a migration's job, never a side effect. Before removing, delete your own code that imports `@strutvane/tags` (for example a `register(Post)` call or `withAnyTags`), or `npm run typecheck` fails.

## Common mistakes

### Every tags request answers 403 or 404

```json
{"type":"about:blank","title":"Not allowed","status":403,"code":"tags_forbidden","hint":"Ask for the permission in app/policies/tag.policy.ts, or update on the record under its own policy."}
```

**Why:** the installer's `app/policies/tag.policy.ts` denies everything until you edit it. A record's tags also need `view` (and `update` to change them) under the record's own policy, and a record you may not view answers `404 tags_not_found`.

**Fix:** say who may do what in the tag policy (see [Who sees what](#who-sees-what)), and make sure `app/policies/post.policy.ts` has `view` and `update`:

```ts title="app/policies/tag.policy.ts (excerpt)"
viewAny(user: AuthUser | null): boolean {
  return user !== null
}
```

### `tags:pivot` says the table isn't in the schema

```text
The table posts is not in the schema: create it and run node strut migrate first.
```

**Why:** `tags:pivot` reads the table's key type from your schema, so the table must exist. It says the same about the `tags` table if you haven't migrated since installing.

**Fix:** run your migrations, then the command again:

```bash
node strut migrate
node strut tags:pivot posts
```

### The API answers 503 `tags_unavailable`

```json
{"type":"about:blank","title":"Tags are not available","status":503,"code":"tags_unavailable","hint":"Run node strut migrate to create the tags and pivot tables; the app log (module tags) has the details."}
```

**Why:** a table the request needs doesn't exist yet. At boot the app log has a warning such as `tags: a pivot table is not in the schema`, naming the table.

**Fix:** write the missing pivot and migrate:

```bash
node strut tags:pivot posts
node strut migrate
```

### My code says the table isn't listed

```text
This table is not listed under models in config/tags.ts.
```

**Why:** `tags().attach(…)` (and the other link methods) only work on tables listed under `models`, even when the pivot exists.

**Fix:** list the table:

```ts title="config/tags.ts (excerpt)"
models: { posts: {} },
```

### The app won't boot after editing `config/tags.ts`

```text
config/tags.ts: model must be one of the known settings (models, types, scripts, maxTagsPerRecord, path, routes).
```

**Why:** the settings are checked at boot, and an unknown key is refused, so a typo (`model` for `models`) can't silently make nothing taggable.

**Fix:** use the setting's exact name from [Configuration](#configuration):

```ts title="config/tags.ts (excerpt)"
models: { posts: {} },
```

## Links

- npm: [@strutvane/tags](https://www.npmjs.com/package/@strutvane/tags)
- Repository: [vishwajit-vm/strutvane-tags](https://github.com/vishwajit-vm/strutvane-tags)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-tags/blob/main/CHANGELOG.md)

## Next steps

- [Authorization](../authorization/): policies, which decide who sees and changes every tag.
- [Multi-tenancy](../tenancy/): how tags stay inside each team.
- [Relationships](../orm-relationships/): `belongsToMany`, which the query helpers use.
- [@strutvane/tags](../packages/tags/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-30)

- `node strut tags:pivot <table>` works now (it answered "Unknown command").
- **Teams apps** get the team column.
- Correction: the 0.1.0 notes listed `withoutTags`, which isn't in 0.1. The paging hint now names `cursor`.

### 0.1.0 (2026-12-29)

- First release: typed tags on any model, query helpers and a policy-checked JSON API.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-tags/blob/main/CHANGELOG.md).
