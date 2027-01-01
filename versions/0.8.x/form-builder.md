---
title: "Form builder"
description: "Let your admins design forms such as contact forms, surveys and applications: install @strutvane/form-builder, publish a form, take answers through a public or members-only link, and decide in one policy who may design forms and read the answers."
---

The **form builder** (`@strutvane/form-builder`) lets the people who run your app design their own forms, without a deploy: a contact form, a survey, a job application. An admin lists the **fields** (the questions), publishes the form, and shares its link. The server checks every answer, keeps the answers per team, and lets the right people read, export and delete them. Use it when the questions change more often than your code does.

:::tip[In short]
`node strut add form-builder`, then `node strut migrate`.
Create a form with `forms().create({ … })` and make it live with `forms().publish(form.id)`. Visitors answer at `/api/_forms/public/<key>`.
Nobody may design forms or read answers until you say who in `app/policies/form-builder.policy.ts`.
:::

:::note[Which version you get]
`@strutvane/form-builder` 0.1.2 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.8 || ^0.6.0 || ^0.7.0`, so it works in 0.5 apps from 0.5.8 on and in every 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.1.
:::

## What you get

- Admins design forms with nine field types and publish them as fixed versions.
- Public forms (a link nobody can guess) or members-only forms.
- Answers checked on the server, stored per team, and exported as spreadsheet-safe CSV.
- Spam guards, rate limits and private file uploads.

## The smallest example

Add the form builder to an existing app, then create its tables:

```bash
node strut add form-builder
node strut migrate
```

`node strut add` installs the package and runs its installer in one step. You can also do it in two steps:

```bash
npm install @strutvane/form-builder
node strut install:form-builder
```

**What you'll see:** these changes to your app:

- `config/form-builder.ts`, the settings, registered in `config/index.ts`;
- `app/policies/form-builder.policy.ts`, which says who may design forms and read answers. It **denies everyone** until you edit it;
- the migration `database/migrations/2026_12_28_000000_create_form_builder_tables.ts`, which creates four tables: `form_builder_forms`, `form_builder_versions`, `form_builder_submissions` and `form_builder_endpoints`;
- `FORM_BUILDER_DISK=local` in `.env` and `.env.example`: the disk uploaded files go to;
- `FormBuilderServiceProvider` (from `@strutvane/form-builder/provider`) in `bootstrap/providers.ts`.

The installer ends with these messages, which are your next steps:

```text
Run `node strut migrate` to create the form builder tables.
Say who may design forms and read answers in app/policies/form-builder.policy.ts.
```

Running the installer twice changes nothing, and it never overwrites a file you already have.

Now create and publish a form from a small script or a seeder, with the `forms()` helper:

```ts title="database/seeders/contact-form.seeder.ts (excerpt)"
import { forms } from '@strutvane/form-builder'

const form = await forms().create({
  name: 'Contact',
  access: 'public',
  fields: [
    { name: 'email', type: 'email', label: 'Your email', required: true },
    { name: 'message', type: 'textarea', label: 'Message', rules: { maxLength: 2000 } },
  ],
  settings: { successMessage: 'Thanks, we will reply soon.' },
})
await forms().publish(form.id)
// form.id → a UUID such as '0190a6c2-…'; form.publicKey → the secret part of the link
```

**What you'll see:** the form is live. Anyone with the link can read it at `GET /api/_forms/public/<publicKey>` and answer it with a `POST` to the same address. The next sections show both.

## Forms, versions and links

A few words you'll meet on this page:

- A **draft** is the list of fields you're editing. Nobody can answer a draft.
- **Publishing** turns the draft into a numbered **version** (1, 2, 3…) that never changes again. Each answer remembers the version it was made with, so old answers still read correctly after you change the form.
- A form's **status** is `draft` (never published), `published` (taking answers) or `closed` (no more answers).
- Every form has a **public key**: a long, unguessable value that makes up its link. `access: 'public'` forms take answers from anyone with the link. `access: 'members'` forms (the default) take answers only from signed-in users of the form's own team whom your policy allows.

Change a published form by editing its draft, then publishing again:

```ts title="app/http/controllers/contact-form.controller.ts (excerpt)"
import { forms } from '@strutvane/form-builder'

await forms().update(formId, {
  fields: [
    { name: 'email', type: 'email', label: 'Your email', required: true },
    {
      name: 'topic',
      type: 'select',
      label: 'Topic',
      options: [
        { value: 'sales', label: 'Sales' },
        { value: 'support', label: 'Support' },
      ],
    },
    { name: 'message', type: 'textarea', label: 'Message', rules: { maxLength: 2000 } },
  ],
})
await forms().publish(formId) // version 2
await forms().update(formId, { status: 'closed' }) // later: stop taking answers
```

**What you'll see:** `publish()` returns the form with `currentVersion: 2`. Answers already received keep pointing at version 1.

App code that calls `forms()` is trusted, like code that uses your models directly: it runs no policy checks, and it always works inside the current team. In an app with teams, call it where a team is active (inside a team's request, for example), so the form belongs to that team. The HTTP API below checks your policy on every request.

## Fields and their rules

A form has up to 50 fields. Each field has a `name` (lowercase letters, digits and `_`, starting with a letter), a `type`, a `label`, and optionally `help`, `placeholder`, `required` and `rules`:

| Type | What it takes | Rules it accepts |
|---|---|---|
| `text` | one line of text | `minLength`, `maxLength` (default 255, at most 1000) |
| `textarea` | longer text | `minLength`, `maxLength` (default 5000, at most 10000) |
| `email` | an email address | `maxLength` (at most 254) |
| `number` | a number | `min`, `max`, `integer` |
| `select` | one of its `options` | none |
| `multiselect` | several of its `options` | `minItems`, `maxItems` |
| `checkbox` | yes or no | none |
| `date` | a date written `YYYY-MM-DD` | `after`, `before` |
| `file` | uploaded files | `accept`, `maxSize` (bytes), `maxFiles` (at most 5) |

A `select` or `multiselect` field lists its choices as `options: [{ value, label }]`, up to 100. A rule the type doesn't take is refused with the issue `rule_not_supported`, so a typo never silently does nothing.

### Checked on the server only

Each published version is turned into a **validator** (a function that checks one answer against the fields). Your browser form may check things too, for speed, but the server decides. Keys that aren't fields are refused, and every problem is reported at once, so a visitor fixes everything in one go.

### File fields

A file field's `accept` lists the file types it takes. The server looks at the file's bytes to decide its type, never at the name or at what the browser claims, so it can only accept types it can recognise: `application/pdf`, `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/bmp`, `image/tiff`, `image/*`, `application/zip`, `application/gzip`, `video/mp4` and `text/plain`. Office documents are recognised as `application/zip`. Catch-alls, programs and anything that could run in a browser (HTML, SVG, scripts) are always refused.

```ts title="database/seeders/write-for-us.seeder.ts (excerpt)"
import { forms } from '@strutvane/form-builder'

const form = await forms().create({
  name: 'Write for us',
  access: 'public',
  fields: [
    { name: 'email', type: 'email', label: 'Your email', required: true },
    { name: 'title', type: 'text', label: 'Post title', required: true, rules: { maxLength: 120 } },
    { name: 'draft', type: 'file', label: 'Your draft (PDF)', rules: { accept: ['application/pdf'], maxSize: 2_000_000 } },
  ],
})
await forms().publish(form.id)
```

**What you'll see:** the public definition of this form says `"multipart": true`, so your page sends it as `multipart/form-data`. Files go to the disk named by `FORM_BUILDER_DISK`, and are served back only to people allowed to read the answers, always as a download.

## Answering a form

The form builder serves the form's data and takes its answers. Drawing the form on a page is yours: fetch the definition, show each field, and post the answers back.

### Reading the form

```bash
curl http://localhost:3000/api/_forms/public/<publicKey>
```

**What you'll see:** something like this:

```json
{"data":{"name":"Contact","version":1,"fields":[{"name":"email","type":"email","label":"Your email","required":true},{"name":"message","type":"textarea","label":"Message","required":false,"rules":{"maxLength":2000}}],"honeypot":"website","successMessage":"Thanks, we will reply soon.","multipart":false}}
```

`honeypot` names a **honeypot** field: a hidden input that people never see, so they leave it empty, while spam bots fill it in. Add it to your page as a hidden, empty input. A filled one gets a normal-looking answer, and nothing is stored.

Labels, help texts and options are plain text. Show them as text (React does this for you), never as HTML.

### Sending the answers

```bash
curl -X POST http://localhost:3000/api/_forms/public/<publicKey> \
  -H "Content-Type: application/json" \
  -d '{"email":"ada@example.com","message":"Hello!","_version":1}'
```

**What you'll see:**

```json
{"data":{"received":true,"message":"Thanks, we will reply soon."}}
```

`_version` is optional: send the version you showed, and if the form was published again meanwhile you get `409 form_builder_conflict` ("This form changed"), so the visitor reloads instead of answering old questions. A form with file fields must be sent as `multipart/form-data`, with each file under its field's name.

Posts sent by another website through a visitor's browser are refused with the same 404 as an unknown link. Behind a proxy, set `APP_URL` to the address visitors use (and `trustProxy` in `config/app.ts`), so your own page isn't mistaken for another site.

## Reading and exporting answers

The admin API lives under `/api/_forms` (the `path` setting), in your app's `api` group. Forms and answers are addressed by their UUIDs, never by row numbers.

| Request | Policy method | What it does |
|---|---|---|
| `GET /api/_forms?status=&limit=&cursor=` | `viewAny` | the forms, a page at a time |
| `POST /api/_forms` | `create` | creates a draft |
| `GET /api/_forms/{form}` | `view` | one form with its draft |
| `PATCH /api/_forms/{form}` | `update` | changes the draft, name, access, settings or status |
| `POST /api/_forms/{form}/publish` | `update` | publishes the draft as the next version |
| `GET /api/_forms/{form}/versions/{version}` | `view` | one published version |
| `DELETE /api/_forms/{form}` | `delete` | the form with its versions, answers and files |
| `GET /api/_forms/{form}/export` | `exportSubmissions` | every answer as a CSV file |
| `GET /api/_forms/submissions?form=&limit=&cursor=` | `viewSubmissions` | the answers |
| `GET /api/_forms/submissions/{submission}` | `viewSubmissions` | one answer |
| `DELETE /api/_forms/submissions/{submission}` | `deleteSubmissions` | one answer and its files |
| `GET /api/_forms/submissions/{submission}/files/{field}/{index}` | `viewSubmissions` | one uploaded file, as a download |

The **CSV export** is streamed, capped at `export.maxRows`, and made safe for spreadsheets: a cell that starts with `=`, `+`, `-` or `@` (or a tab or carriage return) can't run as a formula when someone opens the file.

### The admin screens

With `@strutvane/ui`, two screens appear under `/form-builder` (the `uiPath` setting): the forms and their answers. They need the permission `form_builder.view` as well as `viewAny` in the policy. Give the permission to the right roles in your role map:

```ts title="config/auth.ts (excerpt)"
roles: {
  support: {
    scope: 'global',
    permissions: ['form_builder.view'],
  },
},
```

## Who may do what

`app/policies/form-builder.policy.ts` holds one method per action, and each says no until you change it. Only a literal `true` allows.

| Method | Asked when |
|---|---|
| `viewAny` | listing forms, and opening the screens |
| `view` | reading one form. A form you may not view answers 404 everywhere, never 403 |
| `create`, `update`, `delete` | creating, changing or publishing, deleting a form |
| `submit` | answering a `members` form (public forms need no policy) |
| `viewSubmissions`, `deleteSubmissions`, `exportSubmissions` | reading, deleting and exporting a form's answers and files |

Here's a policy where admins design forms and the support team reads the answers:

```ts title="app/policies/form-builder.policy.ts"
import type { AuthUser } from '@strutvane/framework'

interface FormSubject {
  readonly id: string
  readonly name: string
  readonly status: string
  readonly access: string
}

const isAdmin = (user: AuthUser | null): boolean => user !== null && user.roles.includes('admin')
const isSupport = (user: AuthUser | null): boolean =>
  user !== null && (user.roles.includes('admin') || user.roles.includes('support'))

export default class FormBuilderPolicy {
  viewAny(user: AuthUser | null): boolean { return isSupport(user) }
  create(user: AuthUser | null): boolean { return isAdmin(user) }
  view(user: AuthUser | null, _form: FormSubject): boolean { return isSupport(user) }
  update(user: AuthUser | null, _form: FormSubject): boolean { return isAdmin(user) }
  delete(user: AuthUser | null, _form: FormSubject): boolean { return isAdmin(user) }
  /** Any signed-in member of the form's team may answer a members form. */
  submit(user: AuthUser | null, _form: FormSubject): boolean { return user !== null }
  viewSubmissions(user: AuthUser | null, _form: FormSubject): boolean { return isSupport(user) }
  deleteSubmissions(user: AuthUser | null, _form: FormSubject): boolean { return isAdmin(user) }
  exportSubmissions(user: AuthUser | null, _form: FormSubject): boolean { return isAdmin(user) }
}
```

Answers are personal data, so keep `viewSubmissions` and `exportSubmissions` to the people who need them. See [Authorization](../authorization/) for how policies work.

## Teams

In an app with teams (`config/tenancy.ts` says `enabled: true`), the installer gives the forms, versions and answers tables your **tenant column** (the column that says which team a row belongs to), and on PostgreSQL they get row-level security too. `--tenancy` or `--no-tenancy` overrides what the installer detects. It says which one it chose:

```text
Tenancy is on: forms and answers get the tenant column tenant_id (and row-level security on PostgreSQL).
```

- Every policy check already runs inside the caller's team: a form of another team is never passed to your policy.
- A public link still works for guests who belong to no team: the link table holds only a hash of each key, never a form's content.
- A `members` form takes answers only from signed-in users of the form's own team.
- Notification addresses must be at one of `notify.allowedDomains` (a domain allows its subdomains too), unless you set `notify.anyAddress: true`. Team editors aren't trusted to send mail from your app's domain to anyone.

See [Multi-tenancy](../tenancy/).

## Spam, limits and notifications

- **Rate limits** count requests per address on any link (showing a form counts too), per address and form, and accepted answers per form. An IPv6 visitor counts by its /64 block, so a visitor can't dodge the limit by changing addresses. Over the limit, the answer is `429` with a `Retry-After` header.
- **Keys:** the counters are keyed with a key derived from `APP_KEY`, so the app refuses to boot without one.
- **A cache store** holds the counters. Without one, public links answer `503` and the log says so once.
- **Upload bytes** are budgeted per form and hour (`uploads.maxBytesPerFormPerHour`), so one form can't fill your disk.
- **Notification mails** go to a form's `settings.notify` addresses (up to 10) when an answer arrives. The mail names the form and the answer's id, never the answers themselves. Mails are budgeted per team and per inbox each hour. With `notify.queue` set (the default), run a queue worker; see [Queues](../queues/) and [Notifications](../notifications/).

## Keeping answers only as long as you need

Answers are kept until deleted, unless you set `retentionDays` in the config or in a form's own `settings.retentionDays` (the form's wins). Then schedule the prune command, which deletes older answers and their files:

```ts title="routes/console.ts (excerpt)"
schedule.command('form-builder:prune').daily()
```

Try it first with `--dry-run`:

```bash
node strut form-builder:prune --dry-run
```

**What you'll see:**

```text
3 submission(s) would be deleted.
```

With teams, it works team by team. A team that fails stops the run, and the command prints the last team it finished: run it again with `--resume-after=<that team>`. `--tenant=<id>` prunes one team only. See [Task scheduling](../scheduling/).

## Configuration

`config/form-builder.ts` holds the settings. Every key is checked at boot, and an unknown key stops the boot with its name.

| Setting | Default | What it does |
|---|---|---|
| `path` | `'/api/_forms'` | Where the API lives |
| `uiPath` | `'/form-builder'` | Where the admin screens live |
| `permissions.view` | `'form_builder.view'` | The permission the screens need |
| `disk` | `FORM_BUILDER_DISK`, else `'local'` | The disk uploads go to. It must be private |
| `honeypot` | `'website'` | The hidden field bots fill in. No form field may use this name |
| `retentionDays` | `null` (keep until deleted) | Days answers are kept, when a form doesn't say (1 to 3650) |
| `rateLimit` | 30 per address per 10 minutes on any link, 10 per address and form per 10 minutes, 500 accepted per form per hour | `perAddressAllForms`, `perAddress` and `perForm`, each with its `…WindowSeconds` |
| `notify` | `{ allowedDomains: [], anyAddress: false, perTenantPerHour: 100, perAddressPerHour: 20, queue: 'default' }` | Notification mails. `queue: false` sends after the response instead |
| `uploads` | `{ maxFileSize: '10MB', maxBytesPerFormPerHour: '500MB' }` | `maxFileSize` is at most `'25MB'` |
| `export.maxRows` | `50000` | The most rows one CSV export holds |
| `routes` | `true` | Serve the API |
| `screens` | `true` | Register the admin screens |

A **private disk** is one in `config/filesystems.ts` with no `url`, not `public`, and not inside `public/` or a `storage:link` folder. The default `local` disk qualifies. See [File storage](../storage/).

## Databases

0.1 is tested on SQLite and PostgreSQL (with row-level security). **MySQL and MariaDB are not tested in 0.1.** The tables are portable, but on MySQL there is no row-level security, so with teams the separation rests on the framework's tenant scopes alone.

:::caution[Limits of 0.1]
- Forms are designed through `forms()` or the JSON API (`POST` and `PATCH /api/_forms`).
- The package serves a form's data, not a page: you build the page visitors fill in on `GET /api/_forms/public/<key>`.
- MySQL and MariaDB are not tested yet (see [Databases](#databases)).
:::

## Removing the form builder

```bash
node strut remove form-builder
```

**What you'll see:** the provider and the config entry removed, and this message:

```text
Kept config/form-builder.ts, app/policies/form-builder.policy.ts, the migration, FORM_BUILDER_DISK and the tables (they hold answers). Remove them yourself if you no longer need them.
```

## Common mistakes

Every error is a problem response with a stable `code` and a `hint`, like this one:

```json
{"type":"about:blank","title":"Not found","status":404,"code":"form_builder_not_found","hint":"It does not exist, or you may not view it."}
```

### The app won't boot: "disk must be a private disk"

```text
config/form-builder.ts: disk must be a private disk declared in config/filesystems.ts (no url, not public, not served under public/ or a storage:link folder); uploaded answers are personal data.
```

**Why:** uploaded answers are personal data. A disk a web server can hand out by URL would publish every file.

**Fix:** point `FORM_BUILDER_DISK` at a private disk, such as the default:

```ini title=".env"
FORM_BUILDER_DISK=local
```

### The app won't boot: "Set APP_KEY"

```text
The form builder keys its rate-limit counters with the app keyring (KeyringToken), which is not bound. Set APP_KEY (node strut key:generate).
```

**Why:** the rate-limit counters are keyed with a key derived from `APP_KEY`, and there's no safe fallback.

**Fix:**

```bash
node strut key:generate
```

### Every admin request answers 403

```json
{"type":"about:blank","title":"Not allowed","status":403,"code":"form_builder_forbidden","hint":"Ask for the permission in app/policies/form-builder.policy.ts."}
```

**Why:** the installed policy denies everyone until you edit it.

**Fix:** say who may do what, as in [Who may do what](#who-may-do-what):

```ts title="app/policies/form-builder.policy.ts (excerpt)"
viewAny(user: AuthUser | null): boolean {
  return user !== null && user.roles.includes('admin')
}
```

### My link answers 404

**Why:** the key is wrong, the form was never published (a draft answers 404), or it's a `members` form and you aren't signed in to its team, or your policy's `submit` said no. All of them look the same on purpose, so nobody can probe which forms exist.

**Fix:** publish the form, and for a `members` form allow `submit`:

```ts title="app/policies/form-builder.policy.ts (excerpt)"
submit(user: AuthUser | null, _form: FormSubject): boolean {
  return user !== null
}
```

### Publishing answers 409 "This form has no fields"

```text
Add at least one field to the draft before publishing it.
```

**Why:** a version with no questions would take empty answers.

**Fix:** add a field to the draft, then publish:

```ts
await forms().update(form.id, { fields: [{ name: 'email', type: 'email', label: 'Email', required: true }] })
await forms().publish(form.id)
```

### My file field is refused when I save the form

```text
The accept names a type the server can not recognise from the file itself. Use one of: … (Office documents are recognised as application/zip).
```

The message lists the types, something like the list in [File fields](#file-fields).

**Why:** files are judged by their bytes. A type the server can't recognise would refuse every upload, so the form is refused when you save it instead.

**Fix:** use a type from the list, such as `application/pdf`, or `application/zip` for Word and Excel files.

### Public links answer 503

```text
Run node strut migrate to create the form builder tables; the app log (module form-builder) has the details.
```

**Why:** the tables don't exist yet, or no cache store is configured (the log then says `form-builder: no cache is bound, so public links can not be rate limited`).

**Fix:** run `node strut migrate`, and configure a cache store in `config/cache.ts` (see [Cache](../cache/)).

### The installer refuses because a table name is taken

```text
install:form-builder stopped: the app already has a table "form_builder_forms" (database/migrations/…). The form builder's table names are fixed; rename the app's table, then run the install again. Nothing was changed.
```

The table and file are the ones it found in your app.

**Why:** the package needs its own fixed table names, and sharing one with your data would mix the two.

**Fix:** rename your table in a migration (and its model), then run `node strut install:form-builder` again. See [Migrations](../migrations/).

## Next steps

- [Authorization](../authorization/): policies, which decide who designs forms and reads answers.
- [File storage](../storage/): disks, and what makes one private.
- [Queues](../queues/): run the worker that sends notification mails.
- [@strutvane/form-builder](../packages/form-builder/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.2 (2027-01-01)

- `node strut form-builder:prune` exists now (it answered "Unknown command"), so old answers are really deleted on schedule.
- Works with framework 0.7 as well.

### 0.1.1 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.0 (2026-12-31)

- First release: form design and versions, public and members-only forms, checked answers, CSV export and spam guards.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-form-builder/blob/main/CHANGELOG.md).
