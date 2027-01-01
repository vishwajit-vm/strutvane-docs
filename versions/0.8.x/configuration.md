---
title: Configuration
description: How settings work in a Strutvane app. Secrets and per-machine values go in .env, everything else in typed config/*.ts files, and mistakes are reported all at once when the app starts. Includes every .env key the installer writes.
---

**Settings** are the values your app needs that aren't code: its name, its address, how to reach the database, secret keys. This page shows where they live, how to read them from your code, what happens when one is wrong, and every key a new app's `.env` contains.

:::tip[In short]
Per-machine values and secrets go in `.env` (never committed); everything else goes in typed `config/*.ts` files.
Read a setting anywhere with `config('app.name')`.
If a value is wrong, the app lists every problem at once when it starts, so you can fix them in one go.
:::

## Two places for settings

A Strutvane app keeps its settings in two places:

| Where | What goes there | Committed to git? |
|---|---|---|
| **`.env`** | Values that change from machine to machine: passwords, keys, ports, the database name. | **Never** |
| **`config/*.ts`** | Everything else, plus *which* `.env` values to read, with their types and defaults. | Yes |

So `config/app.ts` says "the port is a whole number, read from `APP_PORT`, default `3000`", and `.env` on your laptop says `APP_PORT=3001`.

## The `.env` file

`.env` sits in your project's root folder. Each line is a `KEY=value` pair. Here is the start of a new app's `.env` (MySQL, without Docker; the secret values are replaced by placeholders here):

```ini title=".env"
# Application
APP_NAME=my-app
APP_ENV=local
APP_KEY=generated-for-you
APP_DEBUG=true
APP_URL=http://localhost:3000
APP_PORT=3000
TRUST_PROXY=0

# Database
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=my_app
DB_TEST_DATABASE=my_app_test
DB_USERNAME=root
DB_PASSWORD=the-password-you-typed
```

You don't write this file by hand. `npm create strutvane@latest` writes it, **generates the secrets** (like `APP_KEY`) and picks free ports. The full list of keys is in [Every `.env` key](#every-env-key) below.

### `.env.example`: the list of every setting

Next to `.env` is **`.env.example`**. It has every key the framework reads, **with every secret left empty**, and it *is* committed. It's how a teammate (or a server) knows which settings exist, and each key has a short comment saying what it does. A few values also differ on purpose: `.env.example` says `APP_ENV=production` and `APP_DEBUG=false`, so a server that copies it starts safe.

After `git clone`, a teammate runs `npm run setup`, which creates `.env` and fills in fresh secrets.

`node strut env:check` (and `doctor`) compares the two files and reports missing, unknown and invalid keys. An empty key is reported only when `.env.example` gives it a value, or when it's `APP_KEY` (since 0.5): many keys are empty on purpose, because empty means "use the default". `--strict` reports every empty key.

:::danger[Never commit `.env`]
`.env` holds passwords and keys. New projects already list `.env*` in `.gitignore` (only `.env.example` is kept), and the installer refuses to make its first commit if `.env` would be included. If a secret ever lands in git, treat it as leaked: change it, don't only delete the commit.
:::

### Real environment variables win

On servers you often set variables in the environment instead of a file (in your hosting dashboard, Docker or CI). When a key is set both in the environment and in `.env`, **the environment wins**. That means one build works everywhere: each server gives it its own values.

## Config files

Each file in `config/` returns one group of settings: `config/app.ts`, `config/database.ts`, `config/logging.ts`, `config/cache.ts` and so on. A config file reads `.env` through a small, typed **reader** (`env`), so every value comes out with the right type.

### The smallest config file

```ts title="config/app.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  name: env.string('APP_NAME', 'My App'),
}))
```

**What you'll see:** `config('app.name')` returns `'My App'`, or whatever `APP_NAME` says in `.env`.

### A typical config file

This is a shortened copy of the `config/app.ts` every new app starts with:

```ts title="config/app.ts"
import { APP_ENVIRONMENTS, defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  name: env.string('APP_NAME', 'my-app'),
  env: env.oneOf('APP_ENV', APP_ENVIRONMENTS, 'production'),
  debug: env.boolean('APP_DEBUG', false),
  url: env.url('APP_URL', 'http://localhost:3000'),
  port: env.integer('APP_PORT', 3000),
  trustProxy: env.integer('TRUST_PROXY', 0),
  key: env.string('APP_KEY'), // no default: the app refuses to start without it
  previous_keys: env.string('APP_PREVIOUS_KEYS', ''),
}))
```

Every config file is listed in `config/index.ts`. A file that isn't listed there is never loaded, so nothing in it applies:

```ts title="config/index.ts"
import type { ConfigFiles } from '@strutvane/framework'
import app from './app.ts'
import cache from './cache.ts'
import database from './database.ts'
import logging from './logging.ts'

export default {
  app,
  cache,
  database,
  logging,
} satisfies ConfigFiles
```

### Every reader

| Reader | Returns | Without a default… | Example |
|---|---|---|---|
| `env.string(key, default?)` | text | the key is required | `env.string('APP_NAME', 'My App')` |
| `env.optional(key)` | text or `undefined` | it's `undefined` | `env.optional('DB_SOCKET')` |
| `env.integer(key, default?)` | a whole number | required | `env.integer('APP_PORT', 3000)` |
| `env.boolean(key, default?)` | `true`/`false` (also accepts `1`/`0`) | required | `env.boolean('APP_DEBUG', false)` |
| `env.oneOf(key, list, default?)` | one value from the list, typed as that list | required | `env.oneOf('APP_ENV', APP_ENVIRONMENTS, 'production')` |
| `env.url(key, default?)` | an absolute `http(s)` URL | required | `env.url('APP_URL')` |

An empty value (`APP_NAME=`) counts as "not set", so the default applies.

### Reading a setting anywhere

```ts title="app/http/controllers/home.controller.ts"
import { config } from '@strutvane/framework'

const title = config('app.name')   // 'my-app'
const debug = config('app.debug')  // false
```

**What you'll see:** the values from your config files. An unknown key throws an error instead of quietly returning `undefined`. See [Helpers](../helpers/) for how `config()` finds the current app.

### Typed keys: catch typos before the code runs

Tell TypeScript about your config once, and `config()` knows every key and its type. Then a typo like `config('app.debg')` is a **compile error**:

```ts title="bootstrap/app.ts"
// at the end of the file; the rest is unchanged
import type { ConfigOf } from '@strutvane/framework'
import type config from '../config/index.ts'

declare module '@strutvane/framework' {
  interface ConfigRegistry extends ConfigOf<typeof config> {}
}
```

**What you'll see:** `config('app.debug')` is typed as `boolean`, and your editor suggests keys as you type.

### An advanced config file: the database

`config/database.ts` reads the `DB_*` keys. Secrets such as `DB_PASSWORD` and `DB_URL` are **not** in this file on purpose: they're read from the environment only when a connection opens, so they never sit in the config tree that's cached or printed while debugging.

```ts title="config/database.ts"
import { defineConfig } from '@strutvane/framework'

const CONNECTIONS = ['mysql', 'mariadb', 'pgsql', 'postgres', 'sqlite'] as const

export default defineConfig((env) => ({
  default: env.oneOf('DB_CONNECTION', CONNECTIONS, 'mysql'),
  host: env.string('DB_HOST', '127.0.0.1'),
  port: env.optional('DB_PORT'),
  database: env.string('DB_DATABASE', 'database/database.sqlite'),
  username: env.string('DB_USERNAME', ''),
  test_database: env.optional('DB_TEST_DATABASE'),
  // More databases at once: each reads its own DB_<NAME>_* keys from .env.
  connections: {
    reports: { driver: 'pgsql' },
  },
}))
```

**What you'll see:** `config('database.default')` is one of the five names in the list. The `reports` connection reads `DB_REPORTS_HOST`, `DB_REPORTS_DATABASE` and so on. See [Database](../database/).

## Every mistake, reported at once

When the app starts (and when any `node strut` command loads it), Strutvane checks **every** setting before doing anything else. If something is wrong, it stops and lists all the problems together:

```text
The app can't start: 2 environment variables need attention.
  - APP_KEY is required (a text value); add it to .env (read in config/app.ts)
  - APP_DEBUG must be true or false (got "yes") (read in config/app.ts)
Fix the values in .env (see .env.example for every key) and start again.
```

Why all at once? Fixing a new server one setting at a time ("restart, next error, restart…") is the most frustrating loop there is.

## Every `.env` key

The installer writes the keys your answers need. `.env.example` lists every key the framework reads, with a comment for each.

### Application

| Key | What it's for | Default in a new app |
|---|---|---|
| `APP_NAME` | Your app's name, shown in the UI, in emails and in log lines. | the project name |
| `APP_ENV` | `local`, `testing`, `staging` or `production`. In production, seeders don't run by themselves, and destructive commands ask you to confirm. The debug error page only appears in `local` and `testing`. | `local` (`.env.example`: `production`) |
| `APP_KEY` | The root secret: cookies, sessions, signed URLs and encrypted columns all derive their keys from it. **Generated.** Keep it secret. | generated |
| `APP_PREVIOUS_KEYS` | Old keys kept by `node strut key:rotate`, comma-separated, so existing cookies and encrypted values still open. | empty |
| `APP_DEBUG` | `true` shows detailed error pages, in `local`/`testing` only. With `APP_ENV=production`, `APP_DEBUG=true` stops the app from starting unless you pass `--force-debug`, and even then the debug page stays off. | `true` (`.env.example`: `false`) |
| `APP_URL` | The address people use to reach the app. An `https://` address makes the session and `XSRF-TOKEN` cookies `Secure` and turns on HSTS in production. | `http://localhost:3000` |
| `APP_REQUIRE_HTTPS` | On by default since framework 0.6: the app refuses to start in production when `APP_URL` isn't `https://`. `false`, `0`, `no` or `off` is the opt-out, only for a proxy that makes the cookies `Secure` itself; unset, empty or any other value keeps it on. | unset (on) |
| `APP_PORT` | The port `node strut dev` and `node strut start` listen on. The installer picks the next free one if 3000 is taken. | `3000` |
| `APP_LOCALE`, `APP_TIMEZONE`, `APP_CURRENCY` | Default language, time zone and currency. Dates are stored in UTC either way. | your answers (`en`, `UTC`, `USD`) |
| `TRUST_PROXY` | How many proxies (a load balancer, a CDN) sit in front of the app, from `0` to `32`. Only their `X-Forwarded-*` headers are trusted, so a client can't fake its address or the `https` scheme. Never leave it empty: an empty value stops the start. | `0` |

:::note[Behind a proxy with `https`]
In production, an `APP_URL` that isn't `https://` stops the app from starting (`app_url_not_https`, since framework 0.6), and `security:check` and `doctor` (`app-url-https`) fail on it. Behind a proxy that handles HTTPS, `APP_URL` is still the `https://` address. See [Deployment](../deployment/#step-2-production-settings).

If `APP_URL` starts with `https://` but `TRUST_PROXY` is `0`, `node strut doctor` warns you (`proxy-https`). Set `TRUST_PROXY` to the number of proxies in front of your app, so it can see that the original request used `https`. A `trustProxies()` call in `bootstrap/app.ts` wins over this key.
:::

### Server limits

These protect the app from slow or greedy clients. They're commented out in `.env.example`, which means the defaults apply. `0` turns a limit off, for example behind a reverse proxy that enforces its own.

| Key | What it's for | Default |
|---|---|---|
| `SERVER_HEADERS_TIMEOUT_MS` | How long a client may take to send its request headers. | `15000` (15 s) |
| `SERVER_REQUEST_TIMEOUT_MS` | How long a client may take to send the whole request, uploads included. | `130000` (130 s) |
| `SERVER_MAX_HEADERS` | How many request headers are read. | `100` |
| `SERVER_MAX_CONNECTIONS` | How many connections may be open at once. | `1024` |

You can also set them in `config/app.ts` as `server`. A value that isn't a whole number stops the start with `invalid_server_limit`, naming the key.

### Database

| Key | What it's for | Default in a new app |
|---|---|---|
| `DB_CONNECTION` | `mysql`, `mariadb`, `pgsql` or `sqlite`. `postgres` is accepted as another name for `pgsql`. | `mysql` |
| `DB_HOST`, `DB_PORT` | Where the database server is. With Docker, `DB_HOST=db` (the container's name). An empty port means the engine's default. | `127.0.0.1` / `3306` (PostgreSQL `5432`; Docker: `db`) |
| `DB_DATABASE` | The database name, or the file for SQLite. | your project name (SQLite: `database/database.sqlite`) |
| `DB_TEST_DATABASE` | A separate database for `npm test` (`APP_ENV=testing`), so tests never touch your local data. | `<name>_test` (SQLite: `database/testing.sqlite`) |
| `DB_USERNAME`, `DB_PASSWORD` | How the app signs in to the database. With Docker the password is **generated**; with your own server it's the one you typed. | `root` (PostgreSQL `postgres`) |
| `DB_URL` | The whole connection in one line, as cloud providers give it. When it's set, it wins over the separate keys above. A secret, because it contains the password. | empty |
| `DB_SOCKET` | A Unix socket instead of host and port. | empty |
| `DB_SSLMODE` | Encrypt the connection: `disable`, `prefer`, `require`, `verify-ca` or `verify-full`. A server on this machine may use any mode. In production a server on another machine defaults to `verify-full`, and `disable` or `prefer` are refused. | empty |
| `DB_SSL_CA` | The path to your provider's CA certificate, for a private CA. | empty |
| `DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD` | An "owner" login used only by `migrate`, `migrate:*` and `db:seed`, so the app's own login owns no table and PostgreSQL row-level security applies to it. Empty: migrations use `DB_USERNAME`. | empty (Docker with PostgreSQL: generated) |
| `DB_MIGRATION_LOCK_TIMEOUT`, `DB_MIGRATION_REPLAY_TIMEOUT` | How long `migrate` waits for another run's lock, and how long replaying the migrations may take (`10s`, `30000` ms or `2min`). | `10s` |
| `DB_STATEMENT_TIMEOUT_MS` | The longest one statement may run on the database server, in milliseconds, unless a query sets its own `timeout(ms)`. `0` means no limit (the app warns about that at start-up). New in 0.5. | `5000` |
| `DB_QUERY_CANCEL`, `DB_MAX_CANCELS` | `true` also stops a cancelled query on the server itself; at most `DB_MAX_CANCELS` (0 to 64) cancels at once per pool. Keep it off behind a connection pooler such as PgBouncer until you've tried it there. New in 0.5. | `false` / `2` |
| `DB_CLIENT_CHECK_INTERVAL_MS` | PostgreSQL 14 or later: how often the server checks that the app is still connected while a statement runs, so a statement whose connection closed stops too. Set `0` behind PgBouncer. New in 0.5.1. | `1000` |
| `DB_RELEASE_CEILING_MS` | The longest a connection waits for a cancelled statement to end before it's closed. Off by default. New in 0.5.1. | empty (`0`, off) |
| `DB_UNSAFE_NO_TLS`, `DB_UNSAFE_PRIVILEGED_ROLE` | Production opt-outs. Leave them empty. | empty |
| `DB_ROOT_PASSWORD` | **Docker only.** The database image needs an administrator password; the app never uses it. **Generated.** | generated |

For more databases at once, declare each one in `config/database.ts` and give it the same keys with its own prefix: `DB_REPORTS_HOST`, `DB_REPORTS_DATABASE`, and so on.

```ini title=".env (a cloud database)"
DB_CONNECTION=pgsql
DB_URL=postgres://my_app_app:<password>@db.example.com:5432/my_app
DB_SSLMODE=verify-full
DB_SSL_CA=storage/certs/provider-ca.pem
```

### Cache, files, sessions and queues

| Key | What it's for | Default in a new app |
|---|---|---|
| `CACHE_STORE` | `file`, `database` or `memory` (one process, for tests). | your answer (`database` by default) |
| `FILESYSTEM_DISK` | The default disk for stored files. | `local` |
| `SESSION_DRIVER`, `SESSION_LIFETIME`, `SESSION_COOKIE` | Where sessions live, how many minutes they last, and the cookie's name. | `file`, `120`, `<name>_session` |
| `QUEUE_CONNECTION` | `sync` runs each job at once; `database` keeps jobs in a table for `node strut queue:work`. | your answer |
| `REDIS_*` | Read only once `@strutvane/redis` is installed (`node strut add redis`). See [Redis](../redis/). | empty or the usual local values |

### Mail

| Key | What it's for | Default in a new app |
|---|---|---|
| `MAIL_MAILER` | How mail is sent: `log` writes it to the log, `smtp` sends it, `array` keeps it in memory for tests. With Docker, `smtp` sends it to Mailpit, a local inbox. | `log` (Docker: `smtp`) |
| `MAIL_URL`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` | Where the mail server is. `MAIL_URL` wins over the separate keys and holds the password. | `127.0.0.1` / `2525` (Docker: `mailpit` / `1025`) |
| `MAIL_ENCRYPTION`, `MAIL_TLS_CA`, `MAIL_ALLOW_PLAINTEXT` | TLS for the mail server. Outside local development, plain text to another machine is refused unless you allow it. | empty |
| `MAIL_LOG_BODIES` | Whether the `log` mailer writes message bodies. Empty: yes in `local`, `development`, `testing` and `test`, no anywhere else (bodies can hold reset links). `true` or `false` wins everywhere. | empty |
| `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | Who mail comes from. An empty name uses `APP_NAME`. | `hello@example.com` |
| `FORWARD_MAILPIT_PORT` | **Docker only.** The port of the Mailpit inbox on your computer. | `8025` |

See [Mail](../mail/) for the rest of the mail keys.

### Docker (local only)

These exist only when you chose **with Docker**. See [Docker](../docker/).

| Key | What it's for | Default in a new app |
|---|---|---|
| `COMPOSE_PROJECT_NAME` | Names your containers, so two projects never touch each other's. | from the project name |
| `STRUT_UID`, `STRUT_GID` | The user the app container runs as on Linux, so files it writes belong to you, not to `root`. Docker Desktop on Windows and macOS maps ownership itself. | `1000` |
| `FORWARD_DB_PORT` | The database's port on your computer, for a GUI client such as TablePlus. | `3306` or `5432` |

### Auth

Which sign-in features are on lives in `config/auth.ts`, which the installer writes from your answers, not in `.env` keys. The only auth key in `.env` is the first admin's address:

| Key | What it's for | Default in a new app |
|---|---|---|
| `SEED_ADMIN_EMAIL` | The first admin's email, used by the admin seeder. | `admin@<name>.test` |

There is **no admin password key**. The first admin's password is never written to any file: the installer shows a generated one once, or you type one. See [Seeding](../seeding/). There is no separate auth secret either: `APP_KEY` is the one root secret.

### AI

| Key | What it's for | Default in a new app |
|---|---|---|
| `AI_PROVIDER` | Written when you chose AI features: the provider you picked. | your choice |
| the provider's key (for example `ANTHROPIC_API_KEY`) | Written **empty**: the installer never asks for it, so it can't end up in your shell history or a CI log. Paste it in yourself. | empty |

Teams aren't a `.env` key: they're switched on in `config/tenancy.ts`. See [Tenancy](../tenancy/).

### Logging

See [Logging](../logging/) for what each one does.

| Key | What it's for | Default |
|---|---|---|
| `LOG_CHANNEL` | Where logs go: `single`, `daily`, `stack`, `stderr`, `stdout`, `slack`, `null`, or a channel you define. | `stack` (the [production Dockerfile](../docker/#the-production-dockerfile) sets `stderr`) |
| `LOG_STACK` | The channels `stack` writes to, comma-separated (`daily,slack`). | `daily` |
| `LOG_LEVEL` | The least important level that's still written. | `info` |
| `LOG_DAILY_DAYS` | How many days of daily files to keep. | `14` |
| `LOG_FORMAT` | `line` (readable) or `json` (one JSON object per line). | `line` (the production Dockerfile sets `json`) |
| `LOG_MAX_FILE_SIZE` | A file grows to this size, then a new part file starts. | `100mb` |
| `LOG_PATH` | The folder for log files. | `storage/logs` |
| `LOG_SLACK_WEBHOOK_URL` | The Slack webhook for the `slack` channel. A secret. | empty |
| `LOG_DEPRECATIONS_CHANNEL` | Where deprecation warnings go. | `null` (discarded) |

### Which secrets are generated

`APP_KEY`, and with Docker `DB_PASSWORD`, `DB_ROOT_PASSWORD` and (PostgreSQL) `DB_MIGRATION_PASSWORD`. Each is written to `.env` only, and always empty in `.env.example`.

## With Docker or without Docker

What `.env` looks like depends on that installer answer:

| | With Docker | Without Docker |
|---|---|---|
| Database host | `DB_HOST=db` (the container's name; only the app container can reach it by that name) | `127.0.0.1` or your server, or a SQLite file |
| Database port on your computer | `FORWARD_DB_PORT` | `DB_PORT` |
| Mail | `MAIL_MAILER=smtp` to Mailpit; inbox at `http://localhost:8025` | `MAIL_MAILER=log` |
| Who reads `.env` | the app container (every `node strut` command runs there) | Node on your computer |

You don't edit the Docker values by hand: the installer writes the values that match the containers it starts. See [Docker](../docker/).

## The files next to `.env`

- **`strutvane.json`** (committed) records every installer answer, defaults included, so `node strut add <name>` later knows what you picked. It **never holds a secret**.
- **`config/ui.ts`** (full-stack apps) names your design (`design: 'crisp'`), the default appearance and the UI languages. See [Designs](../designs/).
- **`.strutvane/`** (committed) holds generated types, metadata and SQL.
- **`.strutvane/local/`** (git-ignored) holds this computer's own state, such as the installer's progress, so `npm run setup` can skip what's done. It holds no secret either.

## Setting a variable for one command

Sometimes you want a different value only once, for example to run a command against the test database. The environment beats `.env`.

macOS / Linux (bash, zsh):

```bash
APP_ENV=testing node strut migrate
```

Windows PowerShell:

```powershell
$env:APP_ENV='testing'; node strut migrate; Remove-Item Env:APP_ENV
```

Windows cmd:

```bat
set APP_ENV=testing && node strut migrate
```

With `APP_ENV=testing`, the database commands use `DB_TEST_DATABASE`. If that would be the same database as `DB_DATABASE`, they refuse with `test_database_required`, so your local data is safe.

## Committing an encrypted `.env.production`

Some teams want production settings in git, encrypted:

```bash
node strut env:encrypt --env production   # writes .env.production.encrypted and prints a new key once
```

On the server, give the key in the `STRUT_ENV_KEY` environment variable and decrypt:

```bash
STRUT_ENV_KEY=base64:… node strut env:decrypt --env production
```

Keep the key somewhere safe outside git, such as your host's secret settings. Anyone with the key and the file can read your production secrets.

## Switching database

To move from SQLite to MySQL later (or the other way around), change the `DB_*` keys in `.env` and run your migrations against the new database:

```ini title=".env"
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=my_app
DB_USERNAME=root
DB_PASSWORD=secret
```

```bash
node strut migrate
```

Your migrations are written once and work on MySQL, MariaDB, PostgreSQL and SQLite. See [Migrations](../migrations/).

## Common mistakes

### The app won't start: "environment variables need attention"

```text
The app can't start: 1 environment variable needs attention.
  - APP_KEY is required (a text value); add it to .env (read in config/app.ts)
```

**Why:** `.env` is missing, or a required key is empty. This happens after `git clone`, because `.env` is never committed.
**Fix:** let setup create it with fresh secrets:

```bash
npm run setup
```

### "must be true or false (got "yes")"

```text
  - APP_DEBUG must be true or false (got "yes") (read in config/app.ts)
```

**Why:** boolean settings accept only `true`, `false`, `1` or `0`.
**Fix:** write `APP_DEBUG=true` in `.env`.

### The server won't start: `invalid_server_limit`

**Why:** one of the `SERVER_*` keys isn't a whole number (for example `SERVER_MAX_CONNECTIONS=1k`).
**Fix:** use a whole number, or `0` to turn that limit off:

```ini title=".env"
SERVER_MAX_CONNECTIONS=1000
```

### Behind a load balancer, links say `http://` and cookies aren't `Secure`

**Why:** `TRUST_PROXY=0`, so the app ignores the proxy's `X-Forwarded-Proto` header and sees a plain `http` request.
**Fix:** set the number of proxies in front of the app:

```ini title=".env"
TRUST_PROXY=1
```

### My change to `.env` didn't do anything

**Why:** the same key is also set in your shell or by your host, and the real environment wins over `.env`.
**Fix:** check where it's set (`echo $APP_ENV` in bash, `$env:APP_ENV` in PowerShell) and remove it there, or change it there.

### I can't find the admin password in `.env`

**Why:** it's never stored in a file. The installer showed it once.
**Fix:** set a new one:

```bash
node strut auth:user:password admin@my-app.test
```

### My database GUI can't connect with `DB_HOST=db`

**Why:** `db` is a name only the containers know. Your computer reaches the database through the forwarded port.
**Fix:** connect your GUI to `127.0.0.1` on the port in `FORWARD_DB_PORT`, with `DB_USERNAME` and `DB_PASSWORD`. Leave `DB_HOST=db` as it is.

## Next steps

- [Docker](../docker/): what the Docker keys do.
- [Logging](../logging/): the `LOG_*` keys in action.
- [Directory Structure](../structure/): where `config/` and everything else lives.
- [Helpers](../helpers/): `config()`, `route()` and friends.
