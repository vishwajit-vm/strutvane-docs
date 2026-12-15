---
title: "Email Verification"
description: "Make sure people own the email address on their account: switch verification on, understand the signed link, resend it, and handle expired or edited links."
---

**Email verification** proves that a person can read mail sent to the address on their account. Until they confirm the link you mailed them, the account is **unverified**. You'd want this before sending invoices to that address, before letting them join a team, or before trusting the address for a password reset.

In Strutvane it's the `emailVerification` switch in `config/auth.ts`, part of `@strutvane/auth`. A new app has it on.

:::tip[In short]
Keep `emailVerification: true` in `config/auth.ts`. Strutvane mails a signed link that expires after 60 minutes and can't be edited.
The person opens it, presses **Confirm**, and their address is verified. Nothing to store, nothing to clean up.
:::

## The smallest example

1. Check that it's on (a new app already has this):

   ```ts title="config/auth.ts"
   // the rest of the file (passwords, roles, …) is unchanged
   export default {
     features: {
       password: true,
       emailVerification: true,
       // …the other switches stay as they are
     },
   }
   ```

2. A new user signs up (with `registration` on) or is created by an admin. They receive a mail with a link like:

   ```text
   http://localhost:3000/email/verify/42/4f1c2e7a0b4d6f8e1a3c5b7d9e0f2a4c6b8d0e1f?expires=1763202121&signature=5d1c8a3e…
   ```

3. They open it. The admin UI shows a short page with a **Confirm** button, and they press it.

**What you'll see:** the page says the address is verified, and `GET /api/auth/user` now shows the account as verified.

:::note[Why a button, and not a plain click?]
Mail scanners and link previews open every link in a mail by themselves. If opening the link verified the address, a scanner could do it before the owner ever saw the mail. So opening the link only **shows** the page; pressing **Confirm** sends a `POST`, and that's what verifies.
:::

## The link, piece by piece

```text
/email/verify/{id}/{hash}?expires={expires}&signature={signature}
```

| Part | Example | What it is |
|---|---|---|
| `{id}` | `42` | the user's id |
| `{hash}` | `4f1c2e7a…` (40 hex characters) | a keyed digest (a fingerprint made with a secret key) of the user's **current** address |
| `expires` | `1763202121` | when the link stops working, in seconds since 1970 |
| `signature` | `5d1c8a3e…` | an HMAC (a tamper-proof stamp) over the id, the hash and the expiry, made with a key derived from your `APP_KEY` |

What this gives you:

- **It can't be edited.** Change any character (another user's id, a later `expires`) and the signature no longer matches.
- **It expires.** 60 minutes by default (`links.verificationMinutes`).
- **It's tied to the address.** If the user changes their email, links sent to the old address stop working, because the `{hash}` no longer matches.
- **Nobody can make one from an email alone.** The hash needs your secret key, not only the address.
- **It needs no session.** The signature is the proof, so the link works on a phone even if the user signed up on a laptop.
- **Confirming twice is harmless.** The second time changes nothing.
- **Nothing is stored.** The link carries everything; there's no table of verification tokens to clean up.

### What confirming answers

The admin UI sends the confirmation for you. If you build your own screen, send a `POST` to the same path under the auth API, with the same query string:

```bash
curl -X POST "http://localhost:3000/api/auth/email/verify/42/4f1c2e7a…?expires=1763202121&signature=5d1c8a3e…" \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -d '{}'
```

**What you'll see:** one of two answers.

```json
{ "status": "verified" }
```

```json
{ "status": "set-password", "token": "…" }
```

The second one appears only for an account that had **never** been verified and had a password set from somewhere else. Proving the address for the first time removes the other ways into that account, to keep a stranger's password from surviving. So the owner chooses a new password with the `token`, on the `/reset-password/{token}` screen.

## Resending the link

A signed-in, unverified user asks for a fresh link (your "check your inbox" screen has a **Send it again** button). The `-b`/`-c cookies.txt` options and the `xsrf` helper come from signing in with curl: see [Calling these routes from a terminal](../authentication/#calling-these-routes-from-a-terminal).

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/email/verification-notification \
  -H "Origin: http://localhost:3000" \
  -H "X-XSRF-TOKEN: $(xsrf)"
```

**What you'll see:** one of two answers:

```json
{"status":"sent"}
```

```json
{"status":"already-verified"}
```

Resending is limited per account, so the button can't be used to flood someone's inbox:

| Limit | Default | Setting |
|---|---|---|
| Wait between two mails | 60 seconds | `limits.verificationResendCooldown` |
| Mails per hour | 6 | `limits.verificationResendPerAccount` |

Only a mail that was actually sent starts the 60-second wait, so a refused click doesn't push it further away. Too soon, and you get:

```text
HTTP/1.1 429 Too Many Requests
retry-after: 42
content-type: application/problem+json

{"status":429,"code":"rate_limited","title":"Too many attempts. Please try again later."}
```

Show the `retry-after` seconds as a countdown on the button.

## Requiring a verified email on routes

Some actions should wait until the address is proven, for example sending invoices. The engine refuses those with `403 email_not_verified`, and your UI can recognise that code and send the user to the "check your inbox" screen.

```json
{"status":403,"code":"email_not_verified","title":"Verify your email address first."}
```

:::caution[Not yet available]
A `verified` route middleware (`.middleware('auth', 'verified')`) isn't built yet in 0.5. Until it is, check `emailVerified` on the signed-in user in your controller, or keep those actions in the auth flows that already require it (for example joining a team).
:::

## Registration and verification together

With both `registration` and `emailVerification` on, signing up **doesn't sign you in**:

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"name":"Grace","email":"grace@example.com","password":"a long sentence I can remember 42"}'
```

**What you'll see:** `{"status":"verification-sent"}` and no session. You get the **same answer if the email is already taken**: the owner of that address gets a mail about it instead of a verification link. That way, the sign-up form can't be used to find out who has an account.

## Edge cases you'll meet

| Situation | What happens |
|---|---|
| The link is older than 60 minutes | `403 signature_expired`; the user asks for a new one |
| The link was edited (id, hash, expires or signature) | `403 invalid_signature` |
| The user changed their address after the mail was sent | `403 invalid_signature` (the hash no longer matches) |
| The user already verified | nothing changes |
| The user was deleted | `403 invalid_signature`, the same answer as an edited link |
| The link is opened on another device | works: no session needed |
| `APP_KEY` changed since the mail was sent | `403 invalid_signature`; the user asks for a new link |
| A mail scanner opens the link first | nothing happens: opening only shows the page, and only **Confirm** verifies |

Every bad link gets the same `invalid_signature` answer, so nobody learns which part was wrong. Only an expired link gets its own code, `signature_expired`, so your page can offer "send me a new link".

## When mail is down

`POST /api/auth/email/verification-notification` still answers `{"status":"sent"}` and starts the 60-second wait. The failure goes to your log (the mail kind only; the link is never logged, because it's a secret). If users report missing mail, check the log, then where mail goes (below).

## Where the mail goes in development

The new app's `app/mail/auth-mailer.ts` decides (it's your file, so you can change the wording):

- **A real mail server** (`MAIL_MAILER=smtp`) sends every mail, in every environment. With Docker, the app's mail goes to the **Mailpit** inbox at `http://localhost:8025`; click the link there.
- **No real mail server** (`MAIL_MAILER` unset, `log` or `array`) in local development or tests: the whole mail, link included, is added to `storage/logs/mail.log`. Copy the link into your browser.
- **No real mail server** anywhere else (staging, production): nothing is written anywhere, because the links are secrets. The failure is logged without the link.

Links are built from `APP_URL`, so they point at `http://localhost:3000` in development. On a server, set `APP_URL` to your real address, or the links will point at localhost.

## Settings

| Setting in `config/auth.ts` | Default | Meaning |
|---|---|---|
| `features.emailVerification` | on in a new app | the whole feature; off means no routes at all |
| `links.verificationMinutes` | 60 | how long a link works |
| `limits.verificationResendCooldown` | 1 per 60 s | wait between resends |
| `limits.verificationResendPerAccount` | 6 per hour | resends per hour |

A switched-off feature doesn't exist: `/email/verify/…` and `/email/verification-notification` answer the same `404 not_found` as a path that was never there.

## Common mistakes

### Every link answers invalid_signature or signature_expired

```text
{"status":403,"code":"invalid_signature","title":"This link is invalid."}
{"status":403,"code":"signature_expired","title":"This link has expired."}
```

**Why:** most often the link is older than 60 minutes, the mail app wrapped the long link across two lines so it was cut, or `APP_KEY` differs between the server that sent the mail and the one that checked it.

**Fix:** ask for a new link. If you run several servers, make sure they all share the same `APP_KEY`.

### The links in the mail point at localhost on my server

**Why:** links are built from `APP_URL`, and the server still has the development value.

**Fix:**

```ini title=".env.production"
APP_URL=https://app.example.com
```

### "Send it again" answers 429

```text
{"status":429,"code":"rate_limited","title":"Too many attempts. Please try again later."}
```

**Why:** the last mail went out less than 60 seconds ago, or 6 mails were sent this hour.

**Fix:** wait for the seconds in the `retry-after` header. Disable the button and show a countdown so people don't keep clicking.

### `/email/verify/…` answers 404

```text
{"status":404,"code":"not_found"}
```

**Why:** `emailVerification` is off, so its routes don't exist.

**Fix:**

```ts title="config/auth.ts"
features: { emailVerification: true },
```

### Verified users still get email_not_verified

**Why:** the request is made with an old session that was loaded before verification, or as a different user than you think.

**Fix:** check `GET /api/auth/user` with the same cookie or token. Sign out and in again if your UI cached the user.

### My mail doesn't arrive at all

**Why:** in development without a mail server, nothing is sent: the mail is written to `storage/logs/mail.log` instead. On a server without `MAIL_MAILER`, mail fails on purpose and the log says so.

**Fix:** look in `storage/logs/mail.log`, or start the Docker services and open Mailpit at `http://localhost:8025`. On a server, set `MAIL_MAILER` and its settings. See [Mail](../mail/).

## Next steps

- [Authentication](../authentication/): registration, sign-in and the auth middleware.
- [Password Reset](../passwords/): the other emailed link.
- [Mail](../mail/): sending real mail in production.
- [Middleware](../middleware/): how `auth` runs on routes.
