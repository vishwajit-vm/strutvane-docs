---
title: Precognition
description: Live form validation that uses your server's own rules. What works in 0.4 (server 422s mapped to fields, client checks from the manifest), and what is planned (one shared schema per table, and a `Precognition` request that checks database rules like unique without saving).
---

**Live validation** means a form tells you what's wrong while you fill it in, not only after you press Save. The hard part is keeping the browser's checks and the server's checks the same: write them twice and they drift apart, and the server must check anyway, because the browser can be bypassed.

**Precognition** is the planned answer: the browser asks the **server** "would this be valid?" without saving anything, so the rules live in one place. Strutvane also plans a second layer: most rules come from your migrations as a schema that runs in both places, so the browser can check them instantly, and only rules that need the database ask the server.

:::tip[In short]
Today, the generated forms check simple rules (required, lengths, allowed values) in the browser, and put every server `422` issue on its field.
Asking the server "would this be valid?" before saving (the `Precognition` request) isn't built yet in 0.4.
:::

:::caution[Not yet available]
The shared schema per table and the `Precognition` request are planned and not built in 0.4. The first section describes what the generated screens do **today**; the rest of the page is a preview, and names may change.
:::

## What works today

The generated forms in `@strutvane/ui` already give quick feedback in two ways:

1. **Client checks from the manifest.** The UI loads the manifest your app serves (built from `.strutvane/resources.json`, which `node strut migrate` writes) and checks the same simple rules the server applies: required fields, maximum lengths, allowed values for an enum, numbers in number fields. A failed check focuses the first wrong field, with `aria-invalid` and a description that screen readers read out.
2. **Server answers mapped to fields.** When you press Save and the server says `422`, every issue lands on its field and the first one gets focus:

```json
{
  "status": 422,
  "code": "validation_failed",
  "issues": [{ "path": ["slug"], "field": "slug", "code": "unique", "message": "This Slug is already taken." }]
}
```

**What you'll see:** the message under the Slug field, the field focused, and nothing else lost from the form.

Your own React pages can do the same with the issue's `field` (or the response's `fieldErrors` map):

```ts title="resources/ui/lib/field-errors.ts"
/** The messages for one field from a 422 problem, or none. */
export function messagesFor(problem: { fieldErrors?: Record<string, string[]> }, field: string): string[] {
  return problem.fieldErrors?.[field] ?? []
}
```

What today's forms can't do: tell you "that slug is taken" **before** you press Save, or run rules you wrote yourself in a form request in the browser. That's what the rest of this page plans.

## One schema, two places (preview)

The plan: `node strut migrate` generates a **schema** per table (a description of valid values, in Zod, the validation library the framework uses) next to the types. The server's default validation already builds the same rules from your migrations (see [Validation](../validation/)); the browser would import the very same schema:

```ts title="resources/ui/pages/posts/quick-form.tsx"
// Preview: this file isn't generated in 0.4.
import { postSchemas } from '../../../../.strutvane/schemas.gen.ts'

const result = postSchemas.create.safeParse({ title: '', status: 'archived' })
// result.success === false
// result.error.issues → title: "Title can't be empty.", status: "Status must be one of: draft, published."
```

Change the migration (make `title` 300 characters), run `migrate`, and both sides would change together, with nothing to keep in sync by hand.

## Asking the server without saving (preview)

Some rules need the database: "is this slug free?", "does this author exist?". For those, the form would send the same request it sends on Save, plus one header:

```bash
curl -X POST http://localhost:3000/api/posts \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -H "Precognition: true" \
  -d '{"title":"Engineering","slug":"engineering"}'
```

**What you'd see** (a sketch):

| Situation | Answer |
|---|---|
| Everything valid | `204 No Content`. **Nothing was saved.** |
| Something invalid | `422` with the usual `issues`, exactly as a real save would answer |

The request would go through the same middleware (auth, CSRF, rate limits) and the same form request as a real save, then stop **before** your controller writes anything. Only validation runs: no `prepareForStore`, no database writes, no events.

### Checking only some fields

While someone types in one field, the form would ask about that field only, so it doesn't complain about fields the person hasn't reached yet (a missing title, say). The header that names those fields isn't decided yet.

### In the generated forms

You'd write nothing: the generated create and edit forms would use the schema for instant checks, and send a short, delayed precognition request when a field with a database rule (`unique`, `exists`) changes. Your own pages would get the same through the generated API client.

### With your own form request

A form request's rules would run in precognition requests too. Database rules would be async and tenant-scoped (with teams on, "unique" would mean unique within the team). `node strut make:rule` already writes a reusable rule of your own today; the `unique()` and `exists()` helpers are not built yet.

## Safety

These are the promises the design keeps:

- **Precognition never saves.** A precognition request that reached your controller's write code would be a bug; the framework stops it first.
- **It's checked like a real request.** Auth, CSRF and rate limits apply, so it can't be used to probe data you couldn't save. A `unique` answer tells you only that a value is taken in a table you may write to.
- **Rate limits count it.** Field checks are cheap, but a script hammering "is this email taken?" hits the same limit as real saves.

## Common mistakes

### The form says a slug is taken only after I press Save

**Why:** in 0.4, database rules are checked on save. The browser can't know what's in the database.

**Fix:** nothing is broken. The server's `422` lands on the field, and the person fixes it there. To check earlier in your own page, you can call your own small endpoint:

```ts title="routes/api.ts"
Route.get('/posts/slug-available', async (ctx) => {
  const slug = ctx.query.get('slug') ?? ''
  return ctx.json({ available: (await Post.query().where('slug', slug).count()) === 0 })
}).middleware('auth', 'throttle:api'),
```

### The browser accepts a value the server refuses

**Why:** the rule needs the database (`unique`, a foreign key that must exist), or it lives only in your form request, so the browser can't know it.

**Fix:** keep the server as the final word. Show the `422` issues on their fields (`fieldErrors`), as the generated forms do.

### My form's error lands on no field

**Why:** the issue's `field` is `""`, which means the problem is with the whole body (for example, it was sent as an array).

**Fix:** send a JSON object, and show issues with an empty `field` at the top of the form:

```ts
const formErrors = problem.issues.filter((issue) => issue.field === '')
```

## Next steps

- [Validation](../validation/): rules and form requests.
- [Requests](../requests/): the body and its limits.
- [Customising Screens](../crud-customising/): the generated forms.
- [Frontend](../frontend/): how the UI talks to the API.
