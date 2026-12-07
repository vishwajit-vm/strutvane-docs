---
title: "API Tokens"
description: "Give scripts, mobile apps and other servers their own personal access tokens with an expiry, use them from code, and handle expired, revoked and mistyped tokens."
---

Your React UI signs in with a cookie session. But a nightly script, a mobile app or a partner's server has no browser. For them, a user creates a **personal access token**: a long secret string they paste into the other program, which sends it with every request. The token acts as that user until it **expires** or is **revoked** (switched off).

In Strutvane, tokens are the `apiTokens` feature in `config/auth.ts`, part of `@strutvane/auth`. A new app has it on.

:::tip[In short]
A signed-in user creates a token with `POST /api/auth/user/api-tokens`, copies the `svp_…` secret once, and the program sends `Authorization: Bearer svp_…`.
The token acts as its user, your policies still decide, and it expires after a year unless you choose sooner.
:::

## The smallest example

1. **Create a token** while signed in. Creating one needs a recent [password confirmation](../passwords/#confirming-the-password-before-sensitive-actions), because a token is a new, long-lived way into the account:

   ```bash
   curl -X POST http://localhost:3000/api/auth/user/api-tokens \
     -H "Content-Type: application/json" \
     -H "Origin: http://localhost:3000" \
     -H "Cookie: <your session cookie>" \
     -d '{"name":"Nightly export"}'
   ```

   **What you'll see:**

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

2. **Copy `plainText` now.** It's shown this one time. Only a digest (a one-way fingerprint) is stored, so nobody can show it again.

3. **Use it** from the other program:

   ```bash
   curl http://localhost:3000/api/posts -H "Authorization: Bearer svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b"
   ```

   **What you'll see:** the same posts list the user would see in the browser, filtered by your [policies](../authorization/).

With no `abilities` given, the token gets every ability (`["*"]`), and that's the kind of token that works on your app's routes today (see [Abilities](#abilities-what-a-token-may-do)).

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
curl -X POST http://localhost:3000/api/auth/user/api-tokens \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "Cookie: <your session cookie>" \
  -d '{"name":"CI deploy","abilities":["post.view","post.create"],"expiresInDays":90}'
```

**What you'll see:** a token whose `abilities` are `["post.view","post.create"]` and whose `expiresAt` is 90 days away.

:::caution[Limited tokens are refused on app routes in 0.4]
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
curl http://localhost:3000/api/auth/user/api-tokens -H "Cookie: <your session cookie>"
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
curl -i -X DELETE http://localhost:3000/api/auth/user/api-tokens/0193a1d5-9c0a-7b21-8d4e-2f3a4b5c6d7e \
  -H "Origin: http://localhost:3000" -H "Cookie: <your session cookie>"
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
curl -X DELETE http://localhost:3000/api/auth/user/api-tokens/<id> -H "Origin: http://localhost:3000" -H "Cookie: <your session cookie>"
```

### Creating a token answers 423

```text
{"status":423,"code":"password_confirmation_required","title":"Confirm your password to continue."}
```

**Why:** creating a token needs a recent password confirmation.

**Fix:** confirm with `POST /api/auth/user/confirm-password`, then create the token again. See [Password Reset](../passwords/#confirming-the-password-before-sensitive-actions).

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

**Why:** the token was created with a limited list of abilities, and limited tokens are refused on app routes in 0.4.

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
