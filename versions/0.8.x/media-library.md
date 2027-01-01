---
title: "Media Library"
description: "Attach files and images to any record: install @strutvane/media-library, define collections with rules, make thumbnails and responsive sizes, and serve files only after a policy check or through a signed link."
---

The **media library** (`@strutvane/media-library`) attaches files to your records: a cover image and a photo gallery on a post, a PDF manual on a product. Files live in named **collections** (groups with their own rules, such as `gallery` or `cover`), keep their order, and can carry **custom properties** such as alt text or a caption. Use it when a record needs more than one file, ordered files, thumbnails or responsive images.

:::tip[In short]
`npm install @strutvane/media-library`, then `node strut install:media-library` and `node strut migrate`.
List your table and its collections under `models` in `config/media.ts`.
In code, `media().add(ownerOf(post), 'gallery', { bytes, name: 'front.jpg' })`; who may see and change a post's files is decided by the post's own policy.
:::

:::note
Version 0.1.5 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works with framework 0.5 to 0.7. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. For thumbnails and responsive images it can also use `sharp` `^0.35.0`, an optional image library you install yourself.
:::

## What you get

- Files and images attached to any record, in named collections with their own rules.
- File types decided from the file's bytes, never its name, with size and count limits.
- Image metadata (such as GPS position) removed; thumbnails and responsive sizes made on the queue.
- Files served only after your policy allows it, or through short-lived signed links.

## The smallest example

Install the package, run its installer and create its table:

```bash
npm install @strutvane/media-library
node strut install:media-library
node strut migrate
npm install sharp                  # optional: thumbnails and responsive images
```

**What you'll see:** the installer adds these to your app:

- `config/media.ts`, the settings, registered in `config/index.ts`;
- `app/policies/media.policy.ts`, which decides who may open the **media manager list** (every file of the team). It **denies everyone** until you edit it;
- the migration `database/migrations/2026_12_28_000000_create_media_table.ts`, which creates one `media` table for every model. The table is **internal**: it never gets a generated API or an admin screen of its own;
- `MEDIA_DISK=local` and `MEDIA_QUEUE=default` in `.env` and `.env.example`;
- `MediaServiceProvider` in `bootstrap/providers.ts`.

The installer never overwrites a file you already have, and running it twice changes nothing. Its last messages look something like this:

```text
Tenancy is off: media is shared by the whole app. If the app has teams, run install:media-library --tenancy before migrating.
Run `node strut migrate` to create the media table.
List the tables that take media under models in config/media.ts; their own policies decide who sees and changes the media.
For thumbnails and responsive images run `npm install sharp` (without it, originals are served).
```

:::note
`node strut add media-library` installs the package and runs its installer in one step.
:::

### Teams: decide before you migrate

The installer reads `config/tenancy.ts`. When tenancy is on, the `media` table gets your **tenant column** (the column that says which team a row belongs to), with row-level security on PostgreSQL, and every team's files are stored under that team's own folder. You can also decide with a flag, before `node strut migrate`:

```bash
node strut install:media-library --tenancy
node strut install:media-library --no-tenancy
```

With tenancy on, the app refuses to boot if the `media` table has no tenant column, so one team can never see another team's files.

## Giving posts a gallery

Every table that takes files is listed under `models` in `config/media.ts`, each with its collections. Here posts get a single cover image, a gallery with thumbnails, and PDF attachments:

```ts title="config/media.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  disk: env.string('MEDIA_DISK', 'local'),
  queue: { queue: env.string('MEDIA_QUEUE', 'default') },
  maxFileSize: '10MB',
  urlTtlSeconds: 300,
  urlTtlMaxSeconds: 86_400,
  conversions: {
    thumb: { width: 200, height: 200, fit: 'cover' },
    card: { width: 640, format: 'jpeg', quality: 75 },
  },
  models: {
    posts: {
      collections: {
        cover: { single: true, conversions: ['thumb'] },
        gallery: { conversions: ['thumb', 'card'], responsive: true, maxFiles: 20 },
        attachments: { accept: ['application/pdf'], maxSize: '20MB' },
      },
    },
  },
}))
```

**What you'll see:** after a restart, posts take files in those three collections. A collection that names no `accept` list takes web images only. A **single** collection (`cover`) holds one file: a new upload replaces the old one.

### Telling the package how to load your posts

A post's files follow the post's own model class and policy, so the package must load posts the way your app does. On framework 0.5, pick one of these two:

- register your class in a provider that runs **before** the media provider boots:

  ```ts title="app/providers/app.provider.ts"
  import { type Application, ServiceProvider } from '@strutvane/framework'
  import { MediaServiceToken } from '@strutvane/media-library'
  import { Post } from '../models/post.ts'

  export class AppServiceProvider extends ServiceProvider {
    override boot(app: Application): void {
      app.make(MediaServiceToken).register(Post)
    }
  }
  ```

- or, when your model has no global scopes or accessors its policy relies on, set `plainRows: true` with an explicit `model` (the policy name):

  ```ts title="config/media.ts (excerpt)"
  models: {
    posts: { model: 'Post', plainRows: true, collections: { gallery: {} } },
  },
  ```

**Why:** with neither, the package can't load your records the app's way, so the app refuses to boot and names the table. `register()` is marked deprecated: it goes away once the framework's model catalog ships (framework 0.6), which then tells the package the class and policy by itself.

## Configuration

`config/media.ts` holds the settings. Every value has a safe default, and an unknown setting is refused at boot with the setting named, so a typo can't quietly change the rules.

| Setting | Default | What it does |
|---|---|---|
| `disk` | `MEDIA_DISK`, else `'local'` | The disk files are stored on. It must be a **private** disk from `config/filesystems.ts` (see [Security](#security)) |
| `queue` | `{ queue: MEDIA_QUEUE }`, else `'default'` | The queue conversions run on; `false` converts inside the upload request |
| `maxFileSize` | `'10MB'` | The cap for any collection (at most `50MB`) |
| `urlTtlSeconds` | `300` | How long a signed link lives by default, in seconds |
| `urlTtlMaxSeconds` | `86_400` | The longest link app code may ask for (at most 7 days) |
| `conversions` | none | Named image sizes, such as `thumb: { width: 200, height: 200, fit: 'cover' }`. Format `webp` and quality `80` by default |
| `models` | none | The tables that take media, each with its collections |
| `images` | see below | Limits for images and metadata stripping |

Each table under `models` may take:

| Key | What it is |
|---|---|
| `collections` | The table's collections, by name |
| `model` | The policy name. Default: the singular of the table (`posts` → `Post`) |
| `plainRows` | `true` to load records as plain rows of the table instead of through a registered class |

Each collection may take:

| Key | What it does |
|---|---|
| `accept` | Allowed types, such as `['application/pdf', 'image/*']`. Decided from the file's bytes. Web images by default |
| `maxSize` | The size limit for one file, such as `'20MB'` |
| `single` | `true`: the collection holds one file, and the newest upload replaces it |
| `maxFiles` | The most files the collection holds |
| `conversions` | The conversion names to make, such as `['thumb', 'card']` |
| `responsive` | `true` for the default responsive widths, or a list such as `[320, 640, 960]` |

`images` holds `stripMetadata` (`true`), `maxPixels` (`40_000_000`), `maxDimension` (`12_000`), `maxFrames` (`300`) and `driver` (`'auto'`).

The two `.env` keys:

| Key | Written by the installer | What it is |
|---|---|---|
| `MEDIA_DISK` | `local` | The disk media is stored on; keep it private |
| `MEDIA_QUEUE` | `default` | The queue image conversions run on |

## Adding files in your code

`media()` returns the app's media service, and `ownerOf(post)` names the record a file belongs to. App code is trusted like the ORM: these calls check your input but **not your policies**. They always run inside the current team.

### Adding and listing

```ts title="app/controllers/post-photos.controller.ts"
import { media, ownerOf } from '@strutvane/media-library'
import { Post } from '../models/post.ts'

export async function addFrontPhoto(postId: number, bytes: Uint8Array) {
  const post = await Post.findOrFail(postId)

  const photo = await media().add(ownerOf(post), 'gallery', { bytes, name: 'front.jpg' }, {
    customProperties: { alt: 'The bike from the front' },
  })

  const gallery = await media().list({ table: 'posts', id: post.id }, 'gallery')
  return { photo, gallery }
}
```

**What you'll see:** `add()` returns the new item. `list()` returns the collection's ready items, in order. The file's type is checked from its bytes, its metadata is stripped, and its thumbnails are made on the queue after the upload commits.

`add()` takes `{ bytes }` or `{ stream }`. A stream that isn't a raster image (a PDF, a video) is written to the disk as it is read, so large files never sit in memory.

### Ordering, renaming and deleting

```ts title="app/controllers/post-photos.controller.ts (excerpt)"
await media().reorder(ownerOf(post), 'gallery', [second.id, first.id])   // exactly the collection's ids
await media().update(photo.id, { name: 'Front', customProperties: { alt: 'Front view' } })
await media().delete(photo.id)
await media().clear(ownerOf(post))                                         // every file of the post
```

`reorder()` takes every id of the collection exactly once. Call `clear()` when you hard-delete a record: 0.1 doesn't remove a record's files by itself.

### Inside your own transaction

When you call `add()` inside your own database transaction, the item's row joins it. If the transaction rolls back, the new files are deleted; deletes made in it wait for the commit.

### Showing images with signed links

A **signed link** is a short-lived URL that serves one file without a session, so you can put it in an `<img>` tag:

```ts title="app/controllers/posts.controller.ts (excerpt)"
import { media } from '@strutvane/media-library'

const { url } = await media().temporaryUrl(photo, { conversion: 'thumb' })
const srcset = await media().srcset(photo)
```

**What you'll see:** `url` is a link to the thumbnail that expires after `urlTtlSeconds`. `srcset` lists the finished responsive widths, ready for an `<img srcset>` attribute. A link works only for the item, the size and the team it was signed for.

### Thumbnails with and without sharp

With `sharp` installed, conversions and responsive widths become WebP, JPEG or PNG files. Without it, they are recorded as `skipped` and the original is served, and the app log says so at boot. Metadata is stripped either way.

## The JSON API

The API is mounted in your app's `api` group, so its [CSRF protection](../csrf/) and rate limiting apply. Problems follow the app's [error format](../errors/), with `media_*` codes.

| Route | Body | Needs |
|---|---|---|
| `GET /api/_media?model=&collection=&cursor=&limit=` | | `viewAny` on `Media` |
| `GET /api/_media/{table}/{id}?collection=` | | `view` on the record |
| `POST /api/_media/{table}/{id}/{collection}` | multipart: `file`, `name?`, `custom_properties?` (JSON) | `view` + `update` on the record |
| `PUT /api/_media/{table}/{id}/{collection}/order` | `{ ids: [...] }` | `view` + `update` on the record |
| `GET /api/_media/items/{media}` | | `view` on the record |
| `PATCH /api/_media/items/{media}` | `{ name?, custom_properties? }` | `view` + `update` on the record |
| `DELETE /api/_media/items/{media}` | | `view` + `update` on the record |
| `GET /api/_media/items/{media}/file?conversion=` | | `view` on the record |
| `GET /api/_media/items/{media}/url?conversion=` | | `view` on the record |
| `GET /api/_media/signed/{media}/{variant}?…` | | a valid signed link (no session) |

Uploading a photo to post 42's gallery:

```http
POST /api/_media/posts/42/gallery
Content-Type: multipart/form-data; boundary=x

--x
Content-Disposition: form-data; name="file"; filename="front.jpg"
Content-Type: image/jpeg

(the image bytes)
--x--
```

**What you'll see:** `201` with `{ "data": { … } }`, the new item. A request with mistakes answers `422 media_validation_failed` with every issue at once. `DELETE` answers `204`, and the `url` route answers `{ "url": …, "expires_at": … }`.

Unknown or repeated query parameters answer `400`. Unknown body fields are `422` issues, so a request can never set `model_id`, `disk` or a tenant.

## Cleaning up

`media:clean` removes unfinished uploads, finishes interrupted deletions and removes media whose record is gone. Run it on a schedule:

```bash
node strut media:clean
node strut media:clean --files   # also remove item folders on the disk that no row knows
```

**What you'll see:** something like this:

```text
Removed 0 unfinished upload(s), 0 pending deletion(s) and 2 orphaned item(s).
```

`--files` only removes folders older than an hour, and assumes the disk's `media/` folder belongs to this package: don't write your own files there.

## Security

Media is closed by default:

- **Deny by default.** Every record route asks the record's own policy (`view` to see, `update` to change). No policy, a missing method, an error or any answer but `true` means **no**. The installer's `app/policies/media.policy.ts` denies the manager list until you edit it. See [Authorization](../authorization/).
- **The same 404** for a table that isn't listed, a malformed id, and a missing, trashed, hidden or other team's record or item.
- **Types come from the bytes**, never from the file name or the browser's claim. `image/*` never matches SVG; allow `image/svg+xml` by name only if you need it, and it is then always served as a download.
- **Images are checked before decoding.** A file declaring more than `maxPixels` pixels or a side over `maxDimension` is refused (`image_too_large`), and so is an animation with more than `maxFrames` frames (`too_many_frames`).
- **Metadata is stripped by default:** EXIF (camera, GPS, owner), XMP, IPTC and comments are removed from JPEG, PNG, GIF and WebP. A JPEG keeps its orientation, so photos still display upright.
- **Storage keys are made by the server** (`media/<uuid>/<variant>.<ext>`), never taken from the request. Client file names are reduced to a safe base name.
- **Files are served safely:** the stored type with `nosniff`, a sandboxing content security policy, `inline` only for raster images (everything else downloads as an attachment).
- **The disk must be private:** declared in `config/filesystems.ts`, with no `url`, not `visibility: 'public'`, not named `public`, and with its folder outside `public/` and every `storage:link` target. Files are reachable only through a policy check or a signed link. See [Storage](../storage/).
- **Teams:** with tenancy on, every route but the signed one answers `403 media_tenant_required` without a team. See [Multi-tenancy](../tenancy/).
- **sharp's cache is turned off** (`sharp.cache(false)`) and each process converts one item at a time. That setting is process-wide, so it applies to any other sharp use in your app too.

## Limits of 0.1

:::caution[Limits of 0.1]
- No screens: use the JSON API or `media()` in your own code.
- Files aren't removed when a record is deleted: call `media().clear()` or run `media:clean`.
- Conversions aren't remade after you change the config.
- No video or PDF previews, and no imports from a remote URL.
:::

## Common mistakes

### The app won't boot: the disk must be private

```text
config/media.ts: disk must be a private disk declared in config/filesystems.ts (no url, not public, not served under public/ or a storage:link folder); media is served only after a policy check or through a signed link.
```

**Why:** files are only served after a policy check or through a signed link. A public disk would hand them to anyone with the URL, so the app refuses it. A disk added only with `extend()` is refused too, because the framework can't yet say it is private.

**Fix:** point `MEDIA_DISK` at a private disk declared in `config/filesystems.ts`:

```bash
MEDIA_DISK=local
```

### The app won't boot: no model class

```text
config/media.ts: posts has no model class to load its records with.
```

**Why:** a post's files follow the post's own class and policy, so the package must know how to load posts.

**Fix:** register the class in a provider that boots before the media provider, or set `plainRows: true` with a `model` (see [Telling the package how to load your posts](#telling-the-package-how-to-load-your-posts)):

```ts title="app/providers/app.provider.ts (excerpt)"
app.make(MediaServiceToken).register(Post)
```

### My SVG upload is refused

```text
This type of file is not allowed here.
```

**Why:** the issue `file_type_not_allowed`. `image/*` never matches active content such as SVG, because an SVG can carry scripts.

**Fix:** name the type exactly in the collection, only if you really need it. It is then always served as a download:

```ts title="config/media.ts (excerpt)"
logos: { accept: ['image/png', 'image/svg+xml'] },
```

### No thumbnails are made

```text
media: sharp is not installed; conversions will be skipped and originals served
```

**Why:** the app log says this at boot when a collection asks for conversions but `sharp` isn't installed. Conversions are recorded as `skipped`, and the original is served instead.

**Fix:** install sharp and restart:

```bash
npm install sharp
```

### The manager list answers 403

```text
Not allowed
Ask for update on the record under its own policy, or for viewAny in app/policies/media.policy.ts.
```

**Why:** `GET /api/_media` needs `viewAny` in `app/policies/media.policy.ts`, which denies everyone until you edit it. The list shows that files exist on every record of the team, so keep it to admins.

**Fix:**

```ts title="app/policies/media.policy.ts"
import type { AuthUser } from '@strutvane/framework'

export default class MediaPolicy {
  viewAny(user: AuthUser | null): boolean {
    return user !== null && user.roles.includes('admin')
  }
}
```

## Links

- npm: [@strutvane/media-library](https://www.npmjs.com/package/@strutvane/media-library)
- Repository: [vishwajit-vm/strutvane-media-library](https://github.com/vishwajit-vm/strutvane-media-library)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-media-library/blob/main/CHANGELOG.md)

## Next steps

- [@strutvane/media-library](../packages/media-library/): the package page.
- [Storage](../storage/): disks, and how to declare a private one.
- [Authorization](../authorization/): the policies that decide who sees and changes each record's files.
- [Queues](../queues/): where conversions run.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.5 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.4 (2027-01-01)

- On framework 0.5, the error for a table whose model isn't registered names the exact line to add, and `node strut add media-library` prints it too. Framework 0.6 and later need no registration.

### 0.1.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.2 (2026-12-31)

- Thumbnails are made again on a real queue (they stayed "pending"). Without the optional `sharp` library, conversions are marked as skipped instead.

### 0.1.1 (2026-12-30)

- **Teams apps** get the team column again, and `node strut media:clean` works.

### 0.1.0 (2026-12-29)

- First release: collections with rules, safe image handling, thumbnails, and files served only after a policy check.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-media-library/blob/main/CHANGELOG.md).
