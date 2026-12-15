---
title: Session
description: How Strutvane remembers a signed-in browser between requests with the session cookie, where sessions are stored, how long they last, how to sign everyone out, and what isn't built yet (your own session values, flash data, session blocking).
---

HTTP forgets everything between requests. A **session** is how your app remembers one browser across requests, above all *who is signed in*. The browser holds only a random **session id** in a cookie; everything else stays on the server.

Your React UI uses a session automatically when people sign in. API clients (scripts, mobile apps, other servers) don't: they send an API token on every request instead.

:::tip[In short]
Sign in, and `@strutvane/auth` gives the browser a session cookie. You don't write any code for it.
Sessions end after 2 hours without a request, or 12 hours at most. `node strut session:flush` signs everyone out at once.
:::

## The smallest example

You don't write anything to get a session: sign in to the app in your browser, then look at its cookies (your browser's developer tools, Application → Cookies).

**What you'll see:**

| Name | Value | Flags |
|---|---|---|
| your session cookie (`my_app_session`, or `__Host-my_app_session` over HTTPS) | a long random value | `HttpOnly`, `Secure` (HTTPS), `SameSite=Lax`, `Path=/` |
| `XSRF-TOKEN` | the CSRF token the UI copies into a header | readable by JavaScript, `SameSite=Lax` |

`HttpOnly` means JavaScript in the page can't read the session cookie, so a script injected into a page can't steal it. The `__Host-` prefix (on HTTPS) means no subdomain can set or overwrite it.

## The cookie's name

The name comes from one place, `config/session.ts`, so the framework, the auth package and the CSRF check always agree on it. A new app names it after itself, so two apps on one domain don't share a cookie:

```ts title="config/session.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  /** Where sessions are stored: `file` keeps them in storage/framework/sessions. */
  driver: env.oneOf('SESSION_DRIVER', ['file'], 'file'),
  /** Idle minutes before a session expires. */
  lifetime: env.integer('SESSION_LIFETIME', 120),
  /** The cookie's name, without the __Host- prefix. */
  cookie: env.string('SESSION_COOKIE', 'my_app_session'),
}))
```

**What you'll see:** set `SESSION_COOKIE=shop_session` in `.env`, restart, and the next sign-in uses that name. Without this file, the framework's default name is `strutvane_session`.

The cookie is always `HttpOnly` and `SameSite=Lax`, and on HTTPS (from `APP_URL`) it's also `Secure` with the `__Host-` prefix. Nothing in this file can weaken that.

Since 0.5.1 this file can also hold the app-wide CSRF lists, `csrf: { origins, except }`. See [CSRF Protection](../csrf/#app-wide-settings-in-configsessionts-smallest).

## Where sessions are stored

| Who | Stores sessions in | Notes |
|---|---|---|
| `@strutvane/auth` (sign-in sessions) | its `auth_sessions` table | On PostgreSQL, MySQL, MariaDB and SQLite (MySQL and MariaDB since auth 0.5.1). Once a database is configured, auth never keeps sessions in memory: a missing table or an unreachable server stops the boot with the fix |
| The framework's session store | `storage/framework/sessions/` (the `file` driver) | The only driver in 0.5 |

Stored session ids are **hashed**, so a leaked database doesn't hand out live sessions. The `auth_sessions` table is an **internal table**: it never gets a generated API or screen.

:::caution[Not yet available]
The `database`, `redis` and `cookie` drivers for the framework's own session store aren't built in 0.5.
:::

## How long a session lasts

| Setting | Default | Means |
|---|---|---|
| Idle timeout | 120 minutes | No request for that long → signed out |
| Absolute timeout | 12 hours | Signed out after that, however active |
| "Remember me" | 30 days | Both limits, for a session started with "remember me" |
| Password confirmation | 3 hours | How long "Confirm your password" lasts before sensitive changes |

The session id is **rotated** (replaced by a new one) when someone signs in and when their privileges change, so an id someone saw before sign-in is useless afterwards. This protects against **session fixation**, where an attacker plants a known id before the victim signs in. Change the timeouts in `config/auth.ts`; see [Authentication](../authentication/).

## Signing everyone out

After a security incident, one command ends every session:

```bash
node strut session:flush
```

**What you'll see:**

```text
  ✔ 42 sessions deleted. Everyone signed in with a session must sign in again.
  · API tokens are not affected; revoke them with the auth package.
```

Outside `local` and `testing` it asks for `--force --i-understand`, because it can't be undone. People can also end their own other sessions from their account settings ("Sign out other sessions").

## Your own session values, flash data and blocking

:::caution[Not yet available]
In 0.5 a session holds who is signed in, and nothing else you can read or write. These are not built yet:

- reading and writing your own values (`ctx.session().get()` / `put()`);
- **flash data** (a "Saved!" message kept for the next request only) and **old input** (re-filling a plain HTML form after an error);
- regenerating the id yourself;
- **session blocking**, which makes a second request with the same session wait for the first.
:::

Until then:

- Keep small per-user state in the browser (the React UI already keeps form state and messages there), or in a table or the [cache](../cache/) keyed by the user's id.
- For "don't run this twice" on a double-click, use the `idempotent` middleware: a retry with the same `Idempotency-Key` gets the first response instead of running again ([Middleware](../middleware/)).

```ts title="routes/api.ts"
Route.post('/checkout', [CheckoutController, 'store']).middleware('auth', 'idempotent'),
```

## Sessions and API tokens

A request that carries `Authorization: Bearer …` is treated as a **token** request: it's never signed in through the session cookie, even if one came along too. So a junk `Bearer` header can't ride on someone's real session. And a request that does carry the session cookie must pass the CSRF check, bearer header or not. See [CSRF Protection](../csrf/) and [API Tokens](../api-tokens/).

## With Docker, several servers and tests

- **Several servers** behind a load balancer: sign-in sessions live in the database, so every server sees them.
- **Docker** changes nothing: the auth package uses the database container.
- **Tests** don't need a browser session: the test client signs in with `actingAs(user)` ([HTTP Tests](../http-tests/)).

```ts title="tests/feature/me.test.ts"
const response = await testClient(app).actingAs(user).getJson('/api/me')
response.assertStatus(200)
```

## Common mistakes

### I'm signed out every few minutes

**Why:** the idle timeout is shorter than you think. (Before auth 0.5.1, an app on MySQL or MariaDB kept sessions in memory, so every restart signed people out. Upgrade to auth 0.5.1 or later if you're on an older version.)

**Fix:** check the timeout in `config/auth.ts`:

```ts title="config/auth.ts"
// the rest of the file is unchanged
session: { idleMinutes: 120 },
```

### The session cookie doesn't arrive over plain HTTP in production

**Why:** with an `https://` `APP_URL` the cookie is `Secure` (HTTPS only), and it's named `__Host-<name>`.

**Fix:** serve the app over HTTPS. Behind a proxy, tell Strutvane to trust it so it knows the request was HTTPS:

```ts title="bootstrap/app.ts"
middleware.trustProxies({ at: ['10.0.0.0/8'] })
```

### My POST from a script gets 419 "Page expired"

**Why:** the script sent the session cookie, so the request must pass the CSRF check.

**Fix:** scripts should use an API token instead of a session:

```bash
curl -X POST http://localhost:3000/api/posts -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{"title":"Hi"}'
```

### Two apps on my machine keep signing each other out

**Why:** both use the same cookie name on `localhost`, so each overwrites the other's cookie.

**Fix:** give each app its own name:

```ini title=".env"
SESSION_COOKIE=shop_session
```

## Next steps

- [Authentication](../authentication/): sign-in, timeouts and "remember me".
- [CSRF Protection](../csrf/): why cookie requests need a token.
- [URL Generation](../urls/): building links to your routes.
