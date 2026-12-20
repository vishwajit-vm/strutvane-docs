---
title: "API Tokens"
description: "Give scripts, mobile apps and other servers their own personal access tokens with an expiry, use them from code, and handle expired, revoked and mistyped tokens."
---

Your React UI signs in with a cookie session. But a nightly script, a mobile app or a partner's server has no browser. For them, a user creates a **personal access token**: a long secret string they paste into the other program, which sends it with every request. The token acts as that user until it **expires** or is **revoked** (switched off).

In Strutvane, tokens are the `apiTokens` feature in `config/auth.ts`, part of `@strutvane/auth`. A new app has it on.

:::tip[In short]
Create a token with `node strut auth:token:create <email> --name <name>` (or, signed in, with `POST /api/auth/user/api-tokens`), copy the `svp_…` secret once, and the program sends `Authorization: Bearer svp_…`.
The token acts as its user, your policies still decide, and it expires after a year unless you choose sooner. Requests with a token need no cookie and no CSRF header.
:::

## The smallest example

Since `@strutvane/auth` 0.5.3, the quickest way is a command, run in your project folder. It needs no sign-in, because whoever can run commands next to your database already has that access:

```bash
node strut auth:token:create admin@my-app.test --name "Nightly export"
```

**What you'll see** (something like this):

```text
✔ Created token "Nightly export" (0193a1d4-2b7e-7f10-8c3d-1e2f3a4b5c6d) for admin@my-app.test. Abilities: *. Expires: 2027-12-20 09:15.
This is the only time the token is shown. Send it as: Authorization: Bearer <token>
svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b
```

The token is on its own line, so a script can take the last line (or use `--json` and read `data.plainText`). The same rules apply as in the app: `--ability <pattern>` (repeat it for several) must be in the app's allowed list, and `--expires-in-days <days>` is at most `tokens.maxExpiryDays`.

| Command | What it does |
|---|---|
| `node strut auth:token:create <email> --name <name> [--ability <pattern>]… [--expires-in-days N] [--team <slug\|id>]` | Creates a token and prints it once |
| `node strut auth:token:list <email>` | Lists the account's tokens: id, name, abilities, bound team, last use, expiry (never the token itself) |
| `node strut auth:token:revoke <email> <id>` | Revokes one; it stops working at once |

`--team` binds the token to one team (see [Tokens in an app with teams](#tokens-in-an-app-with-teams)).

### Creating a token over HTTP

A signed-in user can also create one over HTTP; this is what an account-settings screen does. The first calls use your **session cookie** (the proof of sign-in the browser normally keeps for you). From a terminal, a request that uses the session cookie to change something needs three things, the same three your React UI sends without you noticing:

| What | Why |
|---|---|
| the session cookie | it says who you are |
| an `Origin` header with your app's address (`APP_URL` in `.env`) | sign-in and the other auth routes refuse a change that doesn't say where it comes from |
| an `X-XSRF-TOKEN` header holding the value of the `XSRF-TOKEN` cookie | the [CSRF](../csrf/) check: it proves the request comes from someone who can read your app's cookies, not from another website |

curl keeps both cookies for you in a file (`-c cookies.txt` saves them, `-b cookies.txt` sends them). Replace `http://localhost:3000` with the address in your `.env` (`APP_URL`), and the email and password with your own.

**macOS / Linux (bash, zsh), or Git Bash on Windows:**

```bash
# 1. Sign in. curl saves the session cookie and the XSRF-TOKEN cookie in cookies.txt
curl -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"email":"admin@my-app.test","password":"your password"}'

# 2. A small helper that prints the XSRF-TOKEN value curl saved
xsrf() { awk '$6 == "XSRF-TOKEN" { print $7 }' cookies.txt; }

# 3. Confirm your password: a token is a new, long-lived way into your account
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/confirm-password \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"password":"your password"}'

# 4. Create the token
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/api-tokens \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"name":"Nightly export"}'
```

**What you'll see:** step 1 answers `{"status":"signed-in"}`, step 3 answers `204 No Content` (an empty answer that means "done"), and step 4 answers `200` with the token:

```json
{
  "plainText": "svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b",
  "token": {
    "id": "0193a1d4-2b7e-7f10-8c3d-1e2f3a4b5c6d",
    "name": "Nightly export",
    "abilities": ["*"],
    "createdAt": 1763198521000,
    "lastUsedAt": null,
    "expiresAt": 1794734521000
  }
}
```

**Windows PowerShell:** `Invoke-RestMethod` keeps the cookies in a session variable (`$s`), so you don't need a file:

```powershell
$base = 'http://localhost:3000'
# 1. Sign in; the cookies go into $s
Invoke-RestMethod -Method Post "$base/api/auth/login" -ContentType 'application/json' -Headers @{ Origin = $base } `
  -Body (@{ email = 'admin@my-app.test'; password = 'your password' } | ConvertTo-Json) -SessionVariable s
# 2. A small helper that returns the XSRF-TOKEN value
function Get-Xsrf { ($s.Cookies.GetCookies($base) | Where-Object Name -eq 'XSRF-TOKEN').Value }
# 3. Confirm your password
Invoke-RestMethod -Method Post "$base/api/auth/user/confirm-password" -ContentType 'application/json' -WebSession $s `
  -Headers @{ Origin = $base; 'X-XSRF-TOKEN' = (Get-Xsrf) } -Body (@{ password = 'your password' } | ConvertTo-Json)
# 4. Create the token and show the secret
$created = Invoke-RestMethod -Method Post "$base/api/auth/user/api-tokens" -ContentType 'application/json' -WebSession $s `
  -Headers @{ Origin = $base; 'X-XSRF-TOKEN' = (Get-Xsrf) } -Body (@{ name = 'Nightly export' } | ConvertTo-Json)
$created.plainText
```

**What you'll see:** `signed-in`, then nothing for the confirmation, then the `svp_…` secret.

Now:

1. **Copy `plainText` now.** It's shown this one time. Only a digest (a one-way fingerprint) is stored, so nobody can show it again.

2. **Use it** from the other program. A token request needs no cookie, no `Origin` and no `X-XSRF-TOKEN`:

   ```bash
   curl http://localhost:3000/api/posts -H "Authorization: Bearer svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b"
   ```

   **What you'll see:** the same posts list the user would see in the browser, filtered by your [policies](../authorization/).

3. **Check a token** at any time: `GET /api/auth/api/me` with the same header answers who it acts as and what it may do:

   ```bash
   curl http://localhost:3000/api/auth/api/me -H "Authorization: Bearer svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b"
   ```

   **What you'll see:** `{"id":"1","abilities":["*"]}`. (`GET /api/auth/user` is for browser sessions and answers `401` to a token.)

With no `abilities` given, the token gets every ability (`["*"]`), and that's the kind of token that works on your app's routes today (see [Abilities](#abilities-what-a-token-may-do)).

## Tokens in an app with teams

In an app with [teams](../tenancy/), a token reaches a team's data only when it was created **bound to that team** (since `@strutvane/auth` 0.5.3). Binding is done from the command line (or the admin API), for an account that is a member of the team:

```bash
node strut auth:token:create grace@example.com --name "Acme sync" --team acme
```

**What you'll see:** the lines from [the smallest example](#the-smallest-example), plus (something like this):

```text
Bound to team acme (3d6d7030-3737-4bcf-838f-96a949b4f90d): it acts in that team only (X-Tenant-Id is optional; any other team is refused), and only while grace@example.com is a member.
```

What a bound token may do:

- It acts in **that team only**, with the account's **role in the team**, never a platform role. `X-Tenant-Id` is optional; naming any other team is refused with `403`.
- It works only while the account stays a member, checked on every request. When the membership ends (an owner removes them, or they leave), the account's tokens bound to that team are **deleted** with it. Someone added back needs a new token.
- It can't manage the team (members, invitations): that needs a signed-in session.

An **unbound** token (every token made before auth 0.5.3, and every token made with `POST /api/auth/user/api-tokens`) reaches no team: with a team in `X-Tenant-Id` it's refused (`403`), without one it acts outside any team, as before. `--team` for an account that isn't in the team is refused, and nothing is written.

:::note[Upgrading from auth 0.5.2 or earlier]
Binding needs two new nullable columns on `personal_access_tokens`. After updating, run `node strut auth:migration`, then `node strut migrate`. Until then everything else keeps working, and `--team` tells you which commands to run.
:::

The name of the tenant header comes from `config/tenancy.ts` (`header`, default `X-Tenant-Id`), so the header your sessions use and the one tokens read are always the same.

## What a token looks like

```text
svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b
└┬─┘└──────────────── 40 random ───────────────┘└ 6 ┘
prefix                                       checksum
```

| Part | Why it's there |
|---|---|
| `svp_` | a fixed prefix, so GitHub, GitLab and other secret scanners can recognise a leaked Strutvane token. Change it with `tokens.prefix` |
| 40 random characters | about 238 bits of randomness: impossible to guess |
| 6-character checksum | a CRC-32 of the rest. A mistyped or cut-off token is refused **before** any database lookup |

The database stores only an HMAC-SHA-256 of the token (a keyed fingerprint), made with a key derived from your `APP_KEY`. So a leaked database (a backup, a read-only SQL bug) doesn't leak usable tokens.

## Abilities: what a token may do

An **ability** is a short name for one kind of action: `post.view`, `post.create`, `invoice.export`. A token carries a list of them.

| Pattern | Grants |
|---|---|
| `post.view` | exactly `post.view` |
| `post.*` | every ability starting with `post.`: `post.view`, `post.create`, `post.comment.create` |
| `*` | everything |

You can create a narrower token:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/api-tokens \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"name":"CI deploy","abilities":["post.view","post.create"],"expiresInDays":90}'
```

**What you'll see:** a token whose `abilities` are `["post.view","post.create"]` and whose `expiresAt` is 90 days away.

:::caution[Limited tokens are refused on app routes in 0.5]
Your policies don't read a token's abilities yet. A token limited to some abilities couldn't be held to them, so, to stay safe, it is refused on your app's own routes:

```json
{"status":403,"code":"insufficient_token_ability","title":"This API token cannot be used for this request"}
```

Tokens with every ability (`*`, the default) work everywhere and act as their user. Give each program its own `*` token, so you can revoke one without touching the others.
:::

### Abilities AND policies

A token never gives a user **more** than they already have. Your **policy** still decides every request, exactly as it does for the browser. So Bob's token still can't edit Alice's post, because `PostPolicy.update()` says no. See [Authorization](../authorization/).

### The app's allowed list

You decide which abilities tokens may carry at all, in `config/auth.ts`. The default is `['*']` (anything). A tighter app:

```ts title="config/auth.ts"
export default {
  // the rest of the file is unchanged
  tokens: {
    abilities: ['post.*', 'tag.view', 'invoice.export'],
    defaultExpiryDays: 90,
    maxExpiryDays: 180,
  },
}
```

**What you'll see:** asking for `user.delete` or `*` now fails:

```json
{"status":422,"code":"validation_failed","title":"Some fields are missing or invalid.","issues":[{"path":["abilities"],"field":"abilities","code":"not_allowed","message":"This value is not allowed."}]}
```

A badly written pattern in the config stops the app at start-up, so a typo can't go live:

```text
TypeError: auth config: invalid token ability "post:view"
```

Abilities use dots, never colons.

## Listing and revoking tokens

List your tokens (the secret is never included):

```bash
curl -b cookies.txt http://localhost:3000/api/auth/user/api-tokens
```

**What you'll see:**

```json
[
  {"id":"0193a1d4-2b7e-7f10-8c3d-1e2f3a4b5c6d","name":"Nightly export","abilities":["*"],"createdAt":1763198521000,"lastUsedAt":1763284921000,"expiresAt":1794734521000},
  {"id":"0193a1d5-9c0a-7b21-8d4e-2f3a4b5c6d7e","name":"CI deploy","abilities":["post.view","post.create"],"createdAt":1763198600000,"lastUsedAt":null,"expiresAt":1770974600000}
]
```

`lastUsedAt` is updated at most **once a minute**, so a busy script doesn't write to the database on every request. A token that was never used shows `null`: a good hint that it can go.

Revoke one:

```bash
curl -i -b cookies.txt -c cookies.txt -X DELETE http://localhost:3000/api/auth/user/api-tokens/0193a1d5-9c0a-7b21-8d4e-2f3a4b5c6d7e \
  -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

**What you'll see:** `204 No Content`. The next request with that token gets `401`. Someone else's token id answers exactly like an unknown one, `404 not_found`, so ids can't be probed.

## How long tokens live

| Setting in `config/auth.ts` | Default | Meaning |
|---|---|---|
| `tokens.defaultExpiryDays` | 365 | life of a token created without `expiresInDays` |
| `tokens.maxExpiryDays` | 365 | the longest life a user may ask for |
| `tokens.abilities` | `['*']` | the patterns tokens may carry |
| `tokens.prefix` | `svp_` | the prefix secret scanners look for |

`expiresInDays` must be a whole number from 1 to `maxExpiryDays`; anything else is `validation_failed` with an issue whose `field` is `expiresInDays` and `code` is `invalid`.

Tokens also stop working when:

- the user **resets** or **changes** their password (all their tokens);
- the user is deleted;
- `APP_KEY` changes, because the stored fingerprints were made with a key derived from it. Plan a key change as "everyone makes new tokens".

## Tokens and CSRF

A request with `Authorization: Bearer` **skips** the [CSRF](../csrf/) check. That's safe because browsers never attach a bearer header on their own, so another site can't make a victim's browser send it.

The flip side: a bearer request **never falls back to the cookie**. A wrong or expired token gets `401`, even if the same browser also has a valid session cookie. Mixing the two would let a broken token quietly act as whoever is signed in.

## Calling the API from code

From Node (another server, a script):

```ts title="scripts/export-posts.ts"
const token = process.env.MY_APP_TOKEN
if (token === undefined) throw new Error('Set MY_APP_TOKEN first')

const response = await fetch('https://app.example.com/api/posts?filter[status]=published', {
  headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
})
if (response.status === 401) throw new Error('The token is invalid, expired or revoked: create a new one.')
console.log(await response.json())
```

Set the variable for one run:

**macOS / Linux:**

```bash
MY_APP_TOKEN=svp_3fKq… node scripts/export-posts.ts
```

**Windows (PowerShell):**

```powershell
$env:MY_APP_TOKEN='svp_3fKq…'; node scripts/export-posts.ts
```

Keep tokens in your CI's secret settings or a password manager, never in a committed file.

## When a token doesn't work

Every invalid token answers the **same** `401`, whatever the reason, so nobody can tell a revoked token from a made-up one:

```text
HTTP/1.1 401 Unauthorized
content-type: application/problem+json

{"status":401,"code":"unauthenticated"}
```

| Reason | What the caller sees |
|---|---|
| typo, missing characters, wrong prefix | `401` (refused by the checksum, no database lookup) |
| expired | `401` |
| revoked, or revoked by a password reset or change | `401` |
| the owner was deleted | `401` |
| `apiTokens` switched off in `config/auth.ts` | `401`: a disabled feature authenticates nothing |
| header isn't `Bearer <token>` | `401` |

To find out which one it was, look at the token list (is it there? is `expiresAt` in the past?).

## Safety rails built in

- Creating a token needs a recent password confirmation.
- Tokens can't be created **while someone impersonates** a user, because the token would outlive the impersonation.
- Creating and revoking tokens emits `token.created` and `token.revoked` events for the [audit log](../audit/), with ids only.
- No token value ever reaches a log line or an event.
- The `Authorization` header is parsed strictly: `Bearer`, then one token.

## With Docker or without Docker

Tokens behave the same. In Docker mode the app answers on the same `http://localhost:3000` from your computer, so scripts on your machine use the same URL.

## Common mistakes

### I lost the token right after creating it

**Why:** `plainText` is shown once. Only a digest is stored, so it can't be shown again, by anyone.

**Fix:** revoke it and create a new one:

```bash
curl -b cookies.txt -c cookies.txt -X DELETE http://localhost:3000/api/auth/user/api-tokens/<id> -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

### Creating a token answers 419

```text
{"type":"https://strutvane.dev/errors/csrf-token-mismatch","title":"Page expired","status":419,"code":"csrf_token_mismatch","detail":"This request could not be verified as coming from this site. Reload the page and try again."}
```

**Why:** the request carried the session cookie but no `X-XSRF-TOKEN` header (or an old one). Every request that changes something with a session cookie needs it.

**Fix:** send the `XSRF-TOKEN` cookie's value back as a header, as in [the smallest example](#the-smallest-example): `-b cookies.txt -c cookies.txt -H "X-XSRF-TOKEN: $(xsrf)"`. Read it again with `$(xsrf)` on every call, because it changes when the session changes (after switching teams, for example).

### Creating a token answers 403 forbidden

```text
{"type":"about:blank","title":"You are not allowed to do this.","status":403,"code":"forbidden"}
```

**Why:** the request to an auth route had no `Origin` header, or one that isn't your app's address. Sign-in and the other auth routes refuse such changes.

**Fix:** add `-H "Origin: http://localhost:3000"`, with the address from `APP_URL` in your `.env`.

### Creating a token answers 423

```text
{"type":"about:blank","title":"Confirm your password to continue.","status":423,"code":"password_confirmation_required"}
```

**Why:** creating a token needs a recent password confirmation (in the last 3 hours).

**Fix:** confirm with `POST /api/auth/user/confirm-password` (step 3 of [the smallest example](#the-smallest-example)), then create the token again. See [Password Reset](../passwords/#confirming-the-password-before-sensitive-actions).

### My token gets 403 forbidden or tenant_required

```text
{"type":"https://strutvane.dev/errors/forbidden","title":"Not allowed","status":403,"code":"forbidden","detail":"You don't have permission to do this."}
{"type":"https://strutvane.dev/errors/tenant-required","title":"Workspace required","status":403,"code":"tenant_required","detail":"Select a workspace (tenant) before doing this."}
```

**Why:** your app has teams, the route reads team data, and the token isn't bound to the team (or is bound to another one). An unbound token acts outside any team.

**Fix:** create a token bound to the team: `node strut auth:token:create <email> --name <name> --team <slug>` (see [Tokens in an app with teams](#tokens-in-an-app-with-teams)).

### My script suddenly gets 401

```text
{"status":401,"code":"unauthenticated"}
```

**Why:** the token expired (one year by default), was revoked, or the owner reset or changed their password, which revokes all their tokens.

**Fix:** create a new token and update the script's secret. Put the `expiresAt` date in your calendar.

### My token gets 403 insufficient_token_ability

```json
{"status":403,"code":"insufficient_token_ability","title":"This API token cannot be used for this request"}
```

**Why:** the token was created with a limited list of abilities, and limited tokens are refused on app routes in 0.5.

**Fix:** create a token without `abilities` (it gets `*`), and keep one token per program so each can be revoked alone.

### Creating a token answers `not_allowed`

```json
{"code":"validation_failed","issues":[{"path":["abilities"],"field":"abilities","code":"not_allowed","message":"This value is not allowed."}]}
```

**Why:** you asked for an ability outside the app's `tokens.abilities` list, or wrote it with a colon (`post:view`).

**Fix:** use dots and stay inside the list, or widen the list:

```ts title="config/auth.ts"
tokens: { abilities: ['post.*', 'tag.view', 'invoice.export'] },
```

### The token works but the request is still 403 or 404

**Why:** your policy refuses the user (403), or the user may not even see that record (404). A token never widens what its user may do.

**Fix:** check the policy for that user. See [Authorization](../authorization/).

### My browser code sends the token and also gets CSRF errors on other calls

**Why:** some requests go out with the bearer header and some with only the cookie. Cookie requests need CSRF protection; bearer requests don't.

**Fix:** in your own React UI, don't use tokens at all: the session cookie and the CSRF header are handled for you. Tokens are for programs outside the browser.

### POST /user/api-tokens answers 404

```text
{"status":404,"code":"not_found"}
```

**Why:** the `apiTokens` feature is off.

**Fix:**

```ts title="config/auth.ts"
features: { apiTokens: true },
```

## Next steps

- [Authorization](../authorization/): the policies every token request must also pass.
- [Authentication](../authentication/): sessions, sign-in and the auth middleware.
- [CSRF Protection](../csrf/): why bearer requests skip the check.
- [Audit](../audit/): where token creation and revocation are recorded.
