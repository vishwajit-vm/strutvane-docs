---
title: "Customising Screens"
description: "Change how the generated admin screens look and behave: what decides their columns and fields, replacing one column's cell or one field's input, changing texts, adding pages of your own, and where each kind of change belongs."
---

The admin screens are drawn by `@strutvane/ui` from a **manifest**: a description of your resources that the API publishes at `/.well-known/strutvane.json`. There's no screen code per table. That's why a new table gets its list, form and detail page the moment `node strut migrate` runs.

So customising a screen means one of two things. Either you change what the manifest says (in your migration, model or policy), or you tell the UI to draw one part differently (in `resources/ui/main.tsx`). This page shows both.

:::tip[In short]
Columns, fields, labels and who sees what come from your migration, model and policy, so change them there.
To draw one column or field your own way, pass `overrides` to `<StrutvaneApp>` in `resources/ui/main.tsx`, and add whole pages of your own with `routes`.
:::

## The smallest example

Show the `status` column of posts as a coloured badge instead of plain text. Write a small React component:

```tsx title="resources/ui/cells/status-badge.tsx"
import type { CellProps } from '@strutvane/ui/react'

/** A post's status as a small coloured badge. */
export function StatusBadge({ value }: CellProps) {
  const published = value === 'published'
  return <span className={published ? 'badge badge-green' : 'badge badge-grey'}>{String(value)}</span>
}
```

Then import it in `resources/ui/main.tsx` (`import { StatusBadge } from './cells/status-badge.tsx'`) and hand it to the app for that one column:

```tsx title="resources/ui/main.tsx (the StrutvaneApp element)"
<StrutvaneApp
  apiUrl={apiUrl}
  appName="My App"
  design={design}
  routes={routes}
  overrides={{ fieldCells: { 'Post.status': StatusBadge } }}
/>
```

**What you'll see:** the posts list shows a badge in its Status column. Every other column, and every other resource, stays as it was. Add the `badge` classes to `resources/ui/theme.css`.

## Where each part of a screen comes from

| Part of the screen | Comes from | Change it in |
|---|---|---|
| Which resources exist | tables with a model (`static readonly api = false` on a model opts it out) | your migrations and models |
| The fields in the create and edit form | the model's `fillable` | `app/models/post.ts` |
| Columns that are never shown | `.hidden()` / `.secret()` and secret-looking names | the migration |
| Labels ("Post" / "Posts", "Published on") | the table and column names | the migration's names |
| Which columns can be searched, filtered and sorted | the column types | the migration (see [Search & Filters](../crud-search/)) |
| Required fields, lengths, allowed values | the column definitions | the migration, or a form request ([Requests](../requests/)) |
| Who sees the screen, and which buttons appear | the policy | `app/policies/post.policy.ts` ([Authorization](../authorization/)) |
| Readable URLs with slugs | `t.slug()` | the migration ([Slugs](../crud-slugs/)) |
| Colours, fonts, corners, density | the design and your overrides | `resources/ui/theme.css` ([Designs](../designs/)) |

Why it works this way: the API and the screens read the same description, so a screen can never offer something the API would refuse. A field a person may not edit isn't in the form, and a column that's hidden from the API isn't on screen either.

The people using the screens can also adjust their own view: the **Columns** menu hides or shows columns, and **compact rows** fits more on screen. Both are remembered per person.

## Replacing one column or one field

`overrides` takes these keys. Each one maps a name to a React component:

| Key | Replaces | Named by |
|---|---|---|
| `fieldCells` | the list cell of one column | `'Post.status'` (resource and field) |
| `cells` | the list cell of every field of a type | the field type |
| `fieldWidgets` | the form input of one field | `'Post.body'` |
| `widgets` | the form input of every field of a type | the field type |
| `messages` | any text the UI shows | the message key |

A cell receives `{ field, value, record, resource }`. A form input (a **widget**) receives `{ field, id, name, value, onChange, onBlur, readOnly, invalid, describedBy }`. The label, help text and error message are drawn for you around it:

```tsx title="resources/ui/widgets/markdown-input.tsx"
import type { WidgetProps } from '@strutvane/ui/react'

/** A taller text box for the post body. */
export function MarkdownInput({ id, name, value, onChange, onBlur, readOnly, describedBy }: WidgetProps) {
  return (
    <textarea
      id={id}
      name={name}
      rows={16}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      readOnly={readOnly}
      aria-describedby={describedBy}
    />
  )
}
```

```tsx title="resources/ui/main.tsx (the StrutvaneApp element)"
<StrutvaneApp
  apiUrl={apiUrl}
  appName="My App"
  design={design}
  routes={routes}
  overrides={{
    fieldCells: { 'Post.status': StatusBadge },
    fieldWidgets: { 'Post.body': MarkdownInput },
  }}
/>
```

**What you'll see:** the post form has a tall text box for Body, still with its label and its error message under it. Put `id` on your control and pass `describedBy` to `aria-describedby`, and screen readers announce it like every other field.

A component that crashes is contained to itself: the rest of the screen keeps working.

## Changing texts

Any text the UI shows can be replaced through `messages`:

```tsx
overrides={{ messages: { required: '{attribute} is mandatory.' } }}
```

**What you'll see:** an empty required field now says "Title is mandatory." Translations for other languages live in `resources/ui/lang`; see [Localization](../localization/).

## Pages of your own

A report, a settings screen, a dashboard: add your own React pages next to the generated ones with `routes`. A route with a `title` joins the sidebar:

```tsx title="resources/ui/main.tsx (excerpt)"
import type { RouteDefinition } from '@strutvane/ui/react'
import { Reports } from './pages/reports.tsx'

const routes: RouteDefinition[] = [{ path: '/reports', title: 'Reports', element: <Reports /> }]
```

**What you'll see:** **Reports** in the sidebar, opening your page inside the same shell. Your routes win over generated ones, so a route at `/posts` replaces the posts list with your own page. See [Frontend](../frontend/) and [Sidebar](../crud-sidebar/).

:::caution[Not yet available]
A settings file per resource (choosing and ordering list columns, form fields and filters, labels, page size and sidebar group in one place), and **ejecting** a generated screen into your project so every line of it is yours, are designed but not built yet. Until then, use the migration, model and policy for what a screen offers, and `overrides` and `routes` for how it's drawn.
:::

## Common mistakes

### My override isn't used

**Why:** the name doesn't match. `fieldCells` and `fieldWidgets` use the resource and the field, joined by a dot, exactly as the manifest names them (`'Post.status'`), not the table (`'posts.status'`).

**Fix:** check the names in `/.well-known/strutvane.json`, and match them:

```tsx
overrides={{ fieldCells: { 'Post.status': StatusBadge } }}
```

### A column I added doesn't appear in the form

**Why:** the form shows the model's `fillable` columns, and a new column isn't fillable until you list it (see [Mass Assignment](../orm-mass-assignment/)).

**Fix:** add it to `fillable`, if people may really set it:

```ts
export class Post extends Model('posts', { fillable: ['title', 'body', 'status', 'subtitle'] }) {}
```

### A column I want to keep private shows up

**Why:** every column that isn't hidden is part of the manifest.

**Fix:** hide it in a new migration, then run `node strut migrate`:

```ts
schema.table('posts', (t) => t.text('internal_note').nullable().hidden())
```

### My custom input has no label read out

**Why:** the shared label points at the `id` the widget receives, and the help text at `describedBy`. A widget that drops them leaves the label unconnected.

**Fix:** put both on your control:

```tsx
<input id={id} aria-describedby={describedBy} />
```

## Next steps

- [Sidebar](../crud-sidebar/): how entries appear and how to add a page.
- [Search & Filters](../crud-search/): what the list's search and filters send.
- [Resources](../crud/): the API behind the screens.
- [Designs](../designs/): the look.
