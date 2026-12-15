---
title: Authorization
description: Decide who may do what with policies. Everything is denied unless a policy allows it, invisible records answer 404 instead of 403, lists only show rows the user may see, and admins pass through before().
---

**Authentication** answers "who are you?". **Authorization** answers "are you allowed to do this?": may Bob edit Alice's post? May a guest see a draft?

In Strutvane, those answers live in **policies**. A policy is one small class per model, in `app/policies/`, with one method per action. And the most important rule of this page: **anything a policy doesn't explicitly allow is denied.** That way a new endpoint is never open by accident.

:::tip[In short]
Write `app/policies/post.policy.ts` with one method per action (`viewAny`, `view`, `viewScope`, `create`, `update`, `delete`). Strutvane finds it by name.
A missing method says no, and a record you may not see answers 404, as if it didn't exist.
:::

## The smallest example

```ts title="app/policies/post.policy.ts"
import type { AuthUser, Policy } from '@strutvane/framework'
import type { Post } from '../models/post.ts'

export class PostPolicy implements Policy<Post> {
  /** Anyone may list posts. */
  viewAny(): boolean {
    return true
  }

  /** Published posts are public; drafts only for their author. */
  view(user: AuthUser | null, post: Post): boolean {
    return post.status === 'published' || (user !== null && post.author_id === Number(user.id))
  }

  /** The same rule as view(), as conditions the database can run for lists. */
  viewScope(user: AuthUser | null) {
    const published = { column: 'status', equals: 'published' }
    if (user === null) return [published]
    return [{ anyOf: [published, { column: 'author_id', equals: Number(user.id) }] }]
  }
}
```

That's all. You don't register the file anywhere: the `Post` model finds `app/policies/post.policy.ts` by its name, and the generated CRUD API uses it for every request.

**What you'll see:**

| Request | Result | Why |
|---|---|---|
| `GET /api/posts/hello-world` (published), as a guest | `200` | `view` allows published posts |
| `GET /api/posts/alice-draft`, as a guest | `404` | `view` says no, so the draft looks missing |
| `GET /api/posts`, as a guest | `200`, published posts only | `viewScope` filters the list in the database |
| `POST /api/posts`, as Alice | `403` | There's no `create` method, so it's denied |

:::note[Why `Number(user.id)`?]
The signed-in user's `id` is always a string (`'7'`), while an integer column such as `author_id` holds a number (`7`). `'7' === 7` is `false` in JavaScript, so compare with `Number(user.id)`. Otherwise the author would be refused their own post.
:::

## The policy methods

| Method | Called for | Arguments |
|---|---|---|
| `viewAny(user)` | Listing (`index`) | the user (or `null`) |
| `view(user, record)` | Showing one record, and before any update or delete | the user, the record |
| `viewScope(user)` | Listing: which rows `view` allows, as conditions | the user |
| `create(user)` | `store` | the user |
| `update(user, record)` | `update`, and custom actions you guard with it | the user, the record |
| `delete(user, record)` | `destroy` | the user, the record |
| `restore(user, record)` | bringing back a soft-deleted record | the user, the record |
| `readableFields(user)` | Every read: which fields this user may see | the user |
| `before(user, ability)` | **First**, before any of the above | the user, the action name |

Each method returns `true` or `false` (or a `Promise` of one). Anything other than exactly `true` means **no**.

`user` is `null` for guests, so always decide what guests may do.

### A complete policy (typical)

```ts title="app/policies/post.policy.ts"
import { type AuthUser, hasAdminRole, type Policy } from '@strutvane/framework'
import type { Post } from '../models/post.ts'

/**
 * Who may do what with posts. A missing method denies, so `delete` below is
 * admin-only through `before()`.
 */
export class PostPolicy implements Policy<Post> {
  /** Admins may do everything; for everyone else, fall through to the methods below. */
  before(user: AuthUser | null): boolean | undefined {
    return hasAdminRole(user) ? true : undefined
  }

  /** Anyone may list posts (viewScope narrows the list to what they may see). */
  viewAny(): boolean {
    return true
  }

  /** Published posts are public; drafts only for their author. */
  view(user: AuthUser | null, post: Post): boolean {
    return post.status === 'published' || (user !== null && post.author_id === Number(user.id))
  }

  /** The same rule as view(), for lists. */
  viewScope(user: AuthUser | null) {
    const published = { column: 'status', equals: 'published' }
    if (user === null) return [published]
    return [{ anyOf: [published, { column: 'author_id', equals: Number(user.id) }] }]
  }

  /** Any signed-in author may write. */
  create(user: AuthUser | null): boolean {
    return user !== null
  }

  /** Only the author may edit. */
  update(user: AuthUser | null, post: Post): boolean {
    return user !== null && post.author_id === Number(user.id)
  }
}
```

### `before()`: let admins through

`before()` runs first. It returns:

- `true`: allowed, and the other methods are skipped;
- `false`: denied, and the other methods are skipped;
- `undefined`: no opinion, so the normal method decides.

The helper `hasAdminRole(user)` is `true` for a user with `'admin'` in their `roles` (or an `is_admin: true` flag). Generated policies use it.

## Checking a policy yourself: `authorize()`

`ResourceController` checks the policy in every action for you. In your own actions, call `authorize()`:

```ts
import { authorize } from '@strutvane/framework'

await authorize(this.policy, 'update', ctx.user, post)   // throws a 403 if not allowed
```

| Argument | Meaning |
|---|---|
| `this.policy` | The policy to ask (inside a `ResourceController`, `await this.resolvedPolicy()` gives you the one in force) |
| `'update'` | The action: `viewAny`, `view`, `create`, `update`, `delete`, `restore`, or any method name of your own, such as `publish` |
| `ctx.user` | Who's asking (`null` for guests) |
| `post` | The record (leave it out for `viewAny` and `create`) |

When you only need a yes or no (to show or hide a button), use `allows()`:

```ts
import { allows } from '@strutvane/framework'

const canEdit = await allows(this.policy, 'update', ctx.user, post)   // true or false
return ctx.json({ data: post, meta: { canEdit } })
```

## 403 or 404?

Imagine Bob tries `PATCH /api/posts/alice-draft`. If he got `403 Forbidden`, he'd learn that a draft called `alice-draft` exists. So Strutvane checks `view` **first**, in every action that targets one record:

| Bob may `view` it? | Bob may `update` it? | Bob gets |
|---|---|---|
| No | (not asked) | `404`, exactly like a post that doesn't exist |
| Yes | No | `403`, an honest "not allowed" |
| Yes | Yes | `200` |

In your own actions, do the same with `visible()`:

```ts title="app/http/controllers/post.controller.ts"
async publish(ctx: HttpContext): Promise<Response> {
  const post = await this.visible(ctx)                                          // 404 if they can't see it
  await authorize(await this.resolvedPolicy(), 'update', ctx.user, post)       // 403 if they can't change it
  post.fill({ status: 'published' })
  await post.save()
  return ctx.json({ data: post })
}
```

## Lists: what may each user see?

`viewAny` answers "may this user list posts at all?". It doesn't say **which** posts. That's the job of `viewScope`.

`viewScope(user)` returns the same rule as `view`, written as conditions the database can run:

| `viewScope` returns | Meaning |
|---|---|
| `true` | every row |
| `false` | no rows |
| `[{ column: 'status', equals: 'published' }]` | rows that match every condition in the list |
| `[{ anyOf: [ … ] }]` | rows that match at least one of the conditions inside |

The generated list (`GET /api/posts`) adds these conditions to its query, and then checks `view` on every row once more. So a list can never show a row that `view` would refuse, and totals and pages always match.

**What you'll see** for `GET /api/posts`: guests get the published posts, Alice also gets her own drafts, and admins get everything.

:::caution[`view` reads the record? Then `viewScope` is required]
When `view(user, post)` looks at the record, Strutvane can't turn it into a database query by itself. So a resource whose policy has such a `view` and no `viewScope` doesn't start (see [Common mistakes](#common-mistakes)). A `view(user)` that ignores the record is fine on its own.
:::

You can narrow a list further in a controller with `indexConstraints()`, for example so that one endpoint lists only published posts, even for their authors:

```ts title="app/http/controllers/post.controller.ts"
protected override indexConstraints(_ctx: HttpContext): Constraint[] {
  return [{ column: 'status', equals: 'published' }]
}
```

Its conditions are added on top of `viewScope`. They can only narrow the list, never widen it.

## Hiding fields: `readableFields()`

Sometimes a user may see a record but not every field of it. `readableFields(user)` lists the fields this user may read:

```ts title="app/policies/post.policy.ts"
// inside PostPolicy; the rest of the class is unchanged
readableFields(user: AuthUser | null): readonly string[] | undefined {
  return user === null ? ['id', 'title', 'slug', 'body', 'created_at'] : undefined   // undefined: every field
}
```

**What you'll see:** guests get those five fields in lists, single records and included rows. A field they can't read can't be filtered, sorted or searched either, so its values can't be guessed. Admins (through `before()`) read everything.

## Why a request was denied

To keep your app safe, a `403` never tells the client why. The answer is the same for everyone:

```json
{ "status": 403, "code": "forbidden", "title": "Not allowed", "detail": "You don't have permission to do this." }
```

The reason stays on the server. `authorize()` throws a `ForbiddenError` whose `cause` is a `PolicyDenial` that says exactly what happened, for example:

```text
PostPolicy has no delete() method, so this is denied (Strutvane denies by default). Add delete(user, model) to the policy to allow it.
```

or, when the method exists and said no:

```text
PostPolicy.update() did not return true for this user.
```

You can read it in a test (`error.cause.message`) when you want to be sure a request was refused for the right reason.

## Abilities that aren't about one record: `can`

Some checks have no record at all: "may this user see the stats page?", "may they run an import?". In Strutvane these are **named abilities**. You define each one once, in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
import { dirname } from 'node:path'
import { Application, hasAdminRole } from '@strutvane/framework'
// the rest of the file (config, providers, routing) is unchanged

export function createApp(): Application {
  return Application.configure({ basePath: dirname(import.meta.dirname) })
    .withMiddleware((middleware) => {
      middleware.defineAbility('view-stats', (user) => user !== null && hasAdminRole(user))
      middleware.defineAbility('import-posts', (user) => hasAdminRole(user))
    })
    .create()
}
```

Then guard routes with `can:<ability>`:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { StatsController } from '../app/http/controllers/stats.controller.ts'

export default defineRoutes([
  Route.get('/admin/stats', [StatsController, 'show']).name('admin.stats').middleware('auth', 'can:view-stats'),
])
```

**What you'll see** for a signed-in user who isn't an admin:

```json
{ "status": 403, "code": "forbidden", "title": "Not allowed", "detail": "You don't have permission to do this." }
```

A guest gets `401` from `auth` first, before the ability runs.

The same check works in every style a protection supports:

| Style | Code |
|---|---|
| On a route | `.middleware('auth', 'can:view-stats')` |
| On a controller | `static readonly middleware = [can({ params: ['view-stats'] })]` |
| Around a plain handler | `export default withCan(async (ctx) => ctx.json(stats), 'view-stats')` |

**A typo can't slip through.** When the app starts, it checks every `can:` name. A route naming an ability that doesn't exist stops the start (and `node strut route:list`, and every test), with a suggestion:

```text
✖ GET /admin/stats uses can:view-stat, but no such ability is defined.
→ Did you mean "view-stats"?
```

**Why checks about one record stay in the controller:** route model binding (loading the record from the URL) runs after middleware. If a record check ran as middleware, a guest could learn whether a post exists before being asked to sign in. So record checks use the policy and `authorize()` in the controller, as above.

## Roles

A **role** is a name given to a group of users ("admin", "member"), so a policy can say "admins may delete" instead of listing people. The installer asks which roles to start with:

| Preset | Roles |
|---|---|
| `admin-member` (default) | `admin`, `member` |
| `admin-manager-member-viewer` | `admin`, `manager`, `member`, `viewer` |

Role **names** live in code; only who holds which role is stored in the database. New users get **no** roles, so signing up never hands out access. A policy reads the roles from `user.roles`:

```ts title="app/policies/post.policy.ts"
import { type AuthUser, hasAdminRole, type Policy } from '@strutvane/framework'
import type { Post } from '../models/post.ts'

const rolesOf = (user: AuthUser | null): readonly string[] => user?.roles ?? []

export class PostPolicy implements Policy<Post> {
  before(user: AuthUser | null): boolean | undefined {
    return hasAdminRole(user) ? true : undefined
  }

  viewAny(user: AuthUser | null): boolean {
    return user !== null   // every signed-in role may list
  }

  view(user: AuthUser | null, post: Post): boolean {
    return (
      post.status === 'published' ||
      (user !== null && post.author_id === Number(user.id)) ||
      rolesOf(user).includes('manager')
    )
  }

  viewScope(user: AuthUser | null) {
    const published = { column: 'status', equals: 'published' }
    if (user === null) return [published]
    if (rolesOf(user).includes('manager')) return true
    return [{ anyOf: [published, { column: 'author_id', equals: Number(user.id) }] }]
  }

  create(user: AuthUser | null): boolean {
    return rolesOf(user).some((role) => role === 'manager' || role === 'member')   // viewers can't write
  }

  update(user: AuthUser | null, post: Post): boolean {
    return (user !== null && post.author_id === Number(user.id)) || rolesOf(user).includes('manager')
  }
}
```

**What you'll see:** viewers read, members write their own posts, managers edit anyone's, and admins pass through `before()`.

With `@strutvane/auth` installed, `config/auth.ts` also holds a **role map**: what each role may do, on top of your policies. A policy's "no" always wins. Each role says where it is held: `'global'` for a platform role, `'tenant'` for a role inside one team. The new app's file starts like this:

```ts title="config/auth.ts"
// the rest of the file (features, passwords, wildcardExclude) is unchanged
roles: {
  admin: {
    scope: 'global',
    permissions: ['*', 'user.viewAny', 'user.view', 'user.update', 'user.delete'],
  },
  member: {
    scope: 'global',
    permissions: [
      '*.viewAny',
      '*.view',
      '*.create',
      { action: '*.update', own: true },
      { action: '*.delete', own: true },
    ],
  },
},
```

The `*` patterns never reach identity, role, team or audit records (the `wildcardExclude` list in the same file): those need an exact name such as `'user.view'`. With **teams** on, the role that counts is the user's role in the current team. See [Teams & Tenancy](../tenancy/).

## API tokens and policies

A request made with a [personal access token](../api-tokens/) runs as the token's user, so your policy decides exactly as it does for a signed-in browser. You write the policy once; it doesn't need to know whether the user came with a cookie or a token. A token can only narrow what its user may do, never widen it.

:::caution[Tokens limited to some abilities]
Today, policies don't read a token's abilities yet. So, to stay safe, a token limited to some abilities (such as `post.view`) is refused on your app's own routes with `403 insufficient_token_ability`. A token with every ability (`*`, the default) acts as its user. See [API Tokens](../api-tokens/).
:::

## Many-to-many links: both sides must agree

A **pivot table** is a table that only links two others, for example `post_tag` with `post_id` and `tag_id`. A link shows up on both sides (`?include=tags` on a post, `?include=posts` on a tag), so neither side owns it.

That's why writing a pivot row through the API needs three things:

1. the pivot's own policy allows the action (`create`, `update` or `delete`);
2. the user may `update` the **post** the link names;
3. the user may `update` the **tag** the link names.

For a change (`PATCH`), the parents are checked before and after the change; for a delete, the stored row's parents are checked. If any check says no, the answer is `403` and nothing is written.

**Why:** otherwise a user who may edit their own post could attach it to a tag they have no right to change, and that tag's list of posts would change under its owner's feet.

## In the UI: show only what's allowed

The admin screens ask the server what the signed-in user may do with each resource. They hide the **New** button without `create`, **Edit** without `update`, **Delete** without `delete`, and the whole resource from the sidebar without `viewAny`. The server still checks every request: hiding a button is a kindness to the user, not a protection.

:::caution[Not yet available]
A React `can()` hook for your own screens isn't built yet. Until then, send the answer from the server with `allows()`, as above (`meta: { canEdit }`).
:::

## Where policies live

One file per model, `app/policies/<model>.policy.ts`. It exports the policy as its default export or as `<Model>Policy`. Policies are **found by name**: model `Post` → `app/policies/post.policy.ts`, and `BlogPost` → `app/policies/blog-post.policy.ts`. There's nothing to register. A controller that sets its own policy (`protected readonly policy = new PostPolicy()`) uses that one instead.

To see which routes are protected by what:

```bash
node strut route:list --security
```

## Testing a policy

Policies are plain classes, so you can test them directly, without HTTP:

```ts title="tests/unit/post.policy.test.ts"
import { allows, type AuthUser } from '@strutvane/framework'
import { describe, expect, it } from 'vitest'
import { PostPolicy } from '../../app/policies/post.policy.ts'
import type { Post } from '../../app/models/post.ts'

const policy = new PostPolicy()
const alice: AuthUser = { id: '1', type: 'user', roles: [], attrs: {} }
const bob: AuthUser = { id: '2', type: 'user', roles: [], attrs: {} }
const draft = { id: 10, status: 'draft', author_id: 1 } as unknown as Post

describe('PostPolicy', () => {
  it('lets the author see her draft, and nobody else', async () => {
    expect(await allows(policy, 'view', alice, draft)).toBe(true)
    expect(await allows(policy, 'view', bob, draft)).toBe(false)
    expect(await allows(policy, 'view', null, draft)).toBe(false)
  })
})
```

**What you'll see:**

```text
 ✓ tests/unit/post.policy.test.ts (1 test) 3ms
```

Feature tests check the whole route, the 404 included. See [HTTP Tests](../http-tests/).

## With Docker or without Docker

Authorization works the same in both: policies are your own TypeScript, read by the app wherever it runs.

## Starting a policy

`node strut make:policy Post` writes `app/policies/post.policy.ts`. Pick a starting point with `--template`:

| Template | What it allows |
|---|---|
| `default` | Admins may do everything; other signed-in users may list and view. Nothing else until you add it. |
| `owner` | Admins may do everything; everyone else sees and changes only rows whose integer `owner_id` is their own id. |
| `readonly` | Signed-in users (admins too) may list and view; nobody writes through the API. |

```bash
node strut make:policy Post --template owner
```

`node strut make:model Post` writes the same `default` policy next to a new model (with its migration, factory, seeder and test).

**Until a model has a policy file,** its generated CRUD API (and a controller from `node strut make:controller PostController --resource`) lets **only admins** in. Everyone else is refused. **Why so strict?** A new endpoint should never be open by accident. You open each action deliberately, one method at a time.

A controller you write by hand with no policy at all doesn't start (see Common mistakes).

## Common mistakes

### Everyone gets 403 on create

```json
{ "status": 403, "code": "forbidden", "title": "Not allowed", "detail": "You don't have permission to do this." }
```

**Why:** the policy has no `create` method, and a missing method means no.

**Fix:** add the method:

```ts
create(user: AuthUser | null): boolean {
  return user !== null
}
```

### The author can't see their own draft

**Why:** `user.id` is a string and `author_id` is a number, so `user.id === post.author_id` is never true.

**Fix:** compare with `Number(user.id)`:

```ts
return user !== null && post.author_id === Number(user.id)
```

### The app won't start: "view() looks at the record, but the policy has no viewScope()"

```text
✖ PostController lists Post records, but PostPolicy.view() looks at the record, but the policy has no viewScope(), so a list can't be limited to the rows view() allows. Add viewScope(user) returning the same rule as constraints (for example [{ column: 'owner_id', equals: Number(user.id) }]), or true / false.
→ A list must never show a row view() refuses, so the resource is not served until the policy says which rows it may list.
```

**Why:** the code is `view_scope_missing`. A list must never show a row `view` refuses, and Strutvane can't turn your `view` into a query by itself.

**Fix:** add `viewScope(user)` with the same rule (see [Lists](#lists-what-may-each-user-see)).

### "… serves Post but no policy was found for it"

```text
✖ PostController serves Post but no policy was found for it.
→ Create app/policies/post.policy.ts (node strut make:policy Post), or set `protected readonly policy` on the controller.
```

**Why:** the code is `missing_policy`. A controller you wrote by hand has no admin-only fallback, so without a policy it would be unguarded. Strutvane refuses to start it instead.

**Fix:** `node strut make:policy Post`.

### Only admins can use my new resource

**Why:** there's no `app/policies/<model>.policy.ts` yet, so the generated API uses its safe default: admins only.

**Fix:** `node strut make:policy Post`, then open up the actions you want.

### My update returns 404 for a post that exists

**Why:** `view()` returns `false` for this user, so the post is treated as invisible.

**Fix:** decide whether they should see it. If yes, allow it in `view()` (and `viewScope()`); then `update()` decides about changing it.

### My policy returns a truthy value but is still denied

**Why:** only exactly `true` allows. `1`, `'yes'` or an object count as "no".

**Fix:** return a real boolean: `return user !== null && post.author_id === Number(user.id)`.

### I get 403 when I link a post to a tag

**Why:** writing a pivot row needs `update` on both linked rows, and this user may not update one of them (see [Many-to-many links](#many-to-many-links-both-sides-must-agree)).

**Fix:** decide whether the user should be able to change both. If yes, allow `update` for them in both parents' policies.

### A guest gets 401, not the 403 I expected

```json
{ "status": 401, "code": "unauthenticated", "title": "Sign-in required", "detail": "Please sign in to continue." }
```

**Why:** the route has the `auth` middleware, which runs before any policy. Someone who isn't signed in is asked to sign in first.

**Fix:** nothing, if the route needs sign-in. If guests should be allowed, remove `auth` and decide in the policy what `null` may do.

### The app won't start: "no such ability is defined"

```text
✖ GET /admin/stats uses can:view-stat, but no such ability is defined.
→ Did you mean "view-stats"?
```

**Why:** the name in `can:` doesn't match any `defineAbility()`.

**Fix:** correct the spelling, or define the ability in `bootstrap/app.ts`.

### My `can` check returns the user and is still denied

**Why:** only exactly `true` allows, for abilities as for policies.

**Fix:** `(user) => user !== null && hasAdminRole(user)`, never `(user) => user`.

## Next steps

- [Controllers](../controllers/): `visible()`, `indexConstraints()` and custom actions.
- [Middleware](../middleware/): `auth`, and route-wide checks like `admin`.
- [Teams & Tenancy](../tenancy/): keeping each customer's data apart.
- [API Tokens](../api-tokens/): tokens that act for a user.
- [Audit](../audit/): recording who changed what.
