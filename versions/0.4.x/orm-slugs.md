---
title: "Slugs"
description: "Readable, unique URL names like hello-world, generated from a title when a row is created, safe with accents, races and teams."
---

A **slug** is the readable part of a URL: in `/posts/creme-brulee`, the slug is `creme-brulee`. It's made from another column (usually the title): lower case, accents removed, words joined with dashes. Slugs make links people can read, share and remember.

In Strutvane you declare the slug once, in the migration. From then on, the ORM fills it in every time a row is created, and keeps it unique.

:::tip[In short]
Write `t.slug('slug').from('title')` in the migration, run `node strut migrate`, and create rows without a slug: `Post.create({ title: 'Launch' })` gets `launch`, the next one `launch-2`.
Slugs are set once and don't follow later title changes, so shared links keep working.
:::

## Declaring a slug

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

`t.slug('slug')` creates a unique text column called `slug` (255 characters, unless you pass a length: `t.slug('slug', 120)`), and `.from('title')` says where its value comes from. Then:

1. Run `node strut migrate`. The slug column and its unique index are created.
2. Leave the model as it is: it needs nothing extra.
3. Create rows without a slug, and the ORM fills it in.

## The smallest example

```ts
const post = await Post.create({ title: 'Crème Brûlée: 100% Better!' })
console.log(post.slug)
```

**What you'll see:**

```text
creme-brulee-100-better
```

## How a slug is made

1. Accents are removed (`é` → `e`) and everything is lower-cased.
2. Every run of characters that isn't a letter or digit becomes one `-`.
3. Dashes at the start and end are trimmed.
4. It's shortened to fit the column, leaving room for a number at the end.
5. If nothing is left (a title made only of symbols, or written in a script without Latin letters), the slug is `item`.

| Title | Slug |
|---|---|
| `Hello world` | `hello-world` |
| `Crème Brûlée — 100% better` | `creme-brulee-100-better` |
| `a_b` | `a-b` |
| `!!!` | `item` |

## When the slug is taken

```ts
const first = await Post.create({ title: 'Launch' })
const second = await Post.create({ title: 'Launch' })
console.log(first.slug, second.slug)
```

**What you'll see:**

```text
launch launch-2
```

A third post titled "Launch" gets `launch-3`, and so on. Strutvane takes the lowest free number, so the suffix stays short and predictable.

Behind the scenes:

- **Characters like `%` and `_` in titles are plain characters.** Looking for taken slugs never treats them as wildcards, so `a_b` and `axb` don't block each other.
- **Two requests at the same moment** may pick the same slug. The database's unique index refuses the second one, and Strutvane tries again with the next number. Inside a [transaction](../orm-transactions/), each try uses a savepoint, so your surrounding transaction carries on.
- **Soft-deleted rows keep their slug**, so restoring them never clashes. A new "Launch" next to a deleted one gets `launch-2`.

## Unique per team

On a tenant table (one with a tenant column, see [Tenancy](../orm-tenancy/)), slugs are unique **within each team**. Another team's slugs are invisible to you and never change yours:

```ts
const a = await runWithTenant(teamA, () => Project.create({ name: 'Launch' }))
const b = await runWithTenant(teamB, () => Project.create({ name: 'Launch' }))
console.log(a.slug, b.slug)
// → launch launch   (each team gets its own "launch")
```

The ORM looks for taken slugs, and counts numbers, only inside the active team. Another team's `launch` never turns yours into `launch-2`.

## Choosing a slug yourself

If you set a slug, it's kept exactly as you wrote it; only empty slugs are generated:

```ts
const post = Post.make()
post.fill({ title: 'Our 2027 roadmap' })
post.slug = 'roadmap'     // your own code: kept as is
await post.save()
console.log(post.slug)    // → 'roadmap'
```

To let people type a slug in a form, list `slug` in `fillable` and check its format in your form request (lower-case letters, digits and single dashes).

## Slugs stay stable

The slug is set when the row is created, and doesn't follow later title changes:

```ts
post.title = 'Our 2028 roadmap'
await post.save()
console.log(post.slug) // → still 'roadmap'
```

Shared links, bookmarks and search results keep working. To change a slug on purpose, assign a new value.

## Finding a row by its slug

```ts
const post = await Post.query().where('slug', 'creme-brulee-100-better').firstOrFail()
```

In routes, `{post:slug}` does this for you and answers 404 when nothing matches (see [Routing](../routing/)). The generated API and screens use the slug in their URLs; see [Slugs in Resources](../crud-slugs/).

:::caution[Not yet available]
Refusing reserved words (`new`, `edit`, `create`…) and id-like values as slugs, slugs from several columns, regenerating a slug on update when you ask for it, and redirects from old slugs are designed but not built yet.
:::

## Common mistakes

### `.from()` doesn't compile

```ts
t.string('title').from('name') // compile error: only slugs have .from()
```

**Why:** only a slug column is filled from another column.

**Fix:** declare the column as a slug:

```ts
t.slug('slug').from('title')
```

### I read the slug's number as a count

**Why:** `launch-3` doesn't mean "the third launch": numbers are also held by deleted rows, and a renamed post keeps its old slug.

**Fix:** don't parse the numbers. If you need a fixed, readable name, set the slug yourself.

### The slug didn't change when I edited the title

**Why:** slugs stay the same on purpose, so links keep working.

**Fix:** assign the new slug yourself, knowing that old links will stop working:

```ts
post.slug = 'new-name'
await post.save()
```

### A slug I chose is already taken

```text
422 validation_failed (a "unique" issue on the slug field)
```

**Why:** a slug you set yourself is kept as is, so if another row has it, the unique index refuses it. The generated API answers 422 with a `unique` issue on the field.

**Fix:** check first, or leave the slug empty and let Strutvane pick a free one:

```ts
const taken = await Post.query().where('slug', 'roadmap').exists()
```

## Next steps

- [Slugs in Resources](../crud-slugs/): slugs in the generated API and screens.
- [Soft Deletes](../orm-soft-deletes/): why deleted rows keep their slug.
- [Tenancy](../orm-tenancy/): slugs unique per team.
