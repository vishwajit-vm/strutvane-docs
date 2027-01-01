---
title: "PDF"
description: "Make PDFs such as invoices and reports from React templates: install @strutvane/pdf, write a template, render it to bytes, a download, a stored file or a queued job, and keep every render inside safe limits."
---

**PDF** (`@strutvane/pdf`) turns a React **template** (a plain function that describes a document) into a PDF file. It renders in pure JavaScript: no headless browser, no native binary and no install script. Use it when your app needs invoices, reports or any other document people download or keep.

:::tip[In short]
`npm install @strutvane/pdf`, then `node strut install:pdf`.
Write a template with `Document`, `Page`, `View` and `Text` from `@strutvane/pdf`.
Then `pdf().download(InvoicePdf, props, { filename: 'Invoice 42.pdf' })` from your own route.
:::

:::note
Version 0.1.4 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.8 || ^0.6.0 || ^0.7.0`, `react` `^19` and Node `>=24.3`. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8.
:::

## What you get

- PDFs such as invoices and reports from React templates, in plain JavaScript: no headless browser.
- Render to bytes, a download, a private stored file, or a job on the queue.
- Nothing is fetched while rendering, and every render has limits.
- Error texts you can reword per language.

## The smallest example

Install the package and run its installer:

```bash
npm install @strutvane/pdf
node strut install:pdf
```

**What you'll see:** the installer adds two things to your app:

- `config/pdf.ts`, the settings, registered in `config/index.ts`;
- `PdfServiceProvider` in `bootstrap/providers.ts`.

There are no `.env` keys, no migrations and no routes. The installer never overwrites a `config/pdf.ts` you already have, and running it twice changes nothing. Its last message looks something like this:

```text
Write a template with the primitives from @strutvane/pdf and render it with pdf().render(Template, props).
```

:::note
`node strut add pdf` installs the package and runs its installer in one step.
:::

## Writing a template

A template is a plain function of its **props** (the data you pass in) that returns a `Document` with one or more `Page`s. Build it from the **primitives** `@strutvane/pdf` exports: `Document`, `Page`, `View`, `Text`, `Image`, `Link`, `Svg` and more. Templates can be `.ts` or `.tsx`; in a plain `.ts` file, use `createElement`:

```ts title="app/pdf/invoice.ts"
import { createElement as h } from 'react'
import { Document, Image, Page, PageNumber, StyleSheet, Text, View } from '@strutvane/pdf'

const styles = StyleSheet.create({ page: { padding: 40, fontSize: 11 }, total: { fontWeight: 700 } })

export interface InvoiceProps {
  readonly number: string
  readonly lines: readonly { readonly label: string; readonly amount: string }[]
  readonly total: string
  readonly logo?: Buffer
}

export function InvoicePdf({ number, lines, total, logo }: InvoiceProps) {
  return h(
    Document,
    { title: `Invoice ${number}` },
    h(
      Page,
      { size: 'A4', style: styles.page },
      logo === undefined ? null : h(Image, { src: logo, style: { width: 80 } }),
      h(Text, null, `Invoice ${number}`),
      lines.map((line, i) => h(View, { key: i }, h(Text, null, `${line.label}  ${line.amount}`))),
      h(Text, { style: styles.total }, `Total ${total}`),
      h(PageNumber, { format: '{pageNumber} / {totalPages}' }),
    ),
  )
}
```

**What you'll see:** nothing yet. A template only describes the document; you render it in the next section. Page numbers use `PageNumber` with a format (`{pageNumber}`, `{totalPages}`).

### The rules a template follows

Every rule is checked before rendering, and a broken rule answers `pdf_content_refused` with every problem at once:

- **Images are bytes:** PNG or JPEG as a `Buffer`, or a `data:image/png;base64,` or `data:image/jpeg;base64,` URL. URLs, file paths, `{ uri }` objects and functions are refused, because nothing is fetched or read while rendering. Read an image first, for example with `await pdf().image('branding/logo.png')`.
- **Links** use `https`, `http`, `mailto` or `tel`, or point to an `#anchor`.
- **No hooks, async, class or context components:** load the data first, then render.
- **Props come from a fixed list per element** (style, layout, ids, bookmarks, document metadata, SVG attributes). Others are the issue `unsupported_prop`, odd values `invalid_prop`. Page sizes are names (`A4`, `LETTER`) or 36 to 14,400 points per side.
- **No callbacks** (`render`, `layout`, `hyphenationCallback`) and **no form fields, `Canvas`, `List` or `Marker`**: callbacks would run during layout, outside the checks.

## Rendering

`pdf()` returns the app's PDF service. Use it anywhere in code that runs after the app has booted.

### A download from your own route

When people should download a document, render it in a route that decides who may see it:

```ts title="routes/web.ts"
import { defineRoutes } from '@strutvane/framework'
import { pdf } from '@strutvane/pdf'
import { Invoice } from '../app/models/invoice.ts'
import { InvoicePdf } from '../app/pdf/invoice.ts'
import { toProps } from '../app/pdf/invoice-props.ts'

export default defineRoutes((router) => {
  router.get('/invoices/{id}/pdf', async (ctx) => {
    const invoice = await Invoice.findOrFail(ctx.params.id)
    return pdf().download(InvoicePdf, toProps(invoice), { filename: `Invoice ${invoice.number}.pdf` })
  })
})
```

`toProps` here stands for your own function that turns an invoice row into `InvoiceProps`.

**What you'll see:** the browser downloads `Invoice 42.pdf` (with your invoice's number). The response carries `Content-Type: application/pdf`, a safe `Content-Disposition` with an ASCII and a UTF-8 file name, `nosniff` and `no-store`.

### Bytes

When you need the file itself, for example to attach it to an email, render it to bytes:

```ts title="app/pdf/make-invoice.ts"
import { pdf } from '@strutvane/pdf'
import { InvoicePdf, type InvoiceProps } from './invoice.ts'

export async function makeInvoice(props: InvoiceProps) {
  const document = await pdf().render(InvoicePdf, props)
  const preview = await pdf().render(InvoicePdf, props, { limits: { maxPages: 1 } })
  return { document, preview }
}
```

**What you'll see:** `document` holds `{ bytes, pages, size, stream() }`: the PDF's bytes, its page count, its size and a way to stream it. Limits passed to one render can only go **down**, never above `config/pdf.ts`.

You can turn a rendered document into a download yourself with `pdfResponse(document, { filename: 'Report.pdf' })`, also exported by `@strutvane/pdf`.

### A private file on a disk

To keep a copy, store it on a framework [disk](../storage/). In an app with teams, the file goes inside the current team's folder:

```ts title="app/pdf/make-invoice.ts (excerpt)"
await pdf().store(InvoicePdf, props, { key: 'invoices/inv-0042.pdf' })
```

**What you'll see:** the file `invoices/inv-0042.pdf` on the disk named by `disk` in `config/pdf.ts` (the app's default disk when it's `null`). Outside a team's context, keys under the framework's `tenants/` folder are refused: run the work inside the team instead.

### On a queue worker

Heavy documents belong on the [queue](../queues/). Register the template by name in a provider's `boot()`, then queue plain JSON props:

```ts title="app/providers/app.provider.ts"
import { ServiceProvider } from '@strutvane/framework'
import { pdf } from '@strutvane/pdf'
import { InvoicePdf } from '../pdf/invoice.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    pdf().template('invoice', InvoicePdf)
  }
}
```

```ts title="app/pdf/make-invoice.ts (excerpt)"
await pdf().queue('invoice', props, { key: 'invoices/inv-0042.pdf', images: { logo: 'branding/logo.png' } })
```

**What you'll see:** a `pdf.render` job on the queue. A worker renders the template and stores the file at `key`. `images` are storage keys the worker loads for you. Only `pdf_busy` and storage outages are retried.

## Fonts and other settings

`config/pdf.ts` holds the settings. Every value has a safe default. Helvetica, Times and Courier need no setup; other fonts are files inside your app, listed under `fonts` and read once at boot:

```ts title="config/pdf.ts (excerpt)"
fonts: [
  { family: 'Inter', src: 'resources/fonts/Inter-Regular.ttf' },
  { family: 'Inter', src: 'resources/fonts/Inter-Bold.ttf', fontWeight: 700 },
],
```

| Key | Default | What it does |
|---|---|---|
| `driver` | `'react-pdf'` | The renderer, or one added with `pdf().extend(driver)` |
| `disk` | `null` | The disk for `store()` and `image()`; `null` is the app's default |
| `fonts` | `[]` | `{ family, src, fontWeight?, fontStyle? }`, `src` a `.ttf`, `.otf`, `.woff` or `.woff2` path inside the app |
| `links.schemes` | `https, http, mailto, tel` | Allowed link schemes; an empty list allows only `#anchors` |
| `limits.maxPages` | 500 (max 10,000) | Pages per document |
| `limits.maxBytes` | 20 MiB (max 200 MiB) | The file's size |
| `limits.maxNodes` | 20,000 (max 1,000,000) | Elements after expansion |
| `limits.maxTextLength` | 2,000,000 (max 50,000,000) | Characters of text |
| `limits.maxImageBytes` | 5 MiB (max 100 MiB) | Per image |
| `limits.maxTotalImageBytes` | 20 MiB (max 500 MiB) | All images together |
| `limits.maxImagePixels` | 25,000,000 | Width × height, from the image's header |
| `limits.maxTotalImagePixels` | 50,000,000 (max 2,000,000,000) | Summed over every use of every image |
| `limits.maxTotalImageDecodedBytes` | 256 MiB (max 4 GiB) | Decoded image bytes over every use |
| `limits.maxMemoryMb` | 512 (64 to 8,192) | Memory of the render worker |
| `limits.timeoutMs` | 30,000 (max 600,000) | The worker is stopped at the deadline |
| `limits.maxConcurrent` | 2 (max 64) | Renders at once in this process |
| `limits.maxQueued` | 20 (max 10,000) | Renders waiting; more get `pdf_busy` |
| `queue` | `{ connection: null, queue: null, tries: 3, timeout: 80 }` | Queued renders. `timeout` (seconds) must outlast `limits.timeoutMs` and stay at least 5 s below the queue connection's `retryAfter` (90 by default). Before 0.1.2 the default was 120, which a real queue refused: an app that installed 0.1.0 or 0.1.1 lowers it to 80 in its own `config/pdf.ts` |

The package adds no `.env` keys.

## Errors and messages

Errors are `PdfError`s with a stable code and an HTTP status, in the app's [error format](../errors/):

| Code | Status |
|---|---|
| `pdf_content_refused` | 422 |
| `pdf_too_large` | 413 |
| `pdf_timeout`, `pdf_busy` | 503 (with `Retry-After`) |
| `pdf_template_invalid`, `pdf_template_failed`, `pdf_render_failed`, `pdf_invalid_target` | 500 |

`pdf().problem(error)` answers with one in the request's language. To answer every PDF error that way, add a renderer in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts (excerpt)"
import { PdfError, pdf } from '@strutvane/pdf'

// …inside Application.configure(…):
  .withExceptions((exceptions) => {
    exceptions.render(PdfError, (error) => pdf().problem(error))
  })
```

`isPdfError(error)` tells you whether an error came from this package. Every title, detail, hint and issue message is a `pdf.*` key of the package's message catalog, such as `pdf.too_large.title`. `error.message` and `error.hint` stay English, for logs. A 500 answers with its code's title and hint only; the specific detail shows only when `app.debug` is on.

## Security

- **Nothing is fetched or read while rendering:** images are bytes, fonts are files read once at boot.
- **Only known props reach the renderer,** so data can't add actions, scripts or form fields to the file.
- **Renders run in worker threads** with limits on pages, bytes, elements, text, images, time, memory and concurrent renders. A slow document never blocks your app's requests, and one that passes its time or memory limit is stopped for real.
- **`pdf().image(key)` is not an authorization check.** It reads any key on the disk (inside the current team's folder in an app with teams). Never pass a key a user chose without checking that they may see that file.
- **Queued props are stored signed, not encrypted.** Nobody can change a queued job, but its props sit readable in the queue's storage until it runs. Pass ids, not personal data, and load the record on the worker.
- **A public disk is warned about at boot.** `store()` writes private files, but a public disk is served by URL. Point `disk` in `config/pdf.ts` at a private disk.
- **Downloads are safe by default:** `nosniff`, `no-store` and a sanitised file name.

## Limits of 0.1

:::caution[Limits of 0.1]
- The first render in a process starts a worker that loads the renderer (about a second on a quiet machine). Workers are reused and stop after 30 s idle.
- A JPEG whose header passes the checks but whose data is corrupt is dropped from the document instead of failing the render.
- The renderer's packages are pinned to exact versions; the worker refuses to render with any other version.
- Only one driver ships (`react-pdf`). You can add your own with `pdf().extend(driver)`.
- Framework 0.5.8 is the lowest release it accepts (`^0.5.8 || ^0.6.0`).
:::

## Common mistakes

### My logo is refused

```text
Images must be PNG or JPEG bytes or data: URLs; nothing is fetched.
```

**Why:** the template passed a URL or a file path to `Image`. Nothing is fetched or read while rendering, so the render is refused with `pdf_content_refused`.

**Fix:** read the image first and pass its bytes:

```ts title="app/pdf/make-invoice.ts (excerpt)"
const logo = await pdf().image('branding/logo.png')
const document = await pdf().render(InvoicePdf, { ...props, logo })
```

### My template uses a hook

```text
The PDF template can not be rendered
Templates are plain functions of their props that return a <Document> of <Page>s built from the @strutvane/pdf primitives; load data before rendering (no hooks, no async components).
```

**Why:** `pdf_template_invalid`. Hooks, async components, class components and context providers aren't supported: the template must be a plain function of its props.

**Fix:** load and compute everything before rendering, then pass it in as props:

```ts title="app/pdf/make-invoice.ts (excerpt)"
const invoice = await Invoice.findOrFail(id)              // load first, outside the template
await pdf().render(InvoicePdf, toProps(invoice))          // the template only reads its props
```

### Queueing says the template is unknown

```text
Unknown PDF template
Register the template by name in a provider's boot(): pdf().template('invoice', InvoicePdf).
```

**Why:** `pdf().queue()` takes a template **name**, and the worker looks it up. A name nobody registered is refused.

**Fix:** register it in a provider's `boot()`:

```ts title="app/providers/app.provider.ts (excerpt)"
pdf().template('invoice', InvoicePdf)
```

### Busy pages answer 503

```text
Too many documents are being rendered
Try again in a few seconds; heavy documents belong on the queue (pdf().queue()).
```

**Why:** `pdf_busy`. All render slots (`limits.maxConcurrent`) are busy and the waiting list (`limits.maxQueued`) is full. The response carries `Retry-After`.

**Fix:** render heavy documents on the queue instead of in the request:

```ts title="app/pdf/make-invoice.ts (excerpt)"
await pdf().queue('invoice', props, { key: 'invoices/inv-0042.pdf' })
```

## Links

- npm: [@strutvane/pdf](https://www.npmjs.com/package/@strutvane/pdf)
- Repository: [vishwajit-vm/strutvane-pdf](https://github.com/vishwajit-vm/strutvane-pdf)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-pdf/blob/main/CHANGELOG.md)

## Next steps

- [@strutvane/pdf](../packages/pdf/): the package page.
- [Storage](../storage/): disks, and keeping stored PDFs private.
- [Queues](../queues/): where queued renders run.
- [Errors](../errors/): how PDF problems reach your users.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.4 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.2 (2026-12-31)

- Queued renders work on a real queue connection: the default job timeout is now 80 seconds. Installed an earlier version? Lower `timeout` to 80 in your own `config/pdf.ts`.
- The app warns at start when a queue timeout doesn't fit its connection.

### 0.1.1 (2026-12-31)

- Documentation only: how to reword the package's messages from one of your providers.

### 0.1.0 (2026-12-29)

- First release: React templates rendered to PDF, downloads, stored files and queued renders, with limits.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-pdf/blob/main/CHANGELOG.md).
