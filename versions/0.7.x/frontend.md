---
title: Frontend
description: How the React UI is served next to your API on one port, where its files live, how to restyle it, how to add your own pages, how it talks to the API safely, and how to build it for production.
---

A full-stack Strutvane app has two halves in one project: the **API** (your routes and controllers, answering JSON under `/api`) and the **UI** (a React app that runs in the browser and calls that API). `npm run dev` serves both on **one port**, with hot reload, so you never juggle two servers.

The UI is built with **React 19** and **Vite** (the tool that serves and bundles the browser code). The screens come from `@strutvane/ui`, and their look comes from a **design package** (Crisp or Vivid).

:::tip[In short]
`npm run dev` serves the API and the React UI together on http://localhost:3000.
Restyle the app in `resources/ui/theme.css`, and add your own pages to the `routes` list in `resources/ui/main.tsx`.
The admin screens draw themselves from what your API publishes, so a new table gets its screens after `node strut migrate`.
:::

## The smallest example

Create a full-stack app (the installer's default) and start it:

```bash
npm create strutvane@latest my-app
cd my-app
npm run dev
```

**What you'll see** in the terminal (something like this):

```text
Watching app, bootstrap, config, routes, .strutvane/resources.json, .env for changes.
✔ Listening on http://127.0.0.1:3000 (APP_ENV=local)
```

Open [http://localhost:3000](http://localhost:3000): the sign-in page, then the admin's home page with the sidebar. Now open `resources/ui/theme.css`, uncomment the `--brand-hue` line, change it to `150` and save:

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 150;
}
```

**What you'll see:** without reloading, buttons, links, focus rings and the active menu item turn green. That's hot reload: Vite swaps the changed file in the open page.

## How one port serves both

```mermaid
flowchart LR
  accTitle: How one port serves both the API and the UI
  accDescr: The browser talks to one port, localhost 3000. Inside your Strutvane app, /api paths go to routes/api.ts and answer JSON, /up is the health check, the manifest is at /.well-known/strutvane.json, and every other path is the React app. In development Vite serves it with hot reload; in production the built files in dist/web are served.

  browser(["`🌐 **Browser**
http://localhost:3000`"]):::cmd

  subgraph app ["🏠 Your Strutvane app · one port"]
    api("`🔌 **paths under /api/**
routes/api.ts → JSON`"):::req
    up("`💓 **/up**
health check`"):::boot
    web("`🖥️ **every other path**
the React app`"):::out
  end

  vite("`⚡ **Vite**
development: hot reload`"):::you
  build("`📦 **dist/web**
production: built files`"):::cmd

  browser --> api & up & web
  vite -.-> web
  build -.-> web

  classDef cmd fill:#ffe07a,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef boot fill:#9fe8c8,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef req fill:#9fd0ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef you fill:#ff5b1f,stroke:#15130f,stroke-width:1.6px,color:#15130f
  classDef out fill:#b9a6ff,stroke:#15130f,stroke-width:1.6px,color:#15130f
```

- Requests to **`/api/…`** go to your API routes and answer JSON.
- Every other page address (`/`, `/posts`, `/posts/hello-world`) gets the React app, which reads the address and shows the right screen. A route in `routes/web.ts` wins over a UI page.
- In **development**, `node strut dev` mounts your project's Vite on the app's own port, with hot reload. In **production**, `npm run build` writes the bundled files to `dist/web`, and `npm start` serves them next to the API.

Because the page and the API share one origin (same scheme, host and port), the browser sends the session cookie to the API by itself, and there's no CORS setup to get wrong. See [CSRF Protection](../csrf/) for how unsafe requests stay safe.

## Where the UI files live

```text
resources/ui/
├─ index.html        the page shell: <div id="root"> and the script tag
├─ main.tsx          the React entry point: the design, and your own pages (routes)
├─ theme.css         your brand colour, font, corner radius and density (yours)
└─ tsconfig.json     TypeScript settings for the UI
config/ui.ts         which design, light/dark, languages
vite.config.ts       how Vite builds the UI (into dist/web)
```

| File | Written by | Overwritten later? |
|---|---|---|
| `index.html`, `main.tsx` | the installer | Never (`node strut design:use` changes only the design import in `main.tsx`) |
| `theme.css` | the installer, every line commented out | Never |
| `config/ui.ts` | the installer; `node strut design:use` changes the `design` line | Only that line, by that command |

There's no file per table. `@strutvane/ui` builds the list, form and detail screens and the sidebar from the **manifest** your API publishes at `/.well-known/strutvane.json`, which lists every resource, its fields and what the signed-in person may do.

Since 0.5 the manifest can also describe a record's many-to-many links (the admin shows them on its detail and edit screens) and **admin pages that add-ons register**, such as the inspector's timeline or a dashboard. The admin draws those pages in your design from their description, so an add-on ships no UI code, and each person sees only the pages the server lists for them. See [The Sidebar](../crud-sidebar/#links-and-pages-that-add-ons-add).

## Restyling: `theme.css`

The look comes from a **design package** (Crisp or Vivid, chosen in the installer). Your own changes go in `resources/ui/theme.css`, which loads after the design, so whatever you set wins. Every line starts commented out, so a new app looks exactly like the design.

### Small: one brand colour

```css title="resources/ui/theme.css"
:root {
  /* An OKLCH hue from 0 to 360: 250 = blue, 150 = green, 25 = red. */
  --brand-hue: 25;
}
```

**What you'll see:** every accent turns red. The design derives every shade from the hue and keeps text readable (WCAG AA contrast) for **any** hue, in light and dark mode.

### Typical: brand colour, font and corners

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 280;
  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
  --radius: 0.75rem;
}
```

Load the font in `resources/ui/index.html` first (or pick one every computer has). `--radius: 0` gives square corners.

### Density

`--density` makes tables and forms more compact or roomier, for every screen at once. It's a number: `1` is the design's normal spacing, a smaller value such as `0.9` is more compact, and a larger one is roomier.

```css title="resources/ui/theme.css"
:root {
  --density: 0.9;
}
```

(The comment in a new app's `theme.css` mentions the words compact, comfortable and spacious; the designs read a number, as above.)

### Dark mode only

To change a token only in the dark theme, set it under `.dark`:

```css title="resources/ui/theme.css"
.dark {
  --brand-hue: 200;
}
```

### Advanced: a whole new look

Switch to the other design with one command; your `theme.css` stays:

```bash
node strut design:use vivid
```

**What you'll see:** the package is installed, `design: 'vivid'` is written in `config/ui.ts`, the design import in `main.tsx` changes, and the screens keep working, because they only use `@strutvane/ui` components. See [Designs](../designs/).

## Light and dark mode

`config/ui.ts` sets the starting appearance: `'system'` (follow the computer's setting, the default), `'light'` or `'dark'`. Each user can still switch in the app's top bar.

```ts title="config/ui.ts"
export default {
  design: 'crisp',
  /** light, dark or system (each user can still switch in the app). */
  appearance: 'system',
  /** UI languages; add more any time. */
  languages: ['en'],
}
```

## Your own pages

Generated screens cover lists, forms and detail pages. For anything else (a report, a wizard, a kanban board), write a React component and add it to the `routes` list in `resources/ui/main.tsx`. A route with a `title` also appears in the sidebar:

```tsx title="resources/ui/pages/reports.tsx"
export function ReportsPage() {
  return (
    <section>
      <h1>Reports</h1>
      <p>Your monthly numbers will be here.</p>
    </section>
  )
}
```

```tsx title="resources/ui/main.tsx"
// the rest of the file is unchanged
import { ReportsPage } from './pages/reports.tsx'

/** Pages of your own, next to the generated ones. */
const routes: RouteDefinition[] = [
  { path: '/reports', title: 'Reports', icon: 'chart-bar', group: 'Insights', order: 10, element: <ReportsPage /> },
]
```

**What you'll see:** **Reports** in the sidebar under **Insights**, and your page at `/reports`. Your routes win over generated ones with the same path.

Build custom screens from the pieces `@strutvane/ui` exports, so they look and behave like the rest of the app in both themes and both designs. Don't hard-code colours (`#ff0000`): use the design's tokens, so dark mode and every design keep working. See [Sidebar](../crud-sidebar/).

## Talking to the API

The generated screens talk to the API for you. What they do on every request:

- send the session cookie (same origin) and the **CSRF token**: the framework sets an `XSRF-TOKEN` cookie that JavaScript can read, and the UI copies it into an `X-XSRF-TOKEN` header, so forms pass the CSRF check with no code;
- turn a `422` problem into messages under the right fields;
- retry reads when the network drops or the server answers 5xx (never writes, never 4xx);
- show "sign in again" over the current screen when a session expires, so an unsaved form keeps its draft.

For a plain `fetch` in your own page, read the token from the `XSRF-TOKEN` cookie and send it back as the `X-XSRF-TOKEN` header:

```tsx title="resources/ui/pages/publish-button.tsx"
function xsrfToken(): string {
  const match = /(?:^|;\s*)XSRF-TOKEN=([^;]*)/.exec(document.cookie)
  return match?.[1] === undefined ? '' : decodeURIComponent(match[1])
}

export function PublishButton({ slug }: { slug: string }) {
  async function publish(): Promise<void> {
    const response = await fetch(`/api/posts/${encodeURIComponent(slug)}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-xsrf-token': xsrfToken() },
      body: '{}',
    })
    if (!response.ok) throw new Error(`Publishing failed with ${response.status}`)
  }
  return <button type="button" onClick={() => void publish()}>Publish</button>
}
```

**What you'll see:** `200` and the published post, or a problem+json body such as `403 forbidden` if the policy says no.

## The user menu, Profile and Security pages

Since `@strutvane/ui` 0.6.1 the top bar has a **user menu** instead of a bare "Sign out" button. The person's initials and name open a menu that says who is signed in (name and email), their roles in the app and in the current workspace, and, while an admin impersonates them, who did it, with **Leave impersonation**. Then come **Profile**, **Security**, your own `userMenuItems`, the theme switch and **Sign out**.

- **Profile** (`/user/profile`) and **Security** (`/user/security`) use `@strutvane/auth`'s existing routes: password change, two-factor setup with a QR code and recovery codes, passkeys, browser sessions and API tokens. Each part appears only when auth reports that feature switched on.
- **The workspace switcher** replaces the workspace select and stays usable with many workspaces: a search box from 8 workspaces, the current one first, at most 50 shown.
- **Two-factor at sign-in:** an account with two-factor on gets a second step that asks for the code (or a recovery code), instead of a "wrong password" message.

To leave the two pages out, pass `account={false}`:

```tsx title="resources/ui/main.tsx (excerpt)"
<StrutvaneApp account={false} />
```

Every new element carries a `data-sv-part` hook, so your design can style it. Designs that don't know them yet still look tidy, because ui gives each one a neutral fallback.

## Hiding what people may not do

The sidebar hides a resource the user may not list, and screens hide buttons the policy wouldn't allow (a viewer sees no Edit or Delete). **Hiding is not security**: the API refuses the same actions with `401`, `403` or `404`, whatever the browser shows. See [Authorization](../authorization/).

## Security in the browser

- **React escapes everything** you render, so a post title like `<script>` shows as text.
- **Content-Security-Policy:** pages are served with a CSP that blocks inline scripts without the per-request **nonce** (a random value for one response). A server-rendered page puts `ctx.nonce` on its inline `<script>` and `<style>` tags.
- **CSRF:** the React app sends the token header itself. A plain HTML form rendered by the server uses `csrf_field(ctx)` (a hidden `_token` input), and `csrf_meta(ctx)` adds a `<meta name="csrf-token">` tag to a page's head. See [CSRF Protection](../csrf/).
- **Secret columns** (passwords, tokens, keys) never reach the browser: they're never serialised by the API, so no screen can show them.

```ts title="app/http/controllers/plain-form.controller.ts"
import { Controller, csrf_field, csrf_meta, type HttpContext } from '@strutvane/framework'

export class PlainFormController extends Controller {
  show(ctx: HttpContext): Response {
    return ctx.html(`<!doctype html><html><head>${csrf_meta(ctx)}<script nonce="${ctx.nonce}">document.documentElement.dataset.ready = '1'</script></head>
<body><form method="post" action="/newsletter">${csrf_field(ctx)}<input name="email"><button>Join</button></form></body></html>`)
  }
}
```

## Building for production

```bash
npm run build      # checks the app boots, then builds the UI into dist/web
npm start          # serves the API and the built UI
```

**What you'll see:** Vite prints the bundles it wrote (JavaScript, CSS, fonts) with their sizes, then `✔ Web UI built`. In production there's no Vite server and no hot reload: `npm start` sends the built files from `dist/web`. See [Deployment](../deployment/) and [Optimization](../optimization/).

## With Docker or without

| | With Docker | Without Docker |
|---|---|---|
| Where Vite runs | Inside the `app` container, started by `npm run dev` | On your computer |
| Hot reload | Works on Windows and macOS through the shared folder (by polling); on Windows, keeping the project inside WSL2 makes it faster | Native file watching |
| Adding a UI package | `node strut npm install <package>` (runs npm in the container) | `npm install <package>` |

Ports are published on `127.0.0.1` only, so the dev server isn't reachable from your network.

## API only? Adding the UI later

If you picked **API only**, there's no `resources/ui/`, and `/` shows a small welcome page with links.

:::caution[Not yet available]
There's no command yet that adds the UI to an existing API-only app. The simplest way today is to create a new full-stack app with the same answers and copy `resources/ui/`, `config/ui.ts`, `vite.config.ts` and the UI packages in `package.json` across. See [Starter Kits](../starter-kits/).
:::

## Common mistakes

### My colour change in `theme.css` does nothing

**Why:** the line is still inside a comment (`/* … */`), or it's outside the `:root { … }` block.
**Fix:** remove the `/*` and `*/` around the line, keep it inside `:root`, and save:

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 150;
}
```

### I edited a design package in `node_modules/` and lost my change

**Why:** `node_modules/` is replaced on every install and upgrade.
**Fix:** put your overrides in `resources/ui/theme.css`, which nothing ever overwrites.

### A button colour looks wrong in dark mode

**Why:** a hard-coded colour (`#2563eb`) doesn't change with the theme.
**Fix:** use the design's tokens instead, or set a different value for dark mode under `.dark` in `theme.css`.

### The browser blocks my inline script

```text
Refused to execute inline script because it violates the following Content Security Policy directive: "script-src 'nonce-…'"
```

**Why:** the CSP allows inline scripts only with this response's nonce.
**Fix:** add `nonce="${ctx.nonce}"` to the tag in server-rendered HTML, or move the code into the React app.

### My `fetch` POST answers `csrf_token_mismatch`

**Why:** an unsafe request with the session cookie didn't prove it came from your pages (no CSRF token header).
**Fix:** send the `X-XSRF-TOKEN` header, as in [Talking to the API](#talking-to-the-api). See [CSRF Protection](../csrf/).

### My page isn't in the sidebar

**Why:** only routes with a `title` (and no `:param` in the path) appear in the sidebar.
**Fix:** give the route a title:

```tsx
{ path: '/reports', title: 'Reports', element: <ReportsPage /> }
```

## Next steps

- [Designs](../designs/): Crisp and Vivid, and how to switch.
- [Resources](../crud/): the generated screens.
- [Customising Screens](../crud-customising/): change what the screens show.
- [Starter Kits](../starter-kits/): full app, API only, or a blank React app.
