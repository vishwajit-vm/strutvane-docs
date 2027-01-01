---
title: "Tenancy"
description: "Keep each customer company's data apart: every query is limited to the active tenant, checked again before the SQL runs, and refused when no tenant is set."
---

**Multi-tenancy** means one app serves many customer companies (**tenants**, or **teams**), and each one must only ever see its own data. A **tenant table** is a table with a **tenant column** (`tenant_id` by default) saying which tenant each row belongs to.

Strutvane's ORM keeps the teams apart for you:

- every query on a tenant table is limited to the **active tenant**;
- new rows are stamped with the active tenant;
- right before any SQL is sent, a final check refuses a statement that could reach another tenant's rows;
- with **no** active tenant, tenant tables answer with an error, never with "all rows".

The active tenant is set once per request (the framework does that for you), so your queries look exactly like single-tenant ones.

:::tip[In short]
Add `t.tenant()` to a table's migration and it becomes a tenant table: every query only sees the active team's rows.
Requests set the team for you; in your own scripts, wrap the work in `runWithTenant(teamId, () => …)` from `@strutvane/framework/database`.
:::

## The smallest example

```ts title="app/models/project.ts"
import { Model } from '@strutvane/framework/database'
import { Task } from './task.ts'

export class Project extends Model('projects', { fillable: ['name', 'budget'] }) {
  tasks() {
    return this.hasMany(Task, 'project_id')
  }
}
```

The model says nothing about tenants: the `projects` table has a `tenant_id` column, and that's enough.

```ts
import { runWithTenant } from '@strutvane/framework/database'

const teamA = '0193a0b2-0000-7000-8000-00000000000a'
const teamB = '0193a0b2-0000-7000-8000-00000000000b'

await runWithTenant(teamA, () => Project.create({ name: 'Apollo' }))
await runWithTenant(teamB, () => Project.create({ name: 'Borealis' }))

const seenByA = await runWithTenant(teamA, () => Project.all())
console.log(seenByA.map((project) => project.name))
```

**What you'll see:**

```text
[ 'Apollo' ]
```

Team A never sees Borealis, and `tenant_id` was filled in for both projects without you passing it.

## Turning teams on

Tenancy is **off** unless you answered yes to teams when you created the app. The switch lives in `config/tenancy.ts`:

```ts title="config/tenancy.ts"
export default {
  enabled: true,        // false for a single-tenant app
  column: 'tenant_id',  // the one tenant column for the whole app
}
```

There's **one** tenant column for the whole app. The framework hands these settings to the ORM when it starts, so you never call `configureOrm` for this yourself. With `enabled: false`, no table needs a tenant column and the tenant scope doesn't run at all.

## Making a table a tenant table

1. In the table's migration, add the tenant column with `t.tenant()`:

   ```ts title="database/migrations/2026_11_14_100000_create_projects_table.ts"
   import { migration } from '@strutvane/framework/schema'

   export default migration({
     up(schema) {
       schema.create('projects', (t) => {
         t.id()
         t.tenant()                    // tenant_id: which team owns the row
         t.string('name', 120)
         t.slug('slug').from('name')   // unique per team
         t.decimal('budget', 12, 2).default(0)
         t.timestamps()
       })
     },
     down(schema) {
       schema.dropIfExists('projects')
     },
   })
   ```

   `t.tenant()` does several careful things in one call: a required UUID column, unique keys that count per team (so a slug like `website` is unique inside a team, not across all teams), and foreign keys to other tenant tables that include the tenant column, so a task can never point at another team's project.

2. Run `node strut migrate`. The generated types now show `tenant_id`, and the ORM treats `projects` as **scoped**.
3. Write the model as usual. Don't list `tenant_id` in `fillable`: it's filled in for you, and listing it is refused.
4. Run every query on it inside a tenant (the next section).

## Setting the active tenant

`runWithTenant(tenantId, fn)` runs `fn` with that tenant active. Everything inside it, however deep, uses that tenant, and calls running at the same time never see each other's tenant.

- **In requests**, the framework wraps every request in `runWithTenant` with the signed-in user's current team, so controllers query as usual.
- **In queued jobs**, the tenant that dispatched the job is active again in the worker.
- **In your own scripts and tests**, wrap the work yourself:

```ts title="a script or a test"
await runWithTenant(teamId, async () => {
  const projects = await Project.query().latest().get()
  // …
})
```

Tenant ids are UUIDs, such as the `id` of the row in your teams table. `currentTenant()` returns the active one (or `undefined`).

## Every way in is covered

The tenant condition is added to every query that touches a tenant table, not only to `get()`:

```ts
await runWithTenant(teamA, async () => {
  await Project.find(borealisId)                                  // → undefined
  await Project.query().where('slug', 'borealis').first()          // → undefined
  await Project.query().search('Borealis', ['name']).count()       // → 0
  await Project.query().paginate(10)                               // total: 1
  await Project.query().with('tasks').withCount('tasks').get()     // only A's tasks, A's counts
  await Project.query().whereHas('tasks', (q) => q.where('title', 'B task')).count() // → 0
})
```

**OR conditions can't escape it.** Your conditions are put in brackets before the tenant condition is added:

```ts
await runWithTenant(teamA, () =>
  Project.query().where('name', 'Apollo').orWhere('name', 'Borealis').get(),
)
// SQL: WHERE (name = ? OR name = ?) AND tenant_id = ?
// → [ 'Apollo' ]
```

## Writes are protected too

- **New rows** get the active tenant's id. `tenant_id` can never be mass-assigned, not even with `forceCreate()`.
- **Updates and deletes** always include `AND tenant_id = ?`, so a model loaded as team A and saved as team B is "not found".
- **Changing `tenant_id`** on a saved row is refused.
- **Pivot links** (`attach`, `sync`) first check that every id belongs to the active tenant.

```ts
await runWithTenant(teamA, async () => {
  const smuggled = JSON.parse(`{"name": "Trojan", "tenant_id": "${teamB}"}`)
  await Project.create(smuggled)
  // MassAssignmentError: "tenant_id" on "projects" is managed by Strutvane …
})
```

## Shared tables

Some tables belong to everyone: countries, plans, the users table itself. With tenancy on, every table must be either **scoped** (it has the tenant column) or **global** (marked as shared in its migration). A table that is neither is refused, so a forgotten column can never turn into a leak.

```ts title="database/migrations/2026_11_14_090000_create_countries_table.ts"
import { migration } from '@strutvane/framework/schema'

export default migration({
  up(schema) {
    schema.create('countries', (t) => {
      t.id()
      t.string('name')
    }, { global: true })
  },
  down(schema) {
    schema.dropIfExists('countries')
  },
})
```

## The deliberate exception: `unsafeWithoutTenancy`

A maintenance job or a usage report sometimes really must read across tenants. Say so out loud, with a reason:

```ts
import { configureOrm } from '@strutvane/framework/database'
import { Log } from '@strutvane/framework/facades'

configureOrm({ onUnsafeTenancy: (event) => Log.warning('tenancy bypass', { ...event }) }) // send to your audit log

const all = await Project.query().unsafeWithoutTenancy('nightly usage report').count()
```

Every bypass calls `onUnsafeTenancy` with `{ kind: 'query', tables: ['projects'], reason: 'nightly usage report' }`, so it shows up in your audit log. Use it in jobs and commands, never in request code.

### On PostgreSQL, one pass per tenant

On PostgreSQL, row-level security binds the app's database login too (that's the point of the second layer). So a bypass with **no tenant set** would see no rows at all: a report would count 0, a `sum()` would give `null`, a raw `DELETE` would remove nothing, and nothing would say why. Since framework 0.6.3 such a statement is **refused before it runs** with `TenantBypassBlockedError` (`tenant_bypass_blocked_by_rls`), naming the tables:

```text
TenantBypassBlockedError: Refusing a cross-tenant query on "projects": PostgreSQL row-level security limits this database role to the tenant in app.tenant_id, and no tenant is set, so it would return no rows at all instead of every tenant's. The runtime role may not bypass row-level security (ADR-0007). To read or change every tenant, run the work once per tenant: for (const id of tenantIds) total += await runWithTenant(id, () => Model.query().count()).
```

Do what the message says and work **one tenant at a time**:

```ts title="app/commands/usage-report.ts (excerpt)"
import { runWithTenant } from '@strutvane/framework/database'

let total = 0
for (const id of teamIds) total += await runWithTenant(id, () => Project.query().count())
```

**What you'll see:** the real total over every team. Nothing about tenancy is loosened: normal queries are unchanged, and a bypass inside `runWithTenant` still sees only that team's rows on PostgreSQL. A database login that may bypass row-level security (a superuser, or a migrations login with `BYPASSRLS`) gets every tenant's rows, as asked. MySQL, MariaDB and SQLite have no row-level security, so there the bypass reaches every tenant.

The bypass covers the query's **own** table only. `whereHas()`, `withCount()` or `with()` on a tenant relation inside it fail with `TenantBypassRelationError` (`tenant_bypass_relation`), which says so.

## Raw SQL and tenants

Inside `runWithTenant`, raw SQL that names a tenant table is refused, because Strutvane can't check it for a tenant condition. Use the query builder instead. Raw SQL on global tables is fine.

When hand-written SQL really must see every tenant (a report, a maintenance job), `unsafeRaw(reason, fragment)` is the audited way. It needs a reason and reports to `onUnsafeTenancy`, like `unsafeWithoutTenancy`:

```ts
import { defaultConnection, sql, unsafeRaw } from '@strutvane/framework/database'

const { rows } = await defaultConnection().run(
  unsafeRaw('nightly usage report', sql`SELECT ${sql.id('tenant_id')}, COUNT(*) AS total FROM ${sql.id('projects')} GROUP BY ${sql.id('tenant_id')}`),
)
```

`runWithoutTenant(reason, () => …)` does the same for a whole block of code. Console commands and migrations already run that way, and so do seeders that run without `--tenant` (inside `runWithoutTenant('seeders', …)`).

`runWithoutTenant` only lets **hand-written SQL** name tenant tables. Model and query-builder calls on a tenant table (`Project.create(…)`, `Project.query()…`, and factories, which create through the model) still need a tenant, even inside it: they stop with `tenant_required`. So a seeder that creates rows of a tenant table through a model or a factory can't work when `migrate` or `node strut db:seed` runs it without a team. Either:

- run it for one team: `node strut db:seed --class ProjectSeeder --tenant <team id>` (the seeder then runs inside `runWithTenant` with that team);
- wrap its model and factory calls in `runWithTenant(teamId, …)` inside the seeder;
- or let it step aside when no team is active: `if (tenantId === undefined) return skip('…')`. That's what the seeder `make:migration … --seeder` writes for a team's table since framework 0.5.6.

Since framework 0.5.7, the `tenant_required` error says this when it happens inside a seeder:

```text
TenantRequiredError: "projects" is tenant-scoped, but no tenant is active. Wrap the work in runWithTenant(tenantId, () => …) (the HTTP layer does this for you per request). Deliberate cross-tenant jobs use .unsafeWithoutTenancy(reason), which is audited. This code runs without a tenant on purpose (seeders): that lets hand-written SQL name tenant tables, but model queries on a tenant table still need one. Seed one tenant with node strut db:seed --class <SeederName> --tenant <tenant id>, or wrap the factory calls in runWithTenant(tenantId, () => …) inside the seeder.
```

See [Adding a table in a teams app](../tenancy/#adding-a-table-in-a-teams-app).

## MySQL, SQLite and PostgreSQL

| Protection | MySQL (default) | SQLite | PostgreSQL |
|---|---|---|---|
| ORM tenant condition on every query | ✔ the guarantee | ✔ the guarantee | ✔ first layer |
| Final SQL check before sending | ✔ | ✔ | ✔ |
| Foreign keys that include the tenant column | ✔ | ✔ | ✔ |
| Row-level security in the database | not available | not available | ✔ second layer |
| One tenant per transaction | ORM check | ORM check | enforced |

On **PostgreSQL**, each tenant query also tells the database which tenant is active, and **row-level security** (a database rule that hides rows) refuses other tenants' rows even if the app's condition were bypassed. To make that work, every query on a tenant table runs inside a short transaction that sets the tenant, and one transaction can only ever belong to one tenant. On **MySQL and SQLite** there's no such database feature, so the ORM's condition, its final check and attack-style tests (a tenant trying every way into another's data) are the guarantee.

## Common mistakes

### "no tenant is active"

```text
TenantRequiredError: "projects" is tenant-scoped, but no tenant is active. Wrap the work in runWithTenant(tenantId, () => …) (the HTTP layer does this for you per request). Deliberate cross-tenant jobs use .unsafeWithoutTenancy(reason), which is audited.
```

**Why:** without a tenant, Strutvane can't know whose rows you mean, so it stops instead of returning everything.

**Fix:** wrap the code (a script or a test) in a tenant:

```ts
await runWithTenant(teamId, async () => { /* your queries */ })
```

### A table that isn't scoped or global

```text
TenantScopeMissingError: Refusing to run SQL on "team_projects": it has no "tenant_id" column and is not marked global, so tenancy cannot protect it. Add t.tenant() to its migration, or create it with { global: true } if every tenant may see all of it. Tenant data may only be read or written for the active tenant. If this really must cross tenants (a maintenance job), use unsafeWithoutTenancy(reason) or unsafeRaw(reason, …): both are audited.
```

**Why:** with teams on, every table must say whose data it holds.

**Fix:** add the tenant column in a new migration, or mark the table as global if all tenants share it. Also check that `column` in `config/tenancy.ts` names the column your tables really use.

```ts
schema.table('team_projects', (t) => t.tenant())
```

### "is not a valid tenant id"

```text
OrmUsageError: "acme" is not a valid tenant id. Tenant ids are UUIDs, such as the id of a row in your tenants table.
```

**Why:** tenants are identified by their UUID, which never changes, unlike a name.

**Fix:** pass the team's `id`, not its name or slug:

```ts
await runWithTenant(team.id, () => Project.all())
```

### A bypass without a reason

```text
OrmUsageError: Tenancy bypasses need a short reason for the audit log, e.g. unsafeWithoutTenancy("nightly usage report").
```

**Why:** every bypass is written to your audit log, and the reason tells the next reader why it was needed.

**Fix:** say why:

```ts
await Project.query().unsafeWithoutTenancy('monthly billing export').count()
```

### Caching tenant data in a variable

**Why:** a value kept in a module-level variable by one request and reused by another still holds the first tenant's data. The ORM can't see your variables.

**Fix:** use the [cache](../cache/) instead: inside a tenant, its keys belong to that tenant automatically. Or include `currentTenant()` in your own keys.

## Next steps

- [Transactions](../orm-transactions/): one tenant per unit of work.
- [Teams & Tenancy](../tenancy/): how teams, sign-in and tenancy fit together in an app.
- [Authorization](../authorization/): who may do what inside one team.
