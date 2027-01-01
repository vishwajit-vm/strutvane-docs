---
title: "Translations"
description: "Change your app's texts per language without a deploy, and translate the content of your records: install @strutvane/translations, override UI strings for the whole app or one team, and give post titles and bodies a version in each language."
---

**Translations** (`@strutvane/translations`) keep texts in the database, so they can change without a deploy. It does two jobs. It lets the people running your app **override UI strings**: reword "Your post is published." in French for everyone, or for one team only. And it **translates your records**: a post's title and body in French, Portuguese and more, next to the original. Use it when translators or customers need to change wording themselves, or when your content must exist in several languages.

:::tip[In short]
`node strut add translations`, then list your languages in `config/translations.ts` and run `node strut migrate`.
Override a string with `translations().set('fr', 'posts.published', 'Votre article {title} est en ligne.')`.
Translate a table's columns with `node strut translations:table posts` and `translations().setTranslations(post, 'fr', { title: 'Bonjour' })`.
:::

:::note[Which version you get]
`@strutvane/translations` 0.1.2 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every 0.5, 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. It supports **PostgreSQL and SQLite only**: MySQL and MariaDB aren't supported yet (see [Databases](#databases)). This page describes 0.1.
:::

This page builds on [Localization](../localization/): the **message catalogs** in your code (lists of keys such as `posts.published` with their text in one language) stay the source. The package stores only the texts someone changed.

## What you get

- Change your app's texts per language, for the whole app or one team, without a deploy.
- Translate your records' content (such as a post's title) per language, with a fallback.
- JSON import and export, a missing-text report, and a bundle for the browser.
- Every change is checked before it is stored.

## The smallest example

Add translations to an existing app, then create its table:

```bash
node strut add translations
node strut migrate
```

`node strut add` installs the package and runs its installer in one step. You can also do it in two steps:

```bash
npm install @strutvane/translations
node strut install:translations
```

**What you'll see:** these changes to your app:

- `config/translations.ts`, the settings, registered in `config/index.ts`;
- the migration `database/migrations/2026_12_28_000000_create_translation_overrides_table.ts`, which creates the `translation_overrides` table (and `tenant_translation_overrides` in an app with teams);
- `TranslationsServiceProvider` (from `@strutvane/translations/provider`) in `bootstrap/providers.ts`;
- with `@strutvane/auth`, `translations` added to `wildcardExclude` in `config/auth.ts` (see [Who may do what](#who-may-do-what)).

No `.env` keys are added. The installer ends with messages like these, which are your next steps:

```text
Run `node strut migrate` to create the override tables.
List languages in config/translations.ts, grant translations.view / translations.update by exact name in your permission provider, and make a table translatable with `node strut translations:table <table>`.
```

Running the installer twice changes nothing, and it never overwrites a file you already have.

Now list your languages:

```ts title="config/translations.ts (excerpt)"
  locales: ['en', 'fr', 'pt-BR'],
  fallbackLocale: 'en',
```

`fallbackLocale` is your **source language**: the one your code catalogs and your table columns are written in. It must be the framework's own fallback language, or the boot stops and says so.

## Overriding a UI string

An **override** replaces one key's text in one language. Only keys that your code catalogs define can be overridden, so a typo can't create a text nobody uses. Say your app has this catalog (from [Localization](../localization/)):

```ts title="app/lang/posts.ts"
import { defineMessages } from '@strutvane/framework/core'

export const POSTS_EN = defineMessages('en', {
  'posts.published': 'Your post "{title}" is published.',
})
```

Override the French text, then read it:

```ts title="app/http/controllers/post-publish.controller.ts (excerpt)"
import { translations } from '@strutvane/translations'

await translations().set('fr', 'posts.published', 'Votre article « {title} » est en ligne.')
const text = await translations().t('posts.published', { title: 'Bonjour' }, { locale: 'fr' })
// text → 'Votre article « Bonjour » est en ligne.'
```

**What you'll see:** the French text changes at once, with no deploy. Overrides are cached (for `cacheTtl` seconds, 300 by default) and forgotten on every write. `translations().forget('fr', 'posts.published')` removes the override again, and the code's text comes back.

### Which text wins

A lookup in `pt-BR` reads, in this order:

1. the team's override in `pt-BR`, then the app's; then the same for `pt`;
2. your code catalogs, if they translate the key into `pt-BR` or `pt`;
3. the team's and the app's overrides in the fallback language;
4. the code's own text.

A more specific language always wins, so an English override never hides a Portuguese translation your code already has. A key nothing defines shows as the key itself, never as an empty string.

### What a text may contain

Every value is checked before it is stored:

- it must be valid message syntax, with **the same placeholders** as the source text (`{title}` above), so a translation can't drop or invent a value;
- no invisible or text-reordering characters;
- no HTML, unless the key's prefix is listed under `html`. Then only `<b>`, `<strong>`, `<i>`, `<em>`, `<code>` and `<br>`, without attributes.

:::danger[Translated text is data, not markup]
Show translated texts as text, escaped: your UI's text binding (React does it for you), or `escapeHtml` (exported by this package). Then no text anyone types can run in another person's browser.
:::

Keys the framework itself puts into responses (validation codes such as `required`, and `errors.*`) can't be overridden in 0.1, so a response and the browser always say the same thing.

## Import, export and missing keys

Translators often work in files. The package reads and writes flat JSON:

```json title="lang/fr.json"
{ "locale": "fr", "messages": { "posts.published": "Votre article « {title} » est en ligne." } }
```

```bash
node strut translations:import lang/fr.json --dry-run   # check only
node strut translations:import lang/fr.json
node strut translations:export --locale=fr --out=lang/fr.json
node strut translations:missing --locale=pt-BR
```

**What you'll see:** something like this:

```text
Imported 1 string(s) for fr (app).
```

- An import is all-or-nothing: one bad value and nothing is written, with each problem listed. `--replace` also removes the other overrides of that language, and `--tenant=<id>` imports into one team's overrides.
- `translations:export` writes only overrides; add `--effective` for every key as it resolves today. It never overwrites an existing file.
- `translations:missing` lists the keys a language still lacks, then `3 key(s) missing.` or `Nothing is missing for pt-BR.`

## Strings in the browser

`GET /api/_translations/bundle?locale=fr` answers every string of a language as one JSON object, `{ "locale": "fr", "messages": { … } }`. Without `?locale=`, it picks the request's language. It sends a strong `ETag`, so a browser that already has the bundle gets a quick `304`. It's public by default (`bundle.public`); set it to `false` to serve signed-in users only.

With `@strutvane/ui`, hand the bundle to the ui's registry:

```ts title="resources/ui/main.tsx (excerpt)"
import { mergeRegistry } from '@strutvane/ui/core'
import { defaultRegistry } from '@strutvane/ui/react'

const { messages } = await (await fetch('/api/_translations/bundle', { credentials: 'same-origin' })).json()
const registry = mergeRegistry(defaultRegistry, { messages })
```

## Translating your records

The package can also translate columns of your own tables, such as a post's `title` and `body`. Your table keeps the source language, and the other languages go in a **side table** next to it (`post_translations` for `posts`).

### 1. List the table and its columns

```ts title="config/translations.ts (excerpt)"
  models: { posts: { fields: ['title', 'body'] } },
```

Only `string` and `text` columns can be translated. A column the model marks `hidden` stops the boot, because a hidden column must never be served.

### 2. Create the side table

```bash
node strut translations:table posts
node strut migrate
```

**What you'll see:** something like this (your date differs):

```text
Wrote database/migrations/2027_01_01_100000_create_post_translations_table.ts. Run node strut migrate.
```

### 3. Save and read translations

```ts title="app/http/controllers/post-translation.controller.ts (excerpt)"
import { translations } from '@strutvane/translations'

await translations().setTranslations(post, 'fr', { title: 'Bonjour', body: 'Mon premier article.' })

const french = await translations().translate(post, { locale: 'fr-CA' })
// french → { id: 1, title: 'Bonjour', body: 'Mon premier article.', … }

const list = await translations().withTranslations(posts, { locale: 'fr' })
// the same, for a list, with one query for the side table
```

**What you'll see:** `fr-CA` has no text of its own, so it falls back to `fr`; a field with no French text falls back to the column's English. The chain is always: the language, its base language, then the column. Set a field to `null` to remove its translation, and `forgetTranslations(post, 'fr')` removes all of them.

On framework 0.6, the package loads records through the same model class your app's API uses for the table, so its global scopes apply. On framework 0.5.8, register the class in a provider's `boot()` with `translations().register(Post)`.

### Filtering and sorting by a translation

To filter in the database, add a relation to the side table in your model. It needs a small model for the side table:

```ts title="app/models/post-translation.ts"
import { Model } from '@strutvane/framework/database'

export class PostTranslation extends Model('post_translations') {}
```

```ts title="app/models/post.ts (excerpt)"
  translations() {
    return this.hasMany(PostTranslation, 'post_id')
  }
```

```ts
import { sortByTranslation, whereTranslation } from '@strutvane/translations'

const found = await whereTranslation(Post.query(), 'title', { startsWith: 'Bon' }, { locale: 'fr' }).get()
const rows = await translations().withTranslations(found, { locale: 'fr' })
const sorted = sortByTranslation(rows, 'title', { locale: 'fr' })
```

`whereTranslation` matches an exact value or a prefix (`{ startsWith }`) in the language and its base language. `sortByTranslation` is **experimental**: it sorts a list you already loaded, in memory, with the language's alphabet rules, and refuses more than 1,000 records.

## The API

Every address lives under `/api/_translations` (the `path` setting), in your app's `api` group. `{ref}` is a language and a key joined by `~`, such as `fr~posts.published`.

| Request | Who may |
|---|---|
| `GET /bundle?locale=` | anyone while `bundle.public` is on, else signed-in users |
| `GET /strings?locale=&q=&overridden=&cursor=&limit=`, `GET /strings/{ref}`, `GET /missing`, `GET /export` | `translations.view` |
| `PUT /strings/{ref}` with `{ "value": "…" }`, `DELETE /strings/{ref}`, `POST /import` | `translations.update` |
| `GET /models/{table}/{id}` | `view` on the record, under its own policy |
| `PUT /models/{table}/{id}/{locale}` with `{ "fields": { … } }`, `DELETE /models/{table}/{id}/{locale}` | `view` and `update` on the record |

```bash
curl -X PUT "http://localhost:3000/api/_translations/strings/fr~posts.published" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"value":"Votre article « {title} » est en ligne."}'
```

**What you'll see:** `200` with the key's details in `data`. A team request changes that team's overrides; a request outside any team changes the app's.

The `/models` routes are served only on framework 0.6 and later (they need the framework's model catalog). On 0.5.8 they answer `404` and the boot logs one warning; your code can still use `setTranslations`. A table that isn't listed, a malformed id and a record you may not see all answer the same `404`, so nobody can probe what exists.

### The admin screens

With `@strutvane/ui`, two read-only screens appear: the strings (`/translations`) and the missing keys (`/translations/missing`). They need `translations.view`.

## Who may do what

Nobody may read or change strings until your permission provider grants `translations.view` and `translations.update`. Grant them **by exact name**, for example to a translator role in the role map:

```ts title="config/auth.ts (excerpt)"
roles: {
  translator: {
    scope: 'global',
    permissions: ['translations.view', 'translations.update'],
  },
},
```

Why by name: an app-wide override changes text for every team, so the installer adds `translations` to `wildcardExclude`, and no `*` pattern in a role reaches these permissions by accident. Translating a record is different: it needs `update` on that record under its own policy, the same rule as editing it. See [Authorization](../authorization/).

## Teams

In an app with teams, each team can override strings for itself, in `tenant_translation_overrides`, with row-level security on PostgreSQL. A team's overrides win over the app's at the same language. Side tables are per team too, even for a table all teams share: each team translates it for itself, and no team's text reaches another.

The installer reads a literal `enabled` in `config/tenancy.ts`. If `enabled` is computed, it refuses and asks you to run it with `--tenancy` or `--no-tenancy`. See [Multi-tenancy](../tenancy/).

## Configuration

`config/translations.ts` holds the settings. Every key is checked at boot, and an unknown key stops the boot with its name.

| Setting | Default | What it does |
|---|---|---|
| `locales` | `['en']` | The languages people may translate into; must include `fallbackLocale` |
| `fallbackLocale` | `'en'` | The source language of your catalogs and columns |
| `models` | `{}` | Translatable tables: `{ posts: { fields: ['title', 'body'] } }`. Each also takes `model`, `table`, `foreignKey` and `plainRows` |
| `bundle` | `{ public: true, include: ['*'] }` | Whether the bundle is public, and which key prefixes it serves |
| `html` | `[]` | Key prefixes whose texts may use the few allowed tags |
| `maxValueLength` | `2000` | The longest UI string, in characters |
| `maxFieldLength` | `10000` | The longest translated field, in characters |
| `maxImportKeys` | `5000` | The most keys one import may hold |
| `cacheTtl` | `300` | Seconds overrides stay cached (`0` turns the cache off) |
| `cacheStore` | `null` (the app's default) | The cache store from `config/cache.ts` |
| `permissions` | `{ view: 'translations.view', update: 'translations.update' }` | The permissions for strings |
| `path` | `'/api/_translations'` | Where the API lives |
| `routes`, `screens` | `true` | Serve the API, register the screens |

With a per-process cache store (memory, file), the boot warns that other servers may show old text for up to `cacheTtl` seconds. Use a shared store, such as the database or Redis, when you run more than one server. See [Cache](../cache/).

## Databases

0.1 is tested on PostgreSQL (with row-level security for team overrides) and SQLite. **MySQL and MariaDB are not supported in 0.1**: their usual collations compare keys and languages without caring about case or accents, so two keys that differ only in case could collide or read each other's text.

:::caution[Limits of 0.1]
- The admin screens are read-only: change strings through the API, the commands or your code.
- Framework-rendered keys (validation codes, `errors.*`) can't be overridden.
- `sortByTranslation` sorts in memory, at most 1,000 records.
- With `@strutvane/auth`, a grant covers every language: a translator can't yet be limited to French only.
:::

## Removing translations

```bash
node strut remove translations
```

**What you'll see:** the provider and the config entry removed, and this message:

```text
Kept config/translations.ts, the migrations and the tables. Remove them yourself if you no longer need them.
```

## Common mistakes

Every error is a problem response with a stable `code` and a `hint`. A rejected value is a `422 translations_validation_failed` with each problem in `issues`.

### "There is no message with this key."

```text
There is no message with this key.
```

**Why:** only keys your code catalogs define can be overridden, so a typo can't store a text nobody reads.

**Fix:** add the key to a catalog first (see [Localization](../localization/)), then override it:

```ts title="app/lang/posts.ts"
export const POSTS_EN = defineMessages('en', {
  'posts.published': 'Your post "{title}" is published.',
})
```

### "must keep the placeholders"

```text
The value must keep the placeholders {title}.
```

**Why:** the source text has `{title}`, and the translation dropped it, so the title would be missing on screen.

**Fix:** keep every placeholder, in any position:

```ts
await translations().set('fr', 'posts.published', 'Votre article « {title} » est en ligne.')
```

### The app won't boot: "fallbackLocale is …"

```text
config/translations.ts: fallbackLocale is fr, but the framework's messages fall back to en.
```

The two languages in the message are the ones your app has.

**Why:** the source strings are the framework's fallback catalogs, so both must name the same language.

**Fix:**

```ts title="config/translations.ts (excerpt)"
  fallbackLocale: 'en',
```

### "This is the source language"

```text
This is the source language: edit the record itself instead.
```

**Why:** the source language lives in your table's own column, never in the side table.

**Fix:** save the English text on the post itself, and use `setTranslations` for the other languages.

### The installer stops: "config/tenancy.ts computes enabled"

```text
install:translations can not tell whether tenancy is on: config/tenancy.ts computes enabled. Run it again with --tenancy or --no-tenancy; nothing was changed.
```

**Why:** guessing wrong would create the wrong tables for a teams app.

**Fix:**

```bash
node strut install:translations --tenancy
```

### The installer refuses because a table name is taken

```text
install:translations needs the table "translation_overrides", which the app already declares in database/migrations/…. Rename the app's table (a migration with schema.rename), then run the installer again; nothing was changed.
```

**Why:** the package needs its own fixed table names, and sharing one with your data would mix the two.

**Fix:** rename your table in a migration (and its model), then run the installer again. See [Migrations](../migrations/).

### The API answers 503 `translations_unavailable`

```text
Run node strut migrate to create the translation tables; the app log (module translations) has the details.
```

**Why:** a table is missing, or the database failed. For a translatable table, the boot log also says `translations: a side table is not in the schema`.

**Fix:**

```bash
node strut translations:table posts
node strut migrate
```

## Next steps

- [Localization](../localization/): the code catalogs that translations build on.
- [Authorization](../authorization/): permissions for strings, policies for records.
- [Multi-tenancy](../tenancy/): how each team keeps its own texts.
- [@strutvane/translations](../packages/translations/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.2 (2027-01-01)

- `node strut translations:table`, `:import`, `:export` and `:missing` exist now (they answered "Unknown command").
- A language you list without its own `lang/` folder is now picked for requests, so its overrides are used.
- Works with framework 0.7 as well.

### 0.1.1 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.0 (2026-12-31)

- First release: text overrides per language and team, translated record content, import and export. PostgreSQL and SQLite only.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-translations/blob/main/CHANGELOG.md).
