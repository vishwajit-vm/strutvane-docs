---
title: "OAuth Server"
description: "Let other services call your API as themselves: install @strutvane/oauth-server, create OAuth clients, issue short-lived signed access tokens and check them in your routes."
---

**OAuth Server** (`@strutvane/oauth-server`) turns your app into an **OAuth 2.1 authorization server**: a service that hands out **access tokens**, short-lived passes another program shows when it calls your API. In 0.1 it serves one flow, the **client credentials grant**, for machine-to-machine calls: a billing job, a partner's backend or another of your services asks for a token with its own id and secret, then calls your API with that token. Use it when a *service* (not a person) needs to call your API as itself.

:::tip[In short]
`node strut add oauth-server`, `node strut migrate`, `node strut oauth:keys:rotate`, then `node strut oauth:client:create "Billing sync" --scope posts:read`.
The other service posts its id and secret to `/oauth/token` and gets a token. Your route checks it with `verifyAccessToken()` and enforces the scopes itself.
:::

:::note
Version 0.1.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.5 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

## What you get

- Lets other services call your API as themselves, with OAuth clients and the client credentials grant.
- Short-lived signed access tokens, with public keys, server metadata, revocation and introspection.
- Client secrets stored only as digests; signing keys sealed and rotated on a schedule.
- `oauth:*` commands to create clients and rotate keys.

## Which one do I need?

A few words first. An **OAuth client** is a program you register with your app: it gets a **client id** (public, like a username) and a **client secret** (private, like a password). A **scope** is a named permission a client may ask for, such as `posts:read`.

| You want | Use |
|---|---|
| People to sign in to your own web app | `@strutvane/auth` sessions (see [Authentication](../authentication/)) |
| A script or CLI to call your API as one user | `@strutvane/auth` personal access tokens (see [API Tokens](../api-tokens/)) |
| **Another service to call your API as itself** | **this package**, with the client credentials grant |
| Third-party apps to act for your users after they agree | not in 0.1 (see [Limits of 0.1](#what-isnt-in-01)) |

`@strutvane/oauth-server` doesn't need `@strutvane/auth`. It never imports it, keeps its own tables, and works the same with or without it.

## The smallest example

Add the OAuth server to an existing app:

```bash
node strut add oauth-server
```

**What you'll see:** the package installed and these changes to your app:

- `config/oauth-server.ts`, the settings, registered in `config/index.ts` as `oauthServer`;
- `database/migrations/2026_12_27_000100_create_oauth_server_tables.ts`, a **migration** (a file that describes one change to your database) for five tables: `oauth_clients`, `oauth_client_secrets`, `oauth_grants`, `oauth_revoked_tokens` and `oauth_signing_keys`;
- four keys in `.env` and `.env.example`: `OAUTH_SERVER_ENABLED=true`, `OAUTH_SERVER_AUDIENCE=` (empty), `OAUTH_SERVER_ACCESS_TOKEN_TTL=600` and `OAUTH_SERVER_KEY_ROTATION_DAYS=90`. None of them is a secret;
- the provider `OAuthServerServiceProvider` (from `@strutvane/oauth-server/provider`), registered in `bootstrap/providers.ts`.

The installer ends with three lines that tell you what's left:

```text
Next: run `node strut migrate`, then `node strut oauth:keys:rotate` to make the first signing key.
Add the OAuth endpoints to csrf.except in config/session.ts: '/oauth/token', '/oauth/revoke', '/oauth/introspect'. They authenticate clients, never cookies.
Declare your API scopes in config/oauth-server.ts, then create a client with `node strut oauth:client:create`.
```

Running the installer twice changes nothing, and it keeps a config file or migration you've already edited.

:::note
`node strut add` installs the package and runs its installer in one step. `npm install @strutvane/oauth-server` followed by `node strut install:oauth-server` does the same.
:::

### Finishing the setup

The installer can't do two things, because it has no database and can't edit your session config yet. Do them now. First, create the tables and the first **signing key** (the private key that signs every token, so other programs can tell your tokens are real):

```bash
node strut migrate
node strut oauth:keys:rotate
```

**What you'll see** after the second command (your key id and time differ):

```text
✔ Published key 3qJ8…; it signs from 2026-12-28T10:00:00.000Z.
```

The first key signs at once. Until it exists, the token endpoint answers `500` with the code `oauth_signing_key_missing`, and each start logs `oauth-server: there is no signing key, so the token endpoint cannot issue tokens`.

Then exempt the three protocol paths from **CSRF** (the check that stops other websites posting forms in a signed-in user's name). These endpoints authenticate the client by its id and secret and never read cookies, but the framework's CSRF check runs before them:

```ts title="config/session.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  // driver, lifetime and cookie stay as they are in your file
  cookie: env.string('SESSION_COOKIE', 'my_app_session'),
  csrf: {
    except: ['/oauth/token', '/oauth/revoke', '/oauth/introspect'],
  },
}))
```

The leading slash is removed for you. When the app starts, it logs that each of these patterns "matches no route". That's expected here: the OAuth endpoints are answered before routing, so they're not routes. See [CSRF Protection](../csrf/).

## Declaring your scopes

A scope is a **ceiling**: it names the permissions a token may use at most. Declare yours in `config/oauth-server.ts`. This one lets a client read posts:

```ts title="config/oauth-server.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  enabled: env.boolean('OAUTH_SERVER_ENABLED', true),
  audience: env.string('OAUTH_SERVER_AUDIENCE', ''),
  ttl: { accessToken: env.integer('OAUTH_SERVER_ACCESS_TOKEN_TTL', 600) },
  keys: { rotationDays: env.integer('OAUTH_SERVER_KEY_ROTATION_DAYS', 90), prepublishHours: 24 },
  scopes: {
    'posts:read': { permissions: ['post.viewAny', 'post.view'], description: 'Read posts' },
  },
  rateLimits: { token: 60, tokenFailures: 20, revoke: 60, introspect: 600 },
}))
```

Each scope takes:

| Key | Default | What it means |
|---|---|---|
| `permissions` | required | 1 to 50 permission patterns, `resource.action` or `resource.*` (for example `post.view`, `post.*`). Never `*` |
| `description` | required | What the scope lets a client do, in plain words (at most 200 characters), or `{ key }` naming a message in your catalog |
| `platform` | `false` | In an app with teams, the scope may be held by a client that belongs to no team ([Clients for a team](#clients-for-a-team)) |
| `operatorOnly` | `false` | The scope may name protected resources. Only a client with no team may hold it, and it isn't listed in the public metadata |

A scope name starts with a letter and uses letters, digits and `: . _ / -` (at most 64 characters). `openid`, `profile`, `email` and `offline_access` are built in and can't be declared.

**Protected resources** are the ones that decide who someone is and what they may do: `user`, `session`, `role`, `permission`, `team`, `teamMember`, `tenant`, `auditEvent`, `personalAccessToken`, `oauthClient`, `oauthGrant` and `oauthConsent`. A scope that names one of them stops the app at start unless it's marked `operatorOnly: true`. That way a token for "read posts" can never be turned into one that edits users by a typo in a config file.

The map is checked every time the app starts. A permission on a resource that no model declares (for example a custom `reports.read`) only logs a warning, because a hand-written route may use it.

## Creating a client

Create a client with the scopes it may ask for:

```bash
node strut oauth:client:create "Billing sync" --scope posts:read
```

**What you'll see** (your id and secret differ):

```text
✔ Created client svc_8fK2qL0pX7mN4rT9vB1cZe (Billing sync).

  Client secret: svcs_…

warning: This secret is shown once. Store it in your secret manager now; it cannot be shown again.
```

The client id is `svc_` followed by 22 letters and digits. The secret is `svcs_` followed by 49, the last six a checksum, so a typo is refused before any database work and a secret scanner can spot a leaked one. Only a keyed digest of the secret is stored, so nobody can show it to you again: copy it now.

The secret is printed **only to an interactive terminal**. In CI, in a pipe or with `--json`, the command refuses to print it, so it never lands in a log. Write it to a file instead:

```bash
node strut oauth:client:create "Billing sync" --scope posts:read --secret-file ../billing-sync-secret.txt
```

**What you'll see:**

```text
✔ Created client svc_8fK2qL0pX7mN4rT9vB1cZe (Billing sync).
✔ Wrote the client secret to ../billing-sync-secret.txt (mode 0600).
```

The file must be new (an existing file or a link is refused, never overwritten), its folder must exist, and a path inside a git repository is refused unless git ignores it. On Windows the command adds a warning: Windows doesn't enforce mode 0600, so restrict access to the file yourself.

## Getting a token

The other service posts to `/oauth/token` with its id and secret. The usual way is HTTP Basic authentication (`client_secret_basic`):

```bash
curl -u "svc_8fK2qL0pX7mN4rT9vB1cZe:svcs_…" -d grant_type=client_credentials -d scope=posts:read http://localhost:3000/oauth/token
```

On Windows PowerShell, type `curl.exe` instead of `curl`.

**What you'll see** (the token is shortened here):

```json
{"access_token":"eyJhbGciOiJFUzI1NiIs…","token_type":"Bearer","expires_in":600,"scope":"posts:read"}
```

Without `scope`, the client gets every scope it may hold. Sending the id and secret as `client_id` and `client_secret` form fields (`client_secret_post`) works too, but use one way per request: both at once is refused.

The token is a **JWT** (a signed text token anyone can decode, but nobody can change without breaking the signature). It's signed with ES256 and carries no personal data. Decoded, it looks something like this:

```json
{"alg":"ES256","kid":"3qJ8…","typ":"at+jwt"}
{"client_id":"svc_8fK2qL0pX7mN4rT9vB1cZe","scope":"posts:read","gid":"…","iss":"http://localhost:3000","sub":"oauth-client:svc_8fK2qL0pX7mN4rT9vB1cZe","aud":"http://localhost:3000","iat":1766916000,"nbf":1766916000,"exp":1766916600,"jti":"…"}
```

`iss` (the issuer) is your `APP_URL` origin. `aud` (who the token is for) is the same, unless you set `OAUTH_SERVER_AUDIENCE`. A token for a team's client also carries `tenant`.

## Checking tokens in your API

In 0.1, OAuth tokens are **not** turned into signed-in callers on your routes automatically. Check them yourself in the route that the other service calls:

```ts title="routes/api.ts"
import { app, defineRoutes, Route } from '@strutvane/framework'
import { OAuthServerToken } from '@strutvane/oauth-server'

export default defineRoutes([
  Route.get('/partner/posts', async (ctx) => {
    const header = ctx.request.headers.get('authorization') ?? ''
    const jwt = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''
    const token = await app().container.make(OAuthServerToken).verifyAccessToken(jwt)
    if (token === null || !token.scopes.includes('posts:read')) {
      return ctx.json({ error: 'forbidden' }, 403)
    }
    return ctx.json({ client: token.clientId, scopes: token.scopes })
  }),
])
```

Call it with the token from the previous step:

```bash
curl -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIs…" http://localhost:3000/api/partner/posts
```

**What you'll see:**

```json
{"client":"svc_8fK2qL0pX7mN4rT9vB1cZe","scopes":["posts:read"]}
```

`verifyAccessToken()` answers `null` for anything wrong, and the same `null` whatever the reason, so a caller can't tell an expired token from a forged one. A valid token gives you:

| Field | What it is |
|---|---|
| `subject` | `oauth-client:<client id>` |
| `clientId` | the client's id |
| `scopes` | the scopes the token may still use |
| `tenantId` | the client's team, or `undefined` |
| `roles` | the roles given to the client with `--role` |
| `expiresAt` | when the token expires, in milliseconds |

It checks the signature, the issuer, the audience and the expiry (with 30 seconds of leeway for clock differences). It also checks that the client and its grant haven't been revoked and that the token isn't on the revocation list. `scopes` keeps only the scopes the client and your current scope map still allow, so narrowing the map narrows tokens that are already out. **Enforce the scopes yourself**, as the route above does: nothing else checks them in 0.1.

At start, the app logs once that `OAuth tokens are not accepted on app routes yet`, as a reminder.

## Revoking and inspecting tokens

### Revoking a token

A client can give up one of its own tokens, for example when it shuts down:

```bash
curl -u "svc_8fK2qL0pX7mN4rT9vB1cZe:svcs_…" -d token=eyJhbGciOiJFUzI1NiIs… http://localhost:3000/oauth/revoke
```

**What you'll see:** an empty `200` answer. From then on, `verifyAccessToken()` answers `null` for that token, on every server: the revocation list lives in the database, and every check reads it. The answer is the same `200` for another client's token, an unknown one or one already revoked, so the endpoint never reveals whether a token exists, and a client can only revoke its own.

### Inspecting a token (introspection)

**Introspection** lets another of your services ask "is this token still good, and what may it do?". Only clients created with `--introspect` may ask:

```bash
node strut oauth:client:create "API gateway" --introspect --secret-file ../gateway-secret.txt
```

The gateway then posts the token it received:

```bash
curl -u "svc_<gateway id>:svcs_…" -d token=eyJhbGciOiJFUzI1NiIs… http://localhost:3000/oauth/introspect
```

**What you'll see** for a valid token (something like this):

```json
{"active":true,"token_type":"Bearer","scope":"posts:read","client_id":"svc_8fK2qL0pX7mN4rT9vB1cZe","sub":"oauth-client:svc_8fK2qL0pX7mN4rT9vB1cZe","iss":"http://localhost:3000","aud":"http://localhost:3000","iat":1766916000,"nbf":1766916000,"exp":1766916600,"jti":"…"}
```

Anything invalid (expired, revoked, garbage) answers `{"active":false}`, with no reason. A client without `--introspect` gets `403` with `unauthorized_client`.

## Discovery and the public keys

Two public endpoints let other programs find your server and check your tokens without asking you:

| Request | Answer |
|---|---|
| `GET /.well-known/oauth-authorization-server` | the server's **metadata**: its endpoints, grants and scopes |
| `GET /.well-known/openid-configuration` | the same document, where OpenID Connect libraries look for it |
| `GET /oauth/jwks` | the **JWKS**: the public halves of the signing keys, never the private ones |

**What you'll see** for the metadata of the app above:

```json
{"issuer":"http://localhost:3000","token_endpoint":"http://localhost:3000/oauth/token","jwks_uri":"http://localhost:3000/oauth/jwks","revocation_endpoint":"http://localhost:3000/oauth/revoke","introspection_endpoint":"http://localhost:3000/oauth/introspect","grant_types_supported":["client_credentials"],"response_types_supported":[],"token_endpoint_auth_methods_supported":["client_secret_basic","client_secret_post"],"revocation_endpoint_auth_methods_supported":["client_secret_basic","client_secret_post"],"introspection_endpoint_auth_methods_supported":["client_secret_basic","client_secret_post"],"scopes_supported":["posts:read"]}
```

And the JWKS, something like this:

```json
{"keys":[{"kty":"EC","crv":"P-256","x":"…","y":"…","kid":"3qJ8…","alg":"ES256","use":"sig"}]}
```

Both are cacheable for 5 minutes and readable from any origin. Every URL in the metadata is built from `APP_URL`, never from the request's `Host` header, so a forged header can't point clients somewhere else. The metadata lists only what 0.1 serves, and leaves out `operatorOnly` scopes.

## Managing clients

Every client command acts as the platform operator:

| Command | What it does |
|---|---|
| `node strut oauth:client:create <name>` | Creates a client and shows its secret once |
| `node strut oauth:client:list` | Lists clients: id, name, team, grants, scopes, created, last used, revoked. Never secrets. `--json` for a script |
| `node strut oauth:client:secret <client id>` | Gives a client a new secret, shown once |
| `node strut oauth:client:revoke <client id>` | Revokes a client and every token it holds |

`oauth:client:create` takes these flags:

| Flag | What it does |
|---|---|
| `--scope <scope>` | A scope from `config/oauth-server.ts` the client may ask for (repeat for more, at most 32) |
| `--role <role>` | A role the client acts with (repeat for more, at most 20). Returned in `roles` by `verifyAccessToken()` |
| `--tenant <id>` | The team that owns the client ([Clients for a team](#clients-for-a-team)). Without it, the client belongs to no team |
| `--introspect` | Lets the client call `/oauth/introspect` |
| `--secret-days <days>` | Makes the secret expire after 1 to 3650 days |
| `--secret-file <path>` | Writes the secret to a new file instead of printing it |
| `--grant client_credentials` | The grant type. It's the only one in 0.1, and the default |

### Changing a client's secret

Rotate a secret when it may have leaked, or on a schedule. The old one keeps working for a while, so the other service can switch without downtime:

```bash
node strut oauth:client:secret svc_8fK2qL0pX7mN4rT9vB1cZe --keep-old 2
```

**What you'll see:**

```text
✔ Rotated the secret of svc_8fK2qL0pX7mN4rT9vB1cZe.

  Client secret: svcs_…

warning: This secret is shown once. Store it in your secret manager now; it cannot be shown again.
```

`--keep-old` is in hours: from 0 (the old secret stops at once) to 720, default 24. A client has at most two working secrets at a time. `--secret-days` and `--secret-file` work as for `create`.

### Revoking a client

```bash
node strut oauth:client:revoke svc_8fK2qL0pX7mN4rT9vB1cZe
```

**What you'll see:**

```text
✔ Revoked svc_8fK2qL0pX7mN4rT9vB1cZe and its tokens.
```

The client can't authenticate any more, and every token it holds stops working: at once on the process that ran the command, and within 30 seconds on your servers, which remember a token check for that long. Revoking twice is safe (`svc_… was already revoked.`). Outside a local environment the command asks for `--force --i-understand`, because it can't be undone.

## Signing keys

The server signs tokens with an ES256 key pair. The private key is **sealed** (encrypted) under your `APP_KEY` in `oauth_signing_keys`, so a database dump alone can't sign tokens. Every key row is checked before use; one that fails the check is never used, and the app logs `oauth-server: a signing key failed its integrity check and is not used`.

### Planned rotation

```bash
node strut oauth:keys:rotate
```

The new key is published in the JWKS at once and starts signing `keys.prepublishHours` later (24 by default). Programs that cached the old JWKS have the new key long before the first token signed with it arrives. The old key stays published until every token it signed has expired.

You rarely run it by hand. While the server is enabled, the provider schedules two tasks: `oauth:keys:rotate --if-due` daily (it rotates only when the current key is older than `keys.rotationDays`) and `oauth:purge` hourly. They run when your scheduler runs (see [Task Scheduling](../scheduling/)). Running the rotation again while a new key is waiting does nothing, so several servers running the schedule add one key, not several:

```text
No rotation needed: a newer key is already waiting, or the current one is not due.
```

### Emergency rotation

If you think a private key leaked, replace every key at once:

```bash
node strut oauth:keys:rotate --emergency --force --i-understand
```

**What you'll see:**

```text
✔ Emergency rotation done: 7vN1… signs now; 1 old key(s) deleted.
```

Every token signed by the old keys stops working; clients ask for new ones. Other servers pick up the change within a minute. Programs that check tokens offline against a cached JWKS keep the old key for up to 5 minutes.

### Listing keys and cleaning up

```bash
node strut oauth:keys:list
```

**What you'll see:** one row per key with the columns `Key id`, `Algorithm`, `State` (`next`, `current` or `retired`), `Created`, `Signs from` and `Retired`. Never key material.

`node strut oauth:purge` deletes what no token can still need: revocation-list entries of expired tokens, grants and secrets revoked or expired more than 30 days ago, and keys no token can still use. It prints something like `✔ Purged 1 denylist entries, 1 grants, 1 secrets and 1 keys.` and is safe to run any time.

## Clients for a team

In an app with teams (`enabled: true` in `config/tenancy.ts`, see [Multi-tenancy](../tenancy/)), a client either belongs to one team or to none:

- `--tenant <id>` makes a **team client**. Its tokens carry `tenant`, and `verifyAccessToken()` returns it as `tenantId`. A team client gets **no roles** in 0.1 (`--role` is refused), and may not hold `operatorOnly` scopes.
- Without `--tenant`, the client acts outside every team. It may hold only scopes marked `platform: true` or `operatorOnly: true`, because a scope written for a team's data shouldn't reach across every team.

```ts title="config/oauth-server.ts (excerpt)"
scopes: {
  'posts:read': { permissions: ['post.viewAny', 'post.view'], description: 'Read posts' },
  'reports:read': { permissions: ['report.view'], description: 'Read usage reports', platform: true },
},
```

```bash
node strut oauth:client:create "Acme importer" --scope posts:read --tenant acme
node strut oauth:client:create "Usage exporter" --scope reports:read
```

These rules are checked when a client is created, again when a token is issued, and again when a token is verified, so a change to the scope map applies to existing clients and tokens at once.

## Configuration

`config/oauth-server.ts` holds the settings. Every key is checked when the app starts, and an unknown key or a wrong value stops it with a message naming the setting, so a typo can't fall back quietly to a default you didn't choose.

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `OAUTH_SERVER_ENABLED`, else `true` | Serve the endpoints and run the schedule. With `false`, nothing is served, but the `oauth:*` commands still work |
| `audience` | `OAUTH_SERVER_AUDIENCE`, else empty | The tokens' `aud`. Empty means your `APP_URL` origin |
| `ttl.accessToken` | `OAUTH_SERVER_ACCESS_TOKEN_TTL`, else `600` | Token lifetime in seconds, from 60 to 3600 |
| `keys.rotationDays` | `OAUTH_SERVER_KEY_ROTATION_DAYS`, else `90` | Days between scheduled key rotations, from 7 to 365 |
| `keys.prepublishHours` | `24` | Hours a new key is published before it signs, from 0 to 168 |
| `scopes` | `{}` | Your scopes ([Declaring your scopes](#declaring-your-scopes)) |
| `rateLimits.token` | `60` | Token requests per client per minute |
| `rateLimits.tokenFailures` | `20` | Failed client authentications per minute, per address and client id. An address as a whole gets ten times this |
| `rateLimits.revoke` | `60` | Revocation requests per client per minute |
| `rateLimits.introspect` | `600` | Introspection requests per client per minute |
| `messages` | `{}` | Your own wording for error descriptions, by key, such as `'oauth.reason.oauth_invalid_scope': '…'` (at most 500 characters each) |

The **issuer** isn't a setting: it's always the origin of `APP_URL`. Outside `APP_ENV=local` (or `testing`) it must use `https`, and in 0.1 it can't have a path. Nothing secret lives in this file or in `.env`.

## Who sees what

The protocol endpoints are closed by default and refuse anything unexpected:

1. **Clients authenticate on every call** to `/oauth/token`, `/oauth/revoke` and `/oauth/introspect`. Cookies are ignored. Every failure (unknown client, wrong or expired secret, revoked client) gets the same `401 invalid_client` answer, taking the same time, so nobody can probe which client ids exist.
2. **Scopes are a ceiling.** A client gets only scopes in its own list, and a token keeps only the scopes the client and the current scope map still allow.
3. **Rate limits** apply per client after it authenticates (so nobody can use up another client's budget by sending its id), and to failed authentications per address and client id. An answer over the limit is `429` with `Retry-After`. The counters use the framework's rate-limit store: in memory per process, or shared across servers once you bind a shared store such as [Redis](../redis/).
4. **Strict requests.** Only form bodies (`application/x-www-form-urlencoded`) are read, at most 16 KiB, each parameter at most once. Anything else is `415`, `413` or `400`. A wrong method is `405` with an `Allow` header.
5. **Nothing secret is kept or logged.** Client secrets are stored as keyed digests under `APP_KEY`, private keys are sealed under `APP_KEY`, and access tokens aren't stored at all. Every answer carries `Cache-Control: no-store`, apart from the public metadata and JWKS.
6. **Audit events** (`oauth.client.created`, `oauth.client.secret_rotated`, `oauth.client.revoked`, `oauth.client_auth.failed`, `oauth.token.rejected`, `oauth.key.rotated`, `oauth.key.emergency_rotated`) go to the framework's event bus and to your log, with ids only, never a token or secret.

Protocol errors use the OAuth format that OAuth client libraries expect, plus Strutvane's stable `code`:

```json
{"error":"invalid_scope","error_description":"The requested scope is unknown or not allowed for this client.","code":"oauth_invalid_scope","title":"Invalid scope"}
```

OAuth libraries branch on `error`; you can branch on `code`, which tells apart cases the protocol groups together (such as `oauth_missing_parameter` and `oauth_duplicate_parameter`, both `invalid_request`).

:::caution[APP_KEY rotation]
Secrets and signing keys depend on `APP_KEY`. After `node strut key:rotate`, they keep working while the old key is in `APP_PREVIOUS_KEYS`, and secrets are re-digested under the new key the next time they're used. Once you drop the old key, signing keys sealed under it are refused (the token endpoint answers `500`) until you run `node strut oauth:keys:rotate --emergency`, and secrets not used since the rotation stop working (rotate them with `oauth:client:secret`).
:::

## What isn't in 0.1

:::caution[Limits of 0.1]
- **Only the client credentials grant.** Signing in users with authorization code + PKCE, a consent screen, refresh tokens, ID tokens and UserInfo aren't built. The metadata doesn't advertise them, and `/oauth/token` answers `unsupported_grant_type` for any other grant. They're planned for 0.2.
- **No automatic token check on your routes.** The framework doesn't yet apply a token's scopes to a caller's permissions, so the package doesn't turn tokens into callers. Check them with `verifyAccessToken()` and enforce the scopes yourself.
- **Clients are managed with commands only:** no JSON API and no admin screens.
- **Client authentication is by secret only** (`client_secret_basic` or `client_secret_post`).
- **Team clients get no roles,** and `--tenant` only checks the id's format.
- **The installer doesn't edit `config/session.ts`** or make the first signing key: you do both after installing.
- **The issuer is the `APP_URL` origin**, without a path.
:::

## Removing it

```bash
node strut remove oauth-server
```

**What you'll see:** the provider, the config registration and the four `.env` keys removed, and this message:

```text
Kept config/oauth-server.ts, the migration and the oauth_* tables (clients, grants, sealed keys). Remove them yourself if you no longer need them.
```

Your clients and keys stay in the database, so reinstalling picks them up again. Remove the three paths from `csrf.except` yourself.

## Common mistakes

### The token endpoint answers 500

```text
The OAuth server has no current signing key. An administrator must run: node strut oauth:keys:rotate
```

That's the `error_description` of a `500` answer with the code `oauth_signing_key_missing`.

**Why:** there's no signing key yet (the installer can't make one), or the only key failed its integrity check, for example after you dropped an old `APP_KEY`.

**Fix:** create one. If the log says a key failed its integrity check, use `--emergency` instead:

```bash
node strut migrate
node strut oauth:keys:rotate
```

### The app won't start after installing

```text
config/oauth-server.ts: APP_URL must use https outside APP_ENV=local (the OAuth issuer is public)
```

**Why:** the issuer is your `APP_URL` origin, and every other program trusts tokens by it. An `http` issuer on a real server would let anyone on the network change what clients read.

**Fix:** use `https` in `APP_URL` on servers. On your own machine, keep `APP_ENV=local`:

```ini title=".env"
APP_ENV=local
APP_URL=http://localhost:3000
```

The same check refuses an empty `APP_URL` (`APP_URL is not set: the OAuth issuer is the APP_URL origin`) and one with a path.

### My scope stops the app from starting

```text
config/oauth-server.ts: scope "admin:users", permission "user.viewAny" names the protected resource "user": mark the scope operatorOnly if that is intended
```

**Why:** `user` is a protected resource. A scope that reaches users, roles, teams or audit records is dangerous to hand to a client, so it must be marked on purpose.

**Fix:** if only you (the operator) will give it to a client with no team, mark it:

```ts title="config/oauth-server.ts (excerpt)"
scopes: {
  'admin:users': { permissions: ['user.viewAny'], description: 'List users', operatorOnly: true },
},
```

### `oauth:client:create` refuses to show the secret

```text
The secret would be printed where no person sees it (not a terminal, CI is set, or --json): pass --secret-file <path> to write it to a new file instead.
```

**Why:** the command runs in CI, its output goes to a pipe, or you passed `--json`. Printing the secret there would leave it in a log.

**Fix:** write it to a new file outside your repository (or one git ignores):

```bash
node strut oauth:client:create "Billing sync" --scope posts:read --secret-file ../billing-sync-secret.txt
```

### I get `invalid_scope` when I ask for a token

```text
The requested scope is unknown or not allowed for this client.
```

**Why:** the scope isn't in the client's own list, isn't in `config/oauth-server.ts`, or (in an app with teams) the client has no team and the scope isn't marked `platform: true`. When you create such a client, the command names the reason, for example `"posts:read" is not marked platform: true, which a client without a tenant needs`.

**Fix:** ask only for scopes you gave the client with `--scope`, or leave `scope` out to get all of them. In an app with teams, create the client with `--tenant <id>`, or mark the scope `platform: true` if it's meant to work outside every team.

## Links

- npm: [@strutvane/oauth-server](https://www.npmjs.com/package/@strutvane/oauth-server)
- Repository: [vishwajit-vm/strutvane-oauth-server](https://github.com/vishwajit-vm/strutvane-oauth-server)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-oauth-server/blob/main/CHANGELOG.md)

## Next steps

- [Authorization](../authorization/): the permissions your scopes point at.
- [API Tokens](../api-tokens/): tokens for a script that acts as one user.
- [Task Scheduling](../scheduling/): run the key rotation and purge the provider schedules.
- [@strutvane/oauth-server](../packages/oauth-server/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well.
- The `oauth:*` commands report a refused flag or value as a normal error with the fix, instead of "Unexpected error".
- The installer no longer tells you to add a CSRF exception: none is needed, and the setting it named doesn't exist.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- The `oauth:*` commands work now (they answered "Unknown command"), so you can issue the first key and client.
- The README says that revoking a token takes effect at once, and lists what 0.1 doesn't include yet.

### 0.1.0 (2026-12-28)

- First release: the client credentials grant with signed tokens, key rotation and the `oauth:*` commands.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-oauth-server/blob/main/CHANGELOG.md).
