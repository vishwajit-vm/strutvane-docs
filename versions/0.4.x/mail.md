---
title: "Mail"
description: "Send email from your app: check your mail settings with one command, write mails as classes with safe templates, choose a mailer per environment, attach files, and test mail without sending it."
---

Your app sends **mail** for password resets, invitations, invoices and "your export is ready" messages. In Strutvane you describe a mail once, and a **mailer** (a named way to deliver mail) carries it: the app log while you develop, an SMTP server in production, or memory in tests. Your code stays the same when you switch, so you can try everything safely on your own computer first.

:::tip[In short]
Check your setup with `node strut mail:test you@example.com`. Describe each mail as a class with `envelope()` and `content()`, and send it with `Mail.to(user).send(mail)`. The `MAIL_MAILER` key in `.env` decides where mail goes.
:::

## The smallest example

A new app can already send mail. Check it with one command:

```bash
node strut mail:test you@example.com
```

**What you'll see** (without Docker, where a new app uses the `log` mailer), something like this:

```text
Sending a test mail through the "log" mailer (log: the app log (with subject, addresses and bodies)).
✔ Sent <5d0c2a7e-…@example.com> with the log transport.
The log mailer writes the mail to the app log.
```

The mail itself is one line in a log file in `storage/logs/`. In development that line includes the subject, the addresses and the bodies, so you can read the mail right there:

```text
[2026-12-06 10:22:01.123] local.INFO: Mail <5d0c2a7e-…@example.com> written to the log (log mailer) {"mailer":"log","recipients":1,"subject":"My App: test mail","to":["you@example.com"],"text":"This is a test mail from My App, …"}
```

(Shortened. The real line also has the size, the sender and the message id.) Nothing left your computer, so you can try this as often as you like.

## Where mail goes

The `MAIL_MAILER` key in `.env` picks the default mailer. Every app has these three:

| `MAIL_MAILER` | Where mail goes | Use it for |
|---|---|---|
| `log` | one record in the app log, never sent | development without Docker (the default) |
| `smtp` | an SMTP server: Mailpit in Docker, your provider in production | development with Docker, staging, production |
| `array` | kept in memory (the last 1,000 mails) | tests |

The `.env` a new app gets:

**Without Docker:**

```ini title=".env"
MAIL_MAILER=log
MAIL_HOST=127.0.0.1
MAIL_PORT=2525
MAIL_FROM_ADDRESS=hello@example.com
MAIL_FROM_NAME=
```

**With Docker:** the installer points the app at **Mailpit**, a small mail server with a web inbox that catches every mail, so you can click links without emailing real people:

```ini title=".env"
MAIL_MAILER=smtp
MAIL_HOST=mailpit
MAIL_PORT=1025
FORWARD_MAILPIT_PORT=8025
```

Open `http://localhost:8025` to read the mail. An empty `MAIL_FROM_NAME` uses your `APP_NAME`.

### The sign-in mails in a new app

With sign-in installed, `@strutvane/auth` sends password resets, email confirmations, sign-in links, invitations and security notices. A new app owns the code that sends them: `app/mail/auth-mailer.ts`, bound by `app/providers/auth-mail.provider.ts`. Its rules, in order:

1. A real transport (`MAIL_MAILER=smtp`, or a package's) sends every mail, in every environment.
2. No real transport (`log` or `array`) in `local` or `testing`: the whole mail, link included, is appended to `storage/logs/mail.log`, so you can click the link.
3. No real transport anywhere else: nothing is written (the links are secrets), every mail fails with a setup error naming `MAIL_MAILER`, and the request still answers as usual. A missing mail server never tells a visitor whether an account exists.

Change the wording of these mails in `app/mail/auth-mailer.ts`; the file is yours.

## Writing a mail: mailables

A **mailable** is a class that describes one kind of mail: its subject and recipients (the **envelope**) and its body (the **content**). Keeping each mail in its own class means you can find, reuse and test it in one place. Create a folder `app/mail/` for yours (there's no `make:mail` command yet, so you write the class by hand):

```ts title="app/mail/post-published.mail.ts"
import { Mailable, type MailContent, type MailEnvelope } from '@strutvane/framework'

/** Tells an author that their post is live. */
export class PostPublished extends Mailable {
  readonly #title: string
  readonly #url: string

  constructor(title: string, url: string) {
    super()
    this.#title = title
    this.#url = url
  }

  override envelope(): MailEnvelope {
    return { subject: `"${this.#title}" is live` }
  }

  override content(): MailContent {
    return {
      text: 'Good news: "{{ title }}" is published. Read it here: {{ url }}',
      html: '<p>Good news: <b>{{ title }}</b> is published.</p><p><a href="{{ url }}">Read it</a></p>',
      with: { title: this.#title, url: this.#url },
    }
  }
}
```

Send it with the `Mail` **facade** (a typed shortcut to the current app's mail service):

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { Mail } from '@strutvane/framework/facades'
import { PostPublished } from '../../mail/post-published.mail.ts'

const sent = await Mail.to(author).send(
  new PostPublished(post.title, `https://blog.example.com/posts/${post.slug}`),
)
```

**What you'll see:** `sent.messageId` is the mail's id (`'<…@example.com>'`) and `sent.transport` the transport that carried it. `Mail.to()` takes an address (`'ada@example.com'`), `{ address, name }`, or anything with an `email` and a `name`, such as a `User` model.

Each method may be `async`, so `content()` can load data. Nothing is rendered until the mail is sent.

### Placeholders: `{{ name }}`

With `with`, the `text` and `html` strings are templates:

- `{{ title }}` or `{{ author.name }}` reads a value you passed. Only strings, numbers, booleans and bigints are allowed.
- In `html`, every value is **escaped**, so a post titled `<script>` shows as text and can't inject markup.
- A missing or `null` value **fails** the send instead of printing nothing, so a renamed field can't send a broken mail.
- `@{{` writes a literal `{{`.

There are no expressions, loops or helpers, on purpose: a template language that runs code becomes an injection risk the moment a value comes from a user. Without `with`, `text` and `html` are used exactly as written.

### Loops and conditions: the `html` tag

For anything richer, write TypeScript with the `html` tag. It escapes every value you interpolate, joins lists, and prints nothing for `null`, `undefined` or `false`:

```ts title="app/mail/weekly-digest.mail.ts"
import { html, Mailable, type MailContent, type MailEnvelope } from '@strutvane/framework'

type Item = { readonly title: string; readonly url: string }

/** This week's new posts. */
export class WeeklyDigest extends Mailable {
  readonly #items: readonly Item[]

  constructor(items: readonly Item[]) {
    super()
    this.#items = items
  }

  override envelope(): MailEnvelope {
    return { subject: `${this.#items.length} new posts this week` }
  }

  override content(): MailContent {
    return {
      text: this.#items.map((item) => `- ${item.title}: ${item.url}`).join('\n'),
      html: html`<h1>New this week</h1>
        <ul>${this.#items.map((item) => html`<li><a href="${item.url}">${item.title}</a></li>`)}</ul>
        ${this.#items.length === 0 && html`<p>Nothing new. See you next week!</p>`}`,
    }
  }
}
```

Escaping makes text safe, not links. If a URL comes from user data, check that it starts with `https://` before you put it in an `href`. For your own trusted markup (a footer), `trustedHtml('<hr>')` marks it as safe; never pass user input to it.

### Recipients, copies and the envelope

`to()`, `cc()` and `bcc()` each add to the list, and each takes one address or an array:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
await Mail.to(author)
  .cc({ address: 'editor@example.com', name: 'The editors' })
  .bcc(['audit@example.com'])
  .send(mail)
```

The envelope can name recipients too, plus `from`, `replyTo` and extra headers. Recipients from `Mail.to()` are added after the envelope's own:

```ts title="app/mail/invoice.mail.ts (excerpt)"
override envelope(): MailEnvelope {
  return {
    subject: 'Your invoice',
    replyTo: 'billing@example.com',
    headers: { 'X-Campaign': 'invoices' },
  }
}
```

Bcc addresses are never written into the mail's headers. Addresses are strict: a string is a bare address only (`ada@example.com`, not `Ada <ada@example.com>`), and a name comes as `{ address, name }`. Structural headers such as `From` or `Content-Type` can't be set through `headers`.

### Attachments and limits

Return files from `attachments()`. `Attachment.fromPath()` reads the file when the mail is sent; `Attachment.fromData()` takes bytes or text:

```ts title="app/mail/monthly-report.mail.ts"
import { join } from 'node:path'
import { Attachment, Mailable, type MailContent, type MailEnvelope } from '@strutvane/framework'

/** The monthly posts report, as a CSV and a PDF. */
export class MonthlyReport extends Mailable {
  readonly #csv: string
  readonly #basePath: string

  constructor(csv: string, basePath: string) {
    super()
    this.#csv = csv
    this.#basePath = basePath
  }

  override envelope(): MailEnvelope {
    return { subject: 'Posts report for November' }
  }

  override content(): MailContent {
    return { text: 'The report is attached.' }
  }

  override attachments(): readonly Attachment[] {
    return [
      Attachment.fromData(this.#csv, 'posts-2026-11.csv'),
      Attachment.fromPath(join(this.#basePath, 'storage/app/private/reports/2026-11.pdf'), {
        as: 'Posts report.pdf',
      }),
    ]
  }
}
```

The content type comes from the file name's extension (`application/octet-stream` when unknown), or from `{ contentType: 'application/pdf' }`. Build paths yourself, as above; never from a path a user typed.

Every mail is checked against these limits before it's sent:

| Limit | Default | Key in `config/mail.ts` |
|---|---|---|
| The whole encoded mail | 25 MiB | `limits.messageBytes` |
| One attachment | 10 MiB | `limits.attachmentBytes` |
| Attachments per mail | 20 | `limits.attachments` |
| To + Cc + Bcc | 100 | `limits.recipients` |

### A plain-text mail without a class: `Mail.raw()`

For a quick alert, you can skip the class:

```ts title="app/services/disk-alert.ts (excerpt)"
await Mail.raw('The disk is 90% full.', { to: 'ops@example.com', subject: 'Disk almost full' })
```

### Choosing a mailer: `Mail.mailer()`

`Mail.to()` uses the default mailer. Name another one for a single send:

```ts title="app/services/ops-alert.ts (excerpt)"
await Mail.mailer('smtp').to('ops@example.com').send(mail)
```

A name that doesn't exist stops with `unknown_mailer` and suggests the closest one.

## Configuring mailers

### With the `MAIL_*` keys

Without a mail config in `config/index.ts`, the `MAIL_*` keys build the `smtp`, `log` and `array` mailers:

| Key | What it does |
|---|---|
| `MAIL_MAILER` | the default mailer (`log` when empty) |
| `MAIL_URL` | `smtp://user:<password>@smtp.example.com:587` or `smtps://…`; wins over the separate keys |
| `MAIL_SCHEME` | `smtp` (STARTTLS when the server offers it) or `smtps` (TLS from the start; the default on port 465) |
| `MAIL_HOST`, `MAIL_PORT` | the server (defaults `127.0.0.1` and `2525`) |
| `MAIL_USERNAME`, `MAIL_PASSWORD` | SMTP sign-in (AUTH PLAIN, else LOGIN) |
| `MAIL_ENCRYPTION` | `tls` (STARTTLS required), `ssl` (TLS from the start) or `none` |
| `MAIL_TLS_CA` | a PEM file of your private certificate authority |
| `MAIL_ALLOW_PLAINTEXT` | `true` turns off the TLS requirement (see below) |
| `MAIL_TIMEOUT` | seconds per SMTP step (default 30) |
| `MAIL_EHLO_DOMAIN` | the name the app greets the server with (default: `APP_URL`'s host) |
| `MAIL_LOG_BODIES` | `log` mailer: also write the subject, addresses, attachment names and bodies. Unset or empty: on in `local`, `development`, `testing` and `test`, off everywhere else. `true`/`1` or `false`/`0` win in any environment |
| `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | the sender of every mail (the name defaults to `APP_NAME`) |

The whole config is checked when the app boots. A typo in `MAIL_MAILER`, a bad port or a production mailer without TLS stops `node strut dev` and `start` with a message naming the key (never its value). That's much kinder than finding out on the first password reset.

### With `config/mail.ts`

To name your own mailers (two SMTP providers, say) or change the limits, write the config in code. A new app's `config/mail.ts` only records the installer's answer about production mail and isn't loaded, so replace it:

```ts title="config/mail.ts"
import { defineConfig, type MailConfig } from '@strutvane/framework'

export default defineConfig(
  (env) =>
    ({
      default: env.string('MAIL_MAILER', 'log'),
      mailers: {
        smtp: {
          transport: 'smtp',
          url: env.optional('MAIL_URL'),
          host: env.string('MAIL_HOST', '127.0.0.1'),
          port: env.integer('MAIL_PORT', 2525),
          username: env.optional('MAIL_USERNAME'),
          password: env.optional('MAIL_PASSWORD'),
          encryption: env.optional('MAIL_ENCRYPTION'),
        },
        // A second provider for bulk mail.
        newsletter: {
          transport: 'smtp',
          url: env.optional('NEWSLETTER_MAIL_URL'),
        },
      },
      from: {
        address: env.string('MAIL_FROM_ADDRESS', 'hello@example.com'),
        name: env.string('MAIL_FROM_NAME', 'My App'),
      },
      limits: { attachments: 5 },
    }) satisfies MailConfig,
)
```

Then list it in `config/index.ts`, because a config file that isn't listed is never loaded:

```ts title="config/index.ts (excerpt)"
import mail from './mail.ts'

export default {
  // the other config files are unchanged
  mail,
} satisfies ConfigFiles
```

The `log` and `array` mailers always exist, even if you don't list them. A `log` mailer takes `bodies: true|false`; an `array` mailer takes `max` (default 1,000).

## Production: SMTP and TLS

Point the `smtp` mailer at your provider. Keep the password in the server's environment, never in a committed file:

```ini title=".env (on the server)"
MAIL_MAILER=smtp
MAIL_URL=smtp://apikey:<password>@smtp.example.com:587
MAIL_FROM_ADDRESS=hello@app.example.com
MAIL_FROM_NAME="Acme Portal"
```

Then check it from the server: `node strut mail:test you@example.com --mailer=smtp`. It prints the host, port and TLS policy, never the password:

```text
Sending a test mail through the "smtp" mailer (smtp: smtp.example.com:587 (STARTTLS required, with AUTH)).
✔ Sent <…@app.example.com> with the smtp transport over TLS.
```

**TLS is required** before the app signs in or sends, unless `MAIL_ALLOW_PLAINTEXT=true`, when the host is not this machine and either:

- the environment is not a development one (`local`, `testing`, `test`, `development`), or
- a username is set.

So Mailpit on `localhost` or the `mailpit` Docker service works in development, production can't quietly send in clear text, and a password never crosses a network unencrypted. Certificates are always verified; for a private certificate authority, set `MAIL_TLS_CA`. Every step has a timeout, and a server that refuses one recipient fails the whole send, so nobody gets half a mail.

:::danger[Passwords go only in the environment]
`MAIL_PASSWORD` and `MAIL_URL` belong in `.env` (git-ignored) or your host's secret settings, never in `config/mail.ts` or `.env.example`. Mail errors and logs never contain credentials, but a password in a committed file is already leaked.
:::

### Before your first real mail

Providers deliver reliably only when your domain proves the mail is yours:

1. Verify your sending domain in the provider's dashboard.
2. Add the **SPF** and **DKIM** DNS records they give you (they prove your server may send for your domain).
3. Add a **DMARC** record (it tells receivers what to do with mail that fails those checks).
4. Run `node strut mail:test` to your own address and check it isn't in spam.

## What the logs show

A successful send is logged at `debug` with the mailer, transport, message id and size. Never the addresses, the subject or the body.

The `log` mailer writes one `info` record per mail. A short summary (message id, sizes, how many recipients, attachment types) is always there. The subject, addresses, attachment names and bodies are added only when bodies are on:

| `MAIL_LOG_BODIES` | `local`, `development`, `testing`, `test` | any other environment (`production`, `staging`…) |
|---|---|---|
| unset or empty | on | off |
| `true` or `1` | on | on |
| `false` or `0` | off | off |

So a developer sees the reset link in the log, while production logs hold no personal data or secret links unless you turn that on yourself.

## Sending later: queued mail

Sending takes a network round trip, so you'll often want a **worker** (a separate process that runs queued jobs) to do it. Here's exactly what 0.4 does:

- `Mail.to(user).queue(mail)` exists, but it hands the mail to `MailQueueToken`, and **nothing in the framework binds that token yet**. The [queue](../queues/) carries only plain JSON, and a mailable is a class instance. Without a binding, `queue()` fails with `mail_queue_not_configured`.
- To send mail from the queue today, use one of these two ways.

**A queued notification with a `mail` channel.** It runs on the app's queue with no extra setup. See [Notifications](../notifications/).

**A job that sends the mail.** Pass ids, load the data in the handler:

```ts title="app/jobs/send-post-published-mail.ts"
import { Mail } from '@strutvane/framework/facades'
import { defineJob } from '@strutvane/framework/queue'
import { PostPublished } from '../mail/post-published.mail.ts'
import { Post } from '../models/post.ts'
import { User } from '../models/user.ts'

export const SendPostPublishedMail = defineJob({
  name: 'send-post-published-mail',
  tries: 3,
  backoff: [10, 60, 300],
  async handle({ postId }: { postId: string }) {
    const post = await Post.find(postId)
    const author = post === undefined ? undefined : await User.find(post.author_id)
    if (post === undefined || author === undefined) return // deleted meanwhile: nothing to send
    await Mail.to(author).send(
      new PostPublished(post.title, `https://blog.example.com/posts/${post.slug}`),
    )
  },
})
```

```ts title="app/http/controllers/post.controller.ts (excerpt)"
await SendPostPublishedMail.with({ postId: post.id }).afterCommit().dispatch()
```

`afterCommit()` waits until your transaction commits, so the worker never looks for a post that isn't saved yet. A mail error marked `retryable` (a timeout, a refused connection) makes the job fail and retry with the back-off.

A provider may bind `MailQueueToken` itself (`app.container.value(MailQueueToken, { enqueue: async (mail) => … })`), for example to hand mail to another system. `Mail.fake()` records `queue()` calls without any binding.

## When sending fails

Every failure is a `MailError` with a stable `code`, a `reason`, a developer `hint` and `retryable`:

| `code` | Status | Means | Retry? |
|---|---|---|---|
| `mail_invalid_message` | 500 | the app built a bad mail: an invalid address, a CR/LF in a header, a missing placeholder value, no subject, a limit | no: fix the code |
| `mail_transport_failed` | 503 | the server couldn't be reached, timed out, refused the sign-in or a recipient | `retryable` is `true` for connection failures and timeouts |

A visitor only ever sees "Mail could not be sent". The reason and hint go to your log. Catch the error where a failed mail shouldn't fail the request:

```ts title="app/services/notify-author.ts (excerpt)"
import { isMailError } from '@strutvane/framework'
import { Log, Mail } from '@strutvane/framework/facades'

try {
  await Mail.to(author).send(mail)
} catch (error) {
  if (!isMailError(error)) throw error
  Log.warn('Post mail not sent', { reason: error.reason, retryable: error.retryable })
}
```

## Testing mail

`Mail.fake()` records mails instead of sending them. Each mail is still rendered, checked and encoded like a real one, so a test catches a missing placeholder value or a bad address. In a test, take the fake from the app's container:

```ts title="tests/feature/publish-post.test.ts"
import { randomBytes } from 'node:crypto'
import { MailManagerToken } from '@strutvane/framework'
import { afterAll, beforeAll, it } from 'vitest'
import { PostPublished } from '../../app/mail/post-published.mail.ts'
import app from '../../bootstrap/app.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

it('mails the author when a post is published', async () => {
  const mail = app.make(MailManagerToken).fake()

  // Publish the post through your route or service here.

  mail.assertSent(PostPublished, (sent) => sent.hasTo('alice@example.com'))
  mail.assertSentCount(1)
})
```

Inside a request or `await app.run(async () => …)`, `Mail.fake()` from the facade does the same. The fake also has `assertNotSent`, `assertNothingSent`, `assertQueued`, `assertNothingQueued`, `sent` and `sentOf(PostPublished)`. Each recorded mail gives you `message` (subject, text, html, recipients), `hasTo()`, `hasCc()` and `hasBcc()`. See [Mocking](../mocking/).

## A transport from a package

A **transport** is the code that actually delivers a mail. Packages can add new ones (SES, Postmark, Resend) by registering them in their provider:

```ts title="src/provider.ts (in a package, excerpt)"
app.make(MailDriverRegistryToken).extend('postmark', (config, context) => new PostmarkTransport(config))
```

Any mailer in `config/mail.ts` can then say `{ transport: 'postmark', … }`. A package can't replace `smtp`, `log` or `array`.

:::caution[Not yet available]
These parts of mail are not in Strutvane 0.4 yet:

- `node strut make:mail` (write the class by hand, as above);
- queued mailables without your own `MailQueueToken` binding;
- React or Markdown mail templates, and a browser preview of mails;
- the `failover` and `roundrobin` mailers;
- built-in Resend, Postmark or SES transports (they come from packages);
- non-ASCII address local parts (SMTPUTF8).
:::

## Common mistakes

### I don't see the sign-in mail anywhere

**Why:** without Docker, the sign-in mails of a new app go to `storage/logs/mail.log`, not to the main log. With Docker they go to Mailpit.
**Fix:** open `storage/logs/mail.log`, or `http://localhost:8025` in Docker mode. On macOS and Linux you can follow it live:

```bash
tail -f storage/logs/mail.log
```

### The app won't start: `mail_tls_required`

```text
mail.mailers.smtp.encryption turns TLS off, but this mailer must use TLS (a remote host with credentials in the "production" environment).
```

**Why:** `MAIL_ENCRYPTION=none` with a remote server outside development, or with a password.
**Fix:** use STARTTLS (`MAIL_ENCRYPTION=tls`) or `MAIL_SCHEME=smtps`. Only on a network path you trust, opt out with `MAIL_ALLOW_PLAINTEXT=true`.

### `mail:test` fails with a connection error

```text
The test mail was not sent: mail_transport_failed (connection).
```

The hint under it reads something like "The connection to 127.0.0.1:2525 failed (ECONNREFUSED). Check MAIL_HOST and MAIL_PORT, and that the mail server (Mailpit in development) is running."
**Why:** nothing listens at `MAIL_HOST`:`MAIL_PORT`, or the firewall blocks it. Port 25 is blocked by most cloud hosts.
**Fix:** check both keys, and use your provider's port `587` (STARTTLS) or `465` (TLS).

### "The mail server refused the credentials"

```text
The mail server refused the credentials (535). Check MAIL_USERNAME and MAIL_PASSWORD.
```

**Why:** `MAIL_USERNAME` or `MAIL_PASSWORD` is wrong, or a special character in `MAIL_URL` isn't percent-encoded.
**Fix:** check the values in the server's environment. In `MAIL_URL`, write `@` as `%40` and `:` as `%3A` inside the password:

```ini title=".env (on the server)"
MAIL_URL=smtp://apikey:p%40ss%3Aword@smtp.example.com:587
```

### `{{ title }} has no value`

```text
content.html: {{ title }} has no value. Pass it in content().with, or remove the placeholder.
```

**Why:** the template names a value you didn't pass (or passed as `null`).
**Fix:** add it to `with`, or format it first (`String(post.views)`, a formatted date).

### My `config/mail.ts` is ignored, or `MAIL_MAILER` stopped working

**Why:** a config file that isn't listed in `config/index.ts` never loads. And once `mail` is listed, `config/mail.ts` decides everything: the installer's placeholder file has no `mailers`, so listing it as it is leaves only `log` and `array`.
**Fix:** write the full config (see [With `config/mail.ts`](#with-configmailts)) and list it, or remove it from `config/index.ts` to go back to the `MAIL_*` keys.

### `mail_queue_not_configured`

```text
mail_queue_not_configured
```

**Why:** `Mail.queue()` has no queue to hand the mail to in 0.4.
**Fix:** send from a job, or use a queued notification with a `mail` channel (see [Sending later](#sending-later-queued-mail)):

```ts title="app/http/controllers/post.controller.ts (excerpt)"
await SendPostPublishedMail.with({ postId: post.id }).afterCommit().dispatch()
```

### The mail bodies are missing from my staging log

**Why:** outside `local`, `development`, `testing` and `test`, the `log` mailer leaves out the subject, addresses and bodies unless you ask for them.
**Fix:** turn them on for that environment only, and remember those logs then hold personal data and secret links:

```ini title=".env (on the staging server)"
MAIL_LOG_BODIES=true
```

### My mail lands in spam

**Why:** the sending domain has no SPF, DKIM or DMARC records, or `MAIL_FROM_ADDRESS` uses a domain you haven't verified with the provider.
**Fix:** follow [Before your first real mail](#before-your-first-real-mail).

## Next steps

- [Notifications](../notifications/): one message over mail and the in-app bell, queued with no extra setup.
- [Queues](../queues/): jobs and workers for sending in the background.
- [Password Reset](../passwords/) and [Email Verification](../email-verification/): the built-in sign-in mails.
- [Docker](../docker/): Mailpit and the local services.
