---
title: "Localization"
description: "Translate your app's messages into other languages: message catalogs, placeholders and plurals, how each request's language is picked, fallbacks, package messages, and what users see when a key is missing."
---

**Localization** (often shortened to **i18n**) means your app speaks your users' language: "Title is required." in English, "Le titre est obligatoire." in French. In Strutvane every message a user can see, from validation errors to error titles, comes from a **message catalog**: a list of **keys** (`validation.required`) with their text in one language. Nothing user-facing is hard-coded, so everything can be translated.

You'd use this page to add a second language, or to write your own messages with numbers that need plurals ("1 post", "5 posts").

:::tip[In short]
Write a catalog with `defineMessages('fr', { … })`, add it with `app.addMessages()` in a provider, and format a key with `messages.format(key, params, { locale })`. Each request's language is picked for you from the browser's `Accept-Language` header.
:::

:::caution[What exists, and when]
- **In 0.4:** catalogs (`defineMessages`), the formatter with placeholders and plurals, language fallback chains, `Accept-Language` matching on every request (`ctx.state.locale`), and `app.addMessages()` to add catalogs from a provider. They come with fuzz tests on the formatter.
- **Not yet available:** a short `t()` helper, a `lang/` folder that the app loads by itself, rewording the framework's built-in messages from your app, `node strut lang:check`, the installer's language question, a language switcher in the admin UI, and a per-user language choice. Their names may change.
:::

## The smallest example

1. Write a catalog for each language. A catalog is a plain TypeScript file:

   ```ts title="app/lang/posts.ts"
   import { defineMessages } from '@strutvane/framework/core'

   export const POSTS_EN = defineMessages('en', {
     'posts.published': 'Your post "{title}" is published.',
   })

   export const POSTS_FR = defineMessages('fr', {
     'posts.published': 'Votre article « {title} » est publié.',
   })
   ```

2. Add the catalogs when the app starts, in your provider:

   ```ts title="app/providers/app.provider.ts"
   import { type Application, ServiceProvider } from '@strutvane/framework'
   import { POSTS_EN, POSTS_FR } from '../lang/posts.ts'

   export class AppServiceProvider extends ServiceProvider {
     override register(app: Application): void {
       app.addMessages(POSTS_EN, POSTS_FR)
     }
   }
   ```

3. Format the key in the request's language:

   ```ts title="app/http/controllers/post-publish.controller.ts"
   import { app, type HttpContext } from '@strutvane/framework'
   import { MessagesToken } from '@strutvane/framework/core'
   import { Post } from '../../models/post.ts'

   export class PostPublishController {
     async store(ctx: HttpContext): Promise<Response> {
       const post = ctx.model(Post)
       const messages = app().container.make(MessagesToken)
       const message = messages.format('posts.published', { title: post.title }, { locale: ctx.state.locale })
       return ctx.json({ message })
     }
   }
   ```

**What you'll see** for a browser that prefers French (`Accept-Language: fr`):

```json
{ "message": "Votre article « Bonjour » est publié." }
```

Everyone else gets `"Your post \"Hello\" is published."`.

## Catalogs and keys

A catalog is one language and a list of `key: text` pairs. Keys are dotted names, grouped by topic: `posts.published`, `posts.count`, `nav.posts`. Grouping keeps them quick to find when you have hundreds.

```ts title="app/lang/posts.ts"
import { defineMessages } from '@strutvane/framework/core'

export const POSTS_EN = defineMessages('en', {
  'posts.published': 'Your post "{title}" is published.',
  'posts.count': '{count, plural, =0 {No posts yet} one {# post} other {# posts}}',
  'posts.deleted_by': '{name} deleted this post.',
})
```

A **locale** (or language tag) is the code for a language, sometimes with a region: `pt` is Portuguese, `pt-BR` is Brazilian Portuguese.

`defineMessages()` checks its input straight away, so a mistake stops the app at start-up rather than showing odd text later:

- the locale must be a valid language tag (`en`, `fr`, `pt-BR`, `zh-Hant`), and it's tidied for you (`en-us` → `en-US`);
- every value must be a string.

```text
RangeError: defineMessages: "english" is not a valid BCP 47 locale tag
TypeError: defineMessages: message "posts.count" must be a string
```

## Placeholders

`{name}` is replaced by the value you pass:

```ts title="app/lang/demo.ts"
messages.format('posts.deleted_by', { name: 'Grace' })   // → 'Grace deleted this post.'
```

Numbers are formatted for the language: `{amount}` with `1250.5` shows `1,250.5` in English and `1 250,5` in French.

If you forget a value, the placeholder stays visible. That way the mistake shows up on screen instead of quietly producing half a sentence:

```ts title="app/lang/demo.ts"
messages.format('posts.deleted_by', {})   // → '{name} deleted this post.'
```

## Plurals

Languages count differently. English has "one" and "other"; Polish has four forms; Japanese has one. Plurals use the **ICU** syntax, a widely used standard that knows each language's rules:

```text
{count, plural, =0 {No posts yet} one {# post} other {# posts}}
```

- `=0` matches exactly zero (it's checked first);
- `one`, `few`, `many`, `other`… follow the language's rules (from the built-in `Intl.PluralRules`);
- `other` is required: it's the fallback;
- `#` is the number, formatted for the language.

```ts title="app/lang/demo.ts"
messages.format('posts.count', { count: 0 })      // → 'No posts yet'
messages.format('posts.count', { count: 1 })      // → '1 post'
messages.format('posts.count', { count: 1250 })   // → '1,250 posts'
```

A Polish catalog uses the Polish forms:

```ts title="app/lang/posts.ts"
export const POSTS_PL = defineMessages('pl', {
  'posts.count': '{count, plural, =0 {Brak wpisów} one {# wpis} few {# wpisy} many {# wpisów} other {# wpisu}}',
})
```

Branches may hold placeholders and other plurals, up to 8 levels deep.

### Broken templates never crash

Catalogs are often edited by translators rather than developers. So the formatter **never throws and never runs code**. A broken template is shown as plain text, and the page keeps working:

```text
{count, plural, one {# post} other {# posts}
```

(A closing brace is missing, so this is shown exactly as written.)

## Which language a request gets

For each request, Strutvane picks the best match for the browser's `Accept-Language` header among the languages your catalogs have. If nothing matches, it uses the default language, `en`. You'll find the result in `ctx.state.locale`.

| Header | Your app has | Chosen |
|---|---|---|
| `fr-CH, fr;q=0.9, en;q=0.8` | `en`, `fr` | `fr` (the base language matches `fr-CH`) |
| `de, en;q=0.5` | `en`, `fr` | `en` |
| `pt-BR` | `en`, `pt` | `pt` |
| `*` or missing | `en`, `fr` | `en` (the default) |
| `fr;q=0` | `en`, `fr` | `en` (`q=0` means "not French") |

Anyone can send any header, so it's cut to 4 KB and 50 entries, and anything malformed falls back to the default.

Letting a signed-in user pick their own language, whatever their browser says, isn't available yet.

## Fallbacks: what if a translation is missing?

Each lookup tries a **chain** of languages, most specific first. For `pt-BR`, with English as the default:

```text
pt-BR → pt → en
```

So a Brazilian user sees the `pt-BR` text if there is one, else the general Portuguese text, else English. A key that's missing **everywhere** shows the key itself:

```ts title="app/lang/demo.ts"
messages.format('posts.archvied')   // → 'posts.archvied' (a typo: visible on screen, never empty)
```

## Changing built-in and package messages

Strutvane ships English messages for validation and errors (`validation.required`: `{attribute} is required.`), and packages ship their own. Inside one `createMessages()` there are **layers**, checked most specific first:

1. **field**: an override for one field of one resource;
2. **resource**: for one resource;
3. **app**: the app's own catalogs;
4. **package**: catalogs added with `app.addMessages()`;
5. **built-in**: the framework's English messages.

Catalogs you add with `app.addMessages()` join the **package** layer. They're perfect for your own new keys in every language. They can't change a built-in message, though, because the built-in layer is checked first. A way for your app to reword the built-in messages (the app layer, loaded from a `lang/` folder) isn't available yet.

The built-in keys follow two patterns:

| Keys | Used for |
|---|---|
| `validation.<issue code>` (`validation.too_short`, `validation.unique`…) | validation messages; `{attribute}` is the field's label |
| `errors.<code>.title`, `errors.<code>.detail` | the title and safe detail of error responses |

## Finding missing translations

`missingKeys(locale)` lists the keys that the default language has but `locale` doesn't. A key counts as present if the language **or its base language** has it (`en-GB` is covered by `en`):

```ts title="app/lang/demo.ts"
messages.missingKeys('fr')
// → ['posts.count', 'posts.deleted_by', …]
```

A `node strut lang:check` command built on it, handy in CI, isn't available yet.

## The API underneath: `createMessages()`

`createMessages()` builds a message resolver from catalogs. It's useful in tests and scripts, where no app is running:

```ts title="scripts/messages-demo.ts"
import { createMessages, defineMessages } from '@strutvane/framework/core'

const messages = createMessages({
  fallbackLocale: 'en',
  app: [
    defineMessages('en', { 'posts.count': '{count, plural, =0 {No posts yet} one {# post} other {# posts}}' }),
    defineMessages('fr', { 'posts.count': '{count, plural, =0 {Aucun article} one {# article} other {# articles}}' }),
  ],
})

console.log(messages.format('posts.count', { count: 3 }, { locale: 'fr' }))
console.log(messages.has('posts.count', { locale: 'de' }))
console.log(messages.missingKeys('fr'))
```

**What you'll see:**

```text
3 articles
true
[ ... every built-in key that has no French text yet ... ]
```

(`has()` is `true` for German, because the chain falls back to English.)

| Method | What it does |
|---|---|
| `format(key, params?, { locale?, overrides? })` | the finished text; a missing key returns the key |
| `resolve(key, lookup?)` | the raw template, or `undefined` |
| `has(key, lookup?)` | whether any layer defines it, along the chain |
| `locales()` | every language that has a catalog |
| `missingKeys(locale)` | keys in the default language that `locale` lacks |

## Dates, numbers and money

Placeholders format plain numbers for the language. For dates and money, use the standard `Intl` objects, which every Node and browser has:

```ts title="app/lang/demo.ts"
new Intl.NumberFormat('fr', { style: 'currency', currency: 'EUR' }).format(1250.5)   // → '1 250,50 €'
new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(new Date('2026-11-15'))  // → '15 November 2026'
```

## The generated screens

The admin UI's labels (menu entries, column headers, buttons, empty states) are written to come from catalogs too, so they can be translated once a language switcher arrives. Translating your own **data** (a post's title in three languages) is a different job: that's for the planned `@strutvane/translations` package.

## With Docker or without Docker

Localization behaves the same in both. One thing to check in a slim container image: Node must include full ICU data (the language rules) for every language you use. Official Node builds, including the `node:24-bookworm-slim` image the generated `Dockerfile` uses, ship full ICU, so `Intl` and plurals work for every language. Custom Node builds with "small ICU" format everything as English.

## Common mistakes

### The page shows `posts.published` instead of a sentence

```text
posts.published
```

**Why:** no catalog defines that key in any language of the chain. Usually it's a typo, or the catalog was never added.
**Fix:** check the spelling, and that your provider adds the catalog:

```ts title="app/providers/app.provider.ts"
app.addMessages(POSTS_EN, POSTS_FR)
```

### The French catalog is ignored

**Why:** the request didn't ask for French (check the `Accept-Language` header your browser sends), or you formatted without the request's language.
**Fix:** pass `ctx.state.locale`, and test with an explicit header:

```bash
curl -H "Accept-Language: fr" http://localhost:3000/api/posts
```

### My French text for `validation.required` never shows

**Why:** catalogs added with `app.addMessages()` sit below the built-in messages, and the built-in English text is found first through the fallback chain.
**Fix:** use your own keys for your own messages. Rewording built-in messages from the app isn't available yet:

```ts title="app/lang/posts.ts"
export const POSTS_FR = defineMessages('fr', { 'posts.title_required': 'Donnez un titre à votre article.' })
```

### My plural shows the whole `{count, plural, …}` text

**Why:** the template is broken (a missing `}`, no `other` branch, or a misspelled selector such as `ones`), so it's shown as written.
**Fix:** every plural needs an `other` branch and balanced braces:

```text
{count, plural, one {# post} other {# posts}}
```

### `{name}` appears in the sentence

**Why:** the code didn't pass `name`.
**Fix:** pass every placeholder the template uses:

```ts title="app/lang/demo.ts"
messages.format('posts.deleted_by', { name: user.name }, { locale: ctx.state.locale })
```

### Numbers show as `1,250` for French users

**Why:** the message was formatted without the request's language (for example in a queued job that ran later).
**Fix:** store the user's language with the job, and pass it when formatting:

```ts title="app/jobs/send-summary.ts"
messages.format('posts.count', { count }, { locale: data.locale })
```

## Next steps

- [Validation](../validation/): where `validation.*` messages appear.
- [Error Handling](../errors/): error titles and details from `errors.*` keys.
- [Configuration](../configuration/): the app's settings.
- [Mail](../mail/): sending mail in the recipient's language.
