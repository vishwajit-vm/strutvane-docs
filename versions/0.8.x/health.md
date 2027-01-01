---
title: "Health Checks"
description: "Know when your app is unwell before your users do: install @strutvane/health, run its checks from the command line or a monitor, add your own checks, keep a history and send alerts."
---

**Health Checks** (`@strutvane/health`) look at the parts your app depends on and tell you which ones are unwell: is the database reachable and fast, are migrations pending, does the cache answer, is the disk filling up. A **check** is one small test that answers **ok**, **warning** or **failed**. You run them from the command line (for CI and cron), or a monitor reads them from a protected JSON address. Use it when you want to hear about a problem from an alert, not from a user.

:::tip[In short]
`node strut add health`, then `node strut migrate`.
`node strut health:check` runs every check and exits `1` when one fails. Schedule it every few minutes.
Monitors read `GET /health.json` with the `HEALTH_CHECK_TOKEN` from `.env`. It's never public; `/up` stays the public "is it running" address.
:::

:::note[Which version you get]
Version 0.2.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.3.0 || ^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every app from 0.3 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.2.3.
:::

## What you get

- Checks for the database, migrations, cache, disk space, storage, the app key, debug mode and more, plus your own checks.
- `node strut health:check` with exit codes a CI job or a monitor can read.
- A protected `GET /health.json`, never public by default.
- A history of results, warning and failure thresholds, and alerts.

## The smallest example

Add health checks to an existing app, and create the table that keeps the results:

```bash
node strut add health    # installs the package and runs its installer
node strut migrate       # creates the health_check_results table
```

**What you'll see:** the package installed and these changes to your app:

- `config/health.ts`, the settings (never overwritten if you already have one), listed in `config/index.ts`;
- `database/migrations/2026_11_18_000000_create_health_check_results_table.ts`, the history table. It's an **internal** table: `node strut migrate` makes no API, screen or sidebar entry for it;
- `HEALTH_CHECK_TOKEN` in `.env` (a random secret) and in `.env.example` (empty, because it's a secret);
- `HealthServiceProvider` listed in `bootstrap/providers.ts`.

The installer ends with these two messages:

```text
Run `node strut migrate` to create the health_check_results table.
Schedule `node strut health:check` every few minutes for history and alerts.
```

Every step is safe to repeat: running the installer twice changes nothing, and install order doesn't matter. If one of your files has a shape the installer doesn't recognise, it leaves the file alone and prints the line to add.

Now run the checks:

```bash
node strut health:check
```

**What you'll see** (something like this; the numbers depend on your machine):

```text
Check        Status   Summary                       Time
Database     ok       3 ms                          4 ms
Migrations   ok       12 ran                        9 ms
Cache        ok       file, 2 ms                    2 ms
Disk space   ok       41% used, 120400 MB free      1 ms
Storage      ok       2 writable                    3 ms
App key      ok       set                           0 ms
Debug mode   ok       off                           0 ms
Environment  ok       18 set                        1 ms
✔ Health: ok
```

The command exits with `0`, so a CI job or a cron wrapper sees "healthy".

:::note
`node strut add` installs the package and runs its installer in one step. With framework 0.5 or later, `npm install @strutvane/health` followed by `node strut install:health` does the same. Framework 0.3 and 0.4 have only `node strut add`.
:::

## Running the checks from the command line

`health:check` boots your app, runs the checks, stores the results in the history table and sends alerts. A few flags narrow it down:

```bash
node strut health:check                       # every check: table, alerts, history
node strut health:check --only database       # one check (repeat --only for more)
node strut health:check --fail-on warning     # warnings fail too
node strut health:check --json                # the report as JSON, for scripts
node strut health:list                        # which checks are registered
```

The exit code tells a script what happened, so you don't have to read the output:

| Exit code | Meaning |
|---|---|
| `0` | Healthy. Warnings are allowed unless you pass `--fail-on warning`. |
| `1` | At least one check failed, or the app didn't boot. |
| `2` | A usage mistake, for example `--only` names a check that doesn't exist. |

A check that warns or fails also prints its message under the table, and the last line says the overall status (`Health: warning`, `Health: failed`).

### Running it on a schedule

Run `health:check` every few minutes, so the history stays current and alerts go out on time. The JSON address only reads; it never stores history or sends alerts. With the framework's scheduler, add it to your timetable:

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule.command('health:check').everyFiveMinutes()
})
```

**What you'll see:** `node strut schedule:list` shows `node strut health:check` with its next run. A cron entry, a systemd timer or your platform's scheduler works just as well. See [Task Scheduling](../scheduling/) for how to register the timetable and run the scheduler on a server.

## The JSON address for monitors

`GET /health.json` gives an uptime monitor or a dashboard the latest report. It's **closed by default**: a request must bring the token, or pass a rule you write.

```bash
curl -H "Authorization: Bearer $HEALTH_CHECK_TOKEN" https://app.example.com/health.json
```

**What you'll see** (shortened):

```json
{ "status": "warning", "finishedAt": "2026-11-18T10:00:00.000Z",
  "checks": [{ "name": "database", "label": "Database", "status": "ok", "summary": "3 ms", "durationMs": 3 }] }
```

How it answers:

- **`200` for ok and warning, `503` for failed**, so a plain uptime monitor raises an alarm without reading the JSON.
- **The token** goes in `Authorization: Bearer <token>` or in an `X-Health-Token` header. A token in the address (`?token=…`) is ignored, because addresses end up in logs.
- **Without a token and without a rule**, the address answers `404`, like a route that doesn't exist.
- **Wrong tokens** answer `401`. After `max_failed_attempts` wrong tokens (10 by default) from one client in a minute, further wrong tokens answer `429` instead. A correct token is always served.
- **Short and cached:** each check shows its name, label, status, summary and time. Messages appear only with `endpoint.expose_messages: true`, and details (meta) never do. A report is reused for `cache_seconds` (10 by default), and requests at the same moment share one run, so the address can't be used to hammer your database.

`/up` is a different, framework-owned address: it only says "the process answers", so it stays public. See [Deployment](../deployment/#health-checks-up).

### Letting signed-in admins in

Instead of a token, or as well as one, you can let requests through with your own rule. Here signed-in admins may read the report:

```ts title="app/providers/app.provider.ts"
import { type Application, hasAdminRole, ServiceProvider } from '@strutvane/framework'
import { HealthToken } from '@strutvane/health'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(HealthToken).authorizeUsing((ctx) => hasAdminRole(ctx.user))
  }
}
```

**What you'll see:** a signed-in admin opening `/health.json` gets the report; everyone else without the token gets `401`. The token is always checked first, and a rule that throws an error counts as "no".

## Configuration

`config/health.ts` is plain data, so `node strut config:cache` can cache it. Every key has a safe default. The app refuses to boot when a value is wrong and lists every problem with its key, for example a token shorter than 32 characters, `warn_ms` above `fail_ms`, or the address `/up`.

```ts title="config/health.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  timeout_ms: 5000,
  endpoint: {
    enabled: true,
    path: '/health.json',
    token: env.string('HEALTH_CHECK_TOKEN', ''),
    expose_messages: false,
    cache_seconds: 10,
    max_failed_attempts: 10,
  },
  history: { enabled: true, keep_days: 7 },
  checks: {
    database: { enabled: true, warn_ms: 100, fail_ms: 1000 },
    migrations: { enabled: true },
    cache: { enabled: true },
    disk_space: { enabled: true, path: 'storage', warn_percent: 70, fail_percent: 90 },
    storage: { enabled: true, paths: ['storage/framework', 'storage/logs'] },
    app_key: { enabled: true },
    debug_mode: { enabled: true },
    environment: { enabled: true, ignore: [], required: [] },
    heartbeats: [],
  },
  notifications: {
    on: 'failed',
    throttle_minutes: 60,
    recovery: true,
    slack_webhook_url: env.string('HEALTH_SLACK_WEBHOOK_URL', ''),
    webhook_url: env.string('HEALTH_WEBHOOK_URL', ''),
    webhook_secret: env.string('HEALTH_WEBHOOK_SECRET', ''),
    mail_to: env.string('HEALTH_MAIL_TO', ''),
  },
}))
```

| Setting | Default | What it does |
|---|---|---|
| `timeout_ms` | `5000` | How long one check may take. A check that takes longer fails |
| `endpoint.enabled` | `true` | Serve the JSON address |
| `endpoint.path` | `/health.json` | Where it lives. It can't be `/up` |
| `endpoint.token` | `HEALTH_CHECK_TOKEN` | The token monitors send, at least 32 characters. Empty turns token access off |
| `endpoint.expose_messages` | `false` | Include each check's message in the JSON (summaries are always included) |
| `endpoint.cache_seconds` | `10` | How long a report is reused |
| `endpoint.max_failed_attempts` | `10` | Wrong tokens allowed per client per minute before `429` |
| `history.enabled`, `history.keep_days` | `true`, `7` | Keep results in `health_check_results`, and for how many days |
| `checks.<name>` | see the file | Turn each built-in check on or off and set its limits ([below](#the-built-in-checks)) |
| `checks.cache.store` | the default store | Which cache store to probe, for example `'file'` |
| `checks.storage.disk` | none | Also probe a storage disk, for example `'local'` |
| `checks.heartbeats` | `[]` | Heartbeats to watch, such as `['scheduler', 'queue:default']` |
| `notifications.on` | `'failed'` | The lowest status that sends an alert: `'failed'` or `'warning'` |
| `notifications.throttle_minutes` | `60` | At most one alert per check and status in this many minutes |
| `notifications.recovery` | `true` | Send one message when a check that alerted is ok again |

These keys live in `.env`. Only `HEALTH_CHECK_TOKEN` is written by the installer; add the others when you want that kind of alert:

| `.env` key | What it is |
|---|---|
| `HEALTH_CHECK_TOKEN` | The secret monitors send to `/health.json` |
| `HEALTH_SLACK_WEBHOOK_URL` | A Slack incoming-webhook address (`https://hooks.slack.com/…`) |
| `HEALTH_WEBHOOK_URL` | Any HTTPS address that receives alerts |
| `HEALTH_WEBHOOK_SECRET` | Optional: signs every webhook alert |
| `HEALTH_MAIL_TO` | Comma-separated addresses for mail alerts |

## The built-in checks

| Check | What it does | Warning / failure |
|---|---|---|
| `database` | `SELECT 1` on the app's connection | latency ≥ `warn_ms` / ≥ `fail_ms`, or unreachable |
| `migrations` | Compares `database/migrations` with the `migrations` table, by name | a migration ran but its file is gone / any pending migration |
| `cache` | Writes, reads back and deletes a random `health:probe:*` key | slow round trip / mismatch or error |
| `disk-space` | How full the disk under `storage` is | ≥ `warn_percent` / ≥ `fail_percent` |
| `storage` | Writes, reads and removes a probe file in each folder, and on a storage disk if you name one | — / any folder or disk not writable |
| `app-key` | `APP_KEY` and `APP_PREVIOUS_KEYS`, by the framework's own key rules | — / missing or weak (the value is never shown) |
| `debug-mode` | `APP_DEBUG` per environment | on in staging / on in production |
| `environment` | Every key in `.env.example` is defined (names only, never values) | — / missing, or empty when listed in `required` |
| heartbeats | How long ago a background process last checked in | older than 120 s / older than 600 s |

The `migrations` check compares names only. `node strut migrate:status` also verifies checksums, but it replays every migration, which is too heavy for a check that may run every minute.

To change a built-in check's limits in code, forget it and register it again with your own settings:

```ts title="app/providers/app.provider.ts (excerpt)"
import { diskSpaceCheck, HealthToken } from '@strutvane/health'

// inside boot(app):
app.make(HealthToken).forget('disk-space').register(diskSpaceCheck({ failPercent: 95 }))
```

## Your own checks

When your app depends on something the built-in checks don't know about, such as a payment provider's API, write a check with `defineCheck` and register it:

```ts title="app/health/payments-api.ts"
import { HttpClientToken } from '@strutvane/framework'
import { defineCheck, Result } from '@strutvane/health'

export const paymentsApi = defineCheck({
  name: 'payments-api', // lowercase kebab-case, unique
  label: 'Payments API',
  timeoutMs: 3000, // optional; the default is timeout_ms
  async run({ make }) {
    const response = await make(HttpClientToken).timeout(2000).get('https://api.example.com/status')
    return response.ok ? Result.ok(`HTTP ${response.status}`) : Result.failed(`HTTP ${response.status}`)
  },
})
```

```ts title="app/providers/app.provider.ts"
import { type Application, ServiceProvider } from '@strutvane/framework'
import { HealthToken } from '@strutvane/health'
import { paymentsApi } from '../health/payments-api.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(HealthToken).register(paymentsApi)
  }
}
```

**What you'll see:** `node strut health:list` lists `payments-api` with the label `Payments API` and a `3000 ms` timeout, and `health:check` shows its row in the table.

A check's `run` gets `basePath`, `environment`, `env`, `make` and `has` (the container), `config(path)`, `now()` and an `AbortSignal` that fires at its deadline. You don't have to guard against every failure yourself:

- a thrown error becomes `failed`, with its message and code but never its stack;
- a check that hangs fails at its deadline;
- a result in the wrong shape is reported as `failed`.

### Heartbeats for background processes

A **heartbeat** is a small "I'm alive" note a background process writes on every round, such as the scheduler or a queue worker. The check warns when the last note is older than 120 seconds and fails after 600. The package doesn't write heartbeats by itself; call `recordHeartbeat` from the process you want to watch:

```ts
import { CacheManagerToken } from '@strutvane/framework'
import { recordHeartbeat } from '@strutvane/health'

// on every tick of the process you want to watch
await recordHeartbeat(app.make(CacheManagerToken).store(), 'scheduler', Date.now())
```

Then list the name under `checks.heartbeats` in `config/health.ts` (`heartbeats: ['scheduler']`), or register `heartbeatCheck({ heartbeat: 'scheduler' })` yourself.

## Alerts

`health:check` sends an alert when a check reaches `notifications.on`. Turn on a channel by setting its `.env` key:

- **Slack** (`HEALTH_SLACK_WEBHOOK_URL`): the host must be `hooks.slack.com`.
- **Webhook** (`HEALTH_WEBHOOK_URL`, optional `HEALTH_WEBHOOK_SECRET`): HTTPS only. With a secret, every body is signed: `x-health-signature: sha256=<hex HMAC of "<x-health-timestamp>.<body>">`.
- **Mail** (`HEALTH_MAIL_TO`): bind a transport under `HealthMailerToken`.

```ts title="app/providers/app.provider.ts (excerpt)"
import { HealthMailerToken } from '@strutvane/health/provider'

// inside register(app); myMailer stands for your own mail sender:
app.container.value(HealthMailerToken, { send: (mail) => myMailer.send(mail) })
```

The receiver of a signed webhook checks it with the same function the package uses:

```ts
import { signature } from '@strutvane/health'

const valid = signature(secret, timestampHeader, rawBody) === signatureHeader.slice('sha256='.length)
```

How alerts behave:

- **Throttled:** each check and status alerts at most once per `throttle_minutes`. The claim uses the cache's atomic `add`, so two servers never both send. A check going from warning to failed alerts at once.
- **Recovery:** a check that alerted sends one recovery message when it's ok again.
- **Isolated:** one broken channel never blocks the others.

## Security

- **Secrets never leave the runner.** Every result is cleaned before it's stored, served, printed or sent: values of env variables with sensitive names (`*_PASSWORD`, `*_KEY`, `*_TOKEN`, `*_SECRET`, …), credentials in URLs, and `Bearer …` and `password=…` patterns are masked; sensitive meta keys are dropped; control characters are stripped and lengths are bounded. So `--json` output is safe to pipe into a CI log.
- **The JSON address is closed by default:** `404` without a token or a rule, `401` for a wrong token, `429` after repeated wrong tokens. The token is compared in constant time, is never read from the address, and the response is `Cache-Control: no-store`. It also sits in the `api` middleware group and its rate limit.
- **Alerts can't reach your private network.** They go through the framework's HTTP client, which refuses private, loopback and cloud-metadata addresses, even after DNS resolution or a redirect. Delivery errors are logged by channel name and error code only; webhook URLs are secrets and are never logged.
- **Config paths can't escape the app.** `..` and absolute paths are refused. Probe files have random names, are created exclusively and are always removed.
- **History rows are data.** Every query binds its values, and stored meta is read defensively.

## Removing it

```bash
node strut remove health
```

**What you'll see:** the provider, the `health` entry in `config/index.ts` and `HEALTH_CHECK_TOKEN` removed, then this message:

```text
Kept config/health.ts, the migration and the health_check_results table (history is data). Remove them yourself if you no longer need them.
```

## Common mistakes

### `/health.json` answers 404

```text
HTTP/1.1 404 Not Found
```

**Why:** neither a token nor a rule is configured, so the address acts as if it doesn't exist. That happens when `HEALTH_CHECK_TOKEN` is empty (for example on a server whose `.env` was written by hand from `.env.example`), or when `endpoint.enabled` is `false`.

**Fix:** put a random secret of at least 32 characters in `.env`, and restart the app:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

```ini title=".env"
HEALTH_CHECK_TOKEN=<the value printed above>
```

### My monitor gets 401 even with the right token

```text
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="health"
```

**Why:** the token is in the address (`/health.json?token=…`), which is ignored on purpose, or the header is spelled differently.

**Fix:** send it as a header:

```bash
curl -H "Authorization: Bearer $HEALTH_CHECK_TOKEN" https://app.example.com/health.json
# or
curl -H "X-Health-Token: $HEALTH_CHECK_TOKEN" https://app.example.com/health.json
```

### The app won't boot: the token is too short

```text
The app did not boot: config/health.ts has 1 problem(s):
- health.endpoint.token (HEALTH_CHECK_TOKEN) is too short: at least 32 characters of random text are needed (`node strut add health` writes one into .env)
  → Fix the values in config/health.ts or the HEALTH_* variables in .env.
```

**Why:** a short token can be guessed, so the app refuses it instead of starting with a weak lock.

**Fix:** use a longer random value, as in [the 404 fix above](#healthjson-answers-404), or leave it empty and use [a rule](#letting-signed-in-admins-in) instead.

### `health:check --only` exits with 2

Something like this:

```text
Unknown health check(s): databse. Registered: database, migrations, cache, disk-space, storage, app-key, debug-mode, environment.
```

**Why:** `--only` named a check that isn't registered (here a typo). The list after "Registered" shows the names your app has; it also includes your own checks.

**Fix:** use a name from that list, or from `node strut health:list`:

```bash
node strut health:check --only database
```

### `health:check` says the service isn't registered

```text
The health service is not registered. Add HealthServiceProvider to bootstrap/providers.ts (`node strut add health` does it).
```

**Why:** the package is installed, but its provider isn't in `bootstrap/providers.ts`, for example because the installer couldn't recognise the file's shape and printed the line to add instead.

**Fix:** run the installer again, or add the line it printed by hand:

```bash
node strut add health
```

## Links

- npm: [@strutvane/health](https://www.npmjs.com/package/@strutvane/health)
- Repository: [vishwajit-vm/strutvane-health](https://github.com/vishwajit-vm/strutvane-health)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-health/blob/main/CHANGELOG.md)

## Next steps

- [Task Scheduling](../scheduling/): run `health:check` every few minutes.
- [Deployment](../deployment/#health-checks-up): `/up`, the public "is it running" address.
- [Cache](../cache/): the store the cache check and heartbeats use.
- [@strutvane/health](../packages/health/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.2.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.2.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.2.1 (2026-12-13)

- Works with framework 0.5 as well. Nothing else changed.

### 0.2.0 (2026-12-06)

- Works with framework 0.3 and 0.4.
- The results table is framework bookkeeping: it gets no API, screen or sidebar entry of its own.
- `/health.json` counts only refused requests toward its limit, and more kinds of secrets are masked in check output.

### Earlier previews (2026-11-20 and 2026-11-25)

- `0.2.0-next.0` and `0.2.0-next.1` were the first previews. Use 0.2.0 or later.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-health/blob/main/CHANGELOG.md).
