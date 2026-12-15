---
title: "The Sidebar"
description: "How generated resources and your own pages appear in the admin sidebar: who sees each entry, how entries are ordered, why pivot tables have none, and how to add a page of your own."
---

The **sidebar** is the menu on the left of the admin UI. Every resource you may list gets an entry by itself, the moment `node strut migrate` creates its table. Your own pages (a report, a settings screen) can join it too.

:::tip[In short]
`node strut migrate` adds a sidebar entry for every table with a model, shown only to people whose policy allows `viewAny`.
Pivot tables like `post_tag` get no entry. Add a page of your own with a `title` in `resources/ui/main.tsx`.
:::

## The smallest example

Create a table:

```bash
node strut make:migration create_invoices_table
node strut migrate
```

**What you'll see** at the end of the `migrate` output:

```text
✔ registered: API /api/invoices · UI /invoices · menu "Invoices"
```

Sign in as someone whose invoice policy allows `viewAny` (a new table allows admins only), and **Invoices** is in the sidebar. Click it: the invoice list.

## Where the entries come from

The API publishes a **manifest**: a description of every resource the signed-in person may use, at `/.well-known/strutvane.json`. `@strutvane/ui` reads it and builds one entry per resource, so the sidebar always matches what the API really serves. There's no sidebar file to keep up to date.

| Entry part | Comes from |
|---|---|
| Text | the table's plural label: `invoices` → "Invoices", `order_items` → "Order items" |
| Address | the route: `/invoices`, `/order-items` |
| Icon | the default table icon |

## Who sees an entry

An entry is shown only when the person may use it: a **resource** when its policy's `viewAny` allows it, a **package page** when the person has its permission. Everything else is hidden, because an entry that only leads to "access denied" helps nobody. Opening the address directly still shows "not found or no access", and the API refuses the data regardless.

New tables allow only admins until you write a policy (`node strut make:policy Invoice`). See [Authorization](../authorization/).

## How entries are ordered

1. Entries **without a group** come first.
2. Then the groups.
3. Inside a section: `order` ascending (entries without `order` come last), then the label A to Z.

Resources have no group or order of their own yet, so they appear A to Z by label. That way adding a table never reshuffles the menu in surprising ways. Example result:

```text
Customers
Invoices
Order items
Orders
Posts
Tags
```

## Pivot tables have no entry

A **pivot table** links rows of two other tables, like `post_tag` links posts and tags. When a table is a **pure pivot** (two foreign keys, plus only `id`, timestamps and the tenant column), `migrate` marks it `"pivot": true` in `.strutvane/resources.json` and leaves it out of the manifest. So it gets no screen and no sidebar entry. Its API is still served.

**What you'll see** when `migrate` creates one:

```text
✔ registered: API /api/post-tag (pivot table: no screen or menu entry)
```

A table with anything more (a `quantity`, a `role`) is a real thing of its own, and keeps its screen and entry.

Since 0.5, you manage the links from the records themselves: a post's detail and edit screens show its tags, with Add and Remove. See [A record's many-to-many links](../crud/#a-records-many-to-many-links).

## Adding your own page

A page that isn't a table (a report, a settings screen) is a route in `resources/ui/main.tsx`. Give it a `title`, and it appears in the sidebar:

```tsx title="resources/ui/main.tsx (excerpt)"
import type { RouteDefinition } from '@strutvane/ui/react'
import { ReportsPage } from './pages/reports.tsx'

/** Pages of your own, next to the generated ones: { path, title, element }. */
const routes: RouteDefinition[] = [
  { path: '/reports', title: 'Reports', element: <ReportsPage />, icon: 'chart-bar', group: 'Insights', order: 10 },
]
```

| Route option | Means | Example |
|---|---|---|
| `path` | the page's address; a path with a `:param` never gets an entry | `'/reports'` |
| `title` | the entry's text; without it the page has no entry | `'Reports'` |
| `icon` | an icon name | `'chart-bar'` |
| `group` | a heading to group entries under | `'Insights'` |
| `order` | the position inside its group: lower first | `10` |

**What you'll see:** an **INSIGHTS** heading with **Reports** under it, after the ungrouped resource entries. Your routes win over resource routes with the same address.

Packages that add pages (a log viewer, for example) pass their entries to `<StrutvaneApp>` through its `sidebar` property, together with a `can` function that says whether the person holds each entry's permission. An entry whose permission isn't granted stays hidden.

### Links and pages that add-ons add

Since 0.5, add-ons can put entries in the sidebar without shipping any UI code, in two ways:

- **Sidebar links** added with `app.navigation.add({ name, label, path, icon, group, order, permission })` in a service provider. The framework serves them to the admin in its manifest: an entry with a `permission` only to people your permission provider allows, an entry without one to every signed-in user. Entries whose path leads to another site are dropped. Call `app.navigation.add()` before the app has booted, in a provider's `register()` or `boot()`.
- **Admin pages** (screens) that an add-on registers, such as the inspector's timeline at `/inspector` or one page per dashboard under `/dashboards/<name>`. Each gets a sidebar entry under its group, a command-palette entry and a link on the home page, and opens in your design. The server lists only the pages each person may open, and still checks every request.

**What you'll see** after `node strut add inspector` in a 0.5 app (with the inspector switched on): a **Developer** heading with **Inspector** under it. Install order never changes the sidebar: entries are sorted by group, order and id. When no add-on adds anything, the sidebar looks exactly as before.

`app.navigation.add()` called after the app has booted stops with a `navigation_frozen` error, because the manifest serves the entries, so they're fixed once the app is running:

```text
The navigation entry "billing" was added after the app booted.
```

## Layout and phones

- **Phones and narrow windows:** the sidebar becomes a drawer behind a menu button.
- **Keyboard:** Tab reaches every entry. Ctrl/Cmd+K jumps to any screen without the sidebar.
- **The home page** (`/`) links to every section in your sidebar, so people land somewhere useful after signing in.

## Hiding an entry

| You want | Do |
|---|---|
| Hide it from **some** people | deny `viewAny` in the policy: that also protects the data |
| No API and no entry for a model | `static readonly api = false` in the model class, then `node strut migrate` |

:::caution[Not yet available]
Per-resource sidebar settings: a custom label, icon, group, order or count badge for a generated resource, and hiding only the entry while keeping the screens.
:::

## Common mistakes

### A table doesn't appear in the sidebar

**Why:** one of these: the policy denies `viewAny` for you, the table is internal (sessions, tokens…), it's a pure pivot table, the model says `api = false`, or `migrate` hasn't run since you created it.
**Fix:** run `migrate` and read its `registered:` line for the table:

```bash
node strut migrate
```

If it says "pivot table: no screen or menu entry", that's by design. Otherwise check the policy.

### My link table has no entry of its own

**Why:** it's a pure pivot table, and pivot tables get no screen (since 0.4). In 0.5 you manage its links from either record's screens instead.
**Fix:** nothing is lost: its API is still at `/api/<table>`, and the linked records show the links. If the table should be a thing of its own, give it a real column (a `note`, a `role`) in a new migration, and it gets its screen back:

```ts title="database/migrations/2026_12_15_090000_add_note_to_post_tag_table.ts (excerpt)"
schema.table('post_tag', (t) => {
  t.string('note').nullable()
})
```

### My page has no sidebar entry

**Why:** it has no `title`, or its `path` has a `:param` (a page that needs an id can't be opened from the menu).
**Fix:** add a `title`, and link to pages with parameters from another page:

```tsx
{ path: '/reports', title: 'Reports', element: <ReportsPage /> }
```

## Next steps

- [Resources](../crud/): the API and screens behind each entry.
- [Relationships](../orm-relationships/): pivot tables and `?include=`.
- [Authorization](../authorization/): `viewAny` and friends.
