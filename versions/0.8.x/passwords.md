---
title: "Password Reset"
description: "Let people reset a forgotten password safely, change it from their settings, confirm it before sensitive actions, and choose the password rules and common-password checks your app enforces."
---

People forget passwords. That's normal, and it's fine. **Password reset** lets them prove they own their email address and pick a new one, without anyone (you included) ever seeing the old one. This page also covers the rest of a password's life: the **rules** a new password must pass, **changing** it from the settings page, and **confirming** it again before sensitive actions.

Password sign-in is the `password` feature in `config/auth.ts` (on in a new app; "email link only" apps set `password: false, emailLink: true`). Reset is the `passwordReset` feature, always on when `password` is, and confirming is the `passwordConfirmation` feature. You don't build these routes: they come with `@strutvane/auth`, and the admin UI's sign-in screens already call them.

:::tip[In short]
`POST /api/auth/forgot-password` mails a one-time link; `POST /api/auth/reset-password` sets the new password and signs the user out everywhere.
Passwords need 12 characters, no "one capital, one symbol" rules, and common ones like `password1234` are refused (`passwords.rejectCommon`).
:::

## The smallest example

Ask for a reset link:

```bash
curl -X POST http://localhost:3000/api/auth/forgot-password \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"email":"ada@my-app.test"}'
```

**What you'll see:**

```json
{"status":"sent"}
```

A mail arrives with a link like this (where it arrives in development: [below](#where-the-mail-goes-in-development)):

```text
http://localhost:3000/reset-password/q8Zr0d0wQm1cJb7X2pV4nT6yK9aE3sH5uL1fG8iD2oA
```

The link opens the admin UI's "Choose a new password" screen. The screen sends the token with the new password; here is the same request by hand:

```bash
curl -i -X POST http://localhost:3000/api/auth/reset-password \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"token":"q8Zr0d0wQm1cJb7X2pV4nT6yK9aE3sH5uL1fG8iD2oA","password":"a long sentence I can remember 42"}'
```

**What you'll see:**

```text
HTTP/1.1 204 No Content
```

The password is changed. The reset doesn't sign the user in: they sign in with the new password next.

## How a reset works, step by step

1. **The request.** Someone types an email on the "Forgot password?" page. The app always answers `{"status":"sent"}`, whether or not the email has an account, so the page can't be used to find out who has one.
2. **The token.** If the account exists, the app makes a **token**: 256 random bits, written in the link. Only a **keyed digest** of it (a fingerprint made with a key derived from your `APP_KEY`) is stored, so even someone reading your database can't use it.
3. **The mail** goes to the address **stored on the account**, never to the text the person typed. That matters: `Ada@x.test`, or a look-alike with an accent, can't redirect someone else's reset. The work happens after the answer, so the answer takes the same time either way.
4. **The reset.** The new password is checked against the [rules](#password-rules) **first**. A too-short password gets an error and the link still works, so a typo doesn't waste it.
5. **One use.** The token is then used up in one step. If two tabs submit at the same moment, exactly one wins; the other gets `invalid_token`.
6. **Clean-up.** A reset only proves the person can read the mailbox, so it removes every other way into the account: all sessions, API tokens, passkeys, the authenticator app (two-factor) with its recovery codes, remembered devices, and every other reset and email link. It also lifts a password lockout, and mails the owner a "your password was changed" notice that lists what was removed.

### What the reset link looks like

| Detail | Value |
|---|---|
| Path | `/reset-password/<token>` on your `APP_URL` (the token is 43 characters, base64url) |
| Lifetime | 60 minutes (`links.passwordResetMinutes`) |
| Uses | one |
| Dies early when | the password changes by any route, or another reset completes |

## Password rules

Every new password (sign-up, reset, change, and the `auth:user:*` commands) passes the same rules:

| Rule | Default | Setting in `config/auth.ts` |
|---|---|---|
| At least this many characters | **12** | `passwords.min` (8 or more) |
| At most this many characters | 256 | `passwords.max` |
| Not a common password | **on** | `passwords.rejectCommon`, see [Breached and common passwords](#breached-and-common-passwords) |

Length is counted in characters after Unicode normalisation, so an emoji or an accented letter counts as one. There are **no composition rules** ("one capital, one digit, one symbol"). They make passwords harder to remember without making them harder to guess, so the US standards body NIST (SP 800-63B) advises against them. A long sentence is a great password.

Change the length rules:

```ts title="config/auth.ts"
export default {
  // the rest of the file is unchanged
  passwords: {
    rejectCommon: true,
    min: 14,
    max: 200,
  },
}
```

**What you'll see:** a 13-character password is refused. A `min` below 8 stops the app at start-up, so a weak setting can't go live by accident:

```text
RangeError: auth config: passwords.min must be at least 8 and at most max
```

### What a refused password looks like

```text
HTTP/1.1 422 Unprocessable Content
content-type: application/problem+json

{"status":422,"code":"weak_password","title":"Choose a stronger password.","issues":[{"path":["password"],"field":"password","code":"too_short","message":"This value is too short."}]}
```

Your form can show a message per issue `code`:

| Issue code | Meaning |
|---|---|
| `too_short` | fewer characters than `passwords.min` |
| `too_long` | more characters than `passwords.max` |
| `compromised` | the common-password (or breach) check matched |
| `check_unavailable` | a breach service couldn't be reached and the app [fails closed](#when-the-breach-service-is-down) |
| `required` (`validation_failed`) | no password was sent, or it wasn't a string |

## Breached and common passwords

A common password is the first one an attacker tries, so **apps refuse common passwords by default**. The check runs wherever a password is set: sign-up, reset, a change from settings, `node strut auth:user:create` and `node strut auth:user:password`.

The switch lives in `config/auth.ts`, which a new app already has:

```ts title="config/auth.ts"
export default {
  // the rest of the file is unchanged
  passwords: {
    // Refuse common passwords (the default). false turns the check off.
    rejectCommon: true,
  },
}
```

The built-in check, `commonPasswordCheck`, works offline: no network call, nothing leaves your server. It refuses a list of the most used long passwords (`password1234`, `qwerty123456`, `correcthorsebatterystaple`…), compared without spaces and case, and any password that is one character repeated.

**What you'll see** when someone picks one (status `422`):

```json
{"status":422,"code":"weak_password","title":"Choose a stronger password.","issues":[{"path":["password"],"field":"password","code":"compromised","message":"This password has appeared in a data breach. Choose another one."}]}
```

From the command line, the same refusal reads:

```text
This password is a common or breached one; choose another. Nothing was changed.
```

**Why it's on by default:** length alone doesn't stop `password1234`. Refusing the well-known ones costs your users nothing and follows the same NIST advice the length rule comes from.

### Checking against a breach service

For a stronger check, `@strutvane/auth` also exports `rangeBreachCheck(fetchRange)`. It asks a "k-anonymity" breach service such as Pwned Passwords: only the **first 5 characters** of the password's SHA-1 hash leave your server, and the service answers with every matching ending. So the service never learns the password.

| Check | What it does | Network |
|---|---|---|
| `commonPasswordCheck` | the built-in list above; used while `rejectCommon` is `true` | none |
| `rangeBreachCheck(fetchRange)` | asks a breach service, sending only a 5-character hash prefix | one request |

A breach check is given to the auth engine as its `passwordCheck`, and it **replaces** the built-in common-password check. Here is the check function itself:

```ts title="app/auth/password-check.ts"
import { rangeBreachCheck } from '@strutvane/auth'
import { safeFetch } from '@strutvane/framework'

/**
 * Refuse passwords found in public breaches. Only the first 5 hex characters of the SHA-1
 * leave the server. safeFetch adds a timeout and a response size cap.
 */
export const passwordCheck = rangeBreachCheck(async (prefix) => {
  const response = await safeFetch(`https://api.pwnedpasswords.com/range/${prefix}`, { timeoutMs: 3000 })
  if (response.status !== 200) throw new Error(`breach service answered ${response.status}`)
  return response.text()
})
```

:::caution[Not yet available]
A generated app has no setting in `config/auth.ts` for your own `passwordCheck` (or `passwordCheckOnUnknown`) yet. Both work when you build the auth engine yourself. Until a setting exists, the built-in `rejectCommon` check is what a generated app uses.
:::

### When the breach service is down

If a breach check can't run (a timeout, an outage), it answers "unknown". You choose what happens then:

| `passwordCheckOnUnknown` | What happens | When to pick it |
|---|---|---|
| `'open'` (default) | the password is **allowed**, and a warning is logged | most apps: a third-party outage shouldn't stop every sign-up and reset |
| `'closed'` | the password is **refused** with issue `check_unavailable` | apps where a weak password is worse than a failed sign-up |

### Your own rules

:::caution[Not yet available]
A rule builder for extra rules (for apps that are *required* to use composition rules by a contract or an auditor) isn't built yet. Today the rules are the length settings and the common-password check above.
:::

## Changing a password from settings

A signed-in user changes their password by sending their current one. The `-b`/`-c cookies.txt` options and the `xsrf` helper come from signing in with curl: see [Calling these routes from a terminal](../authentication/#calling-these-routes-from-a-terminal).

```bash
curl -i -b cookies.txt -c cookies.txt -X PUT http://localhost:3000/api/auth/user/password \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"current":"a long sentence I can remember 42","password":"an even longer sentence I will remember 43"}'
```

**What you'll see:** `204 No Content`, and a **new session id** in `set-cookie` (the old id stops working). On top of that:

- **every other session** of this user is signed out (a thief's session included);
- every **API token** is revoked;
- outstanding reset and email links stop working (an old link must never reset the *new* password);
- remembered "skip two-factor on this device" browsers are forgotten;
- a "your password was changed" mail goes to the account's address.

Passkeys and the authenticator app are **kept**, because the user has proved the current password a moment ago. To remove them too, set `passwords: { keepSecondFactorsOnChange: false }` in `config/auth.ts`.

A wrong current password:

```json
{"status":422,"code":"invalid_credentials","title":"These credentials do not match our records.","issues":[{"path":["current"],"field":"current","code":"mismatch","message":"This value does not match."}]}
```

**Accounts without a password** (people who sign in with an email link or a passkey) set their first password the same way, without `current`, after a recent [password confirmation](#confirming-the-password-before-sensitive-actions) with their passkey. They always keep their passkeys.

While an admin is [impersonating](../authentication/#impersonation) a user, changing that user's password is refused.

## Confirming the password before sensitive actions

Some actions ask for the password again, even when the user is signed in. That protects them if they left a laptop unlocked. These include turning two-factor on or off, new recovery codes, creating an API token, adding a passkey and starting an impersonation. Without a recent confirmation they answer:

```text
HTTP/1.1 423 Locked
content-type: application/problem+json

{"status":423,"code":"password_confirmation_required","title":"Confirm your password to continue."}
```

Your UI asks for the password and confirms:

```bash
curl -i -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/confirm-password \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"password":"a long sentence I can remember 42"}'
```

**What you'll see:** `204 No Content`. The confirmation counts for **3 hours** (`sessions.confirmPasswordMinutes`, default 180); then retry the original action. Confirmations are limited to 5 attempts per 5 minutes per account. Passkey-only users confirm with a passkey (`mode: "confirm"`, see [Authentication](../authentication/#signing-in-with-a-passkey)).

:::caution[Not yet available]
A `password.confirm` route middleware, to ask for a recent confirmation on your own routes, isn't built yet. The sign-in flows above already require it where it matters.
:::

## Rate limits

| What | Limit (default) | Setting |
|---|---|---|
| Asking for a reset link, per IP | 5 per 15 minutes | `limits.resetPerIp` |
| Asking for a reset link, per account | 3 per 15 minutes | `limits.resetPerAccount` |
| Submitting a new password, per IP | 5 per 15 minutes | (same as `resetPerIp`) |
| Confirming the password, per account | 5 per 5 minutes | `limits.confirmPasswordPerAccount` |

IPv6 addresses are grouped by `/64`. Over the limit:

```text
HTTP/1.1 429 Too Many Requests
retry-after: 600
content-type: application/problem+json

{"status":429,"code":"rate_limited","title":"Too many attempts. Please try again later."}
```

## When mail is down

The reset request answers `{"status":"sent"}` **even if the mail server is down**. That's deliberate: an answer that depended on delivery would reveal whether the account exists. The failure is written to your log (by mail kind only; the link is never logged).

So when a user says "the reset mail never came":

1. Check the log for a mail failure.
2. Check where mail goes in this environment (next section).
3. Let them ask again after a minute: a new link works even if the first one arrives late, and both stop working once one is used.

## Where the mail goes in development

- **With a real mail server** (`MAIL_MAILER=smtp`; with Docker that's the **Mailpit** inbox at `http://localhost:8025`), open the mail and click the link.
- **Without one** (`MAIL_MAILER` unset or `log`), in local development the whole mail, link included, is added to `storage/logs/mail.log`. Copy the link from there.

See [Mail](../mail/) for production mailers.

## Resetting a password from the command line

Locked out of the admin account, or never saw the installer's one-time password? Don't worry: you can set a new password from the terminal:

```bash
node strut auth:user:password admin@my-app.test
```

**What you'll see:** it asks for the password twice (hidden), then:

```text
Password set for admin@my-app.test. Signed out 1 session(s) and revoked 0 personal access token(s). Sign in with the new password.
```

The same password rules apply, common passwords included. In a script, pass the **name** of an environment variable that holds the password: `--password-env ADMIN_PASSWORD`. The password itself is never a flag, so it doesn't end up in your shell history. To make a brand-new account instead, use `node strut auth:user:create` ([Authentication](../authentication/#creating-accounts-from-the-command-line)).

## Common mistakes

### The reset link says "invalid or has expired"

```text
{"status":422,"code":"invalid_token","title":"This link or token is invalid or has expired."}
```

**Why:** one of these, all answered the same on purpose: the link is older than 60 minutes; it was already used; another reset was completed since; the password was changed in settings since; or the link was cut short when copied (mail apps sometimes wrap long links).

**Fix:** ask for a new link from the "Forgot password?" page. If links expire before people get to them, lengthen them:

```ts title="config/auth.ts"
links: { passwordResetMinutes: 120 },
```

### My new password is refused as `compromised`, but it's long

```text
This password is a common or breached one; choose another. Nothing was changed.
```

**Why:** it's on the common list after spaces and case are removed (`Correct Horse Battery Staple` is the most famous example), or it's one character repeated.

**Fix:** pick another one; a password manager's generator is a good friend here. Only if your organisation really needs it, turn the built-in check off:

```ts title="config/auth.ts"
passwords: { rejectCommon: false },
```

### Nobody can sign up or reset since the breach service went down

```json
{"code":"weak_password","issues":[{"path":["password"],"field":"password","code":"check_unavailable","message":"The password could not be checked right now. Try again later."}]}
```

**Why:** your engine fails closed (`passwordCheckOnUnknown: 'closed'`) and the breach service can't be reached.

**Fix:** switch to `'open'` until it's back, or check the network path from your server (proxies, firewall). The [HTTP client](../http-client/) refuses private addresses, so a breach mirror inside your network must be allowed explicitly.

### After a password change, my scripts get 401

**Why:** a reset and a change from settings both revoke every API token, on purpose: if someone else had access, their tokens stop working too.

**Fix:** create new tokens afterwards. See [API Tokens](../api-tokens/).

### "These credentials do not match" when changing the password

```text
{"code":"invalid_credentials","issues":[{"path":["current"],"field":"current","code":"mismatch","message":"This value does not match."}]}
```

**Why:** the `current` field doesn't match. Password managers sometimes fill the *new* password into both fields.

**Fix:** send the current password in `current` and the new one in `password`.

### My own reset page loses the token when it reloads

**Why:** the page reads the token from the URL, then a redirect drops it.

**Fix:** read the last path segment once and keep it in the form:

```ts title="resources/ui/pages/auth/reset-password.tsx"
const token = window.location.pathname.split('/').pop() ?? ''
```

## Next steps

- [Authentication](../authentication/): every sign-in method and the sessions list.
- [Hashing](../hashing/): how passwords are stored.
- [Email Verification](../email-verification/): proving an address before using it.
- [Mail](../mail/): sending real mail in production.
