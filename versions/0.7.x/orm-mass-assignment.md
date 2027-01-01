---
title: "Mass Assignment"
description: "Why create() and fill() only accept the columns you list in fillable, and how to set everything else safely."
---

**Mass assignment** means setting many columns at once from an object, usually one that came from a request: `Post.create(body)` or `post.fill(body)`. It saves a lot of typing, and it carries a risk: if someone adds `"is_admin": true` or `"author_id": 7` to the form they send, a careless app would save it.

Strutvane only accepts the columns you list in the model's `fillable`. Anything else (an unknown field, a column you didn't list, a column Strutvane manages itself) **throws an error** instead of being dropped without a word. That way both mistakes and attacks are visible straight away.

:::tip[In short]
List the columns a request may set in `fillable`. Everything else is refused with a `MassAssignmentError`, and nothing is saved.
Set owner and privilege columns in your own code (`post.author_id = user.id`), or use `forceCreate()` with data you chose yourself.
:::

## The smallest example

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'

export class Post extends Model('posts', {
  fillable: ['title', 'body', 'status'],
}) {}
```

```ts
// A request body, exactly as it arrives:
const body = JSON.parse('{"title": "Hello", "status": "draft", "author_id": 7}')
await Post.create(body)
```

**What you'll see:**

```text
MassAssignmentError: "author_id" can't be mass-assigned on "posts". If users may set it, add it to `fillable` in Model('posts', { fillable: [...] }). If your own code sets it, assign it directly (model.author_id = value) or use forceCreate().
```

Nothing is saved. In a controller, the error becomes a 422 response. Leave `author_id` out of the body (or set it from the signed-in user, as below) and it works.

## What `fillable` controls

| Way of setting a value | Uses `fillable`? |
|---|---|
| `Post.create({...})` | yes |
| `post.fill({...})` | yes |
| `user.posts().create({...})` | yes (and the foreign key is set for you) |
| `post.title = 'x'` (plain assignment) | no: your own code, your decision |
| `post.setAttribute('title', 'x')` | no |
| `Post.forceCreate({...})`, `post.forceFill({...})` | no: any real column except the managed ones |

The type of `create()` is "only the fillable columns", so `Post.create({ author_id: 7 })` is already a compile error in your own TypeScript. The check at runtime is for input TypeScript can't see: request bodies.

## Setting owner columns from the server

The author of a post should come from who is signed in, never from the form. Two good ways:

```ts
// 1. Through the relationship: the foreign key is set for you.
const post = await user.posts().create({ title: 'Hello', status: 'draft' })

// 2. Assign it in your own code, then save.
const draft = Post.make()
draft.fill({ title: 'Hello' })    // from the request: checked against fillable
draft.author_id = user.id         // from the server: your decision
await draft.save()
```

## Trusted code: `forceCreate()` and `forceFill()`

Seeders, imports and your own services sometimes need to set columns people must never set. Use the `force` versions for that, and only with data you control:

```ts title="database/seeders/post.seeder.ts (excerpt)"
const post = await Post.forceCreate({ title: 'Seeded', author_id: ada.id, status: 'published' })
console.log(post.author_id === ada.id) // → true
```

`forceFill()` does the same on a model you already have, and `setAttribute()` sets one column by name (handy when the name is in a variable):

```ts
const post = await Post.findOrFail(1)
post.forceFill({ author_id: grace.id, status: 'published' })
post.setAttribute('title', 'Edited by an admin script')
await post.save()
```

Even `forceCreate()` and `forceFill()` refuse the columns Strutvane manages, and every name must still be a real column: a typo throws with a "did you mean".

:::danger[Never pass request data to the force methods]
`forceCreate(ctx.body)` would let anyone set any column, `is_admin` included. Use the force methods only with values your own code chose.
:::

## Columns Strutvane manages

These can never be mass-assigned, not even with `forceCreate()`:

- the key (`id`);
- `created_at`, `updated_at` and `deleted_at`;
- the tenant column (`tenant_id` or `team_id`; see [Tenancy](../orm-tenancy/)).

## Sensitive-looking columns need `allowSensitive`

Some names usually mean "privileges" or "workflow": `is_*`, `*_by`, `role`, `roles`, `plan`, `permissions`, `user_id`, `owner_id`, and timestamps that record a state change (`*_verified_at`, `approved_at`, `banned_at`, `locked_at`, `paid_at`, `accepted_at`, `expires_at`, `last_login_at` and the like, and sanctions such as `banned_until`). Since framework 0.7.1, other `*_at` columns are ordinary business dates: `due_at`, `placed_at` or `scheduled_at` need no confirmation. If you list one in `fillable`, Strutvane asks you to confirm it by listing it in `allowSensitive` too. Say your `tasks` table has an `is_urgent` flag that people really may tick:

```ts title="app/models/task.ts"
import { Model } from '@strutvane/framework/database'

export class Task extends Model('tasks', {
  fillable: ['title', 'done', 'is_urgent'],
  allowSensitive: ['is_urgent'], // yes, people may really set this one
}) {}
```

Without `allowSensitive`, Strutvane refuses to use the model the first time it loads it (see Common mistakes).

## New columns are read-only until you list them

When a later migration adds a column, it's **not** fillable until you add it to the list. A column nobody thought about can't be set from a request by accident.

There's one helpful exception. `node strut make:migration create_posts_table` writes a model with `fillable: []`. While that model is still exactly as it was written, `node strut migrate` fills `fillable` in for you with the migration's own plain columns. Keys, timestamps, soft deletes, the tenant column, hidden columns and the sensitive-looking names stay out, and are listed in a comment. As soon as you change the model yourself, `migrate` never touches it again.

### Deciding what goes in `fillable`

For each column, ask in this order:

1. **Does Strutvane manage it?** (`id`, timestamps, `deleted_at`, the tenant column) Leave it out; you can't list it anyway.
2. **Does it say who owns the row, or grant something?** (`author_id`, `is_admin`, `role`, `plan`) Leave it out and set it in your own code, usually through a relationship.
3. **Is it a plain value someone types in a form?** (`title`, `body`, `status`) Put it in `fillable`.
4. **Does it look sensitive but really is editable by people?** Put it in `fillable` **and** `allowSensitive`.

## The order of the checks

For every key in the object you pass to `create()` or `fill()`, Strutvane checks these in order, and stops at the first problem:

1. the column exists (otherwise "has no column", with a suggestion);
2. it isn't managed by Strutvane (otherwise "is managed by Strutvane");
3. it's in `fillable` (otherwise "can't be mass-assigned").

A refused body is never saved: `create()` stops before the INSERT. With `fill()` on a model you already loaded, the keys before the bad one are already set on the object. So after catching the error, don't `save()` it; call `await post.refresh()` to get the stored values back.

## Typos get a suggestion, and tricks are refused

```ts
await User.create(JSON.parse('{"nmae": "Eve", "email": "eve@example.test"}'))
// MassAssignmentError: "users" has no column "nmae". Did you mean "name"? …

await User.create(JSON.parse('{"name": "Eve", "email": "e@x.test", "__proto__": {"is_admin": true}}'))
// MassAssignmentError: "users" has no column "__proto__". …
```

The second one is a well-known JavaScript trick (prototype pollution). Here it's simply one more unknown column.

:::caution[Don't merge request bodies with Object.assign]
`Object.assign(target, body)` with a body that contains `__proto__` changes the object's prototype instead of copying a field. Pass request bodies straight to `create()`/`fill()` (which check every key), or validate them first with a form request (see [Validation](../validation/)).
:::

## Common mistakes

### "can't be mass-assigned"

```text
MassAssignmentError: "is_admin" can't be mass-assigned on "users". If users may set it, add it to `fillable` in Model('users', { fillable: [...] }). If your own code sets it, assign it directly (model.is_admin = value) or use forceCreate().
```

**Why:** the column exists but isn't in `fillable`.

**Fix:** if people really may set it, add it to `fillable` (and to `allowSensitive` if asked). Otherwise set it in your own code:

```ts
user.is_admin = true
await user.save()
```

### "is managed by Strutvane"

```text
MassAssignmentError: "id" on "posts" is managed by Strutvane (keys, timestamps, soft deletes, tenant) and can't be mass-assigned. Remove it from the input.
```

**Why:** keys, timestamps, `deleted_at` and the tenant column are set by Strutvane, so they always stay correct.

**Fix:** leave them out of the object. To update a row, load it and fill it:

```ts
const post = await Post.findOrFail(id)
post.fill({ title: 'New title' })
await post.save()
```

### "looks privilege- or workflow-related"

```text
OrmUsageError: Task lists "is_urgent" as fillable, and it looks privilege- or workflow-related (is_*, *_by, approved_at and other state-change stamps, role, plan…). If users really may set it from a request, also list it in allowSensitive: ['is_urgent']; otherwise set it in your own code.
```

**Fix:** confirm it, or take it out of `fillable` and set it in your own code:

```ts
fillable: ['title', 'done', 'is_urgent'],
allowSensitive: ['is_urgent'],
```

### `create()` doesn't compile at all

**Why:** a model with an empty `fillable` can't be mass-assigned, so `Post.create(...)` is a compile error (and refused at runtime too).

**Fix:** list the columns, or use `forceCreate()` in trusted code:

```ts
export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {}
```

## Next steps

- [Validation](../validation/): check request bodies before they reach the model.
- [Authorization](../authorization/): decide who may create or change a record.
- [Casts & Accessors](../orm-casts/): what happens to each value you set.
