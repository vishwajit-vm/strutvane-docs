---
title: Starter Kits
description: The kinds of app `npm create strutvane@latest` can set up (a full app with generated admin screens, or an API only), with the look, the sign-in screens, the flags for each, and how to change your mind later.
---

A **starter kit** is the shape your new app starts in: which parts exist (API, UI), which screens you get, and how they look. In Strutvane you don't install a starter kit separately: the installer asks a few questions and writes the kit you picked into your project, as files you own.

There are two starting shapes, plus a UI starter choice for full apps:

| Kit | You get | Pick it when |
|---|---|---|
| **Full app** (default) | API + React UI with screens drawn from your tables + sign-in screens | You're building a back office, CRM, portal or internal tool |
| **API only** | API, sign-in endpoints and tokens, no UI | Another app (mobile, a separate frontend) is the UI |

:::tip[In short]
`npm create strutvane@latest my-app -- --yes` gives you the full app, in the Crisp design.
Add `--stack api` for an API-only project.
Every kit is the same framework with more or fewer files, so you can still change your mind later.
:::

## The smallest example

Take the defaults and you get the full kit with admin screens, in the Crisp design:

```bash
npm create strutvane@latest my-app -- --yes
```

**What you'll see** in the Ready box (shortened, something like this):

```text
   App          http://localhost:3000
   Database     mysql in Docker
   Design       crisp (@strutvane/design-crisp)
   Admin        admin@my-app.test
   Restyle:     resources/ui/theme.css, or switch: node strut design:use vivid
```

The `--` passes the flags to the installer instead of to npm, and `--yes` takes every default without asking.

## Choosing a kit

Three installer questions decide the kit:

| Question | Choices (default **bold**) | Flag |
|---|---|---|
| What are you building? | **Full app (API + admin UI)**, API only | `--stack full\|api` |
| Which React UI starter? (full app only) | **Admin screens from your models**, Blank React app | `--ui admin\|blank` |
| Which design should your app use? (full app only) | **Crisp**, Vivid | `--design crisp\|vivid` |

### Full app with admin screens

```bash
npm create strutvane@latest acme -- --stack full --ui admin --design crisp --yes
```

What's in it:

- the **API** under `/api`, with a CRUD resource for every table you migrate;
- the **React UI**: sign-in, a home page that links to every section you may open, a sidebar, and list, create, edit and detail screens for every table, with search, filters, pages, the command palette (Ctrl/Cmd+K) and keyboard shortcuts;
- **sample data** (a few sample users) so the screens aren't empty: on by default for this kit, `--no-sample-data` to skip;
- the files `resources/ui/index.html`, `main.tsx`, `theme.css`, `config/ui.ts` and `vite.config.ts`.

**What you'll see** after `npm run dev`: sign in, and the home page shows **Users** in the sidebar. Every table you add with `make:migration` + `migrate` joins it. See [Your First CRUD](../first-crud/).

### Full app with a blank React app

```bash
npm create strutvane@latest acme -- --stack full --ui blank --yes
```

This answer is recorded in `strutvane.json`, and turns sample data off by default.

:::caution[Not yet available]
In 0.4 the blank starter writes the same UI files as the admin starter, so the generated screens still appear. To build every page yourself today, keep the generated app and add your own pages to the `routes` list in `resources/ui/main.tsx` ([Frontend](../frontend/#your-own-pages)).
:::

### API only

```bash
npm create strutvane@latest acme-api -- --stack api --yes
```

You get routes, controllers, models, migrations, the generated CRUD API under `/api`, the sign-in endpoints under `/api/auth` and **API tokens** for other apps. There's no `resources/ui/` and no design question; `/` shows a small welcome page with links.

**What you'll see** when you call the health route:

```bash
curl http://localhost:3000/up
```

```json
{ "status": "ok" }
```

The API lives under `/api`. Want versioned URLs such as `/api/v1/posts`? That's opt-in: wrap your routes in a group with a prefix ([Routing](../routing/#versioned-apis)).

API clients authenticate with tokens: `Authorization: Bearer …`. See [Authentication](../authentication/) and [API Tokens](../api-tokens/).

## The look: Crisp or Vivid

The full kit comes in one of two **designs**. A design is a package that gives every screen its colours, fonts, layout and component styles; the screens themselves stay the same.

| Design | Feel | Good for |
|---|---|---|
| **Crisp** (default) | Clean, minimal, quiet colours, dense readable tables | Back office, ERP, finance, B2B SaaS admin |
| **Vivid** | Colourful, soft-shadow cards, gradient charts, roomier spacing | Analytics, customer-facing dashboards, product consoles |

Both have light and dark modes and pass the same accessibility checks. Switch any time with `node strut design:use vivid`; your own `theme.css` stays. See [Designs](../designs/).

## Sign-in screens

The sign-in screens depend on the sign-in question, not on the kit. In a full app they come from `@strutvane/ui` and the design you picked; the endpoints come from `@strutvane/auth` under `/api/auth`:

| Sign-in answer | Screens (full app) | Endpoints (under `/api/auth`) |
|---|---|---|
| **Email and password** (default) | Sign in, forgot password, reset password, the email-verification page, the two-factor challenge | `/login`, `/logout`, `/forgot-password`, `/reset-password`, `/two-factor-challenge`, `/register` (off by default) |
| Email link only | Sign in with a link | `/email-link` and the link itself |
| No sign-in | None | None: the API asks for an API token on every request |

Public registration is **off** by default, so only people you invite or create can sign in. See [Authentication](../authentication/).

## Kits side by side

| | Full app | API only |
|---|---|---|
| Generated CRUD API | yes | yes |
| Generated list/form/detail screens | yes | no |
| Sidebar, command palette, shortcuts | yes | no |
| Sign-in screens | yes | no (endpoints only) |
| Design question | yes | no |
| Sample data by default | yes (admin starter) | no |
| `resources/ui/` | yes | no |

## Changing your mind later

Every kit is the same framework with more or fewer files:

| From → to | Do this |
|---|---|
| Crisp → Vivid | `node strut design:use vivid` |
| Full app → API only | Delete `resources/ui/`, `config/ui.ts` and `vite.config.ts`, and remove `@strutvane/ui` and the design from `package.json`. The API keeps working. |
| Turn on registration, 2FA, passkeys | Change the features in `config/auth.ts` ([Authentication](../authentication/)) |

:::caution[Not yet available]
There's no command yet to add the UI to an API-only app. Until there is, create a full app with the same answers and copy `resources/ui/`, `config/ui.ts`, `vite.config.ts` and the UI packages in `package.json` across.
:::

## With Docker or without

The kit doesn't change anything about Docker. With Docker, the UI's dev server (Vite) runs inside the `app` container next to the API, still on one port. See [Docker](../docker/).

## Not included

- **Vue, Svelte or other UI stacks:** the UI is React only for now.
- **A "UI only" kit** (a React app without the API): the screens need the API's manifest, so the UI always comes with it.
- **Social login and SSO** in the kits: social login is the `@strutvane/social-login` add-on ([its page](../packages/social-login/)). An installer question for an add-on is shown only once the add-on is published.

## Common mistakes

### The installer ignored my `--stack api` flag

```text
npm kept these options for itself, so the installer never received them: --stack api
With npm create, options go after "--". Run this instead:

  npm create strutvane@latest acme -- --stack api
```

**Why:** without `--`, npm keeps the flags for itself. The installer notices this and prints the corrected command.
**Fix:** put `--` before the installer's flags:

```bash
npm create strutvane@latest acme -- --stack api
```

### I picked API only and there's no design question

**Why:** a design styles the UI, and an API-only app has none. Nothing is wrong.
**Fix:** if you want screens, create the app as a full app:

```bash
npm create strutvane@latest acme -- --stack full --yes
```

### Nobody can register

**Why:** public registration is off by default, on purpose.
**Fix:** create users yourself, or turn on registration in `config/auth.ts` if your app is meant to be public:

```bash
node strut auth:user:create --email person@example.com --verified
```

## Next steps

- [Installation](../installation/): every question and flag.
- [Frontend](../frontend/): how the React app works.
- [Designs](../designs/): Crisp and Vivid in detail.
- [Authentication](../authentication/): sign-in features and screens.
