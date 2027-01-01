---
title: Resources
description: Every table with a model gets a secured CRUD API and admin screens after `node strut migrate`. What you get, the endpoints and their answers, including related rows with ?include=, the screens, who may see what, which tables never get one, and how to opt out or take over.
---

A **resource** is one table seen from the outside: its API (list, show, create, update, delete) and its screens (a list, forms, a detail page, a sidebar entry). In Strutvane you don't build resources by hand: after `node strut migrate`, **every table with a model gets one**, behind sign-in and your policies. You then customise what you want, and nothing you customise is overwritten.

:::tip[In short]
Run `node strut migrate` and every table with a model gets an API at `/api/<table>` and admin screens.
Your policy decides who may do what, and `?include=` adds related rows using your model's relationship methods.
:::

## The smallest example

```bash
node strut make:migration create_tags_table
```

Add a column to the migration (`t.string('name', 50).unique()`), then:

```bash
node strut migrate
```

**What you'll see** at the end of the `migrate` output:

```text
✔ registered: API /api/tags · UI /tags · menu "Tags"
```

That means **Tags** is in the sidebar (for people whose policy allows it), with a list, a "New tag" form, a detail page, and edit and delete; and there's an API:

```bash
curl http://localhost:3000/api/tags -H "Authorization: Bearer $TOKEN"
```

```json
{ "data": [], "meta": { "page": { "number": 1, "size": 25, "hasMore": false } } }
```

[Your First CRUD](../first-crud/) walks through the same flow with a bigger table.

## What `migrate` generates

| Piece | Where | Owned by |
|---|---|---|
| Types (`Tag`, `NewTag`, `TagPatch`, `TagJson`) | `.strutvane/types/models.d.ts` | Strutvane (regenerated) |
| Metadata: labels, searchable, sortable and filterable fields, the relationship allow-list, slug source | `.strutvane/resources.json` | Strutvane |
| The API routes | `routes/resources.gen.ts`, imported by `routes/api.ts` | Strutvane |
| The model, written by `make:migration` | `app/models/tag.ts` | **You** |
| The policy, written by `node strut make:policy Tag` | `app/policies/tag.policy.ts` | **You** |

The screens need no file of their own. The API publishes a **manifest** (a description of every resource you may use, at `/.well-known/strutvane.json`), and `@strutvane/ui` builds the sidebar, lists and forms from it. So a new column shows up on the screens as soon as `migrate` has run.

## The API

| Method | URI | Does | Policy check | Answers |
|---|---|---|---|---|
| GET | `/api/posts` | One page of posts, with search, sort, filters and includes | `viewAny` | `200` `{ data, meta }` |
| POST | `/api/posts` | Validate and create | `create` | `201` + `Location` header |
| GET | `/api/posts/{post}` | One post (by id, or by slug for tables with a slug) | `view` | `200` `{ data }` |
| PUT/PATCH | `/api/posts/{post}` | Validate and change (PATCH: only the fields sent) | `view`, then `update` | `200` `{ data }` |
| DELETE | `/api/posts/{post}` | Delete (soft delete when the table has `deleted_at`) | `view`, then `delete` | `204` |
| POST | `/api/posts/{post}/restore` | Bring back a soft-deleted post (tables with `deleted_at`) | `restore` | `200` `{ data }` |

### List options

| Query | Example | Rules |
|---|---|---|
| `page[number]` | `?page[number]=2` | 1 or more |
| `page[size]` | `?page[size]=50` | 1 to 100 |
| `page[total]` | `?page[total]=true` | adds `total` to `meta.page` (one extra count query) |
| `search` | `?search=launch` | see [Search & Filters](../crud-search/) |
| `sort` | `?sort=-created_at,title` | up to 5 sortable fields; `-` means newest/largest first |
| `filter[field]` | `?filter[status]=draft` | only filterable fields; the same as `filter[status][eq]=draft` |
| `filter[field][op]` | `?filter[price][gte]=10` | operators per field type |
| `fields` | `?fields=title,status` | only these fields (the key is always included) |
| `include` | `?include=category,tags` | the model's relationship methods; see [Including related rows](#including-related-rows) |
| `withCount` | `?withCount=tags` | since 0.8.0: a `tags_count` on each row; see [Related data](#related-data-nested-includes--related-lists-and-counts) |

**What you'll see** for a list:

```json
{
  "data": [ { "id": 1, "title": "Hello world", "status": "draft" } ],
  "meta": { "page": { "number": 1, "size": 25, "hasMore": false } }
}
```

`hasMore` tells you whether another page follows, so you know when to stop.

Every bad option is reported **at once** in a `422`, so you can fix them all in one go:

```json
{
  "status": 422,
  "code": "validation_failed",
  "issues": [
    { "path": ["query", "sort"], "code": "sort_not_allowed", "message": "Sorting by \"body\" is not allowed." },
    { "path": ["query", "page", "size"], "code": "invalid_page_size", "message": "Page size must be between 1 and 100." }
  ]
}
```

### Including related rows

`?include=` adds related rows to each record. The names are your model's own relationship methods: `Post.category()` is `?include=category`, and `Post.tags()` (a `belongsToMany` through `post_tag`) is `?include=tags`. Relationships to Strutvane's own tables, such as `Post.author()` to `users`, work in your code but are never included.

```bash
curl "http://localhost:3000/api/posts/1?include=category,tags" -H "Authorization: Bearer $TOKEN"
```

**What you'll see** (something like this):

```json
{
  "data": {
    "id": 1,
    "title": "Hello world",
    "category_id": 2,
    "category": { "id": 2, "name": "Announcements" },
    "tags": [ { "id": 3, "name": "news" } ]
  }
}
```

The rules, in short (every detail is on [Relationships](../orm-relationships/#using-relationships-in-the-generated-api)):

- **Only allow-listed names.** `node strut migrate` writes the includable relationships into `.strutvane/resources.json`. A method is includable when its body is one `return this.belongsTo/hasMany/belongsToMany(…)` with no parameters. Others are listed under `skippedRelations`, and `migrate` warns about each one.
- **A refused name answers `422`** with the issue code `include_not_allowed`. Nothing is loaded.
- **The related policy decides.** `?include=category` needs `viewAny` on the category policy (otherwise `403`), and shows only the categories the person may `view`.
- **Limits:** at most 5 includes per request, and at most 100 related rows per parent for `belongsToMany`. Since framework 0.8.0 you can also ask for nested paths, `*`, related lists and counts ([Related data](#related-data-nested-includes--related-lists-and-counts)) (`configureOrm({ maxIncludedPerParent })`). When rows are cut, a list says so in `meta.truncated` and one record in the `Strutvane-Truncated-Includes` header.

```json
{ "data": [ … ], "meta": { "page": { "number": 1, "size": 25, "hasMore": false }, "truncated": ["tags"] } }
```

### What the API refuses

| Request | Answer |
|---|---|
| Not signed in | `401 unauthenticated` |
| A record you may not **see** | `404`, exactly like a missing one, so hidden records can't be discovered by guessing URLs |
| A record you may see but not **change** | `403 forbidden` |
| A field that isn't in the model's `fillable` list, or isn't a column | `422 unknown_field` |
| An include that isn't on the allow-list (including any relationship to `users`) | `422` with the issue code `include_not_allowed` |
| A duplicate value in a unique column | `422` with the issue code `unique` on that field ("This Email is already taken.") |
| A link that already exists in a pure pivot table (the same post and tag twice) | `422` with one issue `unique_combination` naming both keys, even without a unique index |
| A required column left empty that the client can't send | `422 validation_failed` naming the column (before 0.5.3, a `500`) |
| Deleting a row that other rows still point at | `409 record_in_use` |
| A body that isn't JSON | `415` |

### What the API never shows

- **Hidden and secret columns** (`password`, tokens, keys, and any name the shared redaction matcher catches, such as `api_key` or `remember_token`) are never serialised, searched, sorted, filtered or accepted.
- **Internal tables never get an API or screens:** `migrations`, `seeders`, `sessions`, `cache*`, `jobs`, `failed_jobs`, `job_batches`, `password_reset_tokens`, `personal_access_tokens`, `passkeys`, roles and team memberships, invitations, audit logs and outboxes. The app refuses to start if a resource controller would serve one.

### Pivot tables get an API, not a screen

A **pure pivot table** links rows of two other tables (like `post_tag`: two foreign keys, plus only `id`, timestamps and the tenant column). It keeps its API at `/api/post-tag`, and `migrate` tells you it gets no screen:

```text
✔ registered: API /api/post-tag (pivot table: no screen or menu entry)
```

Writing a pivot row through the API needs the pivot's own policy **and** `update` on both rows it links (the post and the tag), otherwise `403`. Adding a tag changes the post, so it needs permission to change the post.

Each link is stored once: sending the same post and tag again answers `422` with a `unique_combination` issue. Still add a unique index on the two keys in the pivot's migration (`t.unique(['post_id', 'tag_id'])`), because only the index settles two requests that add the same link at the same moment. `node strut migrate` warns about each pure pivot table that doesn't have one, with the line to add.

The pivot has no screen of its own: you manage the links from either record's screens instead (see [A record's many-to-many links](#a-records-many-to-many-links)).

### Who owns a new row

When a table has a required `user_id` or `owner_id` foreign key to `users`, the generated API fills it with the signed-in user on create (since 0.5.3). A client still can't choose the owner: sending `user_id` answers `422 unknown_field`. A column you listed in the model's `fillable` is left alone, because then you chose to take it from the request.

A foreign key to `users` under any other name (such as `posts.author_id`) is shown on the form as a plain number, not as a picker, because the `users` table has no screen of its own. `?include=author` stays refused in the generated API for the same reason, while `await post.author().first()` works in your own code.

## The screens

| Screen | Address | What's on it |
|---|---|---|
| List | `/posts` | Search, sortable columns, a filter panel and filter chips, pages of 25 (10, 50 or 100), deleted rows on request |
| Create | `/posts/new` | One field per fillable column, the right widget per type, the slug following the title |
| Detail | `/posts/hello-world` | Every visible field, relation links, a tab per related list, previous/next record |
| Edit | `/posts/hello-world/edit` | The form, sending only what changed |

Widgets by column type:

| Column | Widget |
|---|---|
| `string` | text box (with a character counter when it has a length) |
| `text` | multi-line text |
| `decimal`, `integer` | number box (the decimal point survives typing) |
| `enum` | select |
| `boolean` | switch; "✓ Yes / — No" in lists |
| `date`, `timestamp` | date picker; lists show relative time ("3 hours ago") with the exact time on hover |
| `foreignId` | a searchable picker ("combobox") over the related table; lists show the related title as a link |
| `slug` | follows the title until you edit it, with a live URL preview |

### Which column names a record

Lists, pickers, relation cells, search results and tab titles name each record by its **title field**. Since framework 0.7.1, `migrate` picks it from the columns a client may see, in this order:

1. `name`, `title`, `full_name`, `display_name` or `label`;
2. any other `*_name` column (`company_name`);
3. `reference`, `number` or `code`;
4. the first required short text column;
5. `email`, then a slug;
6. the id, only when nothing else fits.

Hidden and secret columns, the tenant column, phone numbers and identity or payment numbers are never a title. So a customer now shows its company name instead of its id. The primary key is also no longer the first default list column (it stays when it is the title). The admin reads the title field from the API's manifest, so no ui change is needed.

**In the admin (ui 0.6.1 and later):**

- **The title cell is a link to the record**, so Ctrl/Cmd+click or a middle click opens it in a new tab, and you can copy its address.
- **Browser tabs name the page** (`Invoices · Acme`, `New invoice · Acme`). A record's own title is never used, because tab titles stay in the browser history and show in shared screens.
- **The list under a record keeps its scope.** On a customer's page, the orders list is always that customer's orders: its filter is fixed and not a removable chip, and "Clear all" clears only your own filters.
- **Filter values fit the field:** Yes/No for booleans, the enum's values, a date picker for dates and a date-and-time picker for timestamps.
- **Numbers with thousands separators** such as `1,250.50` (or `1.250,50` in German) are read as the number; anything ambiguous is still refused, never guessed.

### A record's many-to-many links

Since 0.5, a post's tags (or any other **many-to-many** links, rows joined through a pivot table) can be seen and changed right on the post's detail and edit screens. You don't configure anything: once the model has the relationship method and `node strut migrate` has listed it, the screens show a section for it.

```ts title="app/models/post.ts (excerpt)"
tags() {
  return this.belongsToMany(Tag, 'post_tag')
}
```

**What you'll see** on `/posts/hello-world`: a **Tags** section listing the post's tags by their title, with a search box to add a tag and a Remove button on each one.

- **The links are read page by page** from the pivot's own API ("Show more"), never more per page than that API allows.
- **Adding and removing save at once**, apart from the form's Save button, and the section says so. Removing a link asks first, and never deletes the tag itself.
- **Only what you may do is offered.** With no permission to list the links, there is no section; without permission to change them, there is no Add or Remove. A linked tag you may not see shows as "hidden record" instead of disappearing.
- **The server still decides.** Every add and remove goes through the pivot's API and its checks (see [Pivot tables](#pivot-tables-get-an-api-not-a-screen)). If it refuses, for example because the link already exists, the section shows a clear message and reloads the list.

A relationship gets a section only when both tables have a screen, the pivot is served by your API with a row `id` of its own, and its two keys point at the two tables' `id` columns. A resource without many-to-many relationships looks exactly as before.

### Board and calendar views

`@strutvane/ui` 0.6 can draw two more screens for a resource: a **board** (cards in columns, one column per value of an enum such as `status`) and a **calendar** (a month or week grid over a date or timestamp column). A list page can then switch between its table and those views (`?view=`), and a view a person can't use is never offered.

- **Moving a card saves at once**, through the resource's own update route, with only the moved columns (the column value and position, or the start and end dates). Your policy checks every move, and a refused move puts the card back.
- **It works without a mouse.** Space or Enter lifts and drops a card, the arrow keys move it, Escape cancels, and every step is announced to screen readers. "Move to…" and "Reschedule…" menus work with a single tap or click.
- **Calendars name their time zone:** the browser's, or the `timeZone` you pass to `<StrutvaneApp>`.

:::caution[Not yet available]
The board and calendar views are described by `@strutvane/resource-views`, which isn't on npm yet. Until it is, ui 0.6 has nothing to draw, and your admin looks exactly as before.
:::

## Conveniences you get for free

- **Back** returns to the list with its page, filters, sort and scroll restored (Alt+←).
- **Breadcrumbs** on every page; **deep links**: search, filters, sort, page and size live in the URL, so you can share a view.
- **Ctrl/Cmd+K** opens a command palette: jump to a screen, a record by title, or an action ("New post").
- **Keyboard shortcuts:** `?` help, `/` search, `n` new, `e` edit, `g d` dashboard; never while you type.
- **Lists:** sticky header, show/hide columns, compact density, filter chips with "Clear all", "Copy link to this view", search-term highlight.
- **Forms:** "Save and add another", an unsaved-changes guard, the first error scrolled into view and focused.
- **Safety:** Undo after delete (10 seconds), type-to-confirm for permanent deletes, automatic retry of reads on network errors.
- **Detail:** previous/next record, related-record counts on tabs, Copy ID.

:::caution[Not yet available]
Column resize and reorder, saved views, a quick-view drawer, inline edit, duplicate record, autosaved drafts, recently viewed records, pinned favourites, offline and session-expiry notices, created/updated by, activity history and a first-run tour.
:::

## Who sees what

Everything goes through the model's policy, found **by name**: the model `Post` uses `app/policies/post.policy.ts` with no registration. Until that file exists, only admins may use the resource (or, since framework 0.5.6, whoever the role map of `config/auth.ts` allows, when you opt in with `generatedResources: 'role-map'`; see [Authorization](../authorization/#resources-without-a-policy-file-admins-only-or-the-role-map)). `node strut make:policy Post` writes one that denies by default.

| Policy method | Controls |
|---|---|
| `viewAny` | the sidebar entry, the list, search in the command palette, and including posts from another resource |
| `view` | the detail page (and whether a record "exists" for this user at all) |
| `create` | the "New" button and the create form |
| `update` | the Edit button and the edit form, and writing pivot rows that link this post |
| `delete` | the Delete button |

Hiding a button is a convenience; the API refuses the same action regardless. See [Authorization](../authorization/).

## Extra routes: options, count, export, bulk and trash

The five standard routes handle one record at a time. A real admin also needs a list for a picker, a count for a badge, an export, changes to many rows at once and a recycle bin. Since framework 0.8.0 these are **extras** of the generated API. They're **opt-in**, so upgrading adds no route to an existing app.

Turn them on for every resource the generated controller serves, in `config/api.ts`:

```ts title="config/api.ts"
export default { prefix: '/api', resourceExtras: true }
```

Or for one model (this wins over `config/api.ts`, and `{ extras: false }` turns them off for that model):

```ts title="app/models/customer.ts (excerpt)"
export class Customer extends Model('customers', { fillable: ['name', 'email'] }) {
  static readonly api = { extras: ['options', 'count', 'export', 'bulk', 'trash'] }
}
```

Then run `node strut migrate`, which writes the routes. In your own routes file it's one option: `Route.apiResource('customers', CustomerController, { extras: ['count', 'trash'] })`.

**What you'll see** for `GET /api/customers/count?filter[status]=active`:

```json
{ "data": { "count": 42 } }
```

| Extra | Route | Needs (policy) | Answer |
|---|---|---|---|
| `options` | `GET /api/customers/options` | `viewAny`, then `view` per row | `{ data: [{ id, title }], meta }`, with `search`, `filter`, `sort` and pages of up to 50 |
| `count` | `GET /api/customers/count` | `viewAny` | `{ data: { count } }` for the same `search` and `filter` as the list |
| `export` | `GET /api/customers/export?format=csv` (or `json`) | `viewAny` **and** `export` | a streamed download |
| `bulk` | `POST /api/customers/bulk` with `{ "data": [...] }` | `create` | `201` with every created record |
| | `PATCH /api/customers/bulk` with `{ "data": [{ "id": 1, ... }] }` | `update` per row | `200` with every updated record |
| | `POST /api/customers/bulk/delete` with `{ "ids": [...] }` | `delete` per row | `204` |
| `trash` | `GET /api/customers/trashed` | `viewAny`, and `restore` or `forceDelete` | a page of deleted rows (tables with `deleted_at`) |
| | `POST /api/customers/bulk/restore` with `{ "ids": [...] }` | `restore` per row | `200` with the restored records |
| | `DELETE /api/customers/{customer}/force` | `forceDelete` | `204`; the row is gone for good |

Every extra follows the rules of the resource it belongs to:

- **Same scope.** Teams, the policy's `viewScope`, `indexConstraints` and readable fields apply exactly as on the list, so a count never counts a row the list would hide.
- **Same middleware.** An extra exists only while the route it extends does, and gets its middleware: `except: ['destroy']` removes bulk delete and force delete too.
- **Your own rules are never skipped.** If your controller overrides `destroy()` but not bulk delete (or `index()` but not `export()`), the app refuses to start with `extra_skips_override`. Move the rule into the policy or `indexConstraints()`, where every route applies it, or override the extra too.
- **Exports open safely in a spreadsheet.** Only readable fields are written, and a cell starting with `=`, `+`, `-` or `@` gets a leading `'`, so a spreadsheet never runs it as a formula. More than 10,000 rows is refused before the download starts (`export_too_large`): narrow the filter.
- **Bulk writes are all or nothing.** One transaction for the batch; each item is validated and checked like a single create or update, and one 422 lists every problem with its place (`path: ['data', 2, 'email']`). An item the policy refuses is a `403 bulk_forbidden`, and nothing is written. A batch holds 1 to 100 items. Send an `Idempotency-Key` header, and a retried batch replays the first answer instead of writing twice.
- **The policy must say yes to exports and permanent deletes.** Add `export(user)` and `forceDelete(user, record)` to a policy that should allow them; the role map covers them as `<resource>.export` and `<resource>.forceDelete`.

The limits are settings of `configureOrm()`: `maxBatchSize` (100), `maxExportRows` (10,000), `maxOptionsPerPage` (50) and `exportTimeoutSeconds` (120).

## Related data: nested includes, `*`, related lists and counts

Since framework 0.8.0 the generated API reads a record's related data in four more ways. Each one follows the **related** model's own policy, like a one-level `?include=`.

| You want | Ask for | Notes |
|---|---|---|
| Related rows of related rows | `?include=orders.items` | Up to 2 levels deep by default (at most 3). Every hop must be allow-listed and needs `viewAny` on its policy. |
| Every relation you may see | `?include=*` | The allow-listed relations whose policy lets you list them; the others are left out without a word. One level only. |
| One record's related list, page by page | `GET /api/customers/{customer}/orders` | Everything the related list accepts (`filter`, `sort`, `search`, `page`). Off by default, see below. |
| A count per row | `?withCount=orders` | Adds `orders_count` to each row, counted under the related policy. At most 5 counts. |

**What you'll see** for `GET /api/customers?withCount=orders`:

```json
{ "data": [ { "id": 3, "company_name": "Acme", "orders_count": 12 } ], "meta": { "page": { "number": 1, "size": 25, "hasMore": false } } }
```

- **Who sees what.** For a related list, the parent must be a record you may `view`, or the answer is `404`. The rows follow the related model's policy: `viewAny`, its list scope, `view` per row and its readable fields.
- **Costs are capped.** In a nested or `*` request, each to-many hop shows at most 100 rows per parent, and all hops together at most 5,000 rows; past that the answer is `422 include_too_large`, never a silently shortened list. Page through the related list route instead.
- **Only models whose own API lists them the same way.** These forms reach a related model under its policy only when that model's own API lists it under the policy alone (an `index` route, no `indexConstraints()` override). Otherwise the related model is admins only for these forms.
- **Related list routes are opt-in.** Add `relations` to a model, or `relatedRoutes: true` in `config/api.ts` for every model the generated controller serves, then run `node strut migrate`:

  ```ts title="app/models/customer.ts (excerpt)"
  static readonly api = { relations: ['orders'] }
  ```

  In your own routes: `Route.apiResource('customers', CustomerController, { relations: ['orders'] })`.
- **Nested paths, `*` and counts are on by default** for every generated resource, each behind the related policies and caps. To keep a resource without them, set `protected readonly relatedQueries = false` on its controller.

In your own code, `withCount()` also takes a condition: `Customer.query().withCount({ orders: (query) => query.where('status', 'paid') })`.

:::caution[Not yet available]
Still designed, not built: `/api/posts/aggregate` (group-by counts and sums), one `/api/search` across every resource, and `ETag` / `If-Match` conflict checks.
:::

## Opting out and taking over

| You want | Do |
|---|---|
| No API (and so no screens) for a model | add `static readonly api = false` to the model class, then run `node strut migrate` |
| Change one step of the API, keep the rest | `node strut make:controller PostController --resource`, then `node strut migrate` uses your controller for `Post` |
| A plain controller for your own routes | `node strut make:controller ReportController`, and route it in `routes/api.ts` |

```ts title="app/models/audit-note.ts"
import { Model } from '@strutvane/framework/database'

export class AuditNote extends Model('audit_notes', { fillable: ['body'] }) {
  // No generated API or screens for this table
  static readonly api = false
}
```

Your own controller extending `ResourceController` keeps every safety check (policies, unique checks, includes, problem+json) and lets you override one step. See [Controllers](../controllers/).

## With teams

With teams switched on, every resource is limited to the current team: lists, details, includes, unique checks and slugs. See [Tenancy](../tenancy/).

## Common mistakes

### My table has no screen after `migrate`

**Why:** one of: it has no model (`create_*_table` migrations write one; others don't), it's an internal table, it's a pure pivot table, the model says `api = false`, or your policy denies `viewAny`.
**Fix:** look at the `registered:` lines of `migrate`, then check the policy:

```bash
node strut models
```

### `?include=tags` answers 422

```json
{ "status": 422, "code": "validation_failed", "issues": [ { "path": ["query", "include"], "code": "include_not_allowed", "message": "Including \"tags\" is not allowed." } ] }
```

**Why:** `tags` isn't on the allow-list. Most often, the `tags()` method doesn't exist yet, or `migrate` hasn't run since you added it. `migrate` writes `tags()` for you only when it creates the `post_tag` table while both models exist.
**Fix:** add a one-line `tags()` method to the model, then run `migrate`:

```ts title="app/models/post.ts (excerpt)"
  tags() {
    return this.belongsToMany(Tag, 'post_tag')
  }
```

### `?include=category` answers 403

**Why:** the person may not list categories: includes follow the **related** model's policy, and `viewAny` said no.
**Fix:** that's intended when they shouldn't see categories. If they should, allow `viewAny` (and `view`) in `app/policies/category.policy.ts`:

```ts title="app/policies/category.policy.ts (excerpt)"
viewAny(user: AuthUser | null): boolean {
  return user !== null   // every signed-in user may list categories
}

view(user: AuthUser | null): boolean {
  return user !== null
}
```

### `?page=2` answers 422

```text
The query parameter "page" is not supported.
```

**Why:** pages are chosen with `page[number]` and `page[size]`.
**Fix:**

```bash
curl "http://localhost:3000/api/posts?page[number]=2&page[size]=25" -H "Authorization: Bearer $TOKEN"
```

In PowerShell, use `curl.exe` and keep the URL in double quotes, as above.

### A member gets 404 for a post that exists

**Why:** their policy's `view` says no, and hidden records answer exactly like missing ones.
**Fix:** that's intended. If they should see it, change `view` in the policy.

## Next steps

- [Relationships](../orm-relationships/): relationship methods and every `?include=` rule.
- [Sidebar](../crud-sidebar/): what appears in the menu, and adding your own pages.
- [Search & Filters](../crud-search/): what search matches, and every filter.
- [Slugs](../crud-slugs/): readable URLs.
