---
title: "File Storage"
description: "Save, read, list and delete files on named disks, accept uploads safely, keep each team's files apart, share private files with expiring links, and know what happens when a file is missing, too big or the wrong type."
---

Apps keep files: avatars, invoice PDFs, CSV exports, attachments. **File storage** gives you one small API for all of them. Files live on a **disk**: a named place, such as a folder on your server (`local`) or, later, a cloud bucket. Your code talks to the disk and never to raw paths, so moving from a folder to the cloud later needs no code change.

:::tip[In short]
Write with `Storage.disk().put(key, body)` and read with `Storage.disk().get(key)`. Files are private unless you say otherwise. To let someone download a private file, give them a short-lived link from `temporaryUrl()`.
:::

:::caution[What exists, and when]
- **In 0.7:** the `local` and `memory` disks, `config/filesystems.ts`, streaming uploads with limits (`parseMultipart`), `UploadedFile`, expiring signed links, public disks served by the app itself, the team-confined disk, and `node strut storage:link`. They come with path-traversal, atomic-write and upload attack tests.
- **Not yet available:** `Storage.fake()` for tests, and a command that cleans up temporary upload files left behind by a crash.
- **Coming before 1.0:** S3, Azure Blob and Google Cloud disks, image fields and a virus-scan hook come with `@strutvane/storage`. A media library is a separate package, [`@strutvane/media-library`](../media-library/), on npm since 0.1.0.
:::

## The smallest example

Save a text file and send back what was stored:

```ts title="app/http/controllers/report.controller.ts"
import type { HttpContext } from '@strutvane/framework'
import { Storage } from '@strutvane/framework/facades'

export class ReportController {
  async store(ctx: HttpContext): Promise<Response> {
    const disk = Storage.disk()   // the default disk, "local"
    const file = await disk.put('reports/2026-11.txt', 'Posts published this month: 128')
    return ctx.json({ data: file }, 201)
  }
}
```

**What you'll see** (something like this):

```json
{
  "data": {
    "disk": "local",
    "key": "reports/2026-11.txt",
    "size": 31,
    "contentType": "text/plain",
    "sha256": "9f2c1e7a0b4d6f8e1a3c5b7d9e0f2a4c6b8d0e1f2a3b4c5d6e7f8091a2b3c4d5",
    "visibility": "private",
    "createdAt": "2026-11-15T10:22:01.123Z"
  }
}
```

The file is now at `storage/app/private/reports/2026-11.txt` in your project. You can read it back with `disk.get(key)` (as a stream) and check that it's there with `disk.exists(key)`.

`Storage` comes from `@strutvane/framework/facades`. A **facade** is a small ready-made object that finds the right service in your running app for you, so you don't have to pass it around.

## Disks

A new app has one private disk called `local`, at `storage/app/private/`. You don't need a config file for that. To add more disks, create `config/filesystems.ts`:

```ts title="config/filesystems.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig({
  default: 'local',
  disks: {
    local: { driver: 'local', root: 'storage/app/private' },
    exports: { driver: 'local', root: 'storage/exports' },
    public: { driver: 'local', root: 'storage/app/public', visibility: 'public' },
    scratch: { driver: 'memory' },
  },
})
```

| Option | Meaning | Default |
|---|---|---|
| `driver` | `local` (a folder) or `memory` (RAM, for tests). Cloud drivers will come from `@strutvane/storage` | — |
| `root` | the folder, relative to the **project root** (never the current directory) | `storage/app/private` for `local`, `storage/app/public` for `public`, else `storage/<disk name>` |
| `visibility` | the default for new files: `private` or `public` | `private` |
| `url` | the URL path for public files | `/storage` for the `public` disk, `/storage/<disk name>` for other public disks |
| `signingSecret` | the secret for expiring links (32 bytes or more) | `APP_KEY` |

Each local disk needs **its own folder**. Two disks may not share a folder, and one may not sit inside another, because then a private file could be reached through a public disk.

The config is checked when the app starts, and the app refuses to start when something is wrong. That way you find out at once, not when a user uploads something:

```text
config/filesystems.ts: disk "uploads" has unknown driver "s3" (built in: local, memory; cloud drivers come from @strutvane/files)
config/filesystems.ts: default disk "files" is not configured
config/filesystems.ts: the signing secret (signingSecret, app.key or APP_KEY) must be at least 32 bytes
```

Framework 0.7 still calls the cloud-disk package by its old name, `@strutvane/files`, in the first message. It was renamed `@strutvane/storage` on 1 Jan 2027, before its first release.

## Everything a disk can do

| Method | What it does | Gives back |
|---|---|---|
| `put(key, body, options?)` | writes a file (string, bytes or a stream) | `StoredFile` |
| `get(key)` | reads a file as a stream | `ReadableStream`; throws "File not found: …" if missing |
| `exists(key)` | is it there? | `boolean` |
| `stat(key)` | size, type, checksum, visibility, time | `StoredFile` or `undefined` |
| `delete(key)` | deletes; deleting a missing file is **not** an error | nothing |
| `list(prefix, { cursor?, limit? })` | one page of files under a folder | `{ items, nextCursor? }` |
| `url(key)` | a permanent URL, for **public** files only | `string` |
| `temporaryUrl(key, { expiresInSeconds? })` | a signed link that expires (default 5 minutes) | `string` |

`put()` options: `contentType`, `visibility` (`private` or `public`) and `metadata` (a few small strings that aren't secret).

For the default disk there are shortcuts: `Storage.put()`, `Storage.get()`, `Storage.exists()`, `Storage.delete()` and `Storage.temporaryUrl()`.

### Keys, not paths

A **key** is a file's name on the disk, with `/` between folders: `exports/posts-2026-11.csv`. Keys are checked before anything touches the disk, so no key can escape the disk's folder:

| Refused key | Why |
|---|---|
| `../.env` | `..` would leave the folder |
| `/etc/passwd` | a leading `/` |
| `reports\2026.txt` | backslashes (Windows path tricks) |
| `.secret/x` | parts starting with a dot (hidden files) |
| a key with control characters, or longer than 1024 characters | |

A refused key throws `UnsafeKeyError` with a message such as `unsafe key segment in "../.env"`. On top of that, the local disk checks that the final path is still inside its folder, on every operating system.

### Reading a file in a response

Use this when you want to send a stored file back to the browser:

```ts title="app/http/controllers/export.controller.ts"
import type { HttpContext } from '@strutvane/framework'
import { Storage } from '@strutvane/framework/facades'

export class ExportController {
  async show(ctx: HttpContext): Promise<Response> {
    const disk = Storage.disk('exports')
    const info = await disk.stat('posts-2026-11.csv')
    if (info === undefined) return ctx.json({ message: 'No export yet' }, 404)
    return new Response(await disk.get('posts-2026-11.csv'), {
      headers: { 'content-type': info.contentType, 'content-disposition': 'attachment; filename="posts.csv"' },
    })
  }
}
```

**What you'll see:** the browser downloads `posts.csv`. The file is **streamed**, which means it's sent piece by piece, so even a 2 GB export never sits in memory.

### Listing a folder

A folder can hold thousands of files, so `list()` gives you one page at a time. Keep asking with the `nextCursor` it hands back until there is none:

```ts title="app/services/list-exports.ts"
import { Storage } from '@strutvane/framework/facades'

export async function listExports(): Promise<string[]> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const page = await Storage.disk('exports').list('2026/', { limit: 100, ...(cursor ? { cursor } : {}) })
    for (const file of page.items) keys.push(file.key)
    cursor = page.nextCursor
  } while (cursor !== undefined)
  return keys
}
// → ['2026/posts-01.csv', '2026/posts-02.csv', …]
```

## Uploads

When a form sends files (`multipart/form-data`), `parseMultipart()` reads them **as a stream**, checks the limits while the bytes arrive, and writes them to temporary files. The moment a limit is crossed, it stops reading and deletes what it wrote.

| Limit | Default | Option |
|---|---|---|
| bytes per file | 25 MB | `maxFileSize` |
| files per request | 10 | `maxFiles` |
| bytes across all files | 100 MB | `maxTotalSize` |
| ordinary fields | 100, each up to 64 KB | `maxFields`, `maxFieldSize` |
| parts (files + fields) | 200 | `maxParts` |
| the whole upload | 120 seconds; 30 seconds without any data | `totalTimeoutMs`, `idleTimeoutMs` |

Each file arrives as an **`UploadedFile`**:

| Property | What it is |
|---|---|
| `fieldName` | the form field it came in |
| `clientName` | the user's file name, cleaned, **for display only** |
| `clientMime` | what the browser claimed: **never trusted** |
| `detectedMime` | what the bytes really are: this is what's checked and stored |
| `size`, `sha256` | measured while streaming |

Files are listed in the order the client sent them (since framework 0.6.1).

**Phone photos and other MP4-family files** (since framework 0.6.0): `detectedMime` reads the brand inside the file. HEIC and HEIF photos are `image/heic` / `image/heif`, AVIF is `image/avif`, MP4 video stays `video/mp4`, QuickTime is `video/quicktime`, 3GP is `video/3gpp` (3G2 `video/3gpp2`), M4A and M4B audio are `audio/mp4`, and a file with an unknown brand or a broken header is `application/octet-stream`. So an `image/*` rule accepts phone photos, and a `video/*` rule no longer does. HEIC and HEIF files are served as downloads; AVIF is shown in the browser.

### Validating and storing an upload

This is the typical case: check who may upload, check the file, then store it under a fresh random name.

```ts title="app/http/controllers/post-attachment.controller.ts"
import { app, authorize, parseMultipart, StorageManagerToken, type HttpContext } from '@strutvane/framework'
import { uuidv7, ValidationError } from '@strutvane/framework/core'
import { Post } from '../../models/post.ts'
import { PostPolicy } from '../../policies/post.policy.ts'

export class PostAttachmentController {
  readonly policy = new PostPolicy()

  async store(ctx: HttpContext): Promise<Response> {
    const post = ctx.model(Post)
    await authorize(this.policy, 'update', ctx.user, post)

    const form = await parseMultipart(ctx.request, { maxFileSize: 10 * 1024 * 1024 })
    try {
      const upload = form.file('attachment')
      if (upload === undefined) {
        throw new ValidationError([{ path: ['attachment'], code: 'required' }])
      }
      const issues = upload.validate({ accept: ['image/png', 'image/jpeg', 'application/pdf'], maxSize: 10 * 1024 * 1024 })
      if (issues.length > 0) throw new ValidationError(issues)

      const storage = app().container.make(StorageManagerToken)
      const stored = await upload.store(`posts/${post.id}`, { storage, id: uuidv7 })
      return ctx.json({ data: stored }, 201)
    } finally {
      await form.cleanup()   // removes the temporary files, whatever happened
    }
  }
}
```

**What you'll see** for a good upload:

```json
{ "data": { "disk": "local", "key": "posts/42/0193a1f0-7c2d-7b4e-9a1f-2b3c4d5e6f70.pdf", "size": 48211, "contentType": "application/pdf", "originalName": "Q4 report.pdf", "visibility": "private" } }
```

The stored key is `<folder>/<random id>.<extension from the real type>`. The user's name `Q4 report.pdf` is kept only as `originalName`, for display. So a file called `../../index.html` or `invoice.pdf.exe` can't do any harm.

**What you'll see** for bad uploads (a 422 with one issue per problem):

| Upload | Issue code |
|---|---|
| an empty file | `file_empty` |
| 12 MB with `maxSize` 10 MB | `file_too_large` (with `max: "10 MB"`) |
| an `.exe` renamed to `.png` | `file_type_not_allowed` (with the accepted list) |
| an SVG with `accept: ['image/*']` | `file_type_not_allowed`: wildcards never match "active" types (SVG, HTML, XML, JavaScript), because those can carry script. Name `image/svg+xml` explicitly if you really want SVGs |

A file over the parser's limits is cut off while streaming and answered with `413`; see [Security Features](../security/).

:::note
How upload rules join [form requests](../validation/) isn't settled yet. For now, call `upload.validate()` in your controller as shown above.
:::

### Temporary files

Uploads wait in temporary files until you `store()` them. Call `form.cleanup()` when you're done (the `finally` block above does it), or `upload.discard()` for a single file you don't keep. That way nothing is left lying around in your system's temp folder.

## Private files and expiring links

Files are **private** by default: they have no URL at all. To let someone download one, give them a **temporary signed link**:

```ts title="app/services/attachment-link.ts"
import { Storage } from '@strutvane/framework/facades'

export async function attachmentLink(key: string): Promise<string> {
  return Storage.disk().temporaryUrl(key, { expiresInSeconds: 600 })
}
// → '/storage/local/posts/42/0193a1f0-….pdf?expires=1763202121&signature=Qm0z…'
```

The app serves these links itself at `/storage/<disk>/…` (or the path of the disk's `url`) and checks the signature on every request. Before framework 0.6.2 an application answered 404 for every such link: update if yours does. The signature is an HMAC (a tamper-proof stamp made with a secret key) over the path, the query, the expiry and a purpose. So nobody can stretch a link's lifetime or point it at another file. Links last from 1 second to 7 days, and they answer `GET` and `HEAD` only.

What a visitor sees:

| Link | Answer |
|---|---|
| valid | `200` with the file, `Cache-Control: private, no-store` |
| any character changed | `403` with code `invalid_signature` |
| expired | `403` with code `signature_expired` |
| the file was deleted since | `404` |
| a `POST` to the link | `405` |

Files that a browser could run as a page (HTML, SVG, XML, JavaScript) are always sent as a **download** (`application/octet-stream`, `attachment`), with `nosniff` and a sandboxing CSP. That way an uploaded SVG can't run script on your domain.

Always check your policy **before** you hand out a link: anyone who has the link can download the file until it expires.

## Public files

For files everyone may see (a logo, published images), use a disk with `visibility: 'public'`:

```ts title="app/services/save-logo.ts"
import { Storage } from '@strutvane/framework/facades'

export async function saveLogo(bytes: Uint8Array): Promise<string> {
  const file = await Storage.disk('public').put('logos/acme.png', bytes, { visibility: 'public', contentType: 'image/png' })
  return Storage.disk('public').url(file.key)
}
// → '/storage/logos/acme.png'
```

The app serves public disks itself, so the URL works straight away. It only serves files stored as public, never lists a folder, and sends back the content type recorded when the file was stored.

Since framework 0.6.0 you can ask whether a disk is reachable from the web: `Storage.isPrivate('local')` answers `true` for a private disk. A disk counts as public when it has a `url` or `visibility: 'public'`, is named `public`, or its folder is reachable by a web server (a `storage:link` target or the app's `public/` folder). Add-ons use it to refuse keeping private files on a public disk.

`url()` on a private file throws `"logos/acme.png" has no public URL`.

### Serving public files from a web server

If a web server or a CDN serves your `public/` folder, run:

```bash
node strut storage:link
```

**What you'll see:**

```text
public/storage → storage/app/public (created)
```

It links `public/storage` to the public disk's folder. On Windows it makes a directory junction, so you don't need administrator rights. Running it again is safe. It refuses to link a folder that holds private files, and it never replaces a real file or folder. To point an existing link somewhere new, add `--force`.

## Keeping each team's files apart

With teams, store every team's files under that team. `Storage.forTenant()` gives you a disk that **can only see one team's folder**:

```ts title="app/services/team-export.ts"
import { Storage } from '@strutvane/framework/facades'

export async function saveTeamExport(teamId: string, csv: string): Promise<number> {
  const disk = Storage.forTenant(teamId)   // keys live under tenants/<id>/
  await disk.put('exports/posts.csv', csv)
  const page = await disk.list('')        // only this team's files, never another's
  return page.items.length
}
```

`upload.store()` does the same when you pass `tenantId`. Use it for every file a team owns: then even a bug in your own key building can't reach another customer's files.

## Tests: the memory disk

A `memory` disk keeps files in RAM, and they disappear when the test ends. Pick it while testing:

```ts title="config/filesystems.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig({
  default: process.env.APP_ENV === 'testing' ? 'scratch' : 'local',
  disks: { local: { driver: 'local' }, scratch: { driver: 'memory' } },
})
```

A `Storage.fake()` that swaps a disk inside one test is planned; see [Mocking](../mocking/).

## How the local disk keeps files safe

- **Atomic writes:** a file is written under a temporary name, then renamed into place. Readers never see half a file, and a failed write leaves nothing behind.
- **Metadata** (type, checksum, visibility, time) is kept **next to** the disk's folder, in `.strutvane-disks/`, never inside it. So no key can reach it.
- **Checksums:** every `StoredFile` has a SHA-256, so you can check a file wasn't changed.

## When things go wrong

| Situation | What happens |
|---|---|
| reading a missing file with `get()` | `FileNotFoundError: File not found: reports/x.txt` (a `404` when served) |
| `stat()` or `exists()` on a missing file | `undefined` / `false`, no error |
| deleting a missing file | nothing: delete is safe to retry |
| an unknown disk name | `Unknown storage disk "s3" (configured: local, exports, public)` |
| the disk is full or not writable | the write fails, the temporary file is removed, and the original file (if any) is untouched |
| `temporaryUrl()` on a disk without a secret | `Disk "exports" has no signing secret for temporary URLs` |
| a link valid for more than 7 days | `RangeError: expiresInSeconds must be between 1 second and 7 days` |

## With Docker or without Docker

- **Without Docker,** `storage/` is a normal folder in your project. Open it in Explorer, Finder or your editor.
- **With Docker,** the project folder is shared with the `app` container, so files written in the container appear in `storage/` on your computer too.
- `storage/` is **git-ignored**, and the production `Dockerfile`'s `.dockerignore` leaves it out of the image. In a container, local files disappear when the container is replaced. Mount a volume at `storage/`, or use a cloud disk (`@strutvane/storage`, planned) for anything you must keep.
- On **Windows**, keys always use `/`; the disk turns them into the right path for you.

## Common mistakes

### "File not found" right after uploading

```text
FileNotFoundError: File not found: posts/42/Q4 report.pdf
```

**Why:** you read the user's file name (`Q4 report.pdf`), but the file was stored under a random key.
**Fix:** save the returned `key` on your record, and read with that:

```ts title="app/http/controllers/post-attachment.controller.ts"
await post.update({ attachment_key: stored.key })
```

### My PNG upload is refused as `file_type_not_allowed`

```text
file_type_not_allowed
```

**Why:** the bytes aren't a PNG (a renamed file, or a WebP saved as `.png`). The check reads the bytes, not the name.
**Fix:** accept the real type too, or ask for a real PNG:

```ts title="app/http/controllers/post-attachment.controller.ts"
const issues = upload.validate({ accept: ['image/png', 'image/webp'], maxSize: 10 * 1024 * 1024 })
```

### `url()` throws "has no public URL"

```text
Error: "posts/42/0193a1f0-….pdf" has no public URL
```

**Why:** the file is private (the default), or the disk isn't public.
**Fix:** for private files, use `temporaryUrl()`. For truly public files, store them on a public disk with `visibility: 'public'`:

```ts title="app/services/attachment-link.ts"
const link = await Storage.disk().temporaryUrl(key, { expiresInSeconds: 600 })
```

### The app won't start: two disks share a folder

```text
config/filesystems.ts: the disks "local" (…/storage/app) and "public" (…/storage/app/public) share a folder or one sits inside the other, …
```

**Why:** one disk's folder is inside another's, so private files could be reached through the public disk.
**Fix:** give each local disk its own folder:

```ts title="config/filesystems.ts"
disks: {
  local: { driver: 'local', root: 'storage/app/private' },
  public: { driver: 'local', root: 'storage/app/public', visibility: 'public' },
},
```

### Files vanish after every deploy

**Why:** the app runs in a container, and `storage/` lives inside it.
**Fix:** mount a persistent volume at `storage/`, or keep files on a cloud disk. See [Deployment](../deployment/).

### UnsafeKeyError for a key built from user input

```text
UnsafeKeyError: unsafe key segment in "../../etc/passwd"
```

**Why:** part of the key came from the request, and someone tried to climb out of the folder. The disk refused it, exactly as it should.
**Fix:** never build keys from user text. Use ids you generated:

```ts title="app/http/controllers/post-attachment.controller.ts"
const key = `posts/${post.id}/${uuidv7()}.pdf`
```

## Next steps

- [Validation](../validation/): how upload issues reach your forms.
- [Security Features](../security/): body limits, uploads and downloads.
- [Teams & Tenancy](../tenancy/): what else is kept apart per team.
- [Storage package](../packages/storage/): cloud disks, later.
