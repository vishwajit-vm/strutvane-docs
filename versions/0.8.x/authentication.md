---
title: "Authentication"
description: "Sign people in with a password, an emailed link or a passkey; add two-factor, sessions, API tokens, teams and impersonation; and switch each feature on or off."
---

**Authentication** is how your app knows *who* is making a request: someone signs in once, and every later request carries proof that it's them. (Deciding *what* they may do is [authorization](../authorization/), a separate step.) In Strutvane, authentication comes from **`@strutvane/auth`**, which is part of every new app. You choose what it does in the installer, and you can change your mind later in `config/auth.ts`.

This page covers every sign-in method, two-factor, passkeys, sessions, API tokens, teams, impersonation and the switches that turn each feature on or off.

:::note[What's in 0.8]
`@strutvane/auth` 0.5.10 is the newest release, and part of every new app that has sign-in. It works with `@strutvane/framework` 0.5.6 or later, 0.6 and 0.7 (its range is `^0.5.6 || ^0.6.0 || ^0.7.0`), so moving to framework 0.7 needs auth 0.5.10 but no new auth line. **It doesn't accept framework 0.8 yet** (checked on 2027-01-02): keep an app with sign-in on framework 0.7 until an auth release accepts 0.8. It has no API changes since 0.4. Since `@strutvane/ui` 0.6.1 the admin has **Profile** and **Security** pages built on auth's routes, and asks for the two-factor code at sign-in ([Frontend](../frontend/#the-user-menu-profile-and-security-pages)). Since 0.5.1 it keeps accounts and sessions in MySQL and MariaDB too, and it never falls back to memory once a database is configured. A front end on another origin now needs to be listed in both `auth.trustedOrigins` and [`csrf.origins`](../csrf/#app-wide-settings-in-configsessionts-smallest). Its routes live **under your API prefix**: with the default `/api`, sign-in is `POST /api/auth/login`, the current user is `GET /api/auth/user`, and so on (an app that versions its API, say `/api/v1`, gets `/api/v1/auth/*`). `node strut auth:user:create` makes an account that can sign in ([below](#creating-accounts-from-the-command-line)), and common passwords are refused by default ([Passwords](../passwords/#breached-and-common-passwords)). Since 0.5.7 you can pick an [auth kit](#auth-kits-pick-what-you-need-switch-later) and switch it later with `node strut auth:kit`, and `node strut auth:recover` gets an account back in from the server's terminal ([below](#getting-back-in-with-authrecover)). After updating to 0.5.7, run `node strut auth:migration`, then `node strut migrate`, so revocation reaches every request ([Release Notes](../releases/#auth-057)).
:::

:::tip[In short]
Sign-in comes ready in every new app, and each feature (two-factor, passkeys, email links, API tokens, teams) is one switch in `config/auth.ts`. Anything switched off isn't there at all. Use `node strut auth:user:create` to add an account, `node strut auth:user:password` to set a forgotten password, and `node strut auth:recover` when nobody can sign in at all.
:::

A few choices that make it fit business apps:
- **Passkeys and passwordless email links are built in**, not add-ons.
- **Public registration is off by default**: business apps usually invite people.
- API tokens **expire after a year** by default, so a forgotten token doesn't live forever.
- Social login, an OAuth server and enterprise SSO are the add-ons `social-login`, `oauth-server` and `sso`.

## The smallest example

A new app with the default answers (**email and password**) already has sign-in. Start the app and sign in as the first admin from the API:

```bash
curl -i -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"email":"admin@my-app.test","password":"the-password-the-installer-showed-you"}'
```

Use the address from `APP_URL` in your `.env` (the installer picks another port, such as `3001`, when `3000` is taken). `-c cookies.txt` tells curl to keep the cookies in a file, the way a browser would.

**What you'll see** (something like this):

```text
HTTP/1.1 200 OK
content-type: application/json
set-cookie: my_app_session=4kQ…; Path=/; HttpOnly; SameSite=Lax
set-cookie: XSRF-TOKEN=Zp1…; Path=/; SameSite=Lax

{"status":"signed-in"}
```

The `my_app_session` cookie is your **session**: a random id the browser sends with every later request, so the app knows it's you. Its name comes from `SESSION_COOKIE` in `.env` (your app's name plus `_session`); on `https` it gets the `__Host-` prefix, which a sibling subdomain can't set or overwrite. The `XSRF-TOKEN` cookie is the [CSRF](../csrf/) token that requests which change something send back as a header (see [Calling these routes from a terminal](#calling-these-routes-from-a-terminal)). Ask who you are:

```bash
curl -b cookies.txt http://localhost:3000/api/auth/user
```

**What you'll see:**

```json
{
  "user": { "id": "1", "email": "admin@my-app.test", "name": "Admin", "emailVerified": true, "twoFactorEnabled": false },
  "session": { "method": "password", "createdAt": 1763198521000, "passwordConfirmedAt": null },
  "impersonator": null,
  "team": null,
  "roles": ["admin"]
}
```

In a real app you rarely call these routes by hand: the sign-in screen in your React UI does it for you. If the installer **generated** the admin password, the admin must choose a new one before doing anything else (see [The first admin](#the-first-admin)).

### Calling these routes from a terminal

Every request below that **changes** something (any method but `GET`) with your session cookie needs two headers, which your React UI sends for you:

- `Origin` with your app's address (`APP_URL`). Without it the auth routes answer `403 forbidden`.
- `X-XSRF-TOKEN` with the value of the `XSRF-TOKEN` cookie. Without it the answer is `419 csrf_token_mismatch` ([CSRF](../csrf/)).

With curl, keep the cookies from the sign-in above in `cookies.txt`, and define a small helper once per terminal that reads the token back out of that file:

```bash
xsrf() { awk '$6 == "XSRF-TOKEN" { print $7 }' cookies.txt; }
```

Then every example on this page sends `-b cookies.txt -c cookies.txt` (send the cookies, and save any new ones) and `-H "X-XSRF-TOKEN: $(xsrf)"`. The token changes whenever the session id changes (after 2FA, switching teams or impersonating), and `$(xsrf)` always reads the current one. In Windows PowerShell, use `Invoke-RestMethod` with a session variable instead, as shown in [API Tokens](../api-tokens/#the-smallest-example).

Programs that aren't browsers usually shouldn't sign in like this at all: give them an [API token](../api-tokens/), which needs neither header.

## Choosing what you need at install time

The installer asks about sign-in in its **Sign-in** and **Teams** groups (see [Installation](../installation/)). Each answer switches on features in `config/auth.ts`.

| # | Question | Choices (default **bold**) | What it switches on |
|---|---|---|---|
| 5 | ★ How do people sign in? | **Email and password**, email link only (passwordless), no sign-in | password sign-in, or `emailLink`, or nothing |
| 6 | Extra sign-in security | **two-factor**, **email verification**, passkeys, public registration (off) | `twoFactor`, `emailVerification`, `passkeys`, `registration` |
| 7 | Social login | **none**, Google, Microsoft, GitHub, Apple | the `social-login` add-on |
| 8 | Enterprise SSO (needs teams) | **no**, yes | the `sso` add-on |
| 9 | API access for other apps | **personal access tokens**, OAuth 2.1 server, none | `apiTokens`, or the `oauth-server` add-on |
| 10 | Starting roles | **admin + member**, admin + manager + member + viewer | the role preset `admin-member` or `admin-manager-member-viewer` |
| 11 | ★ Teams | **no**, yes | `teams` |
| 12 | How a request picks its team | **team switcher in the app**, subdomain | how the current team is chosen |

★ means the question is asked in **Recommended** mode; the others take their default unless you choose **Custom**.

**The three sign-in modes (question 5):**

- **Email and password** is the classic way in. Password reset is always part of it.
- **Email link only** is **passwordless**: people type their email and get a single-use link that signs them in. Two-factor and passkeys still work on top.
- **No sign-in** is for internal tools behind a gateway. Your generated API then **requires an API token** on every route unless you opt a route out, so nothing is open by accident (deny by default).

:::caution[Not yet available]
**Social login** (question 7) needs the `@strutvane/social-login` package. See [social-login](../packages/social-login/).
:::

:::caution[Coming after 1.0]
**Enterprise SSO** (question 8) and the **OAuth 2.1 server** (question 9) need `@strutvane/sso` and `@strutvane/oauth-server`. See [sso](../packages/sso/) and [oauth-server](../packages/oauth-server/).
:::

## Auth kits: pick what you need, switch later

Since `@strutvane/auth` 0.5.7, an **auth kit** is a named preset of the switches in `config/auth.ts`. There are four, from the smallest to the largest:

- **`api`**: API tokens and password sign-in, no screens.
- **`headless`**: every sign-in feature as endpoints, no screens; your own front end draws them.
- **`basic`**: sign-in, password reset and email verification, with screens.
- **`full`** (the default): everything in `basic`, plus two-factor, passkeys, API tokens and the browser-sessions page.

A kit is a starting point, not a mode: auth only ever reads the switches, so you can still change any of them by hand afterwards.

| Switch | `api` | `headless` | `basic` | `full` (default) |
|---|---|---|---|---|
| `password` | on | sign-in method | sign-in method | sign-in method |
| `emailLink` | off | sign-in method | sign-in method | sign-in method |
| `registration` | off | asked (off) | asked (off) | asked (off) |
| `emailVerification` | off | on | on | on |
| `passwordConfirmation` | on | on | on | on |
| `twoFactor` | off | on | off | on |
| `passkeys` | off | on | off | on |
| `apiTokens` | on | on | off | on |
| `browserSessions` | off | on | off | on |
| `teams` | off | asked (off) | off | asked (off) |
| `impersonation` | off | off | off | off |
| `screens` | off | off | on | on |

"Asked" switches stay off unless you say yes, so public sign-up and teams are never opened by default. "Sign-in method" means password, email links or both (password by default). Teams also follow `config/tenancy.ts`: with tenancy on, teams are on whatever the kit says.

```bash
node strut install:auth --kit api     # a new config/auth.ts with the api kit (default: full)
node strut auth:kit                   # which kit, which switches, what overrides them
node strut auth:kit full              # switch up: writes the switches, copies missing migrations
node strut auth:kit basic --pretend   # switch down: the plan and what it affects, nothing changed
node strut auth:kit basic --confirm   # switch down outside a terminal (in one, you type the kit name)
```

**What changes in your files:** only the `features` object of `config/auth.ts`, value by value, with a comment naming the kit; every other line stays. If the file can't be edited safely (a spread, an expression), it's left alone and the block to paste is printed instead. Switches you changed by hand are kept, and listed, unless you pass `--reset-custom`. Running the same switch twice changes nothing.

**Switching down fails closed.** The command counts what would be affected first, and refuses, changing nothing, when teams exist and teams would turn off, or when any account would be left with no way to sign in. Two-factor secrets and passkeys are kept, unused, so switching back restores them. API tokens are revoked when API tokens turn off, because a token left in place would work again the day they turn back on.

**How the UI knows:** `GET /api/auth/features` answers which features are on, with the same booleans for every caller. `@strutvane/ui` reads it to pick its screens; `screens: false` means your app brings its own.

The kit table is also data, in `@strutvane/auth/kits` (`AUTH_KITS`, `kitFeatures`, `planKitSwitch`, `kitsMatching`), for tools that need it.

:::note[The installer]
`create-strutvane` still writes the switches straight from your answers to the questions above; it doesn't name a kit. Use `node strut auth:kit` in the new app to see which kit matches, or to switch.
:::

## Feature switches

Every switch lives in **`config/auth.ts`**, one switch per feature. The installer writes your answers into this file, and you change them there. There are **no `AUTH_*` keys** in `.env`, and there's no `AUTH_SECRET`: your `APP_KEY` is the one root secret (see [Secrets and `APP_KEY`](#secrets-and-app_key)).

The feature names are the same everywhere: in the installer, in `config/auth.ts` and in these docs.

| Switch | Library default | Default install | What it gives you |
|---|---|---|---|
| `registration` | off | off | `/register` (public sign-up) |
| `emailVerification` | off | **on** | signed verification links, `/email/verification-notification` |
| `passwordReset` | always on | always on | `/forgot-password`, `/reset-password` |
| `passwordConfirmation` | off | **on** | `/user/confirm-password` and the `password.confirm` middleware |
| `twoFactor` | off | **on** | authenticator-app codes and recovery codes |
| `passkeys` | off | off | passkey sign-in and passkeys as a second factor |
| `emailLink` | off | off | passwordless `/email-link` |
| `apiTokens` | off | **on** | personal access tokens |
| `teams` | off | off | teams, invitations, switching |
| `impersonation` | off | off | users with the `impersonate` ability can sign in as another user |
| `browserSessions` | on | on | the sessions page: `/user/sessions` and `/user/other-sessions` (since 0.5.7; on unless set to `false`, so older apps keep it) |
| `screens` | on | on | not an engine switch: tells `@strutvane/ui`, through `GET /api/auth/features`, whether to show the sign-in screens (since 0.5.7; the `api` and `headless` kits turn it off) |

There are two sets of defaults, on purpose:

- **Library default** is what `defineAuthConfig` uses for a switch you leave out: **every optional feature off**. Forgetting a line can only switch something off, never open something up.
- **Default install** is what the installer writes when you keep its default answers. It writes **every switch explicitly**, so the file shows exactly what your app does.

Here is a typical file, with two-factor, email verification and passkeys on:

```ts title="config/auth.ts"
import { defineAuthConfig } from '@strutvane/auth'

export default defineAuthConfig({
  appUrl: process.env.APP_URL ?? 'http://localhost:3000',
  features: {
    registration: false,
    emailVerification: true,
    passwordConfirmation: true,
    twoFactor: true,
    passkeys: true,
    emailLink: false,
    apiTokens: true,
    teams: false,
    impersonation: false,
  },
  passkeys: { rpId: 'localhost', rpName: 'My App', origins: ['http://localhost:3000'] },
  roles: 'admin-member',
})
```

**What you'll see:** the app starts with exactly those routes. Since 0.5.7 the `passkeys` block is optional: without it, passkeys use your `APP_URL` (its host and origin) as the site they belong to. Add the block when people open the app at another address.

**A switched-off feature doesn't exist.** It has no routes, and its paths answer with the **same 404, byte for byte**, as a path that was never there. Its services refuse too, with `not_found`, so calling one from your own controller can't bring it back. Why: a `403` would tell an attacker the feature exists.

```text
HTTP/1.1 404 Not Found
content-type: application/problem+json

{"type":"about:blank","title":"Not found.","status":404,"code":"not_found"}
```

:::note[The error bodies on this page]
Error codes are lowercase `snake_case` everywhere (`invalid_credentials`, `validation_failed`). The `type`, `title` and `detail` you see may read a little differently from the examples here, so in your code, branch on `code`: it's the part that never changes.
:::

## Signing in with a password

Send the email and password. Add `"remember": true` for a long-lived session (see [Sessions](#sessions)).

```bash
curl -i -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"email":"ada@my-app.test","password":"correct horse battery staple","remember":true}'
```

**What you'll see:** one of two answers.

```json
{"status":"signed-in"}
```

or, when the user has two-factor turned on:

```json
{"status":"two-factor-required","methods":["totp","recovery-code","passkey"]}
```

In the second case the user is **not signed in yet**. They hold a short **pending session** (10 minutes) that counts as a guest everywhere, until they answer the [two-factor challenge](#two-factor-authentication).

Every failure gives the **same answer**, whether the email is unknown or the password is wrong, so nobody can find out which emails have accounts:

```text
HTTP/1.1 422 Unprocessable Content
content-type: application/problem+json

{"type":"about:blank","title":"These credentials do not match our records.","status":422,"code":"invalid_credentials"}
```

Behind the scenes:
- Passwords are hashed with **scrypt** (`ln=17`, about 128 MiB of memory per hash), Node's built-in memory-hard algorithm, so guessing passwords from a stolen database is slow and expensive. Old hashes are upgraded on the next sign-in. argon2 may come later as an opt-in hasher; it isn't in 0.8. See [Hashing](../hashing/).
- An unknown email still runs one full hash, so the response time doesn't give it away either.
- Every sign-in starts a **new session id**, so an id planted before sign-in is useless (session fixation).

To sign out:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/logout -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

**What you'll see:** `204 No Content`, and the cookie is cleared.

### Password rules

Every new password (registration, reset, change, and the `auth:user:*` commands) follows NIST SP 800-63B, the US government's password guideline, by default:

- at least **12** characters and at most **256** (`passwords.min`, `passwords.max`);
- not a **common password** (`passwords.rejectCommon`, on by default; see [Passwords](../passwords/#breached-and-common-passwords));
- **no composition rules** ("one capital, one digit, one symbol"): they make passwords harder to remember without making them harder to guess.

A refused password answers with one issue per problem:

```json
{
  "type": "about:blank",
  "title": "Choose a stronger password.",
  "status": 422,
  "code": "weak_password",
  "issues": [
    { "path": ["password"], "field": "password", "code": "too_short", "message": "The password must be at least 12 characters." }
  ]
}
```

Each issue has the same shape everywhere: `path` (the location as a list), `field` (the same path as one dotted string, such as `items.0.title`), a stable `code` and a `message` from the message catalog. More detail: [Passwords](../passwords/).

:::caution[Not yet available]
A `Password` rule builder with composition rules (`mixedCase()`, `numbers()`, `symbols()`). Today the rules are `passwords.min`, `passwords.max` and `passwords.rejectCommon` in `config/auth.ts`, and an issue may carry only `field` and `code`.
:::

## Signing in with an email link

An **email link** (also called a magic link) signs someone in without a password. Turn on `emailLink`, or answer "Email link only" in the installer.

**Step 1: ask for a link.**

```bash
curl -c cookies.txt -X POST http://localhost:3000/api/auth/email-link \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"email":"ada@my-app.test"}'
```

**What you'll see:**

```json
{"status":"sent"}
```

You get this answer **even for an unknown email**, so it can't be used to find accounts. If the account exists, a mail with a link like `http://localhost:3000/api/auth/email-link/<token>` is sent.

**Step 2: use the link.** The link opens a page in your app, which confirms with a **POST** (mail scanners open links with GET to check them, and must not use up the link):

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/email-link/<token> \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"remember":false}'
```

**What you'll see:** `{"status":"signed-in"}`, or `two-factor-required` when the user has two-factor on (an email link never skips 2FA).

The link:
- works **once** and expires after **15 minutes**;
- is **bound to the browser that asked for it** with a cookie, so a forwarded or intercepted link is useless on another device. Opening it in the wrong browser doesn't use it up, so the right browser can still use it.

:::note[Where the mail goes in development]
- **With Docker**, every mail lands in the **Mailpit** inbox at `http://localhost:8025`. See [Docker](../docker/).
- **Without Docker**, new apps use `MAIL_MAILER=log`: the mail, link included, is written to `storage/logs/mail.log` instead of being sent, so you can click the link.
:::

## Signing in with a passkey

A **passkey** is a sign-in key stored on your phone, laptop or password manager (the WebAuthn standard). It can't be phished, and it replaces both the password and the second step. Turn on `passkeys` and give the `passkeys` block in `config/auth.ts`.

A passkey sign-in is two requests that your sign-in page makes with the browser's `navigator.credentials.get()`:

```ts title="resources/ui/lib/passkey-sign-in.ts"
import { startAuthentication } from '@simplewebauthn/browser'

export async function signInWithPasskey(): Promise<void> {
  const options = await fetch('/passkeys/options', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'passwordless' }),
  }).then((response) => response.json())

  const response = await startAuthentication({ optionsJSON: options })

  const result = await fetch('/passkeys/authenticate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ response, remember: true }),
  }).then((res) => res.json())

  console.log(result) // { status: 'signed-in' }
}
```

**What you'll see:** the browser shows its passkey prompt, then `{ status: 'signed-in' }`. A passkey counts as **two factors** (the device plus your fingerprint, face or PIN), so a user with two-factor on isn't asked for a code.

The `mode` is `passwordless` for signing in, `second-factor` for answering a two-factor challenge with a passkey, and `confirm` for [confirming your password](#confirming-the-password) when you have no password. Signed-in users manage their passkeys at `/user/passkeys` (add, list, rename, remove; several per user). Removing the passkey that is your **last way to sign in** (no password, no other passkey) is refused with 409 `last_sign_in_method`, so nobody locks themselves out by accident: add a password or another passkey first.

:::note
`@simplewebauthn/browser` is the browser half of the library the engine uses on the server (`@simplewebauthn/server` 14.1.0, MIT). The generated sign-in screen will do this for you; the code above shows what happens.
:::

## Registration

Public sign-up is **off by default**, because most B2B apps invite people instead. Turn it on with `registration: true` (or the installer's "public registration" choice).

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"name":"Grace","email":"grace@example.com","password":"correct horse battery staple"}'
```

**What you'll see:**
- With email verification **on**: `{"status":"verification-sent"}`, and no session yet. You get the **same answer when the email is already taken**; the owner of that address gets a "someone tried to register" mail instead. So registration can't reveal who has an account.
- With email verification **off**: `{"status":"signed-in"}`. A taken email has to be reported, as `email_taken` (rate-limited per IP).

New users get **no roles**. Give them roles yourself, or through a team invitation.

## Password reset

`passwordReset` is **always on**: an account with a password can always get back in. It's two requests:

```bash
curl -X POST http://localhost:3000/api/auth/forgot-password \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"email":"ada@my-app.test"}'
```

**What you'll see:** `{"status":"sent"}`, for known and unknown emails alike. The mail links to `http://localhost:3000/api/auth/reset-password/<token>`; your reset page then sends:

```bash
curl -X POST http://localhost:3000/api/auth/reset-password \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"token":"<token from the link>","password":"a brand new long password"}'
```

**What you'll see:** `204 No Content`. The reset link:
- carries a random single-use token, stored only as a keyed digest;
- lasts **60 minutes** and works **once**; a changed, used or expired one answers `422 invalid_token`;
- dies if the password changes any other way.

A successful reset **removes every other way into the account**: every session, every API token, every pending link, every remembered device, the passkeys and the authenticator app with its recovery codes. It also lifts a lockout, and the owner is mailed the list of what was removed. That way, someone who stole a session or a passkey is locked out the moment the real owner resets.

A signed-in user changes their own password with `PUT /api/auth/user/password` and `{ "current": "…", "password": "…" }`. That signs out their other sessions and revokes their API tokens; passkeys and the authenticator app stay (set `passwords.keepSecondFactorsOnChange: false` to remove them too).

## Email verification

With `emailVerification` on, new users get a **signed link**: an HMAC (a tamper-proof stamp) over the path, the query and the expiry, with a key derived from your `APP_KEY`, so the link can't be edited or forged. It looks like this:

```text
http://localhost:3000/api/auth/email/verify/42/9f2c1e7a0b4d6f8e1a3c5b7d9e0f2a4c6b8d0e1f?expires=1763202121&signature=5d1c…
```

- `42` is the user id; the hash part is tied to the **current** email address, so the link stops working if the address changes.
- The link is valid for **60 minutes** by default. Opening it again after it worked is harmless.
- Opening the link shows a small page with a confirm button, and the button's POST does the verifying. That's because mail scanners open links to check them, and they must not verify an address by accident.
- A changed link answers `403 invalid_signature`, an expired one `403 signature_expired`.

A signed-in user asks for a new link:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/email/verification-notification -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

**What you'll see:** `{"status":"sent"}`, or `{"status":"already-verified"}`. Resending waits **60 seconds** between mails and allows **6 per hour**.

With email verification on, an unverified account can't sign in until the address is confirmed. More detail: [Email Verification](../email-verification/).

## Two-factor authentication

**Two-factor authentication** (2FA) asks for a second proof after the password: a 6-digit code from an **authenticator app** (Google Authenticator, 1Password, Authy…). The codes follow the TOTP standard (RFC 6238), built on Node's own `node:crypto` with no extra dependency.

**Turning it on is two steps, so nobody locks themselves out.** Both need a recent [password confirmation](#confirming-the-password).

```bash
# Step 1: get a secret to scan
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/two-factor-authentication -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

**What you'll see:**

```json
{"secret":"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP","otpauthUri":"otpauth://totp/my-app.test:ada%40my-app.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=my-app.test"}
```

Show `otpauthUri` as a QR code. Then prove the app works with a current code:

```bash
# Step 2: confirm with a code from the app
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/confirmed-two-factor-authentication \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"code":"123456"}'
```

**What you'll see:** the **recovery codes**, shown this once:

```json
{"recoveryCodes":["7KQPM-X3RTN","H9WCD-2MZFA","…eight more…"]}
```

A **recovery code** is a one-time backup for when the phone is lost. There are 10 (`twoFactor.recoveryCodes`, 8 to 10), each works once, and `POST /api/auth/user/two-factor-recovery-codes` replaces them all.

**Answering the challenge** at sign-in, after `two-factor-required`:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/two-factor-challenge \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"code":"123456","rememberDevice":true}'
```

Send `"recoveryCode": "7KQPM-X3RTN"` instead of `code` to use a recovery code. **What you'll see:** `{"status":"signed-in"}`, with a new session id.

Good to know:
- **A code works once.** Each 30-second step can be used a single time, even by two requests at the same moment, so a code read over your shoulder is useless.
- **"Remember this device"** skips the code on this browser for **30 days**, for this user only (`twoFactor.rememberDeviceDays`; 0 turns it off). Turning 2FA off forgets every remembered device.
- The secret is stored **encrypted** (AES-256-GCM) and bound to the user.
- `DELETE /api/auth/user/two-factor-authentication` turns 2FA off.

More detail: [Two-Factor Authentication](../two-factor/).

## Sessions

Your own UI uses **cookie sessions**. The cookie holds a random id; the database stores only a keyed digest of it, so a database leak doesn't hand out live sessions.

| Setting in `config/auth.ts` | Default | Meaning |
|---|---|---|
| `sessions.idleMinutes` | 120 | signed out after 2 hours without a request |
| `sessions.absoluteHours` | 12 | signed out 12 hours after signing in, whatever happens |
| `sessions.rememberDays` | 30 | "remember me" sessions last 30 days |
| `sessions.confirmPasswordMinutes` | 180 | how long a password confirmation counts |
| `sessions.twoFactorPendingMinutes` | 10 | how long a half-done 2FA sign-in waits |

**"Remember me"** is a long-lived session, not a separate cookie, so it shows up in the sessions list and can be revoked like any other.

Users see and end their own sessions:

```bash
curl -b cookies.txt http://localhost:3000/api/auth/user/sessions
```

**What you'll see:**

```json
[
  {"handle":"a1b2c3d4e5f60718","current":true,"method":"password","createdAt":1763198521000,"lastSeenAt":1763199002000,"ip":"127.0.0.1","userAgent":"Mozilla/5.0"},
  {"handle":"0f1e2d3c4b5a6978","current":false,"method":"passkey","createdAt":1763112121000,"lastSeenAt":1763140000000,"ip":"203.0.113.7","userAgent":"Safari"}
]
```

- `DELETE /api/auth/user/sessions/0f1e2d3c4b5a6978` signs out that one session.
- `DELETE /api/auth/user/other-sessions` signs out every session but this one, and answers `{"revoked": 1}`.

The session id also changes whenever privileges change: on sign-in, after 2FA, when switching teams and when impersonating.

### Confirming the password

Some actions are sensitive enough to ask for the password again, even when signed in: turning 2FA on or off, new recovery codes, creating an API token, adding a passkey, starting an impersonation. The `passwordConfirmation` switch gives you the confirmation route. Without a recent confirmation these actions answer:

```text
HTTP/1.1 423 Locked
content-type: application/problem+json

{"type":"about:blank","title":"Confirm your password to continue.","status":423,"code":"password_confirmation_required"}
```

Confirm, then retry:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/confirm-password \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"password":"correct horse battery staple"}'
```

**What you'll see:** `204 No Content`. The confirmation counts for 3 hours. Users without a password confirm with a passkey (`mode: "confirm"`).

## API tokens

**Personal access tokens** let scripts, mobile apps and other servers call your API without a browser session. Turn on `apiTokens` (the installer's default for question 9).

**Create one** while signed in (it needs a recent [password confirmation](#confirming-the-password)):

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/api-tokens \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"name":"CI deploy","abilities":["post.view","post.create"],"expiresInDays":90}'
```

**What you'll see:**

```json
{
  "plainText": "svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b",
  "token": {"id":"0193a1d5-9c0a-7b21-8d4e-2f3a4b5c6d7e","name":"CI deploy","abilities":["post.view","post.create"],"createdAt":1763198521000,"lastUsedAt":null,"expiresAt":1770974521000}
}
```

**`plainText` is shown once.** Only a keyed digest is stored, so nobody, you included, can read it again. Copy it now.

**Use it** with a `Bearer` header:

```bash
curl http://localhost:3000/api/posts -H "Authorization: Bearer svp_3fKq9ZbX0aLmN2pQrS7tUvWx4yZ1Ab2Cd3Ef5Gh6Ij7k9QxA1b"
```

- **Format:** `svp_` + 40 random characters + a 6-character checksum. The prefix lets GitHub and other secret scanners spot a leaked token; the checksum rejects typos without a database lookup.
- **Abilities** are what the token may do: `post.view`, `post.*` or `*`. A token can only get abilities inside the app's allowed list (`tokens.abilities`, default `['*']`). A token with every ability (`*`, the default) acts as its user, and your [policies](../authorization/) still apply. A token limited to some abilities is refused on your app's own routes with `403 insufficient_token_ability` for now, until the framework's policy check can read abilities.
- **Expiry:** 1 year by default (`tokens.defaultExpiryDays`), at most `tokens.maxExpiryDays`.
- **A bearer request never falls back to the cookie**, and it skips the [CSRF](../csrf/) check, because browsers never attach bearer headers by themselves.
- `GET /api/auth/user/api-tokens` lists tokens (never the secret); `DELETE /api/auth/user/api-tokens/<id>` revokes one. A password reset revokes them all.
- `lastUsedAt` is updated at most once a minute.

More detail: [API Tokens](../api-tokens/).

## Teams

With `teams` on, each **team** is one customer company, and people see only their team's data ([tenancy](../tenancy/)). Every user has a **current team**; the framework feeds it into the ORM's tenant scope on every request.

These examples use the cookies and the `xsrf` helper from [Calling these routes from a terminal](#calling-these-routes-from-a-terminal). Team ids are UUIDs: copy the `id` from the first answer.

```bash
# Create a team (you become its owner)
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/teams \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"name":"Acme"}'

# Invite someone as a member (use your team's id)
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/teams/3d6d7030-3737-4bcf-838f-96a949b4f90d/invitations \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
  -d '{"email":"grace@example.com","role":"member"}'
```

**What you'll see:** `200` for both:

```json
{"id":"3d6d7030-3737-4bcf-838f-96a949b4f90d","name":"Acme","slug":null,"role":"owner"}
{"id":"4cd0501a-51eb-41fd-b9e1-435b80de7a33","email":"grace@example.com","role":"member","expiresAt":1797934160973}
```

- **Roles inside a team.** Whoever creates a team is its **`owner`**. The people they invite get one of your **team roles**: the roles in `config/auth.ts` with `scope: 'tenant'`, which are `member` with the installer's default preset, or `manager`, `member` and `viewer` with the four-role preset. `admin` is a **platform role** (it's held outside teams, for running the whole app), so it's never a team role: inviting someone as `admin` answers `422 validation_failed`. What each role may do is decided by your policies.
- **Invitations** work once, last **7 days**, only for the invited email address, and only once that address is verified. Inviting answers `200` with the same body for every address, so it can't be used to find out who already has an account.
- **The invitation link** (since auth 0.5.3) points at `/api/auth/team-invitations/<token>`, a page that `@strutvane/auth` serves itself, so it works in every app, API-only ones included. Opening it only shows a page, because mail scanners open every link: signed out, it says to sign in with the invited address; signed in, it shows one button that accepts. (With auth 0.5.2 and earlier the link pointed at a screen the app didn't have.) To send people to a screen of your own instead, set `links.invitationPath` in `config/auth.ts` to a plain path on your app.
- **Accepting from a script.** Signed in with the invited address, `POST` the same link, or send the token to `/api/auth/team-invitations/accept`:

  ```bash
  curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/team-invitations/accept \
    -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" \
    -d '{"token":"<the token from the link>"}'
  ```

- **Pending invitations** (since auth 0.5.3). A team's owners can list them and withdraw one. The list never includes the invitation tokens, and leaves out expired ones:

  ```bash
  # List the team's pending invitations
  curl -b cookies.txt http://localhost:3000/api/auth/teams/3d6d7030-3737-4bcf-838f-96a949b4f90d/invitations

  # Withdraw one (use its id from the list)
  curl -b cookies.txt -c cookies.txt -X DELETE http://localhost:3000/api/auth/teams/3d6d7030-3737-4bcf-838f-96a949b4f90d/invitations/4cd0501a-51eb-41fd-b9e1-435b80de7a33 \
    -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
  ```

  **What you'll see:** the list is `[{"id":"4cd0501a-51eb-41fd-b9e1-435b80de7a33","email":"grace@example.com","role":"member","expiresAt":1797934160973}]`. Withdrawing works once: the link stops working, and a second try (or another team's invitation id) answers `404`. It emits `tenant.invitation.revoked` for the [audit log](../audit/).
- **A team always keeps at least one owner.** Removing or demoting the last one answers `409` with the title "A team needs at least one owner." (its `code` is still `last_admin`).
- **Switching** (`POST /api/auth/teams/<team id>/switch`) changes the current team and starts a new session id, so the `XSRF-TOKEN` cookie changes too (`$(xsrf)` reads the new one). Removing someone from a team takes effect on their very next request.
- `POST /api/auth/teams` also takes a `slug` (`{"name":"Acme","slug":"acme"}`, since auth 0.5.3); `node strut auth:token:create --team` and the team commands accept it instead of the id.
- Team routes: `GET /api/auth/teams`, `GET /api/auth/teams/<team id>/members`, `PUT /api/auth/teams/<team id>/members/<user id>` (change role, body `{"role":"member"}`), `DELETE /api/auth/teams/<team id>/members/<user id>`.

Outsiders get `404`, never `403`, so team ids can't be probed.

:::note[A new table in a teams app]
Since framework 0.5.6, `node strut make:migration create_projects_table` writes `t.tenant()` in a teams app, and `node strut make:policy Project` writes rules by team role. Without a policy a new table serves platform admins only, so a team's owner and members get `403` on its API until you write one: [Multi-tenancy](../tenancy/#adding-a-table-in-a-teams-app) shows the steps.
:::

API tokens reach a team's data only when they're bound to that team (`node strut auth:token:create <email> --name <name> --team <slug>`, since auth 0.5.3). See [API Tokens](../api-tokens/#tokens-in-an-app-with-teams).

## Impersonation

**Impersonation** lets a support person sign in as another user to see what they see. Turn on `impersonation`.

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/impersonate/42 -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

**What you'll see:** `204 No Content` and a new session, signed in as user 42. `GET /api/auth/user` now shows `"impersonator": {"id":"1","name":"Admin","email":"admin@my-app.test"}`; your UI **must** show a banner with a "Leave" button when it's set.

The rules:
- You need the global **`admin` role** and a recent [password confirmation](#confirming-the-password).
- **Nobody can impersonate another admin**, so there's no hopping between admin accounts. Never yourself, never nested.
- Lasts at most **1 hour**. `DELETE /api/auth/impersonate` leaves and **signs you out** (`204`); sign in again as yourself. Your admin session isn't kept alive in the background, on purpose.
- It's checked on every request: turning the feature off, removing your admin role, or making the target an admin ends it at once.
- While impersonating you **can't** change the user's password, two-factor, passkeys, tokens or sessions.
- The start and the end are emitted as [events](#the-audit-log).

:::caution[Not yet available]
A separate `impersonate` ability for a support role. Today only the global `admin` role may impersonate.
:::

## The first admin

The installer creates the **first admin account** for you. Its email (default `admin@<your-app>.test`) is in `.env` as `SEED_ADMIN_EMAIL`. Its password is **never written to any file**:

- In an interactive install, the installer generates a **one-time password** and shows it **once** in the summary box. Copy it, sign in, and change it.
- You can **type** your own instead (masked, at least 12 characters). In CI, put it in the `STRUT_ADMIN_PASSWORD` environment variable.

Lost it, or never saw it? Set a new one from the terminal:

```bash
node strut auth:user:password admin@my-app.test
```

**What you'll see:** the command asks for the new password twice, without echoing it, then:

```text
Password set for admin@my-app.test. Signed out 1 session(s) and revoked 0 personal access token(s). Sign in with the new password.
```

The password is never a command-line flag, because flags end up in your shell history and in process lists. In a script, put it in an environment variable and pass the variable's **name**: `--password-env ADMIN_PASSWORD`. Setting a password this way signs out every session of that account and revokes its API tokens, so an old session can't outlive the change.

## Creating accounts from the command line

`node strut auth:user:create` makes a new account that can sign in straight away. It's handy for a second admin, a support account, or a test user on a staging server:

```bash
node strut auth:user:create --email grace@my-app.test --role admin --verified
```

**What you'll see:** in a terminal, the command asks for the password twice (without showing it), then prints something like:

```text
Created grace@my-app.test (2). Roles: admin.
```

| Option | What it does |
|---|---|
| `--email <email>` | The account's email. Required. |
| `--name <name>` | The display name. Default: the part of the email before the `@`. |
| `--role <role>` | A role from `config/auth.ts` `roles`. Repeat it for several roles. An unknown role is refused before anything is written. |
| `--verified` | Marks the email as confirmed, so the account can sign in even when email verification is on. Use it only when you know the address is theirs. |
| `--password-env <VAR>` | Reads the password from the environment variable named `VAR` instead of asking. Use it in scripts and CI, where nobody can type. |

The password follows the same rules as sign-up: at least 12 characters by default, and not a common password.

**Why the two warnings:** without `--role`, the account can sign in but every action is denied until a policy or a role allows it (deny by default). Without `--verified`, an app with email verification on makes the person confirm their address first. The command tells you about both:

```text
No role given, so grace@my-app.test can sign in but every action is denied until a policy or a role allows it. Give one with --role (this app has: admin, member).
```

## Getting back in with `auth:recover`

When nobody can sign in (the only admin lost their password and their authenticator app, or an account may be compromised), `node strut auth:recover` (since `@strutvane/auth` 0.5.7) fixes it from the server's terminal. It's meant for whoever holds the server's terminal, and it's guided and audited, so nobody has to write SQL against the auth tables by hand.

In a terminal, without flags, it lists the platform admins and asks what to do. With flags it does one job:

```bash
node strut auth:recover                                                      # guided
node strut auth:recover --list                                               # the platform admins
node strut auth:recover --list --team acme                                   # a team's owners
node strut auth:recover --email ada@example.com --reset-password             # new password, asked twice, hidden
node strut auth:recover --email ada@example.com --reset-2fa --sign-out --yes # remove 2FA, recovery codes, passkeys
node strut auth:recover --create-admin --email ops@example.com --password-stdin --yes < secret.txt
```

- **Admins** are the accounts with the global role `admin`. A team's owners (team role `owner`) are listed with `--team <slug|id>`, in an app with teams on.
- **Passwords** come from the hidden prompt, `--password-env <VAR>` or the first line of piped input (`--password-stdin`), never from a flag. They follow the same rules as sign-up. A new admin gets the global role `admin` and a confirmed email; an existing account is never promoted.
- **`--reset-2fa`** removes the authenticator app, recovery codes and every passkey, and signs out every session and API token, so the account enrolls again. It's refused when the account would be left with no way in (no password, email links off), unless the same run sets a password. **`--sign-out`** ends every session and revokes every API token, keeping every factor.
- **Before anything changes**, it names the database and `APP_ENV`, shows the plan and asks you to confirm. Outside a terminal a change needs `--yes`.
- **The owner is told.** A run that changes something boots the app for its mailer and event bus, so the owner gets the usual mail and your listeners see the revocation events. When the app has no mailer, the change still happens and the command says nobody was mailed.
- **Every change is audited** in `storage/logs/auth_audit.log` and the app's log: the actions, the account's id, counts, and the operating-system user and host; never an email or a secret.
- **Not as root.** Like every auth command that opens the app's database, it refuses to run as root, because the files it creates would belong to root. Run it as the app's user (`sudo -u <app-user> node strut auth:recover`), or pass `--allow-root` when the app itself runs as root.

Exit codes: `1` done but the audit record couldn't be written, `2` usage, `3` refused (unknown account, refused password, no way in, cancelled), `4` the email already has an account, `5` database unreachable, `130` cancelled with Ctrl+C.

:::note[Sessions end on their next request]
Since 0.5.7, a password change or reset, a second-factor reset and a sign-out everywhere stop the account's older sessions and API tokens on their next request. That needs the migration auth 0.5.7 adds: run `node strut auth:migration`, then `node strut migrate`. Without it, revocation works as it did before.
:::

## Rate limits and lockouts

Every sign-in route is rate-limited per IP address and per account. IPv6 addresses are grouped by `/64`, so hopping between one network's addresses doesn't help. The limits are checked in order and stop at the first refusal, so an attempt the per-IP limit already refused doesn't also count against the account.

| Limit (`limits.*`) | Default |
|---|---|
| `loginPerIp` | 10 per minute |
| `loginPerAccount` | 20 per 15 minutes |
| `registerPerIp` | 10 per hour |
| `resetPerIp`, `resetPerAccount` | 5 and 3 per 15 minutes |
| `emailLinkPerIp`, `emailLinkPerAccount` | 5 and 3 per 15 minutes |
| `twoFactorPerAccount` | 10 per 5 minutes |
| `passkeyPerIp` | 20 per minute |
| `confirmPasswordPerAccount` | 5 per 5 minutes |

On top, an account is **locked** after **5 failed password attempts in a row**: first for 60 seconds, then twice as long after each further failure, up to 1 hour (`lockout.threshold`, `baseSeconds`, `maxSeconds`). Unknown emails lock exactly like real ones, so a lockout reveals nothing. A lockout blocks **password** sign-in only: password reset, email links and passkeys still work, and a reset lifts it.

```text
HTTP/1.1 429 Too Many Requests
retry-after: 120
content-type: application/problem+json

{"type":"about:blank","title":"Too many attempts. Please try again later.","status":429,"code":"rate_limited"}
```

## The audit log

Every important step emits an **event** (sign-in, failed sign-in, 2FA enabled, token created, a passkey removed, impersonation started…). Per-record history ("who changed this invoice") is a separate add-on, `@strutvane/activity-log`. See [Audit](../audit/).

Events carry ids, methods and counts only. A test runs every feature end to end and proves that **no password, token, code, cookie, link or 2FA secret** ever reaches an event or a log line.

Mails go out in the background, so how long a response takes never depends on whether an account exists.

:::caution[Not yet available]
A framework writer that stores these events in an `audit_events` table.
:::

## Secrets and `APP_KEY`

`APP_KEY` is the **one root secret** for sign-in; there's no separate `AUTH_SECRET`. The installer generates 32 random bytes and writes them to `.env` only:

```bash title=".env"
APP_KEY=base64:SQpRxdLTPsuY+mWH31AJzjjhxEVSsw3vP56QbLlnh48=
```

Never copy that value: generate your own with `node strut key:generate`.

Every feature derives its own key from it with HKDF-SHA256 and a purpose label. A key made for one purpose (say, session digests) can't be used for another (say, verification links), and a leak of one reveals nothing about the others.

Every stored secret (session ids, API tokens, reset and email-link tokens, recovery codes) is a **keyed digest**: an HMAC-SHA-256 with a derived key. A leaked database alone isn't enough to use them.

:::caution[Rotating APP_KEY signs everyone out]
Auth derives its keys from the current `APP_KEY` only. So in 0.8, `node strut key:rotate` signs every user out, and makes existing API tokens and recovery codes stop working. Plan a rotation like an incident response: tell users, and have them create new tokens and recovery codes afterwards. Making auth accept the keys in `APP_PREVIOUS_KEYS` isn't available yet. See [Encryption](../encryption/#rotating-app_key).
:::

## Middleware for routes

You protect your own routes with the `auth` middleware. It lets a request through when someone is signed in, with a session cookie or an API token (a half-finished 2FA sign-in doesn't count), and answers `401 unauthenticated` otherwise:

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { PostController } from '../app/http/controllers/post.controller.ts'

export default defineRoutes([
  Route.apiResource('posts', PostController).middlewareFor(['store', 'update', 'destroy'], 'auth'),
])
```

:::caution[Not yet available]
The `guest`, `verified`, `password.confirm` and `abilities:<ability>` route middleware. Auth's own routes already check these things; for your routes, use `auth` and your [policies](../authorization/).
:::

## The auth tables

The auth tables are **ordinary migrations in your app**, applied by `node strut migrate`, with a real `users` model. They're all marked **internal**, so they never get an automatic API or admin screen:

`users`, `user_roles`, `sessions`, `auth_one_time_tokens` (reset, email-link, passkey-challenge and remembered-device tokens), `two_factor_recovery_codes`, `passkeys`, `personal_access_tokens`, `teams`, `team_members`, `team_invitations`, `auth_locks`.

Because they're internal, the framework's rules for pivot tables and `?include=` don't touch them, and a relationship to `users` (such as `Post.author()`) is never included through the generated API.

On MySQL, emails are compared with a binary collation, so `Ada@x.test` and `ada@x.test` can't become two accounts by accident.

## With Docker or without Docker

Auth works the same in both. The differences are around it:

- **Mail:** with Docker, reset, verification, invitation and email-link mails land in Mailpit at `http://localhost:8025`. Without Docker, a new app writes them to `storage/logs/mail.log`.
- **Passkeys** need an exact origin: use the address in `APP_URL` (`http://localhost:3000`), not `127.0.0.1`, or the browser refuses the ceremony.
- **Commands** like `node strut auth:user:password` run inside the app container in Docker mode; you type them the same way.

## In tests

Feature tests sign in without going through the sign-in screen. The framework's test client has `actingAs(user)`, which hands the request a signed-in user the way the auth hook would. It only works under `APP_ENV=testing`, so it can never sign anyone in on a real server.

```ts title="tests/feature/posts.test.ts"
import { randomBytes } from 'node:crypto'
import { testClient } from '@strutvane/framework/testing'
import { afterAll, beforeAll, it } from 'vitest'
import app from '../../bootstrap/app.ts'
import { migrateTestDatabase } from '../support/test-database.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await migrateTestDatabase()
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

it('lets a signed-in admin create a post', async () => {
  const admin = { id: '1', type: 'user', roles: ['admin'], attrs: {} }
  ;(await testClient(app).actingAs(admin).postJson('/api/posts', { title: 'Hello' })).assertStatus(201)
})

it('refuses a request with no session and no token', async () => {
  ;(await testClient(app).postJson('/api/posts', { title: 'Hello' })).assertStatus(401)
})
```

**What you'll see:**

```text
 ✓ tests/feature/posts.test.ts (2 tests) 41ms
```

To send an API token instead, add the header yourself: `testClient(app).withHeaders({ authorization: `Bearer ${plainText}` })`. For a password in tests, `@strutvane/auth/testing` exports `TEST_PASSWORD`, which passes the password rules.

More detail: [HTTP Tests](../http-tests/).

## Common mistakes

### Every sign-in fails with invalid_credentials

```text
{"type":"about:blank","title":"These credentials do not match our records.","status":422,"code":"invalid_credentials"}
```

**Why:** the email is unknown, the password is wrong, or the account uses an email link or passkey and has no password. All of these give the same answer on purpose.
**Fix:** check the email in your database, then set a known password:

```bash
node strut auth:user:password ada@my-app.test
```

### The email link says to use the same browser

```text
{"type":"about:blank","title":"Open the sign-in link in the same browser you requested it from.","status":422,"code":"email_link_other_browser"}
```

**Why:** the link is bound to the browser that asked for it. You requested it on your laptop and opened it on your phone.
**Fix:** open the link in the browser where you typed your email. Don't worry: the link isn't used up, so it still works there. Or request a new one from the phone:

```bash
curl -X POST http://localhost:3000/api/auth/email-link -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -d '{"email":"ada@my-app.test"}'
```

### /register answers 404

```text
{"type":"about:blank","title":"Not found.","status":404,"code":"not_found"}
```

**Why:** public registration is off by default. A switched-off feature has no routes.
**Fix:** switch it on, or invite people through a team instead:

```ts title="config/auth.ts"
features: { registration: true },
```

### My two-factor code is rejected

```text
{"type":"about:blank","title":"The code is invalid.","status":422,"code":"invalid_code"}
```

**Why:** the code was already used (each code works once), it expired (codes change every 30 seconds), or the phone's clock is off.
**Fix:** wait for the next code, and turn on automatic time in the phone's settings. If the phone is lost, send a recovery code instead:

```json
{"recoveryCode":"7KQPM-X3RTN"}
```

### I lost my API token right after creating it

```text
"plainText" is only in the answer that created the token
```

**Why:** `plainText` is shown once; only a digest is stored, so it can't be shown again.
**Fix:** revoke the old one and create a new one:

```bash
curl -b cookies.txt -c cookies.txt -X DELETE http://localhost:3000/api/auth/user/api-tokens/<id> -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

### I'm locked out after a few wrong passwords

```text
{"type":"about:blank","title":"Too many attempts. Please try again later.","status":429,"code":"rate_limited"}
```

**Why:** 5 failed password attempts in a row lock password sign-in for that email, for 60 seconds and then longer.
**Fix:** wait for the time in the `retry-after` header, or reset the password: a reset lifts the lockout.

```bash
curl -X POST http://localhost:3000/api/auth/forgot-password -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -d '{"email":"ada@my-app.test"}'
```

### Turning on 2FA answers 423

```text
{"type":"about:blank","title":"Confirm your password to continue.","status":423,"code":"password_confirmation_required"}
```

**Why:** turning 2FA on or off, new recovery codes and impersonation need a password confirmed in the last 3 hours.
**Fix:** confirm first, then retry:

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/user/confirm-password -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)" -d '{"password":"your password"}'
```

### Requests from my script get 419

```text
{"type":"https://strutvane.dev/errors/csrf-token-mismatch","title":"Page expired","status":419,"code":"csrf_token_mismatch","detail":"This request could not be verified as coming from this site. Reload the page and try again."}
```

**Why:** a request that changes something, carries a session cookie and doesn't come from your own pages is refused by the [CSRF](../csrf/) check. Auth's routes give the same `419 csrf_token_mismatch` as every other route.
**Fix:** send the `XSRF-TOKEN` cookie's value back in an `X-XSRF-TOKEN` header, together with an `Origin` header matching `APP_URL` (see [Calling these routes from a terminal](#calling-these-routes-from-a-terminal)):

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/logout -H "Origin: http://localhost:3000" -H "X-XSRF-TOKEN: $(xsrf)"
```

Or, for scripts, use an [API token](../api-tokens/), which needs neither header:

```bash
curl http://localhost:3000/api/posts -H "Authorization: Bearer svp_…"
```

### Requests from my script get 403 forbidden from `/api/auth/…`

```text
{"type":"about:blank","title":"You are not allowed to do this.","status":403,"code":"forbidden"}
```

**Why:** a request to an auth route that changes something (sign-in included) had no `Origin` header, or one that isn't your app's address.
**Fix:** add `-H "Origin: http://localhost:3000"`, with the address from `APP_URL` in your `.env`.

### `auth:user:create` refuses my role

```text
Unknown role: editor. The roles of this app (config/auth.ts) are: admin, member. Nothing was changed.
```

**Why:** `--role` only accepts roles from `config/auth.ts`, and an unknown role is refused before anything is written, so a typo can't leave a half-made account.
**Fix:** use one of the listed roles:

```bash
node strut auth:user:create --email grace@my-app.test --role member
```

### My new user's password is refused as too common

```text
{"type":"about:blank","title":"Choose a stronger password.","status":422,"code":"weak_password"}
```

**Why:** common passwords are refused by default (`passwords.rejectCommon: true`), because they're the first ones attackers try.
**Fix:** choose a longer, less common password (a few unrelated words work well). Only if you really must, turn the check off:

```ts title="config/auth.ts (excerpt)"
passwords: { rejectCommon: false },
```

## Next steps

- [Authorization](../authorization/): what a signed-in user may do.
- [Passwords](../passwords/): reset, rules and the breached-password check in depth.
- [CSRF Protection](../csrf/): why cookie requests must come from your own pages.
- [Security Features](../security/): every protection that's on by default.
- [Tenancy](../tenancy/): how teams keep each customer's data apart.
