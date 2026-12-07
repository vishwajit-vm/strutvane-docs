---
title: "Slugs"
description: "Slugs in the generated API and screens: how a new record gets its slug, what happens when it's taken or chosen by hand, binding your own routes by slug, and the mistakes to avoid."
---

A **slug** is the readable part of an address: `hello-world` in `/posts/hello-world`. It's made from a title by dropping accents and punctuation and joining the words with dashes. Slugs make links easy to read and share, and they don't reveal how many records you have (an id like `/posts/1042` does).

This page is about slugs in the **generated API and screens**, and in your own routes. How a model makes and stores slugs (uniqueness, the `-2` suffix, keeping a slug stable) is on [ORM: Slugs](../orm-slugs/).

:::tip[In short]
One line in the migration, `t.slug('slug').from('title')`, and every record created through the API or the screens gets a unique slug from its title.
In your own routes, `{post:slug}` finds the record by its slug.
:::

## The smallest example

One line in the migration:

```ts title="database/migrations/2026_11_14_093000_create_posts_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create('posts', (t) => {
      t.id()
      t.string('title', 200)
      t.slug('slug').from('title')
      t.timestamps()
    })
  },
  down(schema) {
    schema.dropIfExists('posts')
  },
})
```

After `node strut migrate`, create a post titled "Héllo, World!" in the admin screens, or through the API:

```bash
curl -X POST http://localhost:3000/api/posts -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"title": "Héllo, World!"}'
```

**What you'll see:** `201`, and the new post has `"slug": "hello-world"`. You didn't send a slug: the server made it from the title.

## How the slug is made

| Title | Slug |
|---|---|
| `Hello World` | `hello-world` |
| `Héllo, World!` | `hello-world` (accents dropped) |
| `Crème brûlée, again!` | `creme-brulee-again` |
| `  Spaces   everywhere  ` | `spaces-everywhere` |
| `日本` | `item` (nothing usable was left, so a fallback is used) |

## When the slug is taken

Two posts called "Launch" can't share one slug. When you didn't send a slug, the server takes the next free number:

```text
launch
launch-2
launch-3
```

Two saves at the same moment can't both take `launch-2`: the database's unique index refuses the second, and Strutvane tries again with the next number. Soft-deleted posts keep their slug reserved, so restoring one never clashes. With teams, slugs are unique **per team**, so two teams can both have `launch`. Details are on [ORM: Slugs](../orm-slugs/).

## Sending a slug yourself

The admin forms leave empty fields out when they create a record, so an empty slug is filled in by the server. If a client **does** send a slug (and `slug` is in the model's `fillable`), it's kept exactly as sent. If another record already has it, the API answers 422 with a `unique` issue on the field, and the screens show the message under the Slug field:

```json
{
  "status": 422,
  "code": "validation_failed",
  "issues": [{ "path": ["slug"], "field": "slug", "code": "unique", "message": "This slug is already taken." }]
}
```

Changing a title later never changes the slug, so shared links keep working. Change the slug field itself if you really want a new one.

## Slugs in your own routes

In your own routes, bind a record by its slug with `{post:slug}`, or with `bindBy: 'slug'` on a resource:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { PostController } from '../app/http/controllers/post.controller.ts'

export default defineRoutes([
  Route.post('/posts/{post:slug}/publish', [PostController, 'publish']).name('posts.publish'),
])
```

**What you'll see:** `POST /api/posts/hello-world/publish` reaches `publish()` with the post already loaded, and a slug nobody has answers `404`. `route('posts.publish', { post })` builds the address from the model, using the field the route binds by. See [Routing](../routing/).

:::caution[Not yet available]
In 0.4 the **generated** API and screens address records by id (`/api/posts/7`, `/posts/7`), even when the table has a slug. Using the slug in those addresses, and refusing reserved words (`new`, `edit`, `create`…) and id-like values as slugs, are designed but not built yet.
:::

## Tables without a slug

They use the id everywhere: `/categories/7`. Detail pages, links and the command palette work the same way.

## Common mistakes

### "already taken" for a slug I sent

**Why:** your client sent the slug it computed, and another record has it. Only a slug you **didn't** send gets a free number.

**Fix:** leave `slug` out of the request and let the server pick a free one:

```json
{ "title": "Launch" }
```

### Changing the title didn't change the slug

**Why:** slugs are set when the record is created and stay stable, so links don't break.

**Fix:** send the new slug itself, if you really want one:

```json
{ "slug": "launch-day" }
```

### A title in another script became `item`

**Why:** the title has no letters or digits the slug rule keeps (`日本` becomes empty), so the fallback `item` is used.

**Fix:** send a slug yourself, such as `japan`, with `slug` in `fillable`.

### My route answers 404 for a slug that exists

**Why:** the route binds by id (`{post}`), so `hello-world` is looked up as an id.

**Fix:** bind by slug:

```ts
Route.get('/posts/{post:slug}', [PostController, 'show'])
```

## Next steps

- [ORM: Slugs](../orm-slugs/): the model side.
- [Routing](../routing/): binding by slug.
- [Customising Screens](../crud-customising/): what decides the form's fields.
