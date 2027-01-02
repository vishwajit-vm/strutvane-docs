---
title: "What changed in every package"
description: "See what each Strutvane package does and what changed in every release, newest first, in plain words, so you know what you get when you upgrade."
---

This page lists every Strutvane package that is on npm, says in two or three lines what it is for, and then tells its story release by release, newest first. Each entry describes what you notice when you upgrade, not how it was built. The core packages are on this page; each add-on has the same history at the end of its own page, and the table at the bottom links to all of them.

:::tip[In short]
Within one line (0.7.0, 0.7.1, …) an upgrade never breaks your app: `npm update` is safe.
A new line (0.7 → 0.8) may need a step; this page and the [upgrade guide](../upgrade/) say which.
Check what you have with `npm ls @strutvane/framework`.
:::

## How versions work, in one minute

Every Strutvane version has three numbers, such as **0.7.1**:

- The **first** number is 0 for now. Strutvane reaches 1.0 when its production gates pass.
- The **second** number is the **line**. A new line (0.7 → 0.8) is where a change that needs a step from you is allowed. Before 1.0, that is how breaking changes are kept in one place.
- The **third** number is a **patch**: fixes and small additions inside a line. A patch never breaks your app.

"Works with framework 0.7 as well. Nothing else changed." means that release only widened the range of framework versions the package accepts: nothing in it behaves differently.

Every release is a plain version on npm's `latest` tag, so installing a package gets its newest version:

```bash
# which versions does your app use?
npm ls @strutvane/framework @strutvane/auth @strutvane/ui

# what is the newest version on npm?
npm view @strutvane/framework version

# take every fix inside the lines you're on (safe)
npm update
```

**What you'll see** from `npm view`, on the day this page was written:

```text
0.8.0
```

### Which versions go together today

Framework **0.8.0** came out on 2027-01-01. On 2027-01-02, auth, ui and **every add-on** got a release that accepts it, so an app with sign-in, the admin and add-ons can move to 0.8 now. These releases go together:

| Package | Newest release (2027-01-02) | Works with framework |
|---|---|---|
| `@strutvane/framework` | 0.8.0 | (it is the framework) |
| `@strutvane/auth` | 0.5.11 | 0.5.6 or later, 0.6, 0.7 and 0.8 |
| `@strutvane/ui` | 0.6.3 | 0.5, 0.6, 0.7 and 0.8 |
| every add-on | see [the table below](#every-add-on-at-a-glance) | 0.8, and the older lines each one already had |
| the designs (Crisp 0.5.2, Vivid 0.6.0, Strata 0.5.3) | unchanged | they work in a 0.8 app; see the note below |
| `create-strutvane` (the installer) | 0.5.8 | still starts new apps on framework 0.5 |

:::note[The designs on framework 0.8]
The designs depend on ui, not on the framework, so npm installs them next to framework 0.8, the admin keeps its look, and `node strut design:use <name>` switches designs as before. Their list of framework lines (`strutvane.compat`) still stops at 0.7, though. On framework 0.8 that shows in two places: `node strut doctor` prints a `framework-range` warning for each design, and `node strut add` or `node strut remove` with a design's package name stops with `incompatible_package`. Use `node strut design:use <name>` to add or switch a design instead. Both go away once a design release lists 0.8.
:::

You can see each package's range on npm at any time: `npm view @strutvane/auth peerDependencies`.

## `@strutvane/framework`

The framework is the heart of every app: routing, controllers, validation, the ORM, migrations, the generated CRUD API, logging, authorization, tenancy, storage, queues, mail, the scheduler and the `node strut` command line. Every other package builds on it.

### 0.8.0 (2027-01-01)

- **Resource API extras, when you ask for them:** a picker list, a count, CSV or JSON export, all-or-nothing bulk create, update and delete, and a trash with restore. Nothing changes until you switch them on.
- **Related data in the API:** nested includes (`?include=orders.items`), `?include=*`, related lists (`/customers/{customer}/orders`) and `?withCount=orders`, all behind the related model's own policy.
- **Storage:** every disk can copy, move, append, list folders and serve downloads; scoped, read-through and read-only disks; `Storage.fake()` for tests; and cloud drivers from add-ons.
- **Upgrade note:** local files now get private file modes by default (`0600` files, `0700` folders). If another account on the server reads your storage folder, set `permissions` in `config/filesystems.ts`.

### 0.7.1 (2027-01-01)

- Lists, pickers and search show a better record title (`name`, `title`, `company_name`, …) instead of the id.
- Business dates such as `due_at` and `scheduled_at` are fillable and appear in forms.
- Two migrations made in the same second keep their order, and broken database connections are never reused.

### 0.7.0 (2027-01-01)

- Safe writes: `Builder.update()` for compare-and-set updates, and `lockForUpdate()` to lock rows inside a transaction.
- Timestamps follow the app's clock, so tests that set a fake time see it in rows.
- **Upgrade note:** outgoing HTTP requests reach ports 80 and 443 only by default, and name lookup counts against the request's time limit. Allow other ports with `ports`.
- New shared helpers for add-on authors (secret comparison, writing a secret into `.env`, safe JSON parsing, reading tenancy at install time).

### 0.6.3 (2027-01-01)

- A cross-team read on PostgreSQL that used to return nothing, silently, is now refused with a clear error and the supported way to do it.
- `make:migration create_diagnoses_table` names the model `Diagnosis` (and similar words).
- The "page too deep" message gives advice that works.

### 0.6.2 (2027-01-01)

- A foreign key counts as handled by a `belongsTo` on that column, whatever the method is called.
- `node strut dev --port 3100` moves `APP_URL` with it for local runs, so sign-in works.
- Factories no longer repeat their sequence numbers, and `node strut` lists only commands that exist.
- Signed links to files on private disks work.

### 0.6.1 (2027-01-01)

- In a teams app, `migrate` says which generated resources only admins can use, and how to open them to teams.
- `node strut design:use strata` works: designs are read from the catalogue.
- `--dry-run` is never ignored: a command that can't preview refuses the flag.
- List search on PostgreSQL works with uuid columns, and `filter[status][in]=draft,sent` is accepted.

### 0.6.0 (2026-12-31)

- **Breaking:** `node strut start` refuses to start in production when `APP_URL` isn't `https` (opt out with `APP_REQUIRE_HTTPS=false` behind a proxy that handles it).
- **Breaking, for old models-first projects only:** drizzle-kit became optional. Apps made with `npm create strutvane` need no change.
- On MySQL and MariaDB, list rules compare text exactly, as policy checks already did. Phone photos (HEIC) count as images, not video.
- Many extension points for add-ons, so they share one answer instead of copying code.

### 0.5.9 (2026-12-29)

- The admin is never served without sign-in outside local development.
- `node strut` commands start about twice as fast.
- A database that doesn't exist gets a clear error with the statement to create it.
- **A security fix: upgrade soon,** and update `mysql2` to 3.27.0 or later if you use MySQL or MariaDB. MySQL 8 without TLS then needs one of three settings, all on the [database page](../database/).

### 0.5.8 (2026-12-22)

- Database commands name an unreachable server and a refused login with their own codes (exit code 5), and `--json` lists the GRANT statements to run.

### 0.5.7 (2026-12-20)

- Production logs an error when `APP_URL` isn't `https` (0.6.0 turns this into a refusal).
- API-only apps get clearer messages, and `node strut permissions` shows the columns the role map uses.

### 0.5.6 (2026-12-20)

- Teams apps work out of the box: generated migrations get the team column, and `migrate` refuses a team table without one.
- Generated resources can use the role map, and a missing database right says exactly what to run.

### 0.5.5 (2026-12-20)

- Migration methods from other tools (such as `t.increments`) get a clear "use this instead".
- An interrupted MySQL or MariaDB migration resumes safely.

### 0.5.4 (2026-12-14)

- `dev` and `start` print an address you can open, also in Docker.

### 0.5.3 (2026-12-14)

- In Docker, `node strut dev` restarts when you edit a file.
- A required `user_id` or `owner_id` is filled with the signed-in user on create.
- `node strut add` with no name lists the packages you can add.

### 0.5.2 (2026-12-13)

- Docker Desktop on Windows and macOS: package commands load inside the container.

### 0.5.1 (2026-12-13)

- Trusted front-end origins in `config/session.ts` (`csrf.origins`) work.
- `migrate` warns about a link table without a unique index on its two keys.

### 0.5.0 (2026-12-13)

- Add-ons can add pages to the admin without shipping any UI code.
- Many-to-many links are described for the admin, so it can show and edit them.
- Database aggregates (`sum`, `avg`, `aggregate()` with time buckets), query timeouts and cancelling.
- `node strut install:<name>` for every package that has an installer.

### 0.4.2 (2026-12-08)

- Commands start faster, and `migrate` carries on when a model file is locked.

### 0.4.1 (2026-12-08)

- `migrate` writes the parent side of relations for you; clearer messages for refused includes and duplicate links.

### 0.4.0 (2026-12-06)

- Includes come from the model's own relation methods, and many-to-many includes work. Link tables are hidden from the admin.
- **Upgrade step:** run `node strut migrate` after upgrading.

### 0.3.4, 0.3.3, 0.3.2 and 0.3.1 (2026-12-05 to 2026-12-06)

- Fixes from the first acceptance runs: `make:test` and `make:controller`, the test database under `APP_ENV=testing`, a busy database answering 503 instead of 500, secure cookies and security headers with `https`, and limits for slow clients.

### 0.3.0 (2026-12-05)

- The first plain version: the cache (safe per team, with tags, locks and a rate limiter), mail, notifications, queues (retries, batches, a transactional outbox) and the task scheduler.

### Earlier previews (2026-11-14 to 2026-12-01)

- `0.1.0-next.0` to `0.2.0-next.6` built the app core, the ORM, migrations and the generated CRUD API. Use 0.3 or later.

The full notes: [framework CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-framework/blob/main/CHANGELOG.md).

## `@strutvane/auth`

Auth is sign-in for your app: registration, password reset, email verification, two-factor codes, passkeys, API tokens, teams and impersonation. You pick a kit (`api`, `headless`, `basic` or `full`) and can switch later.

### 0.5.11 (2027-01-02)

- Works with framework 0.8 as well. Nothing else changed.

### 0.5.10 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.5.9 (2027-01-01)

- Works with framework 0.6 as well, and auth's own MySQL connection reads the same MySQL 8 sign-in settings as the framework.

### 0.5.8 (2026-12-31)

- On MySQL and MariaDB, a deadlock in sign-in bookkeeping is retried instead of answering 500.

### 0.5.7 (2026-12-28)

- **Auth kits:** `api`, `headless`, `basic` or `full`, switched with `node strut auth:kit`.
- `node strut auth:recover` recovers an account from the server's terminal.
- Changing a password or signing out everywhere ends old sessions and tokens at once. Run `node strut auth:migration`, then `node strut migrate`.

### 0.5.6 (2026-12-20)

- On MySQL and MariaDB, removing a passkey or changing a team role is retried after a deadlock.

### 0.5.5 (2026-12-20)

- You can't remove your last way to sign in (your only passkey when you have no password).

### 0.5.4 (2026-12-20)

- Team wildcards and "own records" grants reach generated resources, when you choose the role map. Needs framework 0.5.6 or later.

### 0.5.3 (2026-12-20)

- Teams: list and withdraw invitations, and invitation links work in every app.
- API tokens from the command line (`node strut auth:token:create`), optionally bound to one team.
- Every auth error has the same shape as the framework's.

### 0.5.2 (2026-12-14)

- Team commands are hidden in apps without teams.

### 0.5.1 (2026-12-14)

- Sign-in works on MySQL and MariaDB, and accounts are never kept in memory by accident.

### 0.5.0 (2026-12-13)

- Works with framework 0.5. A front end on another origin now needs to be listed in both origin settings.

### 0.4.1 (2026-12-08)

- Commands start faster: the passkey library loads only when a passkey is used.

### 0.4.0 (2026-12-06)

- Works with framework 0.4. Nothing else changed.

### 0.3.1 (2026-12-06)

- `node strut auth:user:create` makes an account that can sign in (`--role`, `--verified`), and common passwords are refused by default.

### 0.3.0 (2026-12-05)

- Works with framework 0.3; endpoints live under `/api/auth/*`, and API tokens work on every route.

### Earlier previews (2026-11-14 to 2026-12-01)

- `0.1.0-next.0` and `0.2.0-next.1` to `0.2.0-next.5`. Use 0.3 or later.

The full notes: [auth CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-auth/blob/main/CHANGELOG.md).

## `@strutvane/ui`

The ui package is the admin's behaviour: the generated list, record and form screens, the sidebar, the command palette, and pages for add-ons. It has no look of its own: the look comes from a design.

### 0.6.3 (2027-01-02)

- Works with framework 0.8 as well. Nothing else changed.

### 0.6.2 (2027-01-01)

- A menu you open in the first moments after the page loads stays open.

### 0.6.1 (2027-01-01)

- A **user menu** replaces the bare "Sign out" button: who you are, your roles, profile, security and theme.
- Signing in to an account with two-factor codes asks for the code, instead of saying the password is wrong.
- Record titles link to the record (open it in a new tab), tab titles name the page, filters fit the field type, and numbers with thousands separators are read correctly.
- Works with framework 0.7 as well.

### 0.6.0 (2027-01-01)

- Board (Kanban) and calendar screens, with drag and drop that also works from the keyboard, and a switcher between list views.
- Works with framework 0.6 as well.

### 0.5.2 (2026-12-28)

- More hooks for designs: the page follows the theme, numeric columns line up, enum values show as badges, tooltips and a sticky table header.

### 0.5.1 (2026-12-27)

- Stricter checks for design values and theme overrides.

### 0.5.0 (2026-12-13)

- Pages for add-ons (timelines and dashboards) drawn from the manifest.
- A record's many-to-many links shown and edited on its page. Needs framework 0.5.

### 0.4.0 (2026-12-06)

- Works with framework 0.4; link tables no longer get a screen of their own.

### 0.3.1 (2026-12-06)

- Signing in lands on the home page, and the home page links every section you can open.

### 0.3.0 (2026-12-05)

- Works with framework 0.3, and the API is at `/api`.

### Earlier previews (2026-11-14 to 2026-12-01)

- `0.1.0-next.0` and `0.2.0-next.1` to `0.2.0-next.3`. Use 0.3 or later.

The full notes: [ui CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-ui/blob/main/CHANGELOG.md).

## `create-strutvane` (the installer)

The installer behind `npm create strutvane@latest`: it asks a few questions, then creates, installs, migrates and seeds a new app, with Docker or without, and with the add-ons you pick.

### 0.5.8 (2026-12-31)

- New MySQL apps install and migrate again.
- Teams apps write `config/tenancy.ts` in the form every add-on reads.
- The AI assistants question no longer promises "skills".

### 0.5.7 (2026-12-28)

- Clearer messages for a database that can't be reached and a refused login.

### 0.5.6 (2026-12-28)

- Setup names more failures by their cause, in Docker and on MySQL.

### 0.5.5 (2026-12-20)

- A database login without enough rights shows the GRANT statements to run.
- The "Ready" box tells you how to make an API token, and every printed `cd` works in every shell.

### 0.5.4 (2026-12-20)

- `npm create strutvane@latest .` creates the app in the current (empty) folder.
- A teammate's `npm run setup` works on the day an installer is released, and mistyped flags get a suggestion.

### 0.5.3 (2026-12-19)

- Several projects side by side in Docker: each gets its own name and data, and a taken port is moved for you.
- New `node strut services:destroy` and `node strut services:rename`.

### 0.5.2 (2026-12-14)

- A new project never reuses an old project's Docker data, and setup re-checks finished steps.

### 0.5.1 (2026-12-14)

- The add-ons you pick are installed completely, and the admin password is printed only to a terminal.

### 0.5.0 (2026-12-13)

- New apps start on the 0.5 packages, with a rebuilt list of add-ons.

### 0.4.1 (2026-12-08)

- The database question says plainly that the installer never creates your database; a generated admin password is shown only once.

### 0.4.0 (2026-12-06)

- New apps start on the 0.4 packages.

### 0.3.1 (2026-12-06)

- The cache and queue follow your answers, and new apps refuse common passwords.

### 0.3.0 (2026-12-05)

- New apps start on the 0.3 packages, with the API under `/api`.

### Earlier previews (2026-11-18 to 2026-12-01)

- `0.1.0-next.0` (the old installer), `0.2.0-next.5` and `0.2.0-next.6`. Use 0.3 or later.

The full notes: [create-strutvane CHANGELOG.md](https://github.com/vishwajit-vm/create-strutvane/blob/main/CHANGELOG.md).

## The designs

A **design** is the look of the admin: colours, fonts, spacing and the shape of every part. You pick one when you create an app and can switch later with `node strut design:use <name>`. See [Designs](../designs/). No design had a new release on 2027-01-02: all three work in a framework 0.8 app, with the two small catches in [the note above](#which-versions-go-together-today).

### `@strutvane/design-crisp`

Crisp is the default design: clean and minimal, with quiet colours and dense, readable tables.

- **0.5.2 (2027-01-01):** works with framework 0.7 as well. Nothing else changed.
- **0.5.1 (2027-01-01):** works with ui 0.6 and framework 0.6 as well. Nothing else changed.
- **0.5.0 (2026-12-13):** works with ui 0.5, and styles the new add-on pages, dashboards and many-to-many links.
- **0.4.0 (2026-12-06):** works with ui 0.4. No visual change.
- **0.3.0 (2026-12-05):** works with ui 0.3. No visual change. (Preview before it: `0.2.0-next.1`, 2026-11-19.)

The full notes: [design-crisp CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-design-crisp/blob/main/CHANGELOG.md).

### `@strutvane/design-vivid`

Vivid is colourful: soft-shadow cards, gradient charts and roomier spacing.

- **0.6.0 (2027-01-01):** moves to ui 0.6 and styles its board, calendar and list-view switcher. Still on ui 0.5? Keep vivid 0.5.x; npm picks it for you.
- **0.5.2 (2027-01-01):** dashboard cards fit narrow columns: numbers stay on one line.
- **0.5.1 (2026-12-31):** declares itself as a design, so `node strut design:use vivid` keeps working on framework 0.6.
- **0.5.0 (2026-12-13):** works with ui 0.5, and styles the add-on pages, dashboards and many-to-many links.
- **0.4.0 (2026-12-06):** works with ui 0.4. No visual change.
- **0.3.0 (2026-12-05):** works with ui 0.3. No visual change. (Preview before it: `0.2.0-next.1`, 2026-11-19.)

The full notes: [design-vivid CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-design-vivid/blob/main/CHANGELOG.md).

### `@strutvane/design-strata`

Strata is bold, clear and clean: a warm cream ground, paper sheets with ink outlines and hard offset shadows, pill-shaped controls and one orange accent, in light and dark.

- **0.5.3 (2027-01-01):** works with framework 0.7 as well. Nothing else changed.
- **0.5.2 (2027-01-01):** nothing on the dashboard or in the top bar is cut off in a 1024 px window.
- **0.5.1 (2027-01-01):** works with ui 0.6 and framework 0.6 as well. Nothing else changed.
- **0.5.0 (2026-12-29):** first release: the full look for every ui part, accessible contrast in both themes, motion that switches off when you ask your system for less, and self-hosted fonts.

The full notes: [design-strata CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-design-strata/blob/main/CHANGELOG.md).

## `strutvane` (the `npx strutvane` command)

A small command: inside a Strutvane project, `npx strutvane <command>` runs exactly what `node strut <command>` runs. Outside a project it only prints help and points you to `npm create strutvane@latest`. It never installs anything.

### 0.2.1 (2026-12-13)

- Finds your project inside a Docker container on Windows and macOS.

### 0.2.0 (2026-12-08)

- First plain version: runs your project's own `node strut`, and suggests `npm create strutvane@latest` outside a project.

### Earlier previews (2026-11-14 and 2026-11-20)

- `0.1.0-next.0` and `0.2.0-next.0`. Use 0.2.0 or later.

The full notes: [npx CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-npx/blob/main/CHANGELOG.md).

## Add-ons without a guide page yet

These add-ons have their history here until their own guide page is written. Each has a package page with its install command.

### Log viewer

`@strutvane/log-viewer` is the logs screen at `/_strutvane/logs`: browse, search, filter, follow and download your app's log files. It is closed by default. Logging itself is part of the framework ([Logging](../logging/)).

- **0.1.4 (2027-01-02):** works with framework 0.8 as well. Nothing else changed.
- **0.1.3 (2027-01-01):** works with framework 0.7 as well. Nothing else changed.
- **0.1.2 (2027-01-01):** works with framework 0.6 as well. Nothing else changed.
- **0.1.1 (2026-12-14):** the viewer no longer answers 404 everywhere right after `node strut add log-viewer`, and an internal failure is logged instead of hidden behind a 404.
- **0.1.0 (2026-12-13):** first release under this name: the screen and its read API, filters (channel included), downloads and live tail; team members see only their own team's records; the sign-in token is no longer accepted in the address. It replaces the viewer part of the old `@strutvane/logs` preview.

[Package page](../packages/log-viewer/) · [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-log-viewer/blob/main/CHANGELOG.md)

### Queue dashboard

`@strutvane/queue-dashboard` shows throughput, wait times and failure rates per queue, jobs by status, failed jobs you can retry, batches, workers and the schedule, for platform operators only.

- **0.1.4 (2027-01-02):** works with framework 0.8 as well. Nothing else changed.
- **0.1.3 (2027-01-01):** Retry, Forget, Flush and Cancel work from the page again, also in the Docker setup. Works with framework 0.7 as well.
- **0.1.2 (2027-01-01):** works with framework 0.6 as well. Nothing else changed.
- **0.1.1 (2026-12-31):** **teams apps:** jobs, failed jobs and workers load for platform operators (they answered 500).
- **0.1.0 (2026-12-13):** first release: the overview, jobs, actions, batches, workers and schedule, closed by default.

[Package page](../packages/queue-dashboard/) · [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-queue-dashboard/blob/main/CHANGELOG.md)

### Search

`@strutvane/search` adds full-text search to your models: a database engine that needs no server, or Meilisearch and Typesense, with results that follow each person's team and policy.

- **0.2.3 (2027-01-02):** works with framework 0.8 as well. Nothing else changed.
- **0.2.2 (2027-01-01):** searching a team model with no active team answers 403 (401 signed out) instead of 500. Works with framework 0.7 as well.
- **0.2.1 (2027-01-01):** works with framework 0.6 as well. Nothing else changed.
- **0.2.0 (2026-12-31):** `.for(user)` shows the same rows as the model's own API, because search now follows the model's policy.
- **0.1.2 (2026-12-27):** search mistakes answer with their own status (400, or 503 when the engine is down) instead of 500.
- **0.1.1 (2026-12-14):** the installer picks the database engine by default, so search works right after installing.
- **0.1.0 (2026-12-13):** first release: searchable models, four engines, team- and permission-safe results, `search:import` and `search:flush`.

[Package page](../packages/search/) · [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-search/blob/main/CHANGELOG.md)

### Import and export

`@strutvane/import-export` imports CSV and Excel (XLSX) files into your models and exports them back, with column mapping, dry runs, per-row reports and the caller's permissions applied.

- **0.2.1 (2027-01-02):** works with framework 0.8 as well. Nothing else changed.
- **0.2.0 (2027-01-01):** imports and exports also follow the model's own policy, so a model without a policy can't be imported or exported by a user. Works with framework 0.7 as well.
- **0.1.2 (2027-01-01):** an installer: `node strut add import-export` writes the config and the migration.
- **0.1.1 (2027-01-01):** works with framework 0.6 as well. Nothing else changed.
- **0.1.0 (2026-12-13):** first release: imports with mapping and dry runs, exports with spreadsheet-safe cells, and permission checks on every row and column.

[Package page](../packages/import-export/) · [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-import-export/blob/main/CHANGELOG.md)

### Social login

`@strutvane/social-login` adds "Sign in with Google, Microsoft, GitHub or Apple". It never links accounts on its own. You connect it to your own users; `@strutvane/auth` doesn't provide that connection yet.

- **0.3.5 (2027-01-02):** works with framework 0.8 as well. Nothing else changed.
- **0.3.4 (2027-01-01):** works with framework 0.7 as well. Nothing else changed.
- **0.3.3 (2027-01-01):** works with framework 0.6 as well. Nothing else changed.
- **0.3.2 (2026-12-14):** adding a second provider updates a config file you haven't edited, and the app says what to do next when no account connection is set up.
- **0.3.1 (2026-12-13):** works with framework 0.5 as well. Nothing else changed.
- **0.3.0 (2026-12-06):** works with framework 0.3 and 0.4.
- **0.2.0 (2026-12-02):** first plain release: the four providers, verified emails only, rate limits, and a shared cache required in production. (Preview before it: `0.2.0-next.0`, 2026-11-20.)

[Package page](../packages/social-login/) · [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-social-login/blob/main/CHANGELOG.md)

### Storage

`@strutvane/storage` will add cloud disks and safe uploads. **It isn't released yet:** there is no version to install on npm today. It was prepared under the name `@strutvane/files` (never published) and renamed before its first release.

What its first release (0.1.0) will bring, as prepared in its repository:

- S3-compatible disks (AWS S3, Cloudflare R2, MinIO) and Azure Blob disks.
- Direct uploads from the browser, checked on the server before they are kept.
- File types decided from the file's bytes, virus scanning with ClamAV, and image metadata removed.
- Quotas per team and per user.

[Package page](../packages/storage/) · [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-storage/blob/main/CHANGELOG.md)

## Every add-on at a glance

| Add-on | Version | What it's for | History |
|---|---|---|---|
| activity-log | 0.1.5 | Who changed what on your records | [What changed](../activity-log/#what-changed-version-by-version) |
| agent-tools | 0.1.3 | Help for AI coding assistants | [What changed](../agent-tools/#what-changed-version-by-version) |
| api-explorer | 0.1.6 | Browse and try your API | [What changed](../api-explorer/#what-changed-version-by-version) |
| backup | 0.1.4 | Encrypted backups, drills and restore | [What changed](../backup/#what-changed-version-by-version) |
| charts | 0.3.1 | Named metrics computed on the server | [What changed](../charts/#what-changed-version-by-version) |
| comments | 0.1.4 | Comments, mentions and reactions on records | [What changed](../comments/#what-changed-version-by-version) |
| dashboards | 0.3.5 | Stat cards, trends and tables in the admin | [What changed](../dashboards/#what-changed-version-by-version) |
| feature-flags | 0.1.4 | Turn features on per user, team or plan | [What changed](../feature-flags/#what-changed-version-by-version) |
| form-builder | 0.1.3 | Forms your admins design | [What changed](../form-builder/#what-changed-version-by-version) |
| health | 0.2.4 | Health checks and alerts | [What changed](../health/#what-changed-version-by-version) |
| import-export | 0.2.1 | CSV and Excel import and export | [What changed](#import-and-export) |
| inspector | 0.2.5 | See every request while you develop | [What changed](../inspector/#what-changed-version-by-version) |
| log-viewer | 0.1.4 | Your log files in the browser | [What changed](#log-viewer) |
| mail-templates | 0.1.4 | Mails each team can reword | [What changed](../mail-templates/#what-changed-version-by-version) |
| media-library | 0.1.6 | Files and images on any record | [What changed](../media-library/#what-changed-version-by-version) |
| notification-channels | 0.1.4 | Slack, Teams, SMS and web push | [What changed](../notification-channels/#what-changed-version-by-version) |
| oauth-server | 0.1.4 | Let other services call your API | [What changed](../oauth-server/#what-changed-version-by-version) |
| observability | 0.1.6 | Traces and metrics for production | [What changed](../observability/#what-changed-version-by-version) |
| pdf | 0.1.5 | PDFs from React templates | [What changed](../pdf/#what-changed-version-by-version) |
| privacy | 0.2.1 | Data export, erasure and consent | [What changed](../privacy/#what-changed-version-by-version) |
| queue-dashboard | 0.1.4 | Your queues and jobs on one screen | [What changed](#queue-dashboard) |
| redis | 0.2.5 | Redis or Valkey for cache, sessions and locks | [What changed](../redis/#what-changed-version-by-version) |
| search | 0.2.3 | Full-text search for your models | [What changed](#search) |
| settings | 0.1.4 | Settings people change at run time | [What changed](../settings/#what-changed-version-by-version) |
| social-login | 0.3.5 | Sign in with Google, Microsoft, GitHub or Apple | [What changed](#social-login) |
| storage | not released yet | Cloud disks and safe uploads | [What's coming](#storage) |
| tags | 0.1.4 | Typed tags on any record | [What changed](../tags/#what-changed-version-by-version) |
| translations | 0.1.3 | Texts and content per language | [What changed](../translations/#what-changed-version-by-version) |
| webhooks | 0.1.5 | Signed webhooks, out and in | [What changed](../webhooks/#what-changed-version-by-version) |
| workflows | 0.1.3 | States, approvals and long-running workflows | [What changed](../workflows/#what-changed-version-by-version) |

## Common mistakes

### npm says ERESOLVE when I add a package to a framework 0.8 app

```text
npm error code ERESOLVE
npm error ERESOLVE unable to resolve dependency tree
```

**Why:** your app still has an older release of that package, one that accepts framework up to 0.7 only, and your app is on 0.8 (see [which versions go together](#which-versions-go-together-today)). npm refuses two versions that don't fit, so you never get a broken install.

**Fix:** move the package to its newest release, which accepts 0.8. For example, for auth, ui and charts:

```bash
npm install @strutvane/auth@^0.5.11 @strutvane/ui@^0.6.3 @strutvane/charts@latest
```

### `node strut` refuses a package with `incompatible_package`

```text
incompatible_package
```

**Why:** `node strut` checks each package's list of framework lines (its `strutvane.compat`) and refuses one that doesn't list yours, with exit code 7.

**Fix:** update the package (`npm install @strutvane/<name>@latest`). If its newest version still doesn't list your framework line, stay on the framework line it lists. The one exception on 2027-01-02 is a design on framework 0.8: add or switch it with `node strut design:use <name>`, which doesn't check this list (see [the designs note](#which-versions-go-together-today)).

### I upgraded to a new line and something stopped working

**Why:** a new line (0.6 → 0.7, 0.7 → 0.8) is where changes that need a step are allowed. Each one is marked **Upgrade note**, **Upgrade step** or **Breaking** on this page.

**Fix:** read the entries between your old and new version on this page, then follow the [upgrade guide](../upgrade/).

## Next steps

- [Release Notes](../releases/): what each line brings, and the support table.
- [Upgrade Guide](../upgrade/): every step between lines.
- [Versioning & Support](../versioning/): the full rules behind the numbers.
- [Package Catalogue](../packages/catalogue/): every package, with its status.
