---
title: "Mail Templates"
description: "Let each team reword your transactional mails safely: install @strutvane/mail-templates, declare each mail in code with typed variables and a default, and let teams edit, preview, test, publish and roll back their own wording."
---

**Mail templates** (`@strutvane/mail-templates`) make your app's **transactional mails** (the mails your app sends on its own: a welcome, an invoice, a password change) editable per team. You declare each mail once in code, with **typed variables** and a default wording. Each team (tenant) can then change the wording, preview it, send itself a test, publish it and roll it back, without being able to run code or break your HTML. Use it when your customers want their mails to sound like them.

:::tip[In short]
`npm install @strutvane/mail-templates`, then `node strut install:mail-templates` and `node strut migrate`.
Declare a mail with `defineMailTemplate()`, register it with `mailTemplates().register()`, and send it with `Mail.to(…).send(new TemplatedMailable(…))`.
Nobody can edit anything until you say who may in `app/policies/mail-template.policy.ts`.
:::

:::note[Which version you get]
`@strutvane/mail-templates` 0.1.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.8 || ^0.6.0 || ^0.7.0`. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. It runs on PostgreSQL and SQLite; **MySQL and MariaDB are not supported in 0.1** (see [Databases](#databases)). This page describes 0.1.
:::

## What you get

- Declare each transactional mail once in code, with typed variables, sample values and a default text.
- Each team can reword a mail per language; every save is a version, and publishing an older one rolls back.
- A template language with no code in it; HTML is cleaned when you save and every time a mail is sent.
- Preview and send a test mail with the sample data.

## The smallest example

Install the package, run its installer and create its tables:

```bash
npm install @strutvane/mail-templates
node strut install:mail-templates
node strut migrate
```

**What you'll see:** these changes to your app:

- `config/mail-templates.ts`, the settings;
- `app/policies/mail-template.policy.ts`, which says who may see and edit templates. It **denies everything** until you edit it;
- the migration for the `mail_templates` and `mail_template_versions` tables;
- the package's service provider.

No `.env` keys are added. Installing twice changes nothing.

Then declare a mail, register it, and send it:

```ts title="app/mail/account-welcome.template.ts"
import { defineMailTemplate } from '@strutvane/mail-templates'

export const welcome = defineMailTemplate({
  key: 'account.welcome',
  description: 'Sent right after sign-up',
  variables: {
    name: { kind: 'text', sample: 'Ada' },
    startUrl: { kind: 'url', sample: 'https://example.com/start' },
    trial: { kind: 'boolean', sample: true },
  },
  defaults: {
    en: {
      subject: 'Welcome, {{ name }}',
      html: '<p>Hi {{ name }}, <a href="{{ startUrl }}">start here</a>.</p>{{#trial}}<p>Your trial lasts 14 days.</p>{{/trial}}',
      text: 'Hi {{ name }}, start at {{ startUrl }}',
    },
  },
})
```

```ts title="app/providers/app.provider.ts"
import { ServiceProvider } from '@strutvane/framework'
import { mailTemplates } from '@strutvane/mail-templates'
import { welcome } from '../mail/account-welcome.template.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    mailTemplates().register(welcome)
  }
}
```

```ts title="app/http/controllers/signup.controller.ts (excerpt)"
import { Mail } from '@strutvane/framework/facades'
import { TemplatedMailable } from '@strutvane/mail-templates'
import { welcome } from '../../mail/account-welcome.template.ts'

await Mail.to(user.email).send(
  new TemplatedMailable(welcome, { name: user.name, startUrl: 'https://example.com/start', trial: true }, { locale: user.locale }),
)
```

`locale` is a column you keep on `users` yourself; leave the option out to use the default language.

**What you'll see:** a mail through your [mailer](../mail/) with the subject "Welcome, Ada" (for a user named Ada). Its HTML says "Hi Ada, start here." with a link, then "Your trial lasts 14 days."; its text part says `Hi Ada, start at https://example.com/start`. Until a team publishes its own wording, every team gets this default.

## Declaring a mail

`defineMailTemplate()` takes a **key** (a stable name such as `account.welcome`), a description, the **variables** with a sample value each, and a default subject, HTML and text **per locale**. The samples fill previews and test mails, so nobody needs real customer data to try a wording.

| Kind | Value at send time | Where it may stand |
|---|---|---|
| `text` | a string | anywhere (no line breaks in the subject; invisible characters are removed from the subject) |
| `number` | a finite number or bigint | anywhere |
| `boolean` | a boolean | as a section only |
| `url` | an `https:` or `mailto:` URL (`http:` only with `allowHttp: true`), at most 2,048 characters | anywhere; the only kind that may start an `href` or `src` |
| `html` | `SafeHtml`, from `trustedHtml()` in your code | the HTML part only, not in attributes |
| `list` | an array of objects with the declared fields, at most `maxListItems` | as a section only |

The data you pass to `TemplatedMailable` is type-checked against the variables, so a missing or misspelled value fails to compile. At send time each value is checked again: a `url` must be `https:` or `mailto:`, and nothing in a subject may contain a line break.

### Markup from your code: `html` variables

An `html` value must be `SafeHtml`, made with `trustedHtml()` from `@strutvane/framework`, never a plain string. It's inserted unescaped in the HTML part, but still sanitised on its own and again with the whole mail, so it can't close the template's elements.

```ts
import { trustedHtml } from '@strutvane/framework'

const footer = trustedHtml('<hr><p>Sent by My App</p>') // your own markup only
```

:::danger[Never pass user input to `trustedHtml()`]
`trustedHtml()` says "this markup comes from my code". Text a user typed belongs in a `text` variable, where it's escaped.
:::

### Languages

The mail is sent in the recipient's locale, falling back step by step: the mailable's locale (`de-AT`), its language (`de`), `defaultLocale`, then `fallbackLocale`. For each step, the team's published version wins, then your code default. Teams edit only the allowed locales: with `locales: null` (the default), the locales a template has a code default in; list more in the config to let teams add languages. See [Localization](../localization/).

## The template language

Templates are **logic-less**: they can show values, repeat a list and show or hide a part, nothing more. That's why a team's wording can never run code.

| Tag | Meaning |
|---|---|
| `{{ name }}` | a declared variable, escaped for the part it's in |
| `{{#items}}…{{/items}}` | a `list`: repeat for each item, with the item's fields as variables |
| `{{#trial}}…{{/trial}}` | a `boolean`: show when true |
| `{{^trial}}…{{/trial}}` | a `boolean`: show when false |
| `{{! note }}` | a comment, never rendered |

Nothing else: no expressions, helpers, partials, triple braces, dotted paths or delimiter changes. A tag that isn't one of these, or a variable that wasn't declared, is a save error with its line and column. A list section can't open inside another list section, and the subject can't repeat a list.

### Placeholders in HTML

Placeholders may stand in text and inside quoted attribute values. They may never stand in a tag or attribute name, an unquoted value, a `style` attribute, or right after `<`; an `html` variable never stands inside an attribute.

An `href` or `src` with a placeholder must start with a `url` variable, or with a literal that fixes where it points: `https://host/`, `mailto:`, `cid:` or `#`. So the value can fill a path or a query value but never choose the host:

```html
<!-- fine: the host is fixed before the placeholder -->
<a href="https://example.com/orders/{{ id }}">Your order</a>

<!-- refused: the value would choose the host -->
<a href="https:{{ x }}">Your order</a>
```

Values inside an `href` or `src` are percent-encoded (`a/b?c` becomes `a%2Fb%3Fc`), so a value can't add `?bcc=` to a `mailto:` link.

### Safe HTML

Values are escaped. The template's own markup is rebuilt by an **allowlist sanitiser** (a filter that keeps only known-safe tags and attributes): no scripts, event handlers, `javascript:` links, CSS `url()`, negative lengths or invisible characters, and class names get an `mt-` prefix. A save that would lose anything is refused, with the list of what would go, so a team never publishes something that looks different from what they wrote.

**`http:` is refused by default**, in `url` values, in links and images of the template's markup, and in `html` values (their `http:` links are dropped). Set `allowHttp: true` for local development with an `http://` app URL; outside the `local` environment the provider then logs a warning at boot. Links written in the plain-text part are text and aren't checked.

### A team's wording never stops a mail

If a team's version can't be rendered with the real data (too large with a long list, or a subject over 255 characters), the mail goes out with your default and a warning is logged. A database error falls back to your default too. Data of the wrong kind, though, is your code's bug and fails the send.

## Who may edit: the policy

The installer's policy starts by denying everything. Open it and say who may do what:

```ts title="app/policies/mail-template.policy.ts (excerpt)"
// the installer's file already has the imports
export default class MailTemplatePolicy {
  viewAny(user: AuthUser | null): boolean {
    return user !== null && user.roles.includes('admin')
  }
  update(user: AuthUser | null, template: MailTemplate): boolean {
    return user !== null && user.roles.includes('admin') && !template.key.startsWith('billing.')
  }
  sendTest(user: AuthUser | null, template: MailTemplate): boolean {
    return user !== null && (template.to ?? '').endsWith('@your-company.example')
  }
  // view, publish: the same shape
}
```

| Method | What it allows |
|---|---|
| `viewAny` | listing templates and the history |
| `view` | seeing one template |
| `update` | saving a new version, and previewing a draft |
| `publish` | publishing, rolling back and unpublishing, kept apart from `update` |
| `sendTest` | sending a test mail; it sees the recipient as `template.to` |

Only a literal `true` allows, and a policy that throws denies. A template the user may not `view` answers the same 404 as one that doesn't exist, so nobody learns which mails exist. See [Authorization](../authorization/).

## Editing through the JSON API

Teams edit through a JSON API under `path` (default `/api/_mail-templates`). Every save is an **immutable version** per team, key and locale; publishing moves a pointer to one version.

| Route | Needs |
|---|---|
| `GET /` | `viewAny`; lists templates the user may `view` |
| `GET /{key}` | `view` (404 otherwise) |
| `GET /{key}/{locale}/versions?cursor=&limit=` | `view` |
| `GET /{key}/{locale}/versions/{n}` | `view` |
| `POST /{key}/{locale}/versions` `{ subject, html, text?, baseVersion?, publish? }` | `update` (and `publish` with `publish: true`) |
| `POST /{key}/{locale}/preview` `{}` / `{ version }` / `{ subject, html, text? }` | `view` for saved wording; a draft also needs `update` |
| `POST /{key}/{locale}/publish` `{ version }` | `publish` (an older version is a rollback) |
| `POST /{key}/{locale}/unpublish` | `publish` (back to the code default) |
| `POST /{key}/{locale}/test` `{ to, version? }` | `view` and `sendTest` |
| `GET /history?cursor=&limit=&key=&locale=&published=` | `viewAny`; entries the user may `view` |
| `GET /history/{id}` | `view` on its key |

### Saving and publishing a version

A team rewords the welcome mail in English and publishes it in one step:

```http
POST /api/_mail-templates/account.welcome/en/versions
Content-Type: application/json

{"subject":"Welcome aboard, {{ name }}","html":"<p>Hello {{ name }}! <a href=\"{{ startUrl }}\">Get started</a>.</p>","publish":true}
```

**What you'll see:** a new version is saved and published, and the next welcome mail to that team's users uses it. Send `baseVersion` (the version you started from) to get a 409 instead of overwriting someone's save made in the meantime. The oldest unpublished versions are pruned beyond `maxVersions`.

### Previewing, testing and rolling back

- `POST …/preview` with `{}` renders the published wording with the sample data; with `{ version }`, a saved version; with `{ subject, html, text? }`, a draft.
- `POST …/test` with `{ "to": "you@your-company.example" }` sends one mail with the sample data and a `[Test]` subject prefix, to an address the policy allows. It's limited to `testMailsPerMinute` per user and per recipient mailbox.
- `POST …/publish` with an older `version` rolls back; `POST …/unpublish` goes back to your code default and keeps the history.

Problems use the same format as the rest of your API, with stable `mail_templates_*` codes, and a 422 lists `issues` with `field`, `code` and a message.

### The history screen

The package gives `@strutvane/ui` one screen: the version history, at `uiPath` (`/mail-templates`), with the permission `mail_templates.view`. It's shown only to users the policy's `viewAny` allows, and only inside a team when tenancy is on. 0.1 has no editor screen: editing goes through the API.

## Configuration

`config/mail-templates.ts` holds the settings. Every key has a safe default.

| Key | Default | What it does |
|---|---|---|
| `defaultLocale` | | the language used when a mail names none |
| `fallbackLocale` | | the last step of the language chain |
| `locales` | `null` | `null`: teams edit the locales a template has a code default in; a list allows those |
| `maxVersions` | `50` | versions kept per team, key and locale |
| `maxTemplateBytes` | `100000` | the largest template source |
| `maxRenderedBytes` | `1000000` | the largest rendered mail |
| `maxListItems` | `200` | the most items in one `list` value |
| `testMailsPerMinute` | `5` | test mails per user in a team and per recipient mailbox |
| `testMailer` | | the mailer test mails go through |
| `path` | `/api/_mail-templates` | where the JSON API lives |
| `routes` | `true` | serve the JSON API |
| `allowHttp` | `false` | allow `http:` links and images (for local development) |
| `uiPath` | `/mail-templates` | the history screen's path |
| `permissions.view` | `mail_templates.view` | the history screen's permission |

The test-mail limits are counted in the framework's rate-limit store, so every process shares them when that store is shared (Redis, the database). With the default in-memory store each process counts alone; the provider says so at boot.

### Teams: decide before you migrate

The installer reads tenancy from `config/tenancy.ts`. It decides on its own only when the file holds one plain `enabled: true` or `enabled: false` (or there is no tenancy config: off). When `enabled` is computed (`env(...)`, a variable, a spread), it stops and asks you to choose:

```bash
node strut install:mail-templates --tenancy      # every team gets its own wording
node strut install:mail-templates --no-tenancy   # one wording for the whole app
```

With tenancy on, every team's versions are kept apart, with row-level security on PostgreSQL. See [Multi-tenancy](../tenancy/).

## Databases

PostgreSQL (with row-level security as a non-owner role) and SQLite are tested in CI. MySQL and MariaDB are **not supported in 0.1**: there is no CI run for them, and a publish racing a prune can still point at a removed version there.

## Security

- **Previews belong in a sandboxed frame.** A UI that shows a preview must render it in `<iframe sandbox="" srcdoc="…">` with a strict content policy (no scripts, no loads except https and `cid:` images, inline styles only). A UI that can't do that shows the HTML as code, as the history screen does. 0.1 registers no editor screen.
- **Templates can't run code.** The language is logic-less, only declared variables are read, and names like `constructor` or `__proto__` can never be declared.
- **HTML is rebuilt, not trusted.** Values are escaped (and percent-encoded inside links), and the markup passes the allowlist sanitiser on save and on every render.
- **Subjects can't inject headers.** Line breaks and other control characters are refused in the subject.
- **Editing is denied by default**, and `publish` is a separate permission from `update`.
- **Teams are kept apart**: every query runs inside the team, with row-level security on PostgreSQL. A request that arrives with a current team while tenancy reads as off is refused (503 `mail_templates_unavailable`), because the tables would hold no tenant column.
- **Test mails can't become a spam tool.** The policy sees the recipient, test mails carry only sample data and a `[Test]` prefix, and they're rate-limited per user and per mailbox. The limit keys are keyed hashes, so the store never holds an address.
- **Logs stay clean.** Each save, publish, unpublish and test mail logs one info line (key, locale, version, actor id), never the wording, data or recipient.

## Limits of 0.1

:::caution[Not in 0.1]
- Editing the framework's own mails (notifications, auth) isn't possible yet.
- No editor screen: editing is through the JSON API.
- No MySQL or MariaDB.
- No partials or layouts, and no queued test mails.
:::

## Common mistakes

### The API answers 503 `mail_templates_unavailable`

```text
mail_templates_unavailable
```

**Why:** a request arrived with a current team, but tenancy reads as off, so the package's tables have no tenant column to keep teams apart. It's logged once per process.

**Fix:** make the install match your app. The installer decides the table layout once, so when your app has teams, choose tenancy at install time, before the first migrate:

```bash
node strut install:mail-templates --tenancy
node strut migrate
```

### The installer stops and asks about tenancy

**Why:** `config/tenancy.ts` computes `enabled` (with `env(...)`, a variable or a spread), so the installer can't tell whether your app has teams. It won't guess, because the answer decides the table layout.

**Fix:** say it yourself, with `--tenancy` or `--no-tenancy` (see [Teams: decide before you migrate](#teams-decide-before-you-migrate)).

### A save is refused with `unsafe_html`

```text
unsafe_html
```

**Why:** the sanitiser would remove something from the markup (a script, an event handler, a `javascript:` link, a CSS `url()`). The save is refused, with the list of what would go, so nothing changes silently.

**Fix:** remove what the issue list names, and use plain markup:

```html
<p>Hi {{ name }}, <a href="{{ startUrl }}">start here</a>.</p>
```

### A save is refused with `nested_list` or `list_in_subject`

```text
nested_list
list_in_subject
```

**Why:** a list section can't open inside another list section, and the subject can't repeat a list (`{{^items}}` is fine there). Repeating a list per item of a list multiplies the work of every send.

**Fix:** keep one level of list in the HTML or text part, and keep lists out of the subject.

### A save is refused with `too_much_work` or `too_large_with_lists`

```text
too_much_work
too_large_with_lists
```

**Why:** with every list at `maxListItems`, the template would take more than 250,000 render steps, or its own text would be too large. Your code defaults are checked the same way when they're registered, so a default that can't be sent fails at boot.

**Fix:** keep list sections short, or lower `maxListItems` if your lists are never that long.

### My `http://` link is refused in development

**Why:** `http:` is refused by default in `url` values, links and images.

**Fix:** allow it while you develop against an `http://` app URL:

```ts title="config/mail-templates.ts (excerpt)"
allowHttp: true,
```

Outside `local`, the provider logs a warning at boot while it's on.

## Links

- npm: [https://www.npmjs.com/package/@strutvane/mail-templates](https://www.npmjs.com/package/@strutvane/mail-templates)
- Repository: [https://github.com/vishwajit-vm/strutvane-mail-templates](https://github.com/vishwajit-vm/strutvane-mail-templates)
- Changelog: [https://github.com/vishwajit-vm/strutvane-mail-templates/blob/main/CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-mail-templates/blob/main/CHANGELOG.md)

## Next steps

- [Mail](../mail/): mailers, mailables and sending mail.
- [Authorization](../authorization/): policies, which decide who edits which template.
- [Multi-tenancy](../tenancy/): how each team's wording stays its own.
- [@strutvane/mail-templates](../packages/mail-templates/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- Installs into teams apps made by `npm create strutvane` (it stopped and asked for `--tenancy`).
- `PREVIEW_SANDBOX` can be imported from the package, so a screen that previews a mail doesn't have to copy its values.
- Error answers use the same `type` links as the framework's own errors, and the README's links work from npm.

### 0.1.0 (2026-12-29)

- First release: mails declared in code, per-team wording with versions, preview and send-test. PostgreSQL and SQLite only.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-mail-templates/blob/main/CHANGELOG.md).
