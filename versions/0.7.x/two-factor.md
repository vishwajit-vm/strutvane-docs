---
title: "Two-Factor Authentication"
description: "Adding a second sign-in step with an authenticator app, recovery codes or a passkey."
---

**Two-factor authentication** asks for a second proof after the password: a 6-digit code from an authenticator app on the user's phone. So a stolen password alone isn't enough to get in. In Strutvane it's the `twoFactor` switch in `config/auth.ts`, part of `@strutvane/auth`, and a new app has it on.

Users turn it on in two steps (get a secret, then confirm it with a 6-digit code), so nobody locks themselves out by mistake. They receive 10 single-use recovery codes, shown once, for the day the phone is lost. Each authenticator code works only once, "remember this device" skips the code for a while on one browser, and the secret is stored encrypted. A passkey also answers the second step. Turning it on or off needs a recent password confirmation.

The routes are `POST /api/auth/user/two-factor-authentication` (start), `POST /api/auth/user/confirmed-two-factor-authentication` (confirm), `DELETE /api/auth/user/two-factor-authentication` (turn off), `POST /api/auth/user/two-factor-recovery-codes` (new codes) and `POST /api/auth/two-factor-challenge` (the second step at sign-in). The [Authentication](../authentication/) page walks through the whole flow.

**In the admin** (`@strutvane/ui` 0.6.1 and later): signing in to an account with two-factor on asks for the code as a second step, with "Use a recovery code instead", instead of saying "The email or password is wrong". Each person can turn two-factor on from their own **Security** page (`/user/security`), with the QR code drawn in the page and the recovery codes shown once.

:::note[Being written]
This page is being written. The summary above is accurate for 0.7; the step-by-step guide with examples is on its way. Until then, the [Authentication](../authentication/) page has the full flow.
:::
