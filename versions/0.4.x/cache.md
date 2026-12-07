---
title: "Cache"
description: "Keep the result of slow work for a while so the next request is fast, with file, database and memory stores, tags, locks, stale-while-revalidate and rate limiters, always kept apart per team."
---

A **cache** is a place to keep the answer to a slow question for a while, so the next person who asks gets it at once. "How many published posts are there?" takes a database query. "Today's exchange rate" takes a call to a partner's API. You work it out once, keep it for, say, ten minutes, and hand out the kept copy until it **expires** (runs out of time).

The cache is part of `@strutvane/framework`. Where the copies live is called the **store**. Three stores are built in: `file`, `database` and `memory`. You use them all through one `Cache` object, so switching stores never changes your code.

:::tip[In short]
`await Cache.remember('key', 600, () => slowWork())` works something out once and hands out the kept copy for 10 minutes.
Every key belongs to the current team automatically, values are plain JSON, and the ttl is always in seconds (or a `Date`).
:::

## The smallest example

Count the published posts, but ask the database only once every ten minutes:

```ts title="app/http/controllers/stats.controller.ts"
import type { HttpContext } from '@strutvane/framework'
import { Cache } from '@strutvane/framework/facades'
import { Post } from '../../models/post.ts'

export class StatsController {
  async show(ctx: HttpContext): Promise<Response> {
    const published = await Cache.remember('posts:published-count', 600, () =>
      Post.query().where('status', 'published').count(),
    )
    return ctx.json({ published })
  }
}
```

**What you'll see:** the first request runs the query and answers:

```json
{ "published": 128 }
```

For the next 600 seconds (10 minutes), every request gets the same number without touching the `posts` table. After that the copy expires, and the next request runs the query again.

`remember` does three things in one call. It looks for the key. If the key is there (a **cache hit**), it returns the value and your function doesn't run. If it's missing (a **cache miss**), it runs your function, stores the result and returns it.

## Configuring the stores

A new app has `config/cache.ts`. It names each store and picks the default one from `CACHE_STORE` in `.env`:

```ts title="config/cache.ts"
import { type CacheConfig, defineConfig } from '@strutvane/framework'

export default defineConfig(
  (env) =>
    ({
      /** The store `Cache` uses when none is named. */
      default: env.string('CACHE_STORE', 'file'),
      stores: {
        file: { driver: 'file', path: 'storage/framework/cache' },
        database: { driver: 'database' },
        memory: { driver: 'memory' },
      },
    }) satisfies CacheConfig,
)
```

| Store | Where the copies live | Shared by | Good for |
|---|---|---|---|
| `file` | files in `storage/framework/cache` | every process on **one machine** | one server; the starter's fallback |
| `database` | the `cache` and `cache_locks` tables | **every server** of the app | several servers, or no writable disk |
| `memory` | the running process's memory | **one process** only, gone on restart | tests |

The skeleton's `.env.example` has `CACHE_STORE=file`. When you create an app with `npm create strutvane@latest` and keep the default answer to "Cache, queue and sessions?" (**database**), the installer writes `CACHE_STORE=database` and creates the cache tables for you.

A bad config stops the app at boot with a friendly error (an unknown driver, a `default` that names no store, a bad table name), instead of failing on the first cache call.

### Setting up the database store

The `database` store needs two tables. Create their migration once, then migrate:

```bash
node strut cache:table
node strut migrate
```

**What you'll see:**

```text
✔ Created database/migrations/2026_12_06_101500_create_cache_tables.ts.
Run node strut migrate, then use a store with driver "database".
```

Then set `CACHE_STORE=database` in `.env`. It works on SQLite, PostgreSQL, MySQL and MariaDB.

Both tables are **internal**: they never get a generated API, admin screen or sidebar entry. That holds for the table names you set in `config/cache.ts` too, even when you renamed them, and even for a migration written before the tables were marked internal. To know those names, `node strut migrate` reads `config/cache.ts` the same way the app does, so a config file that throws stops `migrate` with `config_file_unreadable`, naming the file.

A few things worth knowing about the database store:

- **Keys are stored as SHA-256 digests**, so MySQL's case- and accent-insensitive collations can't make two keys collide.
- **It joins your transactions.** Inside `transaction(…)` on the same connection, cache writes commit or roll back with your data. Take locks *before* you open a transaction.
- **Expiry uses each server's clock.** Keep your servers' clocks in sync (NTP).
- **There is no row-level security on the cache table.** Every team's entries share one table, kept apart by the cache itself. Anyone with raw SQL access to the database can read them all, so keep very sensitive values (tokens, personal data) out of it.

### Store settings

Every store can take these extra keys:

| Key | Stores | Default | What it does |
|---|---|---|---|
| `max_value_bytes` | all | `1048576` (1 MiB) | the largest value (as JSON) the store keeps; at most 16 MiB on `database`, 64 MiB elsewhere |
| `prune_odds` | `file`, `database` | `100` | about one write in this many also deletes expired entries; `0` turns it off |
| `prune_limit` | `file`, `database` | `100` | how many expired entries that clean-up deletes at most |
| `path` | `file` | `storage/framework/cache` | the folder |
| `table`, `lock_table` | `database` | `cache`, `cache_locks` | the table names (edit the migration from `cache:table` to match) |

```ts title="config/cache.ts"
// the rest of the file is unchanged
stores: {
  file: { driver: 'file', path: 'storage/framework/cache', prune_odds: 50 },
  database: { driver: 'database', max_value_bytes: 262_144 },
  memory: { driver: 'memory' },
},
```

**Why pruning exists:** the file and database stores keep an expired entry until something removes it, and keys can come from visitors (rate limits carry the client's address). Without a clean-up, the cache could grow without end.

### Redis

Redis isn't built into the framework. A package can add a store driver, and `@strutvane/redis` is the package meant to add a `redis` one. Every feature on this page works on a package store too. See [Redis](../redis/) and [@strutvane/redis](../packages/redis/) for its current status and setup.

## Reading and writing

These are the everyday calls. All of them return a `Promise`.

```ts title="app/services/exchange-rates.ts"
import { Cache } from '@strutvane/framework/facades'

// Store a value for 1 hour (3,600 seconds).
await Cache.put('rates:eur-usd', 1.0842, 3600)

// Read it. A missing or expired key gives undefined.
const rate = await Cache.get('rates:eur-usd')             // → 1.0842

// Read with a fallback for a miss. A function is called only on a miss.
const gbp = await Cache.get('rates:gbp-usd', 1.27)         // → 1.27
const jpy = await Cache.get('rates:jpy-usd', () => 0.0067) // → 0.0067

// Is it there?
await Cache.has('rates:eur-usd')                           // → true
await Cache.missing('rates:eur-usd')                       // → false

// Seconds until it expires (undefined: missing, or kept forever).
await Cache.ttl('rates:eur-usd')                           // → 3600

// Delete one key. true when something was removed.
await Cache.forget('rates:eur-usd')                        // → true
```

**What you'll see:** the values in the comments.

`get` returns `unknown`, because the cache can't know what's stored under a key. Check the type before you use it:

```ts title="app/services/exchange-rates.ts"
import { Cache } from '@strutvane/framework/facades'

const cached = await Cache.get('rates:eur-usd')
const rate = typeof cached === 'number' ? cached : await fetchRate('EUR', 'USD')

async function fetchRate(from: string, to: string): Promise<number> {
  // call your rates provider here
  return 1.08
}
```

`remember` doesn't have this problem: its result has your function's type.

### How long: the ttl

The **ttl** ("time to live") is how long an entry is kept:

- a number of **seconds**: `Cache.put('k', v, 300)` is five minutes;
- a `Date`: `Cache.put('k', v, new Date('2026-12-31T23:59:59Z'))` keeps it until then;
- nothing: `Cache.put('k', v)` keeps it until you forget it;
- `0` or less, or a past `Date`: the key is **removed**.

### Several keys at once

```ts title="app/services/exchange-rates.ts"
import { Cache } from '@strutvane/framework/facades'

await Cache.putMany({ 'rates:eur-usd': 1.0842, 'rates:gbp-usd': 1.2701 }, 3600)

const rates = await Cache.many(['rates:eur-usd', 'rates:gbp-usd', 'rates:chf-usd'])
// → { 'rates:eur-usd': 1.0842, 'rates:gbp-usd': 1.2701, 'rates:chf-usd': undefined }
```

### `remember`: the one you'll use most

Use `remember` whenever you want "work it out, then keep it". It's shorter than `get` plus `put`, and it can't forget to store the result.

```ts title="app/services/post-stats.ts"
import { Cache } from '@strutvane/framework/facades'
import { Post } from '../models/post.ts'

/** The five newest published posts, refreshed every 5 minutes. */
export function topPosts(): Promise<{ title: string; slug: string }[]> {
  return Cache.remember('posts:top-5', 300, async () => {
    const posts = await Post.query()
      .where('status', 'published')
      .orderBy('created_at', 'desc')
      .limit(5)
      .get()
    // Keep only what the page needs: smaller entries, and plain data that survives JSON.
    return posts.map((post) => ({ title: post.title, slug: post.slug }))
  })
}
```

**What you'll see:**

```json
[
  { "title": "Hello world", "slug": "hello-world" },
  { "title": "Release notes", "slug": "release-notes" }
]
```

If your function throws, nothing is stored and the error reaches your code, so the next call tries again. If it returns `undefined`, the value is returned but not stored.

`rememberForever(key, fn)` is the same with no expiry.

### Keeping a value until you remove it

`forever` keeps a value with no expiry. Use it for things that change only when you change them, and `forget` them when you do:

```ts title="app/services/settings.ts"
import { Cache } from '@strutvane/framework/facades'

await Cache.forever('settings:homepage-banner', 'Spring sale: 20% off')
// …later, when an admin edits the banner:
await Cache.forget('settings:homepage-banner')
```

### Only if it isn't there yet: `add`

`add` stores a value only when the key is missing, and tells you whether it did. The check and the write are one **atomic** step in the store (nothing can happen in between), so two servers can't both win:

```ts title="app/services/welcome.ts"
import { Cache } from '@strutvane/framework/facades'

export async function sendWelcomeOnce(userId: string): Promise<void> {
  if (await Cache.add(`welcome-sent:${userId}`, true, 86_400)) {
    // only the first caller in 24 hours gets here
  }
}
```

### Counters: `increment` and `decrement`

```ts title="app/services/visits.ts"
import { Cache } from '@strutvane/framework/facades'

await Cache.increment('visits:today')          // → 1
await Cache.increment('visits:today', 5)       // → 6
await Cache.decrement('visits:today')          // → 5
await Cache.increment('downloads', 1, 3600)    // a new counter gets a 1-hour ttl
```

Counters are atomic in every built-in store. A new counter gets the ttl you pass; an existing one keeps its expiry.

### Read once, then delete: `pull`

`pull` returns the value and removes it. When several requests pull the same key at the same moment, **only one** gets the value; the others get the fallback. That makes it safe for one-time values such as an invite code:

```ts title="app/services/invites.ts"
import { Cache } from '@strutvane/framework/facades'

const invite = await Cache.pull('invite:4f2a9c') // → the value, or undefined if used already
```

### Emptying the whole cache

`Cache.flush()` removes every entry of the current scope. Inside a team's request that is **that team's entries only**. Outside any team (a console command, a job without a tenant) it empties the whole store.

## Values are JSON

Every value is stored as JSON. You can cache `null`, booleans, finite numbers, strings, arrays and plain objects. A `Date` is stored as its ISO text, so it comes back as a string.

Anything JSON would quietly change is **refused** instead of stored: functions, `BigInt`, `NaN` and `Infinity`, a `Map` or `Set`, instances of your own classes (unless they have a `toJSON()` method), `undefined` inside an array, and objects that refer to themselves. Keys like `__proto__` are refused too, so a cached value can never be used to tamper with your objects.

```ts title="app/services/tags.ts"
import { Cache } from '@strutvane/framework/facades'

await Cache.put('tags:popular', new Map([['news', 12]]), 600)
```

**What you'll see:**

```text
CacheError: The cache value (value) is a class instance (a Map, Set, or your own class); store a plain object instead, or give the class a toJSON() method. Cache values are JSON: null, booleans, finite numbers, strings, arrays and plain objects.
```

Its `code` is `cache_value_not_serializable`. Store `{ news: 12 }` instead.

Models have a `toJSON()` method, so a `Post` *can* be cached. It comes back as a plain object without methods (and without hidden columns), not as a `Post`. Cache the plain fields you need instead.

### Size and key limits

| Problem | Error code | Fix |
|---|---|---|
| The value is bigger than the store's `max_value_bytes` | `cache_value_too_large` | cache a smaller piece (ids instead of whole records), or raise `max_value_bytes` |
| The key is empty, longer than 1,024 bytes, has a NUL character or a broken emoji (a lone UTF-16 surrogate) | `cache_key_invalid` | use a short key such as `posts:42:summary`; hash long inputs (a search query) into the key |
| The key starts with `__sv:` | `cache_key_invalid` | that prefix is reserved for the framework; rename the key |
| The ttl isn't a number of seconds or a valid `Date` | `cache_ttl_invalid` | pass seconds, a `Date`, or nothing |

Each error is a `CacheError` with a stable `code` and a `hint` that says how to fix it. These are programming mistakes, so if one reaches a request it becomes a 500.

## Every key is per team

When your app has **teams** (each customer company is a team; see [Tenancy](../tenancy/)), every request runs for one team, and the cache puts every key, tag and lock in that team's space. Alice in team Acme and Bob in team Globex can both call `Cache.remember('posts:published-count', …)` and get **two separate entries**:

```text
Acme   → posts:published-count = 128
Globex → posts:published-count = 3
```

You never write a prefix yourself, and there's no option to forget it. **Why:** a cached number is data. If the key weren't per team, Globex could see Acme's count on its dashboard, a leak no policy would catch, because the database was never asked.

The same rule holds inside `runWithTenant(id, …)` from `@strutvane/framework/database`. A team id that is a UUID is lowercased first, so `0190A6C2-…` and `0190a6c2-…` share one space.

### Data every team shares: `Cache.global()`

Some data really is the same for everyone: a list of countries, exchange rates, feature flags. `Cache.global()` addresses app-wide entries, even inside a team's request:

```ts title="app/services/countries.ts"
import { Cache } from '@strutvane/framework/facades'

export function countries(): Promise<string[]> {
  return Cache.global().rememberForever('countries', async () => ['India', 'Germany', 'Brazil'])
}
```

Use it only for data that doesn't belong to any team.

### One team from a job or command: `Cache.forTenant(id)`

Queued jobs, console commands and the scheduler run outside any request, so they name the team:

```ts title="app/jobs/refresh-dashboard.ts"
import { Cache } from '@strutvane/framework/facades'

export async function refreshDashboard(tenantId: string): Promise<void> {
  await Cache.forTenant(tenantId).forget('dashboard')
}
```

Inside a request, `forTenant` accepts **only the request's own team**. Any other id is refused with `cache_tenant_conflict`. **Why:** a team id taken from a URL, a header or a form field must never reach another team's cache.

Trusted code that has already checked access to the other team, such as a platform admin screen, says so visibly:

```ts title="app/http/controllers/admin/tenant-cache.controller.ts"
import type { HttpContext } from '@strutvane/framework'
import { Cache } from '@strutvane/framework/facades'

export class TenantCacheController {
  // POST /admin/tenants/{tenant}/clear-dashboard
  // Your policy has already authorized this platform admin for the target team.
  async clearDashboard(ctx: HttpContext): Promise<Response> {
    const targetTenantId = ctx.params['tenant'] ?? ''
    await Cache.forTenant(targetTenantId, { crossTenant: true }).forget('dashboard')
    return ctx.json({ cleared: true })
  }
}
```

Never pass `{ crossTenant: true }` only because an id came from the request.

:::danger[Per user, too, when the answer depends on who asks]
The team space keeps **customers** apart. It does **not** keep two users of the same team apart. If the answer depends on what the user may see (Alice sees her drafts, Bob doesn't), put the user in the key, or don't cache it.

```ts title="app/services/my-drafts.ts"
import { Cache } from '@strutvane/framework/facades'
import { Post } from '../models/post.ts'

export function draftCount(userId: string): Promise<number> {
  // The user id is part of the key, so Bob never gets Alice's number.
  return Cache.remember(`posts:draft-count:user:${userId}`, 60, () =>
    Post.query().where('status', 'draft').where('author_id', userId).count(),
  )
}
```
:::

## Tags: forgetting a group of keys at once

A **tag** is a label you put on cache entries so you can invalidate all of them together. Tag every post-related entry with `posts`, and when a post changes you flush the tag instead of remembering every key you ever used.

```ts title="app/services/post-stats.ts"
import { Cache } from '@strutvane/framework/facades'
import { Post } from '../models/post.ts'

export function publishedCount(): Promise<number> {
  return Cache.tags(['posts']).remember('published-count', 600, () =>
    Post.query().where('status', 'published').count(),
  )
}

export function countByAuthor(authorId: string): Promise<number> {
  return Cache.tags(['posts', 'authors']).remember(`count-by-author:${authorId}`, 600, () =>
    Post.query().where('author_id', authorId).count(),
  )
}
```

When a post is published, flush everything tagged `posts`:

```ts title="app/services/publish-post.ts"
import { Cache } from '@strutvane/framework/facades'

// after the post was saved:
await Cache.tags(['posts']).flush()
```

**What you'll see:** the next call to `publishedCount()` or `countByAuthor()` runs its query again. Entries tagged only `authors` are kept.

Rules worth knowing:

- **Read with the same tags you wrote with** (in any order). `Cache.tags(['posts']).get('count-by-author:7')` won't find an entry stored under `['posts', 'authors']`.
- Flushing makes entries unreachable at once, on every store. The old entries stay until they expire.
- Tags are per team too: flushing `posts` in Acme leaves Globex's cache alone.
- Tag names are 1 to 256 bytes of text; an empty list or a bad name is `cache_tag_invalid`.

## Locks: only one at a time

A **lock** is a "this is mine for now" flag in the cache, so two processes don't do the same work at the same moment. Typical uses: building a monthly report once, importing a file, reserving stock.

The shortest form runs your function only if it gets the lock, and always releases it afterwards:

```ts title="app/services/monthly-report.ts"
import { Cache } from '@strutvane/framework/facades'

export async function refreshMonthlyReport(): Promise<'done' | 'busy'> {
  // Hold the lock for at most 120 seconds, even if this process crashes.
  const result = await Cache.lock('reports:monthly', 120).get(async () => {
    await buildMonthlyReport()
    return 'done' as const
  })
  return result === false ? 'busy' : result
}

async function buildMonthlyReport(): Promise<void> {
  // the slow work
}
```

**What you'll see:** the first caller gets `'done'`. A second caller while the first is still working gets `'busy'` straight away.

The number (120) is the lock's **lifetime** in seconds, and it's required. If the process holding the lock crashes, the lock frees itself after that time, so a crash never blocks the work forever. Pick a lifetime longer than the work normally takes.

### Taking and releasing it yourself

Without a function, `get()` returns `true` when you got the lock. Release it in a `finally` block:

```ts title="app/services/import.ts"
import { Cache } from '@strutvane/framework/facades'

const lock = Cache.lock('import:customers', 300)
if (await lock.get()) {
  try {
    // import the file
  } finally {
    await lock.release()
  }
}
```

Each lock has a random **owner** token. Only the owner can `release()` it (it returns `false` otherwise), so a process whose lock already expired can't free someone else's.

### Waiting for a lock instead of giving up

Sometimes the second caller should wait its turn. `block(seconds)` retries every 250 ms for up to that long:

```ts title="app/services/stock.ts"
import { Cache } from '@strutvane/framework/facades'

export async function reserveStock(sku: string, quantity: number): Promise<void> {
  await Cache.lock(`stock:${sku}`, 10).block(5, async () => {
    // Only one reservation for this SKU runs at a time.
    await decrementStock(sku, quantity)
  })
}

async function decrementStock(sku: string, quantity: number): Promise<void> {
  // your database update here
}
```

**What you'll see:** reservations for the same SKU run one after the other. If the lock is still taken after 5 seconds, `block` throws a `LockTimeoutError` (code `cache_lock_timeout`):

```text
LockTimeoutError: The lock "stock:ABC-123" was still taken after waiting 5 s. Wait longer, retry later (a queued job can release itself), or check that holders release the lock in a finally block.
```

`betweenAttempts(ms)` changes the 250 ms pause: `Cache.lock('import', 60).betweenAttempts(50).block(2)`.

### Releasing from another process

A lock can be taken in one place and released in another, for example in a queued job. Pass the owner token along and rebuild the lock with `restoreLock`:

```ts title="app/services/import.ts"
import { Cache } from '@strutvane/framework/facades'

// where the work starts:
const lock = Cache.lock('import:customers', 600)
if (await lock.get()) {
  const owner = lock.owner // hand this to the job
}

// in the job, when it's done:
export async function finishImport(owner: string): Promise<void> {
  await Cache.restoreLock('import:customers', owner).release()
}
```

`forceRelease()` frees a lock whoever holds it, for an operator unsticking a lock by hand. `isOwnedByCurrentProcess()` and `currentOwner()` tell you who holds it.

:::note[Which stores have locks]
The `memory` (one process), `file` (one machine) and `database` (every server) stores have locks. For locks across several servers, use the database store. A store without atomic locks refuses with `cache_locks_unsupported` instead of faking them.
:::

## Stale-while-revalidate: `flexible`

With `remember`, the request that arrives right after the entry expires pays the full price of working it out again. **Stale-while-revalidate** avoids that: for a while after the value goes **stale** (old but still usable), callers get the old value at once, and the framework refreshes it in the background.

```ts title="app/services/dashboard.ts"
import { Cache } from '@strutvane/framework/facades'
import { Post } from '../models/post.ts'

export function publishedCount(): Promise<number> {
  // Fresh for 60 s. From 60 s to 300 s: serve the old value, refresh in the background.
  // After 300 s, or when missing: work it out before answering, like remember().
  return Cache.flexible('posts:published-count', [60, 300], () =>
    Post.query().where('status', 'published').count(),
  )
}
```

| Age of the entry | What the caller gets | What happens behind |
|---|---|---|
| under 60 s | the cached value | nothing |
| 60 to 300 s | the cached (stale) value, at once | one background refresh at a time |
| over 300 s, or missing | the new value | worked out now |

The two numbers must satisfy `0 < fresh < stale`, otherwise you get `cache_ttl_invalid`. If a background refresh fails, the stale value keeps being served and a warning (`cache.flexible.refresh_failed`) is logged. In tests, `await Cache.settle()` waits for background refreshes to finish.

## Rate limiting in your own code: `RateLimiter`

A **rate limiter** counts how often something happens in a time window and says no once the limit is reached. The `throttle` middleware covers routes ([Rate limiting](../rate-limiting/)). For limits inside your own code, use the `RateLimiter` class on top of a cache store:

```ts title="app/services/messages.ts"
import { RateLimiter } from '@strutvane/framework'
import { Cache } from '@strutvane/framework/facades'

export async function sendMessage(userId: string, text: string): Promise<'sent' | 'slow down'> {
  const limiter = new RateLimiter(Cache.store())
  // At most 5 messages per user per 60 seconds.
  const sent = await limiter.attempt(`send-message:${userId}`, 5, () => deliver(text), 60)
  return sent === false ? 'slow down' : 'sent'
}

async function deliver(text: string): Promise<void> {
  // send it
}
```

**What you'll see:** the first five calls in a minute return `'sent'`; the sixth returns `'slow down'`.

| Method | What it does |
|---|---|
| `attempt(key, max, fn, decaySeconds = 60)` | counts one attempt, then runs `fn` if the count is within `max`; `false` when limited |
| `hit(key, decaySeconds = 60, amount = 1)` | counts and returns the new count |
| `attempts(key)` | the count in the current window |
| `tooManyAttempts(key, max)` | `true` once the count reached `max` |
| `remaining(key, max)` | attempts left |
| `availableIn(key)` | seconds until the window ends |
| `clear(key)` | forget the count (after a successful sign-in, say) |

`attempt` counts first and compares afterwards, so a burst of parallel requests can't slip past the limit. Counters are **global**: a user's limit holds whatever team the request runs for. For a per-team quota, use `limiter.forTenant(tenantId)` (same rules as `Cache.forTenant`). Windows are fixed: the first hit starts the window.

## Choosing a different store for one call

`Cache` uses the default store. `Cache.store(name)` gives you another one, with every method on this page:

```ts title="app/services/report-cache.ts"
import { Cache } from '@strutvane/framework/facades'

// Shared by every server, even when the default store is "file".
await Cache.store('database').put('reports:active-users', 42, 300)
await Cache.store('database').lock('reports:nightly', 600).get(() => buildNightly())

async function buildNightly(): Promise<void> {
  // the slow work
}
```

## The cache commands

```bash
node strut cache:clear                      # every app-wide entry in the default store
node strut cache:clear --store=database     # another store
node strut cache:clear --tags=posts,authors # only items stored under these tags
node strut cache:clear --tenant=acme        # only one team's entries
node strut cache:forget posts:top-5         # one key (also takes --store and --tenant)
node strut cache:table                      # the migration for the database store
node strut cache:prune-stale                # delete expired entries and locks
```

**What you'll see** for `cache:clear` and `cache:forget`:

```text
✔ Application cache cleared (the "file" store).
✔ Removed "posts:top-5" from the "file" store.
```

Things to know:

- **Commands run outside any team.** Without `--tenant`, `--tags` flushes the app-wide tags, and the command reminds you of that.
- **`cache:clear` is guarded.** It also resets rate-limit counters, so unless `APP_ENV` is `local`, `test`, `testing` or `development`, it needs `--force --i-understand`.
- **The `memory` store lives inside each running process.** The command says so; restart the app to empty it there.
- **`cache:table`** refuses to write a second migration unless you pass `--force`.

### Schedule the clean-up

The file and database stores remove some expired entries as they write, but `cache:prune-stale` removes all of them, locks included. Run it daily with the [scheduler](../scheduling/). A new app has no `routes/console.ts`: create it, and register it in `bootstrap/app.ts` with `.withSchedule(schedule)` as the Scheduling page shows.

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule.command('cache:prune-stale').daily().onOneServer()
})
```

**What you'll see** when it runs:

```text
✔ Pruned 42 expired entries from the "file" store.
```

## Testing code that uses the cache

In feature tests, use the `memory` store so each test run starts empty and nothing touches the disk. The real environment wins over `.env`, so set it before the app boots, next to the starter test's `APP_ENV`:

```ts title="tests/feature/stats.test.ts"
import { afterAll, beforeAll, expect, it } from 'vitest'
import app from '../../bootstrap/app.ts'
import { migrateTestDatabase } from '../support/test-database.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['CACHE_STORE'] = 'memory'
  await migrateTestDatabase()
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

// GET /api/stats is the StatsController from the first example, routed in routes/api.ts.
it('serves the published count', async () => {
  const response = await app.handle(new Request('http://localhost/api/stats'))
  expect(response.status).toBe(200)
})
```

For unit tests, build a cache with a **test clock** (a clock you move forward yourself), so you can check expiry without waiting:

```ts title="tests/unit/cache-expiry.test.ts"
import { CacheRepository, MemoryCacheStore } from '@strutvane/framework'
import { createTestClock } from '@strutvane/framework/core'
import { expect, it } from 'vitest'

it('forgets a value after its ttl', async () => {
  const clock = createTestClock()
  const cache = new CacheRepository({ store: new MemoryCacheStore({ clock }), clock })

  await cache.put('posts:top-5', ['hello-world'], 60)
  expect(await cache.get('posts:top-5')).toEqual(['hello-world'])

  clock.advance(61_000) // 61 seconds later
  expect(await cache.get('posts:top-5')).toBeUndefined()
})
```

See [Testing](../testing/) for the rest of the test setup.

## With Docker or without Docker

- **`file` store:** the files live in `storage/framework/cache` inside the app's folder (or container). With several app containers, each has its own files, so use the database store.
- **`database` store:** works the same everywhere: the tables live in your app's database (MySQL, MariaDB, PostgreSQL or SQLite).
- **Commands** such as `node strut cache:clear` are typed the same way in both setups.

## Common mistakes

### Alice sees a number that belongs to Bob

**Why:** the team space keeps **teams** apart, not users. A value that depends on the user was cached under a key without the user in it.

**Fix:** put the user (or anything else the answer depends on) in the key, or don't cache it:

```ts
Cache.remember(`posts:draft-count:user:${user.id}`, 60, () => countDrafts(user.id))
```

### My change doesn't show up

**Why:** the old value is still cached until it expires.

**Fix:** forget the key, or flush its tag, right after you change the data:

```ts
await Cache.tags(['posts']).flush()
```

Or, from the terminal: `node strut cache:forget posts:top-5`.

### I get `cache_value_not_serializable`

```text
CacheError: The cache value (value) is a class instance (a Map, Set, or your own class); store a plain object instead, or give the class a toJSON() method. Cache values are JSON: null, booleans, finite numbers, strings, arrays and plain objects.
```

**Why:** cache values are JSON, and this value would come back changed.

**Fix:** turn it into plain data first: `Object.fromEntries(map)` for a `Map`, `String(big)` for a `BigInt`, plain fields for your own classes.

### My cached posts have no methods

**Why:** a model is cached through its `toJSON()`, so it comes back as a plain object, not a `Post`.

**Fix:** cache the plain fields you need, and load models fresh when you need to change them:

```ts
return Cache.remember('posts:top-5', 300, async () =>
  (await Post.query().limit(5).get()).map((post) => ({ title: post.title, slug: post.slug })),
)
```

### I get `cache_tenant_conflict` in a controller

```text
CacheError: Code that handles a request can't name a tenant's cache: the id could come from user input. Use Cache (it follows the request tenant), do cross-tenant work in a queued job or a console command, or, in trusted code that has authorized the target tenant, pass Cache.forTenant(id, { crossTenant: true }).
```

**Why:** you called `Cache.forTenant(id)` inside a request with an id that isn't the request's team.

**Fix:** use plain `Cache` (it already follows the request's team), move the work to a job, or, in trusted admin code that has checked access, pass `{ crossTenant: true }`.

### My locks don't work across servers

**Why:** the default store is `file`, and file locks are shared only by processes on one machine.

**Fix:** use the database store for the lock: `Cache.store('database').lock('reports:monthly', 120)`, or make `database` the default store.

### `cache:clear` stops with `production_guard`

**Why:** clearing the cache also resets rate limits, so outside local and test environments the command asks you to confirm.

**Fix:** set `APP_ENV` for the project, or confirm on purpose:

```bash
node strut cache:clear --force --i-understand
```

### `migrate` stops with `config_file_unreadable`

**Why:** `node strut migrate` reads `config/cache.ts` (and `config/queue.ts`, `config/notifications.ts`) to learn your table names, and the file threw while loading, often because of a missing `.env` value it reads.

**Fix:** run the app once to see the full error, fix the file or the `.env` key it names, then migrate again:

```bash
node strut about
node strut migrate
```

### I cached an API token "to save a lookup"

**Why:** the cache is not a secrets vault. It isn't encrypted, and anyone with access to the files or the database can read it.

**Fix:** keep secrets in `.env` or in encrypted columns ([Encryption](../encryption/)), never in the cache.

:::caution[Not yet available]
Things earlier plans promised that 0.4 doesn't have:
- `Cache.memo()` (per-request memoisation).
- Automatic tag flushing when a model changes (a `model.changed` event).
- A built-in `redis` store: Redis comes only from a package (see [Redis](../redis/)).
- `node strut optimize:clear` does not clear the application cache; use `cache:clear`.
- A database-enforced (row-level security) option for the cache table is still being decided.
:::

## Next steps

- [Queues](../queues/): move slow work out of the request entirely.
- [Scheduling](../scheduling/): run `cache:prune-stale` every day.
- [Rate limiting](../rate-limiting/): limit how often routes can be called.
- [Tenancy](../tenancy/): how teams keep each customer's data apart.
