---
title: "Redis"
description: "Use Redis or Valkey for your app's cache, sessions, locks and rate limits: when you need it, installing @strutvane/redis, connecting with REDIS_URL, running it with Docker or on your own server, and what happens when it goes down."
---

**Redis** is a very fast in-memory data store: it keeps small pieces of data in RAM and answers in well under a millisecond. **Valkey** is its open-source twin (a community fork of Redis that speaks the same protocol), so everything on this page works with either. Apps use Redis for the things that must be fast and shared between servers: the [cache](../cache/), sessions, locks and [rate limits](../rate-limiting/).

You **don't need Redis to start**. A new Strutvane app keeps its cache in its database, and that's a fine choice for a long time. Add Redis when you outgrow it: many servers, or a cache that's hit thousands of times a second.

:::tip[In short]
`node strut add redis` installs `@strutvane/redis` and its settings, but switches nothing on. When your Redis server is ready, set `CACHE_STORE=redis` (and `SESSION_DRIVER=redis` if you like) and `REDIS_URL` in `.env`.
Your code doesn't change: `Cache.remember()` now talks to Redis.
:::

## What you get

- Redis or Valkey for your cache stores, sessions, locks and rate limits.
- Safe key prefixes per app, environment and team, so apps never touch each other's keys.
- Fails fast with a clear 503 while the server is down, instead of hanging.
- In production, a server on another machine needs TLS and a password.

Version 0.2.4 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.3.0 || ^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every app from 0.3 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.

## The smallest example

Add Redis to an existing app:

```bash
node strut add redis
```

**What you'll see:** the package installed, and these changes to your app (the installer is safe to run twice, and `node strut remove redis` undoes it):

- `config/redis.ts` (non-secret settings, read from `.env`), registered in `config/index.ts`;
- the `REDIS_*` keys in `.env` and `.env.example` (secrets left empty, existing values never overwritten);
- `RedisServiceProvider` in `bootstrap/providers.ts`;
- `SESSION_DRIVER=redis` allowed in `config/session.ts`.

It does **not** switch your app to Redis yet, so nothing breaks before your server is ready. Choose it in `.env` when it is:

```ini title=".env"
CACHE_STORE=redis
SESSION_DRIVER=redis
REDIS_URL=redis://127.0.0.1:6379
```

Your code doesn't change: `Cache.remember()` and `Cache.put()` now talk to Redis, and the `throttle` middleware counts in Redis, so a rate limit holds across every server.

## When should you use Redis?

| Situation | Database (default) | Redis |
|---|---|---|
| One server, modest traffic | ✔ simplest, no extra service | not needed |
| Several app servers | works (the database is shared) | ✔ faster, takes load off the database |
| Thousands of cache reads a second | the database becomes busy | ✔ |
| Locks under heavy contention | works | ✔ |
| You can't run another service | ✔ | — |

Rate limits and lockouts already work across servers with the database cache store. Redis makes them cheaper, not more correct.

## What Redis is used for

| Feature | How to turn it on |
|---|---|
| Cache (and the `throttle` rate limits) | `CACHE_STORE=redis`, or a store with `driver: 'redis'` in `config/cache.ts` |
| Sessions | `SESSION_DRIVER=redis` |
| Atomic locks | `RedisLocksToken` from `@strutvane/redis` |
| Rate limits in your own code | `RedisRateLimiterToken` from `@strutvane/redis` |
| Idempotency keys | automatic when the default cache store is a Redis store |

A typical split: the cache on Redis, sessions in the database, so a Redis restart never signs anyone out.

A Redis store sits next to the framework's own stores in `config/cache.ts`:

```ts title="config/cache.ts (excerpt)"
stores: {
  file: { driver: 'file', path: 'storage/framework/cache' },
  database: { driver: 'database' },
  redis: { driver: 'redis', max_value_bytes: 1_048_576 },
  reports: { driver: 'redis', area: 'reports' },    // keys: <prefix>reports:…
},
```

A Redis store takes `driver`, `area` (default `cache`) and `max_value_bytes`. A `redis` store exists even when `config/cache.ts` names none.

:::caution[Not yet available]
Queues on Redis: the framework's queues don't have a Redis driver yet, so keep `QUEUE_CONNECTION=database`. `Cache.lock()` on a Redis store isn't supported yet either (`cache_locks_unsupported`): use `RedisLocksToken` instead. Sentinel, cluster and broadcasting aren't built yet.
:::

## Connecting: `REDIS_URL`

One URL holds everything:

```ini title=".env"
REDIS_URL=redis://127.0.0.1:6379
```

| URL | Meaning |
|---|---|
| `redis://127.0.0.1:6379` | local, no password |
| `redis://:<password>@redis.internal:6379` | with a password (no user name) |
| `redis://app:<password>@redis.internal:6379/2` | user `app`, database number 2 |
| `rediss://app:<password>@redis.example.com:6380` | **TLS** (note the double `s`), for any Redis reached over a network you don't control |

Or use separate keys instead of the URL: `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_DB` and `REDIS_TLS`. The URL wins when both are set.

Passwords go only in `.env` or your host's secret settings, never in `config/redis.ts` and never in `.env.example`: `password` and `url` are refused in `config/redis.ts`, because the config is cached and easy to print. TLS always checks the server's certificate; there's no switch to turn that off. Logs never show the password.

### Production rules

When `APP_ENV=production` and Redis is on **another machine**, the app won't start (`invalid_redis_config`) until you choose:

- TLS explicitly: `rediss://`, or `REDIS_TLS=true` (or `REDIS_TLS=false` to accept plain text on purpose);
- and a password, `REDIS_PASSWORD` (or `REDIS_ALLOW_NO_PASSWORD=true` when the server is protected another way).

**Why:** a cache can hold sessions and personal data. Sending them in plain text, or to a Redis anyone can connect to, should never happen by accident.

### The key prefix

Every key Strutvane writes starts with a prefix, `<app>:<environment>:` by default (from `APP_NAME` and `APP_ENV`, such as `my_blog:production:`). **Why:** several apps, or your staging and production, may share one Redis, and the prefix keeps their keys apart, so one app's flush never touches another's.

```ini title=".env"
REDIS_PREFIX=blog:production:
```

A custom prefix must have exactly two parts, each ending with `:`. In production, an app without `APP_NAME` is refused rather than share a generic prefix.

## Using Redis directly

Most apps never talk to Redis directly: the cache and session drivers do. For locks and rate limits in your own code, ask the container:

```ts title="app/services/reports.ts"
import { app } from '@strutvane/framework'
import { RedisLocksToken, RedisRateLimiterToken } from '@strutvane/redis'

// Atomic locks: owner tokens, safe release, expiry if the holder crashes.
await app().make(RedisLocksToken).create('reports:build', 120).block(10, () => buildReports())

// A rate limit in your own code (fixed or sliding window).
const limit = await app().make(RedisRateLimiterToken).hit(`export:${userId}`, {
  max: 5,
  windowSeconds: 3600,
  algorithm: 'sliding',
})
```

**What you'll see:** `limit.allowed` is `true` for the first five exports in an hour, then `false`, with `limit.retryAfterSeconds` telling you how long to wait.

### Keys and teams

Every key is `<prefix><area>:<key>`. A team scope adds `t:<team id>:`, so one customer's cached data can never be read by another. Team ids may only contain letters, digits, `_` and `-`, so a team id can't reach into another team's keys. Flushes match the prefix literally and never use `FLUSHDB`.

:::danger[Keys you build yourself need the team too]
The cache scopes keys to the current team for you. When you build your own key names (for a lock or a rate limit), put the team in the key yourself (`leaderboard:${teamId}`), or one customer could see another's numbers.
:::

## Running Redis or Valkey

### With Docker (local development)

Add a Redis or Valkey service to your local, git-ignored `docker/compose.yaml` and start it with the rest:

```bash
docker compose --env-file .env -f docker/compose.yaml up -d
```

Bind its port to `127.0.0.1` only, so nothing outside your computer can reach it.

### Without Docker (your own machine)

Run Redis or Valkey yourself and point `REDIS_URL` at it:

**macOS:**

```bash
brew install valkey
brew services start valkey
```

**Linux (Debian, Ubuntu):**

```bash
sudo apt install redis-server
sudo systemctl enable --now redis-server
```

**Windows:** Redis and Valkey don't ship native Windows builds. Use Docker, or install it inside **WSL2** with the Linux commands above; `redis://127.0.0.1:6379` then works from Windows too.

You need Redis 6.2 or newer, or Valkey 7.2 or newer.

### In production

Use a managed Redis or Valkey from your cloud (or run your own), and:

1. Turn on **TLS** and a **password**, and use `rediss://` in `REDIS_URL`.
2. Keep it on a private network; never expose port 6379 to the internet.
3. For a pure cache instance, eviction (`allkeys-lru`) is fine: losing a cached value only costs a recomputation. If you keep sessions there, prefer `noeviction` and persistence, so nobody is signed out under memory pressure.

## Health and failures

What users and you see when Redis is unreachable:

| Situation | What happens |
|---|---|
| Redis is down | Commands fail fast with **503** `redis_unavailable`; nothing piles up in memory. After a failed connect, new attempts wait a second, so a dead server isn't hammered |
| Wrong password or missing permission | Also `redis_unavailable` (fail closed), logged as `redis.access_denied` |
| `lock.block()` runs out of time | 503 `lock_timeout` |
| Redis comes back | The connection recovers by itself |

Since redis 0.2.2, a `redis_unavailable` or `lock_timeout` problem carries its friendly detail as well as its title (for `redis_unavailable`: "The server is busy. Please try again in a moment."): the provider adds the package's English message catalog to the app at boot. The cause (host, port, the server's reply) stays in the log.

The connection also has a `health()` check (`RedisConnectionToken`), for readiness probes. Errors are logged with the reason, never the password.

## Testing

Your app's tests don't need Redis: keep `CACHE_STORE` on a store without an extra service in your test environment. When you want to test against a real Redis (for example your own lock code), point `REDIS_URL` at a separate database number (`redis://127.0.0.1:6379/15`).

## Common mistakes

### "connect ECONNREFUSED 127.0.0.1:6379"

```text
Error: connect ECONNREFUSED 127.0.0.1:6379
```

**Why:** Redis isn't running, or it runs in Docker and the container is stopped. Requests then answer 503 `redis_unavailable`.

**Fix:** start it (with Docker, `docker compose --env-file .env -f docker/compose.yaml up -d`; without Docker, see above).

### The app won't start in production: `invalid_redis_config`

**Why:** Redis is on another machine, and TLS or a password wasn't chosen explicitly.

**Fix:** use `rediss://` (or `REDIS_TLS=true`) and set `REDIS_PASSWORD`. See [Production rules](#production-rules).

### "NOAUTH Authentication required"

**Why:** the server has a password and `REDIS_URL` doesn't. Strutvane answers `redis_unavailable` and logs `redis.access_denied`.

**Fix:** `REDIS_URL=redis://:your-password@host:6379` (or `rediss://` with TLS).

### `Cache.lock()` throws `cache_locks_unsupported`

**Why:** locks through the cache aren't built for Redis stores yet.

**Fix:** use `app().make(RedisLocksToken).create(name, seconds)` instead.

### Everyone was signed out after Redis restarted

**Why:** sessions were on a Redis without persistence, or it evicted them.

**Fix:** keep sessions in the database (leave `SESSION_DRIVER` unset), or turn on Redis persistence and `noeviction`.

### My cached values disappeared after upgrading the package

**Why:** the default prefix changed in `@strutvane/redis` 0.2.0 (it's now `<app>:<environment>:`), so the app no longer sees its old keys. Caches refill, and users with Redis sessions sign in once more.

**Fix:** nothing to do; the old keys expire on their own. To remove them sooner, delete `<old prefix>*` with `SCAN` and `UNLINK`, never `FLUSHDB` on a shared server.

## Next steps

- [Cache](../cache/): the cache API that Redis can store.
- [Rate Limiting](../rate-limiting/): limits that use the cache store.
- [Queues](../queues/): background jobs (on the database for now).
- [@strutvane/redis](../packages/redis/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.2.4 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.2.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.2.2 (2026-12-22)

- A `redis_unavailable` or `lock_timeout` problem carries its friendly message ("The server is busy. Please try again in a moment."), not only a title.

### 0.2.1 (2026-12-13)

- Works with framework 0.5 as well. Nothing else changed.

### 0.2.0 (2026-12-07)

- Works with framework 0.3 and 0.4, and adds its cache driver without replacing the framework's own cache stores.
- **Key prefix changed:** keys start with your app name and environment. After upgrading, caches refill and people whose session was in Redis sign in once more.
- In production, Redis on another machine needs TLS and a password (or an explicit opt-out).

### Earlier previews (2026-11-20 and 2026-11-25)

- `0.2.0-next.0` and `0.2.0-next.1` were the first previews. Use 0.2.0 or later.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-redis/blob/main/CHANGELOG.md).
