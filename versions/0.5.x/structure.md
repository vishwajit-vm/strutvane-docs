---
title: Directory Structure
description: A guided tour of a new Strutvane app. Which folder holds what, which files depend on your installer answers, which files you edit, which ones Strutvane writes for you, what is committed to git, and where to put new code.
---

Every Strutvane app has the same folders, so you, your teammates and AI coding assistants always know where to look. This page is a friendly tour: what each folder is for, which files are yours, which ones Strutvane writes for you, and where new code belongs.

:::tip[In short]
Your own code lives in `app/`, your tables live in `database/migrations/`, and your settings live in `config/` and `.env`.
Files Strutvane writes for you sit in `.strutvane/` or end in `.gen.ts`, and you never edit them.
Everything else is yours, and Strutvane never overwrites it.
:::

## The big picture

Here is what `npm create strutvane@latest my-app` gives you with the default answers: a full app (API and admin screens), email sign-in, and MySQL running in Docker.

```text
my-app/
├─ app/
│  ├─ http/
│  │  ├─ controllers/      health.controller.ts, plus any controllers you add
│  │  ├─ middleware/       code that runs before or after requests
│  │  └─ requests/         form requests (validation rules)
│  ├─ mail/                auth-mailer.ts: where sign-in emails go
│  ├─ models/              one class per table: user.ts, later post.ts
│  ├─ policies/            who may do what: user.policy.ts
│  └─ providers/           app.provider.ts, auth-mail.provider.ts
├─ bootstrap/
│  ├─ app.ts               builds the application: routing, middleware, errors
│  ├─ providers.ts         the list of service providers
│  └─ cache/               production caches from node strut optimize (git-ignored)
├─ config/                 typed settings: app.ts, database.ts, auth.ts, ui.ts, …
├─ database/
│  ├─ migrations/          your tables and columns (the source of truth)
│  ├─ seeders/             starting data: database.seeder.ts, admin.seeder.ts, user.seeder.ts
│  └─ factories/           fake records for tests and seeders
├─ public/                 files served as they are: robots.txt
├─ resources/
│  └─ ui/                  the React app: index.html, main.tsx, theme.css
├─ routes/
│  ├─ web.ts               routes for the browser
│  ├─ api.ts               routes for the JSON API (served under /api)
│  └─ resources.gen.ts     written by migrate: one API resource per model (don't edit)
├─ storage/                files your app writes: logs, uploads, sessions, cache
├─ tests/
│  ├─ feature/             tests that send requests to your app
│  ├─ unit/                tests of one piece of code, with nothing booted
│  └─ support/             test-database.ts: prepares the test database
├─ .github/workflows/      ci.yml: runs your tests on every push
├─ .vscode/                editor settings and recommended extensions
├─ .strutvane/             written by Strutvane: types, metadata, SQL
├─ docker/                 compose.yaml for local services (only with Docker; git-ignored)
├─ .env                    your local settings and secrets (never committed)
├─ .env.example            every setting, without secrets (committed)
├─ .gitignore
├─ .npmrc                  npm safety settings for this project
├─ AGENTS.md               instructions for AI coding assistants
├─ package.json            scripts: dev, build, start, test, typecheck, setup
├─ package-lock.json       exact versions of every package
├─ README.md               the commands a teammate needs
├─ strutvane.json          your installer answers (never secrets)
├─ strut.js                the command line: node strut <command>
├─ tsconfig.json           TypeScript settings
├─ vite.config.ts          how the React UI is built
└─ vitest.config.ts        where your tests live
```

**What you'll see** when you open it in your editor: these folders. To check which versions you're running, ask the app:

```bash
node strut about
```

You'll see something like this (your versions and paths will differ):

```text
  @strutvane/framework   0.5.4
  Node.js                24.21.0
  Platform               win32 x64
  Project                my-app (C:\code\my-app)
  Package manager        npm

  Package                    Declared  Installed
  @strutvane/auth            ^0.5.0    0.5.2
  @strutvane/design-crisp    ^0.5.0    0.5.0
  @strutvane/framework       ^0.5.0    0.5.4
  @strutvane/ui              ^0.5.0    0.5.0
```

`node strut about --json` prints the same as JSON. It's the first thing to paste into a bug report.

## Files that depend on your installer answers

The installer only writes what your answers need. Some files appear or disappear depending on what you chose:

| Answer | Files you get |
|---|---|
| Full app (API + admin UI) | `resources/ui/index.html`, `main.tsx`, `theme.css`, `config/ui.ts`, `vite.config.ts` |
| API only | none of the `resources/ui/` files; `/` shows a small welcome page (`app/http/controllers/welcome.controller.ts`) |
| Email and password, or email link | `config/auth.ts`, `app/mail/auth-mailer.ts`, `app/providers/auth-mail.provider.ts`, `database/seeders/admin.seeder.ts` (your first admin) |
| No sign-in | no auth files; `config/api.ts` asks for an API token on every request |
| Teams (any answer) | `config/tenancy.ts`, with teams switched on only if you said yes |
| Sample data: yes | `database.seeder.ts` also runs `user.seeder.ts`, which adds sample users |
| Tests: Vitest | `tests/feature/health.test.ts`, `tests/unit/health.controller.test.ts`, `tests/support/test-database.ts` |
| Tests: Vitest + Playwright | also `tests/browser/home.spec.ts` |
| AI coding assistants: yes | `AGENTS.md` |
| Git CI: yes | `.github/workflows/ci.yml` |
| Editor setup: yes | `.vscode/settings.json`, `.vscode/extensions.json` |
| Dev container: yes | `.devcontainer/devcontainer.json`, `.devcontainer/compose.yaml` (committed) |
| Deploy: any Node host or Docker image | `deploy/README.md`, a step-by-step recipe |
| Deploy: Docker image | also `Dockerfile` and `.dockerignore` (committed) |
| With Docker (for development) | `docker/compose.yaml` (git-ignored) |
| Roles, AI features | `config/permissions.ts`, `config/ai.ts` |

Every app also gets `config/api.ts`, `config/mail.ts`, `config/security.ts` and `config/monitoring.ts`, which record your answers about API access, mail, security and monitoring. The health route `/up` is built into every app, so hosts and load balancers can check that it's running.

### File naming

Models have plain names: `app/models/post.ts`. **Every other kind of file takes a dot suffix** naming its kind, so you can tell files apart in editor tabs and in search:

| Kind | File name |
|---|---|
| Model | `app/models/post.ts` |
| Controller | `app/http/controllers/post.controller.ts` |
| Policy | `app/policies/post.policy.ts` |
| Form request | `app/http/requests/post.request.ts` |
| Seeder | `database/seeders/post.seeder.ts`, `database/seeders/database.seeder.ts` |
| Factory | `database/factories/post.factory.ts` |
| Provider | `app/providers/app.provider.ts` |
| Console command | `app/console/commands/send-reports.command.ts` |

## Folder by folder

### `app/`: your application code

This is where most of your own code goes.

**`app/models/`** has one class per table. A **model** holds *behaviour*, not columns: the columns come from your migrations, with their exact names (`created_at`, `author_id`). The one list you write is `fillable`: the columns people may set through forms and the API.

```ts title="app/models/post.ts"
import { Model } from '@strutvane/framework/database'
import { User } from './user.ts'

export class Post extends Model('posts', { fillable: ['title', 'body', 'status'] }) {
  author() {
    return this.belongsTo(User, 'author_id')
  }
}
```

A relation written like `author()` above (no parameters, one `return this.belongsTo(…)`) is the shape the API can include with `?include=`, for relationships between your own tables (a relation to `users`, like `author()`, stays out of the API because `users` is one of Strutvane's own tables). See [ORM: Getting Started](../orm/) and [Relationships](../orm-relationships/).

**`app/policies/`** decides who may do what. `post.policy.ts` holds the rules for posts, and it's **found by name**: the model `Post` uses `app/policies/post.policy.ts`, with nothing to register. With no rule, the answer is **no** (deny by default), because it's safer to forget to allow something than to forget to forbid it. See [Authorization](../authorization/).

**`app/http/controllers/`** is optional for your tables. Every table with a model gets a full API after `node strut migrate`. Write a **controller** (a class that handles requests) only when you want different behaviour: `node strut make:controller PostController --model=Post`. See [Controllers](../controllers/).

**`app/http/requests/`** holds **form requests**: the validation rules for what a client may send. See [Requests](../requests/) and [Validation](../validation/).

**`app/http/middleware/`** is code that runs around requests (for example "only admins"). See [Middleware](../middleware/).

**`app/providers/`** registers your own services. `app.provider.ts` is there from the start. See [Service Providers](../providers/).

### `bootstrap/`: how the app starts

`bootstrap/app.ts` builds your application in one readable chain. This is the file every new app starts with:

```ts title="bootstrap/app.ts"
import { dirname } from 'node:path'
import { Application } from '@strutvane/framework'
import config from '../config/index.ts'
import api from '../routes/api.ts'
import web from '../routes/web.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withConfig(config)
  .withProviders(providers)
  .withRouting({ web, api, apiPrefix: '/api', health: '/up' })
  .withMiddleware((_middleware) => {
    // App-wide middleware settings, for example:
    // _middleware.validateCsrfTokens({ except: ['webhooks/*'] })
  })
  .withExceptions((_exceptions) => {
    // How errors are reported and rendered, for example:
    // _exceptions.dontReport([PaymentDeclined])
  })
  .create()
```

`bootstrap/providers.ts` lists the service providers, in the order they run. Adding a package with `node strut add <name>` adds its line here for you, so you can always see what runs:

```ts title="bootstrap/providers.ts"
import auth from '@strutvane/auth/provider'
import type { AnyProvider } from '@strutvane/framework'
import { AppServiceProvider } from '../app/providers/app.provider.ts'
import { AuthMailServiceProvider } from '../app/providers/auth-mail.provider.ts'

const providers: readonly AnyProvider[] = [AppServiceProvider, AuthMailServiceProvider, auth]

export default providers
```

See [Request Lifecycle](../lifecycle/).

### `config/`: settings

Typed settings files that read `.env`. `config/index.ts` gathers them into one object for `bootstrap/app.ts`. A wrong or missing value stops the app at start-up with a list of everything to fix. See [Configuration](../configuration/).

### `database/`: tables and data

- **`migrations/`** is the **source of truth** for your tables. Columns are written here, and only here, so your types, your database and your screens can't drift apart. File names start with a UTC time stamp (`2026_11_14_093000_create_posts_table.ts`), so they always run in the same order; the starter migrations start with `0001_01_01_` so they run first. See [Migrations](../migrations/).
- **`seeders/`** fills the database with starting data. `database.seeder.ts` runs the others with `await call([AdminSeeder, UserSeeder])`. That list sits between `// strut:seeders:start` and `// strut:seeders:end` markers, and the CLI keeps it up to date. Everything outside the markers is yours. See [Seeding](../seeding/).
- **`factories/`** makes realistic fake records for tests and seeders.
- **`database.sqlite`** is the database file, if you chose SQLite (git-ignored).

### `resources/ui/`: your screens

The React app lives here:

| File | What it is | Yours? |
|---|---|---|
| `index.html`, `main.tsx` | The page shell and the React entry point. Your own pages go in the `routes` list in `main.tsx`. | Yes |
| `theme.css` | Your brand colour, font and corner radius, on top of the design | Yes |
| `tsconfig.json` | TypeScript settings for the UI | Yes |

You don't write a file per table. `@strutvane/ui` draws the list, form and detail screens for every table from the information the API publishes, so a new table gets its screens and sidebar entry as soon as you run `node strut migrate`. See [Frontend](../frontend/) and [Customising Screens](../crud-customising/).

### `routes/`

`routes/web.ts` and `routes/api.ts` are yours. Everything in `routes/api.ts` is served under `/api`. `routes/resources.gen.ts` is **written by Strutvane** when you run `node strut migrate`, and registers one API resource per model. Don't edit it; to change one resource, give its model a controller of its own. See [Routing](../routing/).

### `storage/`

Files your app writes while it runs: `storage/logs/` (log files), `storage/app/` (uploaded files, in `private/` and `public/`) and `storage/framework/` (cache, sessions and the maintenance-mode state). The folders are committed, but the files inside them are git-ignored, because they belong to one machine. See [Logging](../logging/) and [File Storage](../storage/).

### `tests/`

`tests/feature/` holds tests that boot your app and send it requests, the way a browser or API client would. `tests/unit/` holds tests of one piece of code with nothing booted. `npm test` runs them all, and prepares the test database first. See [Testing](../testing/).

### `.strutvane/`: generated files

`node strut migrate` (and `node strut sync`) write here:

| File | What it is |
|---|---|
| `types/models.d.ts` | TypeScript types for every table, read from your migrations |
| `resources.json` | Metadata the API and UI run on: labels, searchable, sortable and filterable fields, the relations you can include, slug source, sidebar order |
| `schema.json` | Your tables and columns as Strutvane sees them after replaying the migrations |
| `sql/` | The SQL of your migrations and schema, one file per database engine |
| `local/` | This machine's own state, such as the installer's progress (never a secret) |

The generated files are **committed**, so a fresh clone type-checks before anyone runs a command, and CI can spot when they're stale. Machine-local state lives in **`.strutvane/local/`**, which is git-ignored. You never edit anything in `.strutvane/`: it's regenerated by `migrate` and `sync`.

### `strut.js`: the command line

`node strut <command>` runs Strutvane's commands. It's a plain `.js` file, so it works the same in PowerShell, cmd, bash and zsh, with no wrapper scripts. `npx strutvane <command>` does the same. See [Strut Console](../strut-console/) and the [CLI Reference](../cli-reference/).

### `docker/` (only with Docker)

If you chose "with Docker", the installer writes `docker/compose.yaml`. It's for your machine only and is git-ignored; `npm run setup` recreates it for teammates. See [Docker](../docker/).

### `package.json` scripts

| Script | Runs | Use it for |
|---|---|---|
| `npm run dev` | `node strut dev` | Developing: API and UI on one port, with reloads as you save |
| `npm run build` | `node strut build` | Checking the app boots, and building the UI into `dist/web` |
| `npm start` | `node strut start` | Running the app in production |
| `npm test` | `vitest run` | Running your tests |
| `npm run typecheck` | `tsc --noEmit` | Checking your types |
| `npm run setup` | `node strut setup` | Finishing setup after `git clone`, or resuming a failed install |
| `npm run strut -- <command>` | `node strut <command>` | The same as `node strut`, through npm |

### `strutvane.json`

Every installer answer, defaults included, so `node strut add <name>` later knows what you picked. It never holds a secret.

## What is committed to git?

| Committed | Never committed (in `.gitignore`) |
|---|---|
| `app/`, `bootstrap/`, `config/`, `database/migrations/`, `seeders/`, `factories/`, `public/`, `resources/`, `routes/`, `tests/` | `.env` and every `.env.*` file except `.env.example` |
| `.env.example`, `package.json`, `package-lock.json`, `.npmrc`, `strut.js`, `strutvane.json` | `node_modules/`, `dist/`, `build/` |
| `Dockerfile`, `.dockerignore`, `.devcontainer/` (only if you chose them) | `docker/` (local services) |
| `.github/`, `.vscode/`, `AGENTS.md`, `README.md` | the files inside `storage/`, `database/*.sqlite*` |
| `.strutvane/` (generated types, metadata, SQL) | `.strutvane/local/` (this machine's state) |

A teammate's `npm run setup` reads the committed `strutvane.json` to recreate everything else, so the git-ignored files never need to be shared.

Before the first commit, the installer checks with `git check-ignore` that every secret file really is ignored. If one isn't, it makes no commit at all, so a secret can't slip into your history.

## Who writes which file?

| File | Written by | Overwritten later? |
|---|---|---|
| `database/migrations/*.ts` | `make:migration`, then you | Never |
| `app/models/post.ts` | `make:migration create_posts_table` (first time), then you | Never |
| `app/policies/post.policy.ts` | `make:policy`, then you | Never |
| `app/http/controllers/post.controller.ts` | `make:controller`, then you | Never (only with `--force`) |
| `routes/resources.gen.ts` | `migrate` | On every migrate, unless you edited it by hand |
| `.strutvane/**` | `migrate`, `sync` and the installer | On every migrate |

The rule: **files you own are never overwritten**. Generated files say so in their name (`.gen.ts`) or live in `.strutvane/`.

## Where do I put…?

| New code | Folder | Make command |
|---|---|---|
| A table or column | `database/migrations/` | `node strut make:migration create_tags_table` |
| A model | `app/models/` | written by `make:migration create_…_table` |
| An endpoint | `routes/api.ts` + `app/http/controllers/` | `node strut make:controller TagController` |
| Validation for an endpoint | `app/http/requests/` | write the class |
| A permission rule | `app/policies/` | `node strut make:policy Tag` |
| Code that runs around requests | `app/http/middleware/` | write the class, then register it in `bootstrap/app.ts` |
| A shared service | anywhere under `app/` (for example `app/services/`), bound in `app/providers/` | none |
| A console command | `app/console/commands/` | `node strut make:command SendReports` |
| A custom page | `resources/ui/`, listed in `routes` in `main.tsx` | none |
| Starting data | `database/seeders/` | `--seeder` on `make:migration` |

Jobs, mail, events and notifications have their own pages: see [Queues](../queues/), [Mail](../mail/), [Events](../events/) and [Notifications](../notifications/).

## Common mistakes

### I edited `routes/resources.gen.ts` and now migrate won't update it

```text
routes/resources.gen.ts was changed by hand, so migrate left it as it is and registered no new resources. Move your changes to routes/api.ts (or a controller of your own), delete routes/resources.gen.ts and run node strut migrate again.
```

The first line of the file is a checksum. When you edit the file by hand, the checksum no longer matches, so `node strut migrate` leaves your edit alone. That means new tables stop showing up in the API.

**Why:** the file belongs to Strutvane, and it protects your hand edit instead of silently throwing it away.
**Fix:** move your change to `routes/api.ts`, or give the model its own controller, then delete `routes/resources.gen.ts` so migrate writes a fresh one:

```bash
node strut make:controller PostController --model=Post
node strut migrate
```

### TypeScript says a column doesn't exist, but it's in my migration

```text
error TS2339: Property 'subtitle' does not exist on type 'Post'.
```

**Why:** the types in `.strutvane/types/` are regenerated by `node strut migrate`, and you haven't run it since adding the column.
**Fix:**

```bash
node strut migrate
```

### "Unknown command" after a typo

```text
error Unknown command "make:controler".
  - Did you mean `node strut make:controller`?
hint: Run `node strut help` to see every command.
```

**Why:** a small typo in the command name. Don't worry: Strutvane suggests the closest command it knows.
**Fix:** use the suggestion, or run `node strut help` to see every command.

### I put a model in `app/Models/Post.ts`

**Why:** folder and file names are lower-case in Strutvane (`app/models/post.ts`), so imports work the same on every operating system. Windows and macOS ignore case, Linux doesn't, so mixed case works on your laptop and breaks on the server.
**Fix:** rename the folder to `app/models` and the file to `post.ts`.

### A teammate cloned the repo and nothing starts

```text
The app can't start: 1 environment variable needs attention.
  - APP_KEY is required (a text value); add it to .env (read in config/app.ts)
Fix the values in .env (see .env.example for every key) and start again.
```

**Why:** `.env` is never committed, so a fresh clone has no settings and no secrets.
**Fix:** run the setup, which creates `.env` with new secrets, starts the services and migrates:

```bash
npm install
npm run setup
```

### I committed `.env` by accident

**Why:** usually `.gitignore` was edited, or the file was added with `git add -f`.
**Fix:** remove it from git (the file stays on your disk), then rotate the secrets it held, because they're in your history now:

```bash
git rm --cached .env
node strut key:rotate
```

See [Configuration](../configuration/) for every secret and how to rotate it.

## Next steps

- [Your First CRUD](../first-crud/): see these folders in action.
- [Migrations](../migrations/): the most important folder.
- [Request Lifecycle](../lifecycle/): how a request travels through these files.
- [Frontend](../frontend/): the React app in `resources/ui/`.
