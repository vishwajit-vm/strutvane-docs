---
title: Logging
description: Write log messages from your app, choose where they go (one file, a file per day, the terminal, Slack) from .env, follow them live with log:tail, and keep secrets out of them.
---

A **log** is your app's diary: short messages it writes while it runs ("payment failed for invoice 42"), so you can find out later what happened. Logging is built into the framework: you write `Log.info('…')` in your code, and **channels**, chosen in `.env`, decide where each message goes.

:::tip[In short]
Write `Log.info('Post published', { postId: 42 })`, and a new app puts it in today's file in `storage/logs/`.
`node strut log:tail` follows your logs live. Secrets are always redacted, on every channel.
:::

## The smallest example

Log a message from anywhere in your app:

```ts title="app/http/controllers/post.controller.ts"
import { Log } from '@strutvane/framework/log'

Log.info('Post published', { postId: 42 })
```

**What you'll see:** a new line at the end of today's file, `storage/logs/strutvane-2026-12-07.log`:

```text
[2026-12-07 10:22:01.123] local.INFO: Post published {"postId":42,"requestId":"01JD7Q6Y9X3V2K8M4N5P6R7S8T"}
```

Read it as: the time, the environment (`local`), the level (`INFO`), your message, then the **context** (the extra data) as JSON. The request id was added for you. Nothing to configure: a new app logs to a daily file out of the box.

`Log` also lives on `@strutvane/framework/facades`, next to the other facades, if you prefer one import for all of them.

## Levels

Every message has a **level**: how serious it is. These are the eight standard levels (from RFC 5424, the common standard for log levels), from most to least serious:

| Level | Use it when… | Example |
|---|---|---|
| `emergency` | the whole app is unusable | the database is gone |
| `alert` | someone must act now | the disk is full |
| `critical` | a key part is broken | payments are failing |
| `error` | something failed, but the app keeps going | one email couldn't be sent |
| `warning` | something odd that isn't an error yet | an API answered slowly |
| `notice` | normal, but worth noticing | a user changed their email |
| `info` | normal events | a post was published |
| `debug` | details for developers | the SQL a query ran |

`LOG_LEVEL` sets the **least serious level that's still written**. With `LOG_LEVEL=warning`, `warning` and everything above it is kept, and `notice`, `info` and `debug` are dropped. A new app's `.env.example` starts at `info`; set `debug` while you develop to see more.

`warn`, `fatal` and `trace` work as other names for `warning`, `critical` and `debug`.

## Writing log messages

### One method per level

```ts title="app/http/controllers/post.controller.ts"
import { Log } from '@strutvane/framework/log'

Log.debug('Loading posts', { page: 2 })
Log.info('Post published', { postId: 42 })
Log.warning('Slug was changed to stay unique', { from: 'hello', to: 'hello-k3f9' })
Log.error('Could not send the "post published" email', { postId: 42 })
```

**What you'll see:** four lines in the log file, each with its level in capitals (`DEBUG`, `INFO`, `WARNING`, `ERROR`), as long as `LOG_LEVEL` lets them through.

Always put values in the **context** object, never inside the message text. `Log.info('Post published', { postId: 42 })` can be searched and filtered; `Log.info('Post 42 published')` can't, and a value pasted into the text is harder to redact.

### Context that's added for you

Inside a request, every message automatically gets:

- `requestId`: one id per request, also sent back in the response (`X-Request-Id`), so a user's error report leads straight to its log lines;
- the signed-in **user's id**;
- the current **team's id** (the tenant), when teams are on.

### Adding your own context

```ts title="app/http/controllers/invoice.controller.ts"
import { Log } from '@strutvane/framework/log'

// For the rest of THIS request: every message below also carries orderId.
Log.withContext({ orderId: 'ord_123' })
Log.info('Charging the card')     // context: { orderId: 'ord_123', requestId: ... }

// For every channel, from now on (for example in a provider's boot()).
Log.shareContext({ region: 'eu-west' })

// Drop the context you added (the automatic request id stays).
Log.withoutContext()
```

**What you'll see:** `Charging the card {"orderId":"ord_123","region":"eu-west","requestId":"01JD7Q6Y9X3V2K8M4N5P6R7S8T"}`, once `shareContext` has run. See [Context](../context/) for how these values follow a request.

### Logging an error, and the `logger()` helper

```ts title="app/jobs/send-invoice.ts"
import { logger, report } from '@strutvane/framework/log'

try {
  await sendInvoice(invoice)
} catch (error) {
  report(error)   // logs it at "error", with the stack trace, and carries on
}

logger().info('Invoice job finished')   // the same as Log.info(...)
```

`report(error)` writes the error to the log the same way the error handler would, without stopping your code.

## Channels: where messages go

A **channel** is one destination with its settings. `LOG_CHANNEL` picks the default channel; `config/logging.ts` defines the channels. The drivers:

| Driver | Where messages go | Good for |
|---|---|---|
| `single` | one file, `storage/logs/strutvane.log` | small apps, quick experiments |
| `daily` | one file per day, `storage/logs/strutvane-2026-12-07.log`, old days deleted after `LOG_DAILY_DAYS` | most apps (the default, through `stack`) |
| `stack` | several channels at once, listed in `LOG_STACK` | "a file **and** Slack" |
| `stderr` / `stdout` | the process's output, where containers and hosting platforms collect it | Docker images, Kubernetes, hosting platforms |
| `slack` | a Slack channel through a webhook, for `critical` and above | waking someone up |
| `null` | nowhere (messages are discarded) | silencing a channel in tests |
| `custom` | a function you write that returns a transport | anything else |

### Switching channel from `.env`

The commonest change needs no code. A new app logs through `stack`, which writes to `daily`:

```ini title=".env"
LOG_CHANNEL=stack
LOG_STACK=daily
LOG_LEVEL=debug
LOG_DAILY_DAYS=14
LOG_FORMAT=line
LOG_MAX_FILE_SIZE=100mb
```

To also send serious problems to Slack, add `slack` to the stack and the webhook:

```ini title=".env"
LOG_STACK=daily,slack
LOG_SLACK_WEBHOOK_URL=https://hooks.slack.com/services/your/webhook/url
```

**What you'll see:** every message still lands in the daily file, and `critical`, `alert` and `emergency` messages also arrive in Slack.

### Every `LOG_*` key

| Key | What it does | Default |
|---|---|---|
| `LOG_CHANNEL` | The default channel: `single`, `daily`, `stack`, `stderr`, `stdout`, `slack`, `null`, or any channel you define. | `stack` |
| `LOG_STACK` | The channels `stack` writes to, comma-separated. | `daily` |
| `LOG_LEVEL` | The least serious level that's written. | `info` in `.env.example` |
| `LOG_DAILY_DAYS` | Days of daily files to keep. | `14` |
| `LOG_FORMAT` | `line` (readable) or `json` (one JSON object per line). | `line` |
| `LOG_MAX_FILE_SIZE` | Size at which a file is closed and a new part starts. | `100mb` |
| `LOG_PATH` | The folder for log files (inside your project). | `storage/logs` |
| `LOG_SLACK_WEBHOOK_URL` | The Slack webhook for `slack`. Treat it as a secret. | not set |
| `LOG_DEPRECATIONS_CHANNEL` | Where deprecation warnings go. | `null` (discarded) |

### `config/logging.ts`, and your own `payments` channel

Channels are defined in `config/logging.ts`, which every new app has. You can add your own and give them any name. Here, payments get their own file, kept for 90 days:

```ts title="config/logging.ts"
// the rest of the file is unchanged
    channels: {
      stack: { driver: 'stack', channels: list(env.string('LOG_STACK', 'daily')) },
      // …the other channels the file already has…

      // Your own channel: one daily file only for payments.
      payments: { driver: 'daily', path: `${path}/payments.log`, days: 90, level: 'info' },
    },
```

Use it by name:

```ts title="app/services/payments.ts"
import { Log } from '@strutvane/framework/log'

Log.channel('payments').warning('Card declined', { invoiceId: 42, reason: 'insufficient_funds' })
```

**What you'll see:** the line in `storage/logs/payments-2026-12-07.log`, and not in the main file.

The `slack` channel reads its webhook from `LOG_SLACK_WEBHOOK_URL` only when it sends, so the secret URL never sits in the config (which can be cached or printed).

### Several channels for one message, or a channel made on the spot

```ts title="app/services/payments.ts"
import { Log } from '@strutvane/framework/log'

// This one message goes to the daily file AND to Slack.
Log.stack(['daily', 'slack']).critical('Payment provider is down', { provider: 'stripe' })

// A channel built right here, without touching config/logging.ts.
Log.build({ driver: 'single', path: 'storage/logs/import.log' }).info('Import started', { rows: 1200 })
```

**What you'll see:** the first message in today's file and in Slack; the second in `storage/logs/import.log`. A log folder must stay inside your project: a path that climbs out of it is refused.

## The two file formats

`LOG_FORMAT=line` (the default) is readable in any text editor:

```text
[2026-12-07 10:22:01.123] local.ERROR: Payment failed {"invoice":42,"requestId":"…"}
```

`LOG_FORMAT=json` writes one JSON object per line (often called **NDJSON**), which log collectors such as Loki, Datadog or CloudWatch read directly. In both formats, line breaks, terminal colour codes and invisible direction-changing characters inside values are escaped, so **one message is always exactly one line**. Nobody can fake a log line by putting a line break in their name.

## Log files on disk

| File | Written by |
|---|---|
| `storage/logs/strutvane.log` | the `single` channel |
| `storage/logs/strutvane-2026-12-07.log` | the `daily` channel, main process, on 7 December (UTC days) |
| `storage/logs/strutvane-2026-12-07.worker-2.log` | the same day, from another process (a queue worker, a cluster worker) |
| `storage/logs/strutvane-2026-12-07-2.log` | the second **part** of the day, after the first reached `LOG_MAX_FILE_SIZE` |

The rules behind those names:

- The main process writes the plain name; **every other process writes its own file**.
- When a file reaches `LOG_MAX_FILE_SIZE`, a new part starts. Files are **never renamed**, so a program reading a file never loses its place.
- Retention (`LOG_DAILY_DAYS`) deletes **whole days**, never half a day.
- `log:tail` and the log viewer **merge** all the files of a day by time, so you still read one timeline.

**A `path` that names a `.log` file** (since framework 0.6.1) means that folder and that base name. `path: 'storage/logs/strutvane.log'` on a `daily` channel writes `storage/logs/strutvane-2026-12-07.log`; before 0.6.1 it made a folder called `strutvane.log`. If you have such a folder from an older release, move its files out and delete it. A `name` you set on the channel still wins.

**Files are private to the app.** New log files are created readable and writable by the owner, readable by the group, and nothing for others (`0640`). A log file that is a symbolic link, isn't a regular file, or has a second hard link is refused with an error naming it, so nobody can point the log at another file. `log:tail` and the log viewer skip such a file. A linked folder on the way (such as `storage/logs`) is still followed.

**Why one file per process?** Measurements showed that with several processes appending to one file, the size limit broke most of the time: files grew past it. Separate files keep the guarantee.

## Following logs live: `log:tail`

`node strut log:tail` shows new messages as they're written, from every process, merged in time order:

```bash
node strut log:tail
```

**What you'll see** (something like this):

```text
[2026-12-07 10:22:01.123] local.INFO: Post published {"postId":42}
[2026-12-07 10:22:03.981] local.ERROR: Could not send the "post published" email {"postId":42}
```

Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to stop.

Narrow it down with flags:

```bash
node strut log:tail --level=error            # only some levels
node strut log:tail --channel=payments       # one channel
node strut log:tail --grep=ord_123           # lines containing a text
node strut log:tail -n 50 --no-follow        # the last 50 lines, then stop
```

The other log commands:

| Command | What it does |
|---|---|
| `node strut log:tail` | Follow new messages live (`--level`, `--channel`, `--grep`, `--since`, `-n`, `--no-follow`) |
| `node strut log:list` | List the log files, with their size and dates |
| `node strut log:clear` | Delete the local log files |
| `node strut log:clear --days=7` | Delete only files older than 7 days |

They read `config/logging.ts` without starting your app, so they work even when the app can't boot.

## With Docker or without Docker

- **Without Docker,** files are written to `storage/logs/` in your project and `log:tail` reads them directly.
- **With Docker,** your app runs in the `app` container, but your project folder is shared with it, so the files still appear in `storage/logs/` on your computer and you can open them in your editor. See [Docker](../docker/).

On Windows and macOS, `storage/logs/` is a normal folder you can open in Explorer or Finder. `storage/` is git-ignored, so logs are never committed.

## Production and containers

In a container, write to the process output and let the platform collect it:

```ini title=".env.production"
LOG_CHANNEL=stderr
LOG_FORMAT=json
```

On a plain server (a VPS), keep `daily`, and make sure `LOG_DAILY_DAYS` fits your disk and your data-retention rules. When the app shuts down, it writes out the messages still waiting (for up to 2 seconds), so the last lines aren't lost.

## Secrets stay out of logs

You can't switch these off, on any channel:

- **Redaction is always on.** Values under keys that look secret (passwords, tokens, API keys, cookies, `authorization` headers) are replaced before anything is written. Secret-looking text is caught too: bearer tokens, JWTs, keys in URLs, card numbers, private keys.
- **Request bodies are not logged** by default.
- **Slack** goes through the framework's safe HTTP client (HTTPS only, no redirects, one deadline), which refuses private and internal network addresses, so a crafted webhook URL can't reach your internal services.

```ts title="app/http/controllers/login-audit.controller.ts"
import { Log } from '@strutvane/framework/log'

Log.info('Login attempt', { email: 'asha@example.com', password: 'hunter2hunter2' })
```

**What you'll see:**

```text
[2026-12-07 10:30:12.044] local.INFO: Login attempt {"email":"asha@example.com","password":"[REDACTED]","requestId":"01JD7QA1B2C3D4E5F6G7H8J9K0"}
```

Redaction is a safety net, not permission: please don't log secrets on purpose.

**Secrets in URLs.** Some paths carry a secret, such as an invitation link `/team-invitations/<token>`. A package registers such a segment once with `registerSecretPathSegments` (from `@strutvane/framework/log`), and from then on every log line, the path the error handler logs, the problem's `instance` and the developer error page show `{token}` instead (since framework 0.5.9):

```ts title="app/providers/app.provider.ts (excerpt)"
import { registerSecretPathSegments } from '@strutvane/framework/log'

registerSecretPathSegments([{ pattern: 'team-invitations/{token}', except: ['accept'] }])
```

Long strings are redacted **before** they're shortened, so a secret that crosses the cut never shows in part.

## Seeing logs in the browser: `@strutvane/log-viewer`

The optional [`@strutvane/log-viewer`](../packages/log-viewer/) package is on npm since 2026-12-13 (0.1.2, for framework 0.4, 0.5 and 0.6). It reads the files this page describes, merges every process's files by time, and shows them at `/_strutvane/logs` with search, filters, a live tail and downloads:

```bash
node strut add log-viewer
```

**What you'll see:** `config/log-viewer.ts`, `LOG_VIEWER_ENABLED=true` and an empty `LOG_VIEWER_TOKEN=` in `.env`, and its provider in `bootstrap/providers.ts`. Run `node strut dev` and open `http://localhost:3000/_strutvane/logs`. It's closed by default: open on your own computer while `APP_ENV=local`, and anywhere else only for the users your gate allows (or with a token); everyone else gets a 404. Logging itself works fully without it.

## Common mistakes

### My `Log.debug()` messages never appear

```text
LOG_LEVEL=info
```

**Why:** `LOG_LEVEL` is the least serious level that's written, and `debug` is below `info`.

**Fix:** lower it while you investigate, then put it back:

```ini title=".env"
LOG_LEVEL=debug
```

### I used `console.log()` and the message isn't in the log file

**Why:** `console.log` writes to the terminal only. It skips channels, levels, context and redaction, so it can also leak a secret.

**Fix:** use the logger:

```ts
import { Log } from '@strutvane/framework/log'

Log.info('Imported posts', { count: 120 })
```

### Two processes write to one file and the lines are mixed up

**Why:** another tool appends to Strutvane's file. Several writers on one file break the size limit and mix lines.

**Fix:** let each process keep its own file (the default), read them together with `node strut log:tail`, and point other tools at their own channel:

```ts title="config/logging.ts"
// in channels:
reports: { driver: 'daily', path: `${path}/reports.log`, days: 30 },
```

### Old daily files keep disappearing

**Why:** `daily` deletes files older than `LOG_DAILY_DAYS` (14 by default).

**Fix:** keep them longer, or ship them elsewhere before they go:

```ini title=".env"
LOG_DAILY_DAYS=90
```

### Slack never receives anything

**Why:** the `slack` channel only sends `critical` and above, and it does nothing unless `slack` is in `LOG_STACK` or you call it by name.

**Fix:** add it to the stack, set the webhook, and test with a `critical` message:

```ini title=".env"
LOG_STACK=daily,slack
LOG_SLACK_WEBHOOK_URL=https://hooks.slack.com/services/your/webhook/url
```

```ts
import { Log } from '@strutvane/framework/log'

Log.critical('Testing the Slack channel')
```

### My log file is a wall of JSON

**Why:** `LOG_FORMAT=json` is set (often copied from a production setup). It's made for log collectors, not for reading.

**Fix:** use the readable format locally:

```ini title=".env"
LOG_FORMAT=line
```

## Next steps

- [Configuration](../configuration/): every `.env` key, including the `LOG_*` ones.
- [Error Handling](../errors/): what gets logged when a request fails.
- [Security Features](../security/): redaction, and the other protections that are on by default.
- [CLI Reference](../cli-reference/): `log:tail`, `log:list` and `log:clear` with the other commands.
