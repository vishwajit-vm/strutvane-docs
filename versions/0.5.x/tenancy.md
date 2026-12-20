---
title: "Multi-tenancy"
description: "Run one app for many customer companies (teams) and keep each team's data apart: turning teams on, how a request picks its team, the two layers of protection, shared tables, jobs, tests and the differences between MySQL, PostgreSQL and SQLite."
---

**Multi-tenancy** means one app serves many customer companies, and each one sees **only its own data**. Strutvane calls each company a **team** (the technical name is **tenant**). Acme's projects, tasks and invoices live in the same tables as Globex's, but Acme can never read, change or even count Globex's rows.

This page explains the whole setup: turning teams on, how each request picks its team, how the protection works on each database, and what you write in your own code. The ORM details (every method and error) are on [ORM: Tenancy](../orm-tenancy/).

:::tip[In short]
Turn teams on in the installer, and add `t.tenant()` to every table that belongs to a team. That's it: every query is limited to the current team, and forgetting a team gives an error, never "all rows".
On PostgreSQL the database checks it a second time, with row-level security.
:::

## The smallest example

With teams on, a model looks exactly like any other:

```ts title="app/models/project.ts"
import { Model } from '@strutvane/framework/database'

export class Project extends Model('projects', { fillable: ['name'] }) {}
```

And a controller has no team code at all:

```ts title="app/http/controllers/project.controller.ts (excerpt)"
const projects = await Project.query().latest().get()
return ctx.json({ data: projects })
```

**What you'll see:** signed in as a member of Acme, `GET /api/projects` returns only Acme's projects. Signed in as Globex, the same URL returns only Globex's. Neither request mentioned a team: the framework set the current team before your code ran.

## Turning teams on

Teams are a question in the installer, because they shape your database from the first migration.

1. Run the installer and answer **yes** to teams ("each customer company sees only its own data").
2. Pick a database. With teams, **PostgreSQL** is the recommended choice, because it adds a second wall (below). MySQL and SQLite work too, and the installer tells you what that means:

   ```text
   Teams on MySQL: each team's data is isolated by the ORM tenant scope. PostgreSQL adds row-level security as a second lock.
   ```

**What you get:** teams and memberships (from `@strutvane/auth`), a `config/tenancy.ts` with `enabled: true`, and (on PostgreSQL with Docker) two database users, one for migrations and one for the app.

```ts title="config/tenancy.ts"
// Teams: each customer company sees only its own data. `node strut migrate` and `db:seed` read
// this file directly, so keep it plain data.
export default {
  enabled: true,
  /** The column that holds each row's team. */
  column: 'tenant_id',
}
```

| Setting | What it does |
|---|---|
| `enabled` | Switches the whole tenancy layer on or off. Apps created **without** teams get `false`: there's no tenant scope, no `tenant_id` column needed, and no `tenant_required` errors. |
| `column` | The one name of the tenant column in every team table. `tenant_id` by default; some apps prefer `team_id`. |

:::caution[Not yet available]
Adding teams to an app that was created **without** them isn't automated yet. If you might need teams later, say yes at the start: an app with teams works fine for a single customer too.
:::

## How a request picks its team

With `@strutvane/auth`, a signed-in user belongs to one or more teams. The person who creates a team is its `owner`, and others join by accepting an invitation. A user in several teams picks one with the team switcher (`POST /api/auth/teams/{team}/switch`), and the choice is remembered in their session.

Before your controller runs, the framework takes the user's current team, checks that they really are a member, and makes it the **current team** for everything that happens during this request. Asking for a team you don't belong to is refused, whatever the request says.

## How it works

Four pieces, from the request down to the database:

1. **The request picks the team** (above).
2. **The ORM limits every query.** Each query on a team's table gets `tenant_id = <current team>`. New rows are stamped with the current team. Updates and deletes only ever touch rows of the current team.
3. **A final check runs on every statement.** Right before SQL is sent, Strutvane checks that every team table in it (including joins, sub-queries and relation counts) carries the team condition. If one doesn't, the statement is refused with `tenant_scope_missing`. So a bug in a query can't leak data; it becomes an error you'll see in development.
4. **PostgreSQL checks again.** On PostgreSQL, the database itself has **row-level security** (RLS): a rule on each team table that hides other teams' rows, even from a hand-written query.

The current team travels with the request's async work (Node's `AsyncLocalStorage`), so two requests running at the same time can never see each other's team.

### What's covered

Every way to reach a team's data goes through the same check: lists, `find`, lookups by slug, counts, numbered and cursor pages, search and filters, relations loaded with `with()` or `?include=`, relation counts, `whereHas`, many-to-many links (`attach` and `sync` check the ids belong to the team), and writes. Tricks such as `orWhere` to escape the condition, or sending a different `tenant_id` in a form, are refused. The full list, with the attacks that are tested, is on [ORM: Tenancy](../orm-tenancy/#every-way-in-is-covered).

The [cache](../cache/) and [queues](../queues/) follow the same rule: inside a team, cache keys belong to that team, and a job dispatched during a request runs as the team it was dispatched in.

## MySQL, PostgreSQL and SQLite

| | PostgreSQL | MySQL 8.4+ | SQLite |
|---|---|---|---|
| ORM team condition on every query | Yes | Yes | Yes |
| Final check on every statement | Yes | Yes | Yes |
| The database enforces it too (row-level security) | **Yes** | No: MySQL has no row-level security | No |
| What protects you if the app has a bug that bypasses the ORM | The database | Your tests | Your tests |
| Recommended for teams | Yes | Yes, with good tests | Quick experiments and demos |

On PostgreSQL, `node strut security:check` checks that row-level security is really switched on (and forced) for every team table, and that the app's database user can't bypass it.

### PostgreSQL's five rules

Row-level security only protects you if it's set up exactly right. Strutvane follows five rules, each one added because a test showed a real leak without it ([ADR-0007](https://github.com/vishwajit-vm/strutvane/blob/main/docs/adr/0007-tenancy-rls-enforcement-rules.md)):

1. The team rule is **restrictive** and **forced**, so no other rule added later (say, "admins see everything") can open it up, and it also blocks writing rows into another team.
2. The rule reads the current team in a way that returns **no rows** (not an error, not all rows) when no team is set.
3. The current team is set **per transaction**, never per connection, so a pooled connection never carries one request's team into the next.
4. The **app's database user** never owns the tables and can't bypass the rule; migrations run as a separate owner user (`DB_MIGRATION_USERNAME`).
5. The team id is checked to be a UUID, and a broken connection is thrown away instead of reused.

You don't write any of this; it's how Strutvane sets up and talks to PostgreSQL. It's here so you know why there are two database users.

## Your tables

Every table in a team app is one of three kinds:

| Kind | Example | How Strutvane knows | What happens |
|---|---|---|---|
| **A team's table** (scoped) | `projects`, `tasks`, `invoices` | It has the tenant column, from `t.tenant()` | Every query is limited to the current team |
| **A shared table** (global) | `countries`, `currencies`, `plans` | Created with `{ global: true }` | Every team sees all of it, read and write as usual |
| **Anything else** | a new table you forgot to mark | Neither | **Refused**: a query on it fails with `tenant_scope_missing` until you add the column or mark it shared |

The third row is deliberate: forgetting the column must never mean "every team sees everything".

### A team's table, in a migration

```ts title="database/migrations/2026_11_15_100000_create_projects_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create('projects', (t) => {
      t.id()
      t.tenant()                    // tenant_id: which team the row belongs to
      t.string('name', 120)
      t.slug('slug').from('name')   // unique per team: (tenant_id, slug)
      t.timestamps()
    })
  },
  down(schema) {
    schema.dropIfExists('projects')
  },
})
```

`t.tenant()` does three things in one call:

- it adds the tenant column (a required UUID);
- `.unique()` on the table now means **unique per team**: two teams can both have a project called "Website", each with the slug `website`;
- foreign keys to other team tables include the team, so a task can never point at another team's project.

Never list `tenant_id` in a model's `fillable`: Strutvane fills it in from the current team, and listing it is refused. Team ids are UUIDs, the `id` of the team's row.

### A shared table, in a migration

```ts title="database/migrations/2026_11_15_090000_create_countries_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create(
      'countries',
      (t) => {
        t.id()
        t.string('code', 2).unique()
        t.string('name', 100)
      },
      { global: true },   // every team sees every country
    )
  },
  down(schema) {
    schema.dropIfExists('countries')
  },
})
```

### Adding a table in a teams app

Since framework 0.5.6 the generators know about teams. With `enabled: true` in `config/tenancy.ts`, a new table is a team's table unless you say it's shared. Here are the steps for `projects`. (On framework 0.5.5 or earlier, run `npm update` first: those versions wrote no tenant column and no team policy.)

**1. Create the migration.** In a teams app, `make:migration create_*_table` writes `t.tenant()` for you, with a comment that says why:

```bash
node strut make:migration create_projects_table --seeder
```

```ts title="database/migrations/2026_12_15_100806_create_projects_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    // Teams are on (config/tenancy.ts), so every row belongs to one team: t.tenant() adds the
    // tenant_id column that the tenant scope (and PostgreSQL row-level security) uses, and
    // node strut migrate refuses a team app's table without it. For data every team shares
    // (countries, plans), remove t.tenant() and pass { global: true } as schema.create's third
    // argument (node strut make:migration create_projects_table --global writes that).
    schema.create('projects', (t) => {
      t.id()
      t.tenant()
      t.timestamps()
    })
  },
  down(schema) {
    schema.dropIfExists('projects')
  },
})
```

Add your own columns (`t.string('name', 120)`, …) between `t.tenant()` and `t.timestamps()`. With a `column` other than `tenant_id` in `config/tenancy.ts`, the file says `t.tenant('team_id')`.

| You want | Command |
|---|---|
| A team's table (the default in a teams app) | `node strut make:migration create_projects_table` |
| A table every team shares (`{ global: true }`, no tenant column) | `node strut make:migration create_countries_table --global` |
| A model, its migration, factory, seeder and policy, for a team's table | `node strut make:model Project` |
| The same, for a shared table | `node strut make:model Country --no-tenant` |

**2. Run `migrate`.** It creates the table, the API and the screen. If a migration about to run would leave a table that has a model **without** the tenant column and without `{ global: true }` (for example because you deleted `t.tenant()`), `migrate` stops before any SQL runs, with the code `tenant_column_missing`:

```text
"projects" has no tenant_id column and is not marked global, but teams are on (config/tenancy.ts), so tenancy refuses every query on it and its API, screen and menu entry could never work. If its rows belong to one team, add t.tenant() to database/migrations/2026_12_15_100806_create_projects_table.ts (if that migration has already run here: node strut migrate:rollback first, or add the column in a new migration). If every team may see all of it, create it with { global: true } as schema.create's third argument. Nothing was migrated.
```

Only **new** migrations are refused. A table that is already in your database without the column (for example because teams were switched on later) gets a **warning** that names the fix, and other migrations still run, so the fix itself can run. A table without a model gets a warning too. `migrate:fresh` and `migrate:refresh` run every migration again, so they refuse every such table; `migrate:rollback` is never refused, so you can always undo.

**3. Write a policy that uses your team roles.** Until a table has a policy, only platform admins may use it (unless you opt in to the role map, see [Authorization](../authorization/#resources-without-a-policy-file-admins-only-or-the-role-map)), and a platform admin isn't a member of any team, so nobody can use a team table yet. In a teams app, `make:policy` writes rules by **team role** when the table's create migration has `t.tenant()` (and `make:model` writes the same policy next to a new team model):

```bash
node strut make:policy Project
```

(`--template team` asks for these rules by name.) The file it writes:

```ts title="app/policies/project.policy.ts"
import { type AuthUser, currentTeam, hasTeamRole } from '@strutvane/framework'
import type { Project } from '../models/project.ts'

export default class ProjectPolicy {
  viewAny(user: AuthUser | null): boolean {
    return currentTeam(user) !== undefined
  }

  view(user: AuthUser | null, project: Project): boolean {
    return inCurrentTeam(user, project)
  }

  viewScope(user: AuthUser | null): false | { column: string; equals: string }[] {
    const team = currentTeam(user)
    return team === undefined ? false : [{ column: 'tenant_id', equals: team }]
  }

  create(user: AuthUser | null): boolean {
    return currentTeam(user) !== undefined
  }

  update(user: AuthUser | null, project: Project): boolean {
    return inCurrentTeam(user, project) && hasTeamRole(user, 'owner')
  }

  delete(user: AuthUser | null, project: Project): boolean {
    return inCurrentTeam(user, project) && hasTeamRole(user, 'owner')
  }
}

/** The row belongs to the team the user acts in (false outside a team, or without tenant_id). */
function inCurrentTeam(user: AuthUser | null, row: object): boolean {
  const team = currentTeam(user)
  return team !== undefined && Reflect.get(row, 'tenant_id') === team
}
```

(The generated file also starts with a comment that explains each rule; it's left out here.) `currentTeam(user)` is the team the user acts in right now, or `undefined` outside a team. `hasTeamRole(user, 'owner')` is `true` only for that team's owners. So every member of the current team may list, view and create projects, and only the team's owners may change or delete them. The rules check the row's `tenant_id` too, so they stay safe even if the tenant scope were bypassed. There's no admin rule, because the platform admin never reaches team rows.

**What you'll see:** signed in with a current team, `POST /api/projects` with `{"name":"Apollo"}` answers `201`, and the new row's `tenant_id` is the current team. Without the policy, the same request answers `403 forbidden`. The policy decides who may act; the team scope still decides which rows they see. See [Authorization](../authorization/).

**4. Seed it inside a team.** The seeder that `--seeder` wrote knows it seeds a team's table. `migrate` seeds with no team active, so there it only says how to run it, as a skipped seeder, never as an error:

```text
Skipped ProjectSeeder (projects rows belong to a team: run node strut db:seed --class ProjectSeeder --tenant <team id>); migrate offers it again next time
```

Run it for one team, with the team's id:

```bash
node strut db:seed --class ProjectSeeder --tenant 3d6d7030-3737-4bcf-838f-96a949b4f90d
```

**What you'll see:** `✔ Seeded ProjectSeeder`, with the rows in that team. Run it once per team that should get sample data; a team that already has rows is left as it is.

A seeder you wrote yourself, or one generated before 0.5.6, has no such check: on `migrate` it fails with `tenant_required` and is rolled back. Since framework 0.5.7 the warning says how to retry (before, it said "run migrate again", which can never work for a team's table):

```text
warning: ProjectSeeder failed and was rolled back: "projects" is tenant-scoped, but no tenant is active. … migrate seeds without a tenant, so seed this one per tenant: node strut db:seed --class ProjectSeeder --tenant <tenant id> (or make it skip() when no tenant is active).
```

Give such a seeder the same check as the generated one (`if (tenantId === undefined) return skip('…')` at the top of `run`), or wrap its work in `runWithTenant(teamId, …)`. See [Seeding tables that belong to a team](../seeding/#seeding-tables-that-belong-to-a-team).

### The tenant column's name

It's `tenant_id` by default. Some apps prefer `team_id`; the whole app uses **one** name, set once in `config/tenancy.ts`, and passed to `t.tenant()`:

```ts title="config/tenancy.ts"
export default {
  enabled: true,
  column: 'team_id',
}
```

```ts
t.tenant('team_id')
```

**What you'll see:** every team query uses `team_id = <current team>`. Choose the name before your first migration: renaming it later means a migration for every team table.

## Outside a request: jobs, commands, seeders

A request gets its team from the user. A `node strut` command, a scheduled task or a seeder has no user, so it has no team until you give it one with `runWithTenant`:

```ts title="app/jobs/send-weekly-summary.ts (excerpt)"
import { runWithTenant } from '@strutvane/framework/database'
import { Project } from '../models/project.ts'
import { Team } from '../models/team.ts'

for (const team of await Team.all()) {
  await runWithTenant(team.id, async () => {
    const active = await Project.query().count()
    // send this team's summary
  })
}
```

**What you'll see:** each loop only counts that team's projects. Without `runWithTenant`, the first query stops with `tenant_required`.

A queued job dispatched **during a request** remembers the team it was dispatched in, so it runs as that team without any help from you.

A seeder gets its team from the command line: `node strut db:seed --class ProjectSeeder --tenant <team id>` runs it inside that team (step 3 of [Adding a table in a teams app](#adding-a-table-in-a-teams-app)).

### Work that really spans teams

Some work must see every team: a nightly usage report, a data export for your own accounting. It uses a named escape hatch that needs a reason and is written to the audit log:

```ts
const totals = await Project.query().unsafeWithoutTenancy('nightly usage report').count()
```

Use it only in jobs and commands, never with input from a request. See [ORM: Tenancy](../orm-tenancy/#the-deliberate-exception-unsafewithouttenancy).

## Testing

In your own tests, run code as a team with `runWithTenant`, and check the important case: team A tries to list, read, update, delete and create team B's rows through the API, and every attempt fails with 404 (never 403, which would reveal that the row exists). See [Database Testing](../database-testing/).

## With Docker or without; Windows, macOS and Linux

Nothing about teams changes between systems. With **Docker and PostgreSQL**, the installer creates both database users and generates their passwords in `.env`. With **your own PostgreSQL server**, create them yourself: an owner user for `DB_MIGRATION_USERNAME`, and an app user for `DB_USERNAME` that is **not** the owner, not a superuser and has no `BYPASSRLS` (see [Database: Getting Started](../database/#postgresql-two-database-users)).

## Common mistakes

### No current team

```text
TenantRequiredError: "projects" is tenant-scoped, but no tenant is active. Wrap the work in runWithTenant(tenantId, () => …) (the HTTP layer does this for you per request). Deliberate cross-tenant jobs use .unsafeWithoutTenancy(reason), which is audited.
```

**Why:** the code runs outside a request (a command, a seeder, a test), or in a route that has no signed-in user.

**Fix:** wrap it in `runWithTenant(team.id, async () => { … })`. For a seeder, run it with `node strut db:seed --class <SeederName> --tenant <team id>` (since framework 0.5.7 the message inside a seeder names that command).

### A table that is neither a team's table nor shared

```text
TenantScopeMissingError: Refusing to run SQL on "labels": it has no "tenant_id" column and is not marked global, so tenancy cannot protect it. Add t.tenant() to its migration, or create it with { global: true } if every tenant may see all of it. Tenant data may only be read or written for the active tenant. If this really must cross tenants (a maintenance job), use unsafeWithoutTenancy(reason) or unsafeRaw(reason, …): both are audited.
```

**Why:** the table has no tenant column, and Strutvane refuses to guess whether it's shared.

**Fix:** add `t.tenant()` in a new migration if each team has its own labels. If every team should see all labels, create the table with `{ global: true }`.

### `migrate` stops with tenant_column_missing

```text
"labels" has no tenant_id column and is not marked global, but teams are on (config/tenancy.ts), so tenancy refuses every query on it and its API, screen and menu entry could never work. … Nothing was migrated.
```

**Why:** since framework 0.5.6, `migrate` checks a teams app's new tables before any SQL runs. A table with a model that is neither a team's table nor shared would get an API that refuses every request, so it isn't created.

**Fix:** add `t.tenant()` to the create migration (the message names the file), or pass `{ global: true }` as `schema.create`'s third argument for data every team shares. Then run `node strut migrate` again.

### "is not a valid tenant id"

```text
OrmUsageError: "acme" is not a valid tenant id. Tenant ids are UUIDs, such as the id of a row in your tenants table.
```

**Why:** you passed a name or a slug instead of the team's id.

**Fix:** `runWithTenant(team.id, …)`, where `team` is a row of your teams table.

### Two teams in one transaction

```text
TenantMismatchError: Refusing to touch "this transaction": it already belongs to tenant 0193a0b2-0000-7000-8000-00000000000a, not 0193a0b2-0000-7000-8000-00000000000b. One unit of work may only ever see one tenant.
```

**Why:** on PostgreSQL, a transaction is tied to one team; your code switched team inside it.

**Fix:** start a separate transaction per team, inside each `runWithTenant` (see the job example above).

### A cached result shows another team's data

**Why:** a value kept in memory (a module-level variable, a memoised promise) was created during one team's request and reused in another's. The ORM can't see your own variables.

**Fix:** use the [cache](../cache/), which keeps each team's keys apart for you, or include the team id in your own keys, for example `` `projects:${currentTenant()}` ``.

## Next steps

- [ORM: Tenancy](../orm-tenancy/): every method, every error and every tested attack.
- [Migrations](../migrations/#tenant-columns): the tenant column in your migrations.
- [Database: Getting Started](../database/): PostgreSQL's two database users.
- [Authorization](../authorization/): who may do what **inside** a team.
