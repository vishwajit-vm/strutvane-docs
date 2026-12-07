---
title: "Encryption"
description: "Encrypt values you need to read back later (API secrets, notes, tokens for other services) with encrypt() and decrypt(), bind each value to a purpose, and rotate APP_KEY without breaking anything."
---

**Encryption** turns a readable value into scrambled text that only your app can turn back. You use it for things you must **read back later**: a partner's API secret, a webhook signing secret, a private note. (Passwords are different: you never need them back, so they are [hashed](../hashing/), not encrypted.)

Strutvane encrypts with your app's **`APP_KEY`**, the secret the installer wrote into `.env`. You call `encrypt(value)` to lock a value and `decrypt(payload)` to unlock it. Anyone who steals your database but not your `APP_KEY` sees only scrambled text.

:::tip[In short]
`encrypt(value, { purpose: 'project.webhook-secret' })` locks a value; `decrypt(payload, { purpose: 'project.webhook-secret' })` unlocks it as `unknown`, so you check its shape.
Change keys with `node strut key:rotate`: the old key keeps working for old values.
:::

## The smallest example

Encrypt a value, then decrypt it again:

```ts title="app/http/controllers/project.controller.ts"
import { decrypt, encrypt } from '@strutvane/framework'

const payload = encrypt('whsec_live_51Hk2')   // lock it
const secret = decrypt(payload)                // unlock it
```

**What you'll see** (the last part is different every time):

```text
payload → sv1.3f2a9c41d07b8e65.q1Hc0vR0Zk2uYF3mJ8w8bA-3rP9…
secret  → whsec_live_51Hk2
```

The encrypted value has three parts, separated by dots:

| Part | Example | Meaning |
|---|---|---|
| `sv1` | `sv1` | the format version, so the format can change later without confusion |
| key id | `3f2a9c41d07b8e65` | which key locked it (16 characters that reveal nothing about the key) |
| body | `q1Hc0vR0…` | the scrambled value, plus the random **IV** (a one-time number) and the **tag** (a checksum that detects any change) |

Encrypting the same value twice gives two different payloads, because each one gets a fresh random IV. That's on purpose: an attacker can't tell that two rows hold the same secret.

`encrypt()` and `decrypt()` work **inside your app** (in a controller, a command, a seeder), because they read the current app's key. The `Crypt` facade (`import { Crypt } from '@strutvane/framework/facades'`) offers the same methods: `Crypt.encrypt()`, `Crypt.decrypt()`. See [Helpers, Not Facades](../helpers/).

## What you can encrypt

`encrypt()` accepts any value that JSON can hold: strings, numbers, booleans, `null`, arrays and plain objects.

```ts title="app/http/controllers/project.controller.ts"
import { decrypt, encrypt } from '@strutvane/framework'

const payload = encrypt({ provider: 'stripe', secret: 'whsec_live_51Hk2', rotated_at: '2026-11-15' })

const value = decrypt(payload)
// → { provider: 'stripe', secret: 'whsec_live_51Hk2', rotated_at: '2026-11-15' }
```

**What you'll see:** the same object back, typed as `unknown`. Dates become strings on the way in, as in any JSON.

### Strings only: `encryptString()` and `decryptString()`

When the value is already a string, the `Encrypter` class has string-only methods that skip the JSON step. Ask the container for it with `EncrypterToken`:

```ts title="app/providers/app.provider.ts"
import { app, EncrypterToken } from '@strutvane/framework'

const encrypter = app().container.make(EncrypterToken)

const payload = encrypter.encryptString('whsec_live_51Hk2')
const secret = encrypter.decryptString(payload)   // → 'whsec_live_51Hk2', typed as string
```

| Method | Takes | Gives back |
|---|---|---|
| `encrypt(value, options?)` | any JSON value | a payload string |
| `decrypt(payload, options?)` | a payload string | `unknown` (check it) |
| `encryptString(text, options?)` | a string | a payload string |
| `decryptString(payload, options?)` | a payload string | a `string` |

## Why `decrypt()` returns `unknown`

A payload comes from your database or a cookie, and both could have been changed by someone. The tag check guarantees **your app** made the value, but not that it has the shape your code expects today (an older release may have stored a different shape). So `decrypt()` gives you `unknown`, and you check it, for example with Zod:

```ts title="app/http/controllers/project.controller.ts"
import { decrypt } from '@strutvane/framework'
import { z } from 'zod'

const WebhookSecret = z.object({ provider: z.enum(['stripe', 'github']), secret: z.string().min(8) })

const settings = WebhookSecret.parse(decrypt(project.webhook_secret))
// settings.provider is 'stripe' | 'github', settings.secret is a string
```

**What you'll see:** a typed object, or a Zod error naming the field that doesn't match.

## Purposes: one value, one job

Pass a **purpose** to tie a value to the place it belongs. The same purpose must be given to decrypt it.

```ts title="app/http/controllers/project.controller.ts"
import { decrypt, encrypt } from '@strutvane/framework'

const stored = encrypt('whsec_live_51Hk2', { purpose: 'project.webhook-secret' })

decrypt(stored, { purpose: 'project.webhook-secret' })   // → 'whsec_live_51Hk2'
decrypt(stored)                                          // throws DecryptError
decrypt(stored, { purpose: 'session' })                  // throws DecryptError
```

**Why it matters:** imagine your app encrypts a user's id into a cookie, and also encrypts webhook secrets. Without purposes, a value copied from one place could be pasted into the other and still decrypt. With purposes, it can't.

Good purpose names say where the value lives: `'project.webhook-secret'`, `'user.phone'`, `'export.download'`.

## A typical use: a column you need to read back

Here the `projects` table keeps each customer's webhook signing secret. You need the real secret to sign outgoing requests, so you encrypt it (a hash would lose it forever).

The migration stores the payload in a text column, because payloads are longer than the value:

```ts title="database/migrations/2026_11_15_120000_add_webhook_secret_to_projects_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.table('projects', (t) => {
      t.text('webhook_secret').nullable()
    })
  },
  down(schema) {
    schema.table('projects', (t) => {
      t.dropColumn('webhook_secret')
    })
  },
})
```

Encrypt on the way in, decrypt on the way out:

```ts title="app/http/controllers/project-webhook.controller.ts"
import { authorize, decrypt, encrypt, type HttpContext } from '@strutvane/framework'
import { z } from 'zod'
import { Project } from '../../models/project.ts'
import { ProjectPolicy } from '../../policies/project.policy.ts'

const PURPOSE = { purpose: 'project.webhook-secret' }

export class ProjectWebhookController {
  readonly policy = new ProjectPolicy()

  /** PUT /api/projects/{project}/webhook-secret */
  async update(ctx: HttpContext): Promise<Response> {
    const project = ctx.model(Project)
    await authorize(this.policy, 'update', ctx.user, project)
    const { secret } = z.object({ secret: z.string().min(8).max(200) }).parse(await ctx.body())
    await project.update({ webhook_secret: encrypt(secret, PURPOSE) })
    return ctx.json({ data: { webhook_secret_set: true } })
  }

  /** Used when sending a webhook: the real secret, never sent to the browser. */
  static secretOf(project: Project): string | null {
    if (project.webhook_secret === null) return null
    return z.string().parse(decrypt(project.webhook_secret, PURPOSE))
  }
}
```

**What you'll see:** the API answers `{"data":{"webhook_secret_set":true}}`, and the database row holds `sv1.3f2a…`, never the secret.

:::danger[Keep encrypted columns out of responses]
Mark the column hidden in the model (`hidden: ['webhook_secret']`) so the generated API and screens never send the payload, even scrambled. See [Casts & Accessors](../orm-casts/).
:::

### An encrypted cast

:::caution[Not yet available]
A ready-made `encrypted()` model cast, which would encrypt on write and decrypt on read for you, isn't built yet.
:::

Until it is, the ORM's own `cast({ get, set })` (see [Casts & Accessors](../orm-casts/)) can call `encrypt()` and `decrypt()` in the same way.

## Rotating `APP_KEY`

A key should be replaced if it may have leaked, when someone with access leaves, or on a schedule. Replacing it is called **rotating** it. Strutvane keeps the old key around, so your encrypted values keep working:

1. Run the rotate command:

   ```bash
   node strut key:rotate
   ```

2. **What you'll see** (something like this):

   ```text
   ✔ New APP_KEY set; the old key is first in APP_PREVIOUS_KEYS.
     1 previous key still accepted for decryption and signed links.
     Deploy the new .env everywhere, and run node strut optimize again if you cache config.
   ```

3. Your `.env` now looks like this:

   ```ini title=".env"
   APP_KEY=TRCz9LNT…   (the new key, made for you)
   APP_PREVIOUS_KEYS=Hk3w0Pq…   (your old key)
   ```

4. Deploy the new `.env` to **every** server at once.

From then on:

- **New** values are always encrypted with the new `APP_KEY`.
- **Old** values still decrypt, because `decrypt()` reads the key id inside the payload and finds that key in `APP_PREVIOUS_KEYS`. Signed links and cookies work the same way.
- When you remove a key from `APP_PREVIOUS_KEYS`, values made with it **can't be read any more**. Re-encrypt them first (read with `decrypt()`, write back with `encrypt()`).

`APP_PREVIOUS_KEYS` takes several keys, separated by commas, newest first:

```ini title=".env"
APP_PREVIOUS_KEYS=N2r0Qw…,x8VbLs…
```

:::caution[Sign-in sessions and API tokens after a rotation]
`@strutvane/auth` derives its keys from the current `APP_KEY` only. So after a rotation, people are signed out, personal access tokens and two-factor "remember this device" stop working, and mailed links (verification, reset) must be requested again. Plan a rotation as "everyone signs in again and makes new tokens". See [API Tokens](../api-tokens/).
:::

### Rotating by hand

If you'd rather not use the command, or you're on a server without the CLI:

1. Copy the current `APP_KEY` value to the front of `APP_PREVIOUS_KEYS`.
2. Generate a new key and put it in `APP_KEY`. This one-liner works the same on Windows, macOS and Linux:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

3. Restart the app on every server.

## What a key must look like

`APP_KEY` must hold at least **32 bytes** (256 bits, the size of an AES-256 key). Two forms are accepted:

| Form | Example | Notes |
|---|---|---|
| plain text | `q3J…` (43 characters) | Used as UTF-8 bytes. `node strut key:generate` writes 32 random bytes in this form (base64url). Recommended. |
| `base64:` + base64 | `base64:qUXgZwZVTFOLD…` | Decoded first, so 32 random bytes are 44 characters after the prefix. |

Each use of the key gets its **own subkey** from the framework's one **keyring**: `keyring.derive(purpose)` is HKDF-SHA-256 over `APP_KEY`, with salt `strutvane` and info `strutvane:<purpose>:v1`, and it knows `APP_PREVIOUS_KEYS` too. Encryption, signed links, the CSRF token and the maintenance bypass all derive through it. So they never share the raw key, and a weakness in one can't spill into another.

## With Docker or without Docker

Encryption works the same in both. Only where `APP_KEY` lives differs:

- **Without Docker,** the app reads `.env` in your project folder.
- **With Docker,** the `app` container reads the same `.env` (your project folder is shared with it). After changing `APP_KEY`, restart the containers (`docker compose --env-file .env -f docker/compose.yaml up -d --force-recreate`), or stop and start `npm run dev`.
- **In production,** set `APP_KEY` (and `APP_PREVIOUS_KEYS`) in your host's environment settings. Never bake them into an image: the generated `.dockerignore` keeps every `.env*` file out. See [Deployment](../deployment/).

## Encrypted environment files

`node strut env:encrypt --env production` encrypts `.env.production` so you can commit it, and `env:decrypt` turns it back on the server. Without a key, `env:encrypt` makes one and prints it **once**; keep it in your password manager, never in the repository. See [Configuration](../configuration/) for their options.

## When decryption fails

Every failure gives the **same** error, on purpose. Telling an attacker *why* a value didn't open (wrong key, changed byte, wrong purpose) would help them.

```text
DecryptError: The value could not be decrypted: it was tampered with, truncated, or made with another key.
```

It happens when:

- any character of the payload was changed, removed or added;
- the payload was made for another purpose;
- the key that made it is no longer in `APP_KEY` or `APP_PREVIOUS_KEYS`;
- the value doesn't start with `sv1.` (it was never encrypted, or by another tool).

Handle it where a bad value is possible:

```ts title="app/http/controllers/project-webhook.controller.ts"
import { decrypt, DecryptError } from '@strutvane/framework'
import { Log } from '@strutvane/framework/facades'

function readSecret(payload: string): string | null {
  try {
    return String(decrypt(payload, { purpose: 'project.webhook-secret' }))
  } catch (error) {
    if (error instanceof DecryptError) {
      Log.warning('A stored webhook secret could not be decrypted')
      return null   // ask the user to enter the secret again
    }
    throw error
  }
}
```

**What you'll see:** `null` for a broken value, and one warning line in the log. The log line never contains the payload or the secret.

## How it's built (for the curious)

- **AES-256-GCM**, with a fresh random 12-byte IV for every value. Reusing an IV with the same key would break GCM, so there is no way to pass one in.
- The 16-byte **authentication tag** is checked at full length. Node accepts shorter tags by default (deprecated as DEP0182), which makes forgeries far cheaper; Strutvane refuses any tag that isn't exactly 16 bytes.
- The purpose is bound as GCM's **additional data**, so it's checked by the same tag.
- The key id is an HMAC of the key, so it identifies the key without revealing it.

## Common mistakes

### The app won't start: "APP_KEY is too short"

```text
✖ APP_KEY is too short: 11 bytes, at least 32 are needed.
→ Run `node strut key:generate` to create a strong key (32 random bytes).
```

**Why:** the key in `.env` is shorter than 32 bytes, so AES-256 can't use it. The error code is `invalid_app_key`; a missing key says "APP_KEY is missing", and a broken one says `starts with "base64:" but the rest is not valid base64`.

**Fix:** generate a real key:

```bash
node strut key:generate
```

### Everything I encrypted yesterday throws `DecryptError` today

```text
DecryptError: The value could not be decrypted: it was tampered with, truncated, or made with another key.
```

**Why:** `APP_KEY` changed, and the old key isn't in `APP_PREVIOUS_KEYS`. This often happens when someone runs `key:generate --force`, or when a server has a different `.env` from the others.

**Fix:** don't worry, the data is still there. Put the old key back in `APP_PREVIOUS_KEYS` (you'll find it in your password manager or your host's settings history), then restart:

```ini title=".env"
APP_PREVIOUS_KEYS=the-old-key
```

Next time, use `node strut key:rotate`, which keeps the old key for you.

### `decrypt()` works in one place but not another

**Why:** the value was encrypted with a `purpose`, and the other place decrypts without it (or with a different one).

**Fix:** use one constant for the purpose, shared by both places:

```ts
export const WEBHOOK_SECRET = { purpose: 'project.webhook-secret' } as const
encrypt(secret, WEBHOOK_SECRET)
decrypt(payload, WEBHOOK_SECRET)
```

### `encrypt()` fails in a script or at the top of a file

**Why:** you called `encrypt()` at the top level of a file, or in a script that never started the app, so there is no current app to read the key from (the error code is `no_current_application`).

**Fix:** call it inside a request, command or seeder. In a unit test, build an `Encrypter` yourself:

```ts title="tests/unit/webhook-secret.test.ts"
import { randomBytes } from 'node:crypto'
import { Encrypter, Keyring } from '@strutvane/framework'

// A fresh, generated 32-byte key for this test only.
const encrypter = new Encrypter(Keyring.from(randomBytes(32).toString('base64url')))
encrypter.decryptString(encrypter.encryptString('hi'))   // → 'hi'
```

### I encrypted passwords

**Why:** encryption can be undone by anyone who has `APP_KEY`. Passwords must never be recoverable.

**Fix:** hash them instead. See [Hashing](../hashing/).

## Next steps

- [Hashing](../hashing/): one-way protection for passwords.
- [Security Features](../security/): every protection that's on by default, including signed URLs.
- [Configuration](../configuration/): where `APP_KEY` lives and how `.env` is read.
- [Deployment](../deployment/): setting keys on a production host.
