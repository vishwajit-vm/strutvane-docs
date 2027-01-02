---
title: "Backup"
description: "Make encrypted backups of your database and files with @strutvane/backup, keep them on a schedule with retention, prove they restore with drills, and restore safely when you need to."
---

**Backup** (`@strutvane/backup`) makes a copy of your app's data you can actually get back. One command puts your database and the storage folders you choose into a single **archive** (one file holding everything), encrypts it with a key of its own, and writes it to a storage disk. It also deletes old archives on a schedule, checks that archives are intact, and runs **restore drills**: it restores the newest archive into a throwaway copy and checks it, so you find out a backup is broken before the day you need it.

:::tip[In short]
`node strut add backup`, then copy `BACKUP_KEY` from `.env` to a password manager, away from this server.
`node strut backup:run` makes a backup and `node strut backup:drill` proves it restores. Both also run on a schedule.
:::

:::note
Version 0.1.4 is on npm (released 2027-01-02). It needs `@strutvane/framework` `^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0 || ^0.8.0`, so it works with framework 0.4 to 0.8.
:::

## What you get

- Encrypted backups of your database (SQLite, PostgreSQL, MySQL or MariaDB) and of the storage folders you choose.
- Archives on any storage disk, with daily, weekly and monthly retention.
- Drills that restore a backup into a throwaway target, to prove it really works.
- A guarded restore, and backups, clean-ups and drills on a schedule.

## The smallest example

Add backups to an existing app:

```bash
node strut add backup
```

**What you'll see:** the package installed and these changes to your app:

- `config/backup.ts`, the settings, registered in `config/index.ts`. An existing `config/backup.ts` is kept as it is;
- `BackupServiceProvider` in `bootstrap/providers.ts`;
- these keys in `.env`, under a `Backups (@strutvane/backup)` heading:

```ini title=".env"
BACKUP_KEY=base64:<a fresh random key>
BACKUP_PREVIOUS_KEYS=
BACKUP_DISK=local
BACKUP_ALLOW_RESTORE=false
BACKUP_DB_URL=
BACKUP_DRILL_DB_URL=
```

`.env.example` gets the same keys, with `BACKUP_KEY` **empty**, because the key is a secret. The installer ends with these two messages:

```text
BACKUP_KEY was generated in .env. Store a copy somewhere safe away from this server now: without it no backup can be restored.
Choose a backup disk on another machine (config/backup.ts disk), then run `node strut backup:run` and `node strut backup:drill`.
```

Running the installer twice changes nothing, and it **never replaces an existing `BACKUP_KEY`**: a new key would make every archive made with the old one unreadable.

:::danger[Copy BACKUP_KEY somewhere safe now]
Every archive is encrypted with `BACKUP_KEY`. Without it, no backup can be restored, by you or by anyone else. The day you need a backup is often the day the server, and its `.env`, are gone. Put a copy in a password manager or a vault, away from this server, before you rely on any backup.
:::

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/backup` followed by `node strut install:backup` does the same.
:::

Now make your first backup:

```bash
node strut backup:run
```

**What you'll see** (your id and size differ):

```text
✔ Backup 2026-12-28-013000-<key id>-<random> stored (48.2 KB, 1 entry).
```

The archive is a `.svbak` file on the backup disk, under `backups/<app name>/<APP_ENV>/`. Each environment gets its own folder, so staging and production can share one bucket without ever touching each other's archives.

## What gets backed up

A backup holds your app's **default database connection** and, if you list them, files from your storage disks.

| Database | How it's copied | What you need installed |
|---|---|---|
| SQLite | `VACUUM INTO` a snapshot, which is consistent even while the app writes, then checked with `integrity_check` | nothing |
| PostgreSQL | `pg_dump --format=custom`, streamed straight into the encryption | `pg_dump`; for drills also `pg_restore`, `psql`, `createdb` and `dropdb`. Use the same or a newer major version than the server |
| MySQL / MariaDB | `mysqldump` or `mariadb-dump` with `--single-transaction`, streamed | the client tools: `mysqldump` and `mysql`, or `mariadb-dump` and `mariadb` |

PostgreSQL and MySQL dumps go straight into the cipher, so an unencrypted dump never touches the disk. SQLite needs a short-lived snapshot file, which lives in a private temporary folder that is always removed afterwards.

To include files, list disk names and key prefixes under `storage`. `''` means the whole disk:

```ts title="config/backup.ts (excerpt)"
storage: { local: ['invoices', 'avatars'] },
```

Files are read through the framework's disk API, so any disk from `config/filesystems.ts` works, including S3-compatible disks. The backup folder itself is always left out, so a backup never contains older backups.

### Installing the database tools

The package starts each tool from your `PATH`. If a tool isn't there, `backup:run` stops with `pg_dump was not found on PATH.` (see [Common mistakes](#common-mistakes)).

- **Linux:** install your distribution's PostgreSQL or MySQL/MariaDB **client** package on the machine that runs `node strut`.
- **macOS and Windows:** the PostgreSQL and MySQL/MariaDB installers include the client tools; add their `bin` folder to `PATH`.
- **SQLite:** nothing to install, on any system.

If a tool lives somewhere else, point at it in `tools`. Each override is an **array** (the program, then any leading arguments), never a shell string, so nothing is ever run through a shell:

```ts title="config/backup.ts (excerpt)"
tools: { pg_dump: ['/usr/lib/postgresql/18/bin/pg_dump'] },
```

On Windows, give the full file name with `.exe` in an absolute path, because an absolute path is used exactly as written. A bare name such as `pg_dump` is looked up on `PATH` and finds `pg_dump.exe` on its own.

The names `tools` accepts are `pg_dump`, `pg_restore`, `psql`, `createdb`, `dropdb`, `mysqldump`, `mariadb-dump`, `mysql` and `mariadb`.

### With Docker

If your app runs **inside** a container, the client tools must be installed in that container's image, because that's where `node strut` runs.

If the app runs on your computer and only the **database** runs in Docker, you can run the tools inside the database container instead. This is how the package's own tests run against real PostgreSQL, MySQL and MariaDB servers:

```ts title="config/backup.ts (excerpt)"
tools: {
  // 'shop-db' is the name of your database container.
  pg_dump: ['docker', 'exec', '-i', '-e', 'PGHOST', '-e', 'PGPORT', '-e', 'PGUSER', '-e', 'PGPASSWORD', '-e', 'PGSSLMODE', 'shop-db', 'pg_dump'],
},
```

Each `-e NAME` copies a value from the tool's environment into the container, so the password never appears on a command line. The tool then connects from inside the container, so this works when your app reaches the database at `127.0.0.1` on the same port the server uses inside the container. Add the same kind of line for `pg_restore`, `psql`, `createdb` and `dropdb` if you run drills. For MySQL and MariaDB, pass `-e MYSQL_PWD`.

## Configuration

`config/backup.ts` holds the settings. Every key is checked when the app boots, and a typo stops the boot naming the setting, because a misspelled `retension` would otherwise quietly mean "no retention".

| Setting | Default | What it does |
|---|---|---|
| `enabled` | `true` | `false`: no commands, no schedule |
| `name` | `APP_NAME`, else `strutvane` | The folder name under `path`, made folder-safe (`My Shop!` → `my-shop`) |
| `disk` | `BACKUP_DISK`, else `local` | Where archives go. **Never a public disk**: the boot refuses one. Prefer a disk on another machine, because a backup on the same server is lost with it |
| `path` | `backups` | The key prefix on the disk. Archives go to `<path>/<name>/<APP_ENV>/` |
| `database` | `true` | Include the default database connection |
| `storage` | `{}` | Disk name → key prefixes to include (`''` is the whole disk) |
| `retention` | `{ daily: 7, weekly: 4, monthly: 6 }` | How many archives `backup:clean` keeps (see [Retention](#retention)) |
| `schedule` | `{ run: '30 1 * * *', clean: '30 2 * * *', drill: '30 3 * * 0' }` | A five-field cron expression per task, or `false` to leave it out |
| `timeoutMinutes` | `60` | The time one operation may take; after that the tool and everything it started are stopped |
| `monitor` | `{ maxAgeHours: 26, maxDrillAgeDays: 8 }` | What `backup:monitor` calls healthy (`maxDrillAgeDays: 0` skips the drill check) |
| `tools` | `{}` | Program overrides, as arrays |
| `limits` | `{ maxBytes: 100 GiB, maxEntries: 1000000 }` | The largest archive that is read or written. Not in the generated file; add it to change it |
| `tempDirectory` | the system temp folder | Where private working folders are made. Not in the generated file |

The keys in `.env`:

| Key | What it does |
|---|---|
| `BACKUP_KEY` | The key archives are encrypted with: `base64:` followed by 32 random bytes. It may not be the same as `APP_KEY` (refused) |
| `BACKUP_PREVIOUS_KEYS` | Retired keys, comma-separated, still accepted for **reading** older archives |
| `BACKUP_DISK` | The disk archives are written to |
| `BACKUP_ALLOW_RESTORE` | `true` allows `backup:restore` in production |
| `BACKUP_DB_URL`, or `BACKUP_DB_USERNAME` + `BACKUP_DB_PASSWORD` | A database user of its own for the dump. Empty: `DB_MIGRATION_*`, else `DB_*` |
| `BACKUP_DRILL_DB_URL` | Where PostgreSQL and MySQL drills create their throwaway database. **Required in production** (see [Drills](#drills)) |
| `BACKUP_DB_SSLMODE`, `BACKUP_DB_SSL_CA`, `BACKUP_DB_UNSAFE_NO_TLS`, and the same with `BACKUP_DRILL_DB_` | TLS for those two URLs, by the same rules as `DB_SSLMODE`. Unset, the `DB_*` value applies |

**Why the key isn't in `config/backup.ts`:** the config can be cached to disk with `node strut config:cache`. `BACKUP_KEY` and the database passwords are read from the environment only when a command runs, so they never sit in that cache.

To make a key yourself:

```bash
node -e "console.log('base64:' + require('node:crypto').randomBytes(32).toString('base64'))"
```

"Production" here means every `APP_ENV` except `local`, `development`, `dev`, `testing` and `test`, and an unset `APP_ENV` counts as production too. So `staging` is guarded like production: a guard that fails closed is safer than one a typo can switch off.

## The commands

| Command | What it does |
|---|---|
| `node strut backup:run [--only=database\|storage]` | Back up now |
| `node strut backup:list` | This app's archives, newest first |
| `node strut backup:verify [<id>]` | Decrypt and check every byte, without restoring (default: the newest) |
| `node strut backup:clean [--dry-run]` | Delete what retention no longer keeps |
| `node strut backup:drill [<id>]` | Restore into a throwaway copy and check it (default: the newest) |
| `node strut backup:monitor` | Exit code 3 when backups are too old or failing |
| `node strut backup:restore <id> --force` | Replace the app's data with an archive |
| `node strut backup:extract <id> --to=<folder>` | Decrypt an archive into a new folder, for a manual recovery |

An archive id looks like `2026-12-28-013000-<key id>-<random>`: the time in UTC, the id of the key that encrypted it, and a random part, so two backups in the same second never collide. Copy ids from `backup:list`.

### Listing and verifying

```bash
node strut backup:list
```

**What you'll see:** a table with the columns `Id`, `Created (UTC)` and `Size`, or `There is no backup yet.`

```bash
node strut backup:verify
```

**What you'll see** (something like this):

```text
✔ Backup 2026-12-28-013000-<key id>-<random> is intact: 1 entry, key <key id>.
```

`backup:verify` checks every encrypted chunk and every file's SHA-256 checksum. Any changed, cut, reordered or added byte is caught. It also shows which key made the archive, which you need when you rotate keys.

### Backing up only one part

`--only=database` skips the files; `--only=storage` skips the database:

```bash
node strut backup:run --only=database
```

### Retention

```bash
node strut backup:clean --dry-run
```

**What you'll see:** one `Would delete <id>` line per archive retention would remove (or `Nothing to delete.`), then `✔ <n> backup(s) kept.` Without `--dry-run` the lines say `Deleted <id>`.

Retention works from newest to oldest: it keeps the newest archive of each of the last `daily` days that have archives, and likewise for the last `weekly` ISO weeks and `monthly` months (in UTC). An archive kept by any rule stays, and **the newest archive is always kept**, so `backup:clean` can never delete your last backup.

Only files named exactly like this app's archives, made with `BACKUP_KEY` or a key in `BACKUP_PREVIOUS_KEYS`, are ever listed or deleted. Anything else in the folder is left alone. If a file has the right name but isn't a real archive of this app, `clean` keeps it, doesn't count it, and warns:

```text
Ignored <id>: not a readable archive of this app (left in place; check who wrote it).
```

## Drills

A **drill** restores an archive into a throwaway target and checks it. It never touches your app's database:

```bash
node strut backup:drill
```

**What you'll see** for a SQLite app (something like this):

```text
Check         Result  Detail
archive       ok      1 entry authenticated and matching their checksums
integrity     ok      ok
foreign keys  ok      no violations
row counts    ok      3 table(s), 12 row(s), as recorded
✔ Restore drill of 2026-12-28-013000-<key id>-<random> passed.
```

| Database | Where the drill restores | What it checks |
|---|---|---|
| SQLite | a private temporary file | `integrity_check`, foreign keys, and each table's row count against the count recorded at backup time |
| PostgreSQL | a new `strutvane_drill_<random>` database, dropped afterwards whatever happens | the restore, tables and rows, and that every table with the tenant column still has row-level security enabled, forced and a policy |
| MySQL / MariaDB | a new `strutvane_drill_<random>` database, dropped afterwards | the restore, tables and rows |

Files in the archive are checked by their checksums, not written anywhere. If a check fails, the command ends with `Restore drill of <id> FAILED: do not rely on this backup.` and exit code 3, so a cron job or CI step can react.

### Drills in production

**A dump is SQL, and a drill runs it.** Someone who has `BACKUP_KEY` and can write to the backup disk could make an archive whose SQL runs with the drill's database rights. So in production, a PostgreSQL or MySQL drill never uses the app's own connection. It needs `BACKUP_DRILL_DB_URL`, and it checks that user's rights before loading anything.

For PostgreSQL, the drill user must not be a superuser, may not hold `CREATEROLE` or the roles that reach the server's files or programs, and must own no database other than drill databases. It needs `CREATEDB`, and `BYPASSRLS` so the checks can count rows in tables with forced row-level security (it owns nothing in your app's database, so this gives it nothing there):

```sql
CREATE ROLE strutvane_drill LOGIN PASSWORD 'choose-a-password' CREATEDB BYPASSRLS;
```

For MySQL and MariaDB, the drill user must have no roles, no global privileges (only `USAGE`) and see no database except drill databases:

```sql
CREATE USER 'strutvane_drill'@'%' IDENTIFIED BY 'choose-a-password';
GRANT ALL ON `strutvane\_drill\_%`.* TO 'strutvane_drill'@'%';
```

A separate database server for drills is better still. In `local`, `development` and `testing`, a drill uses the app's own connection for convenience. For the same reason, your app's own database may not start with `strutvane_drill_`.

## Scheduling

The provider adds three scheduled tasks. They run when your server runs `node strut schedule:run` every minute, like every other scheduled task (see [Scheduling](../scheduling/)):

| Task | Default time | Setting |
|---|---|---|
| `backup:run` | every day at 01:30 | `schedule.run` |
| `backup:clean` | every day at 02:30 | `schedule.clean` |
| `backup:drill` | Sundays at 03:30 | `schedule.drill` |

Each one runs on one server only and never overlaps itself. The times are read in the app's schedule time zone. To change one, or turn it off:

```ts title="config/backup.ts (excerpt)"
schedule: { run: '0 */6 * * *', clean: '30 2 * * *', drill: false },
```

## Monitoring

`backup:monitor` tells you whether you can trust your backups. It fails when the newest backup is older than `monitor.maxAgeHours`, the last run failed, or no drill passed within `monitor.maxDrillAgeDays`:

```bash
node strut backup:monitor
```

**What you'll see** on a fresh app, with exit code 3:

```text
Backup problem: there is no backup.
Backup problem: no restore drill has run.
```

After a backup and a passing drill:

```text
✔ Backups are healthy: 1 archive(s), 48.2 KB, newest 2026-12-28-013000-<key id>-<random>.
```

Call it from your monitoring and alert on a non-zero exit code. From code, `app.make(BackupManagerToken).health()` returns the same report (`ok`, `problems`, `archives`, `bytes`, `newest`, `status`). For example, as a check in [`@strutvane/health`](../packages/health/):

```ts title="app/providers/app.provider.ts"
import { BackupManagerToken } from '@strutvane/backup'
import { type Application, ServiceProvider } from '@strutvane/framework'
import { defineCheck, HealthToken, Result } from '@strutvane/health'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    app.make(HealthToken).register(
      defineCheck({
        name: 'backups',
        label: 'Backups',
        async run({ make }) {
          const report = await make(BackupManagerToken).health()
          return report.ok ? Result.ok(`${report.archives} archives`) : Result.failed(report.problems.join('; '))
        },
      }),
    )
  }
}
```

### Events

Each outcome is also an [event](../events/) on the app's event bus: `backup.succeeded`, `backup.failed`, `backup.cleaned`, `backup.drill.succeeded`, `backup.drill.failed` and `backup.restored`. No payload ever holds a key, a password or file contents. To hear about a failed backup:

```ts title="app/listeners/backup-failed.listener.ts"
import type { BackupFailed } from '@strutvane/backup'
import { Log } from '@strutvane/framework/facades'

/** Logs every failed backup as an error, so your log alerts pick it up. */
export class BackupFailedListener {
  static readonly event = 'backup.failed'

  handle(payload: unknown): void {
    const failure = payload as BackupFailed
    Log.error('A backup failed', { code: failure.code, durationMs: failure.durationMs })
  }
}
```

**What you'll see** when a backup fails: one error log line with the failure's `code`, such as `backup_tool_failed`.

## Restoring

A restore replaces **the whole database and the backed-up files, for every team**. There is no per-team restore. Because it's the most dangerous thing the package does, it needs all of these:

1. `--force`;
2. the phrase `restore <id>`, typed at the prompt or passed as `--confirm="restore <id>"`;
3. in production, `BACKUP_ALLOW_RESTORE=true`, set only for the duration of the restore;
4. outside local and testing environments, the framework's own `--i-understand` for destructive commands.

```bash
node strut backup:restore 2026-12-28-013000-<key id>-<random> --force
```

**What you'll see:**

```text
This replaces the app's data (every tenant) with backup 2026-12-28-013000-<key id>-<random>.
Type "restore 2026-12-28-013000-<key id>-<random>" to continue
```

After you type the phrase, the archive is **verified completely first**, so a damaged or changed archive changes nothing. Then, for SQLite (something like this):

```text
✔ Restored 2026-12-28-013000-<key id>-<random>: the previous database was kept as database.sqlite.before-restore-<time>-<random>; 0 file(s).
```

What happens per database:

- **SQLite:** the current file (and its `-wal`, `-shm` and `-journal`) is moved aside to `<file>.before-restore-<time>-<random>`, so you can undo the restore, and the checked copy takes its place. If the swap fails, everything is put back. **Stop the app first** with `node strut down`: a process that still has the old file open keeps writing to it.
- **PostgreSQL:** `pg_restore --clean --if-exists --single-transaction`: all or nothing. Owners and grants come back as they were, so the app's runtime user must exist on the target server.
- **MySQL / MariaDB:** the dump runs through the client. MySQL can't undo table changes, so if a restore fails halfway the database is partly restored. When in doubt, restore into an empty database first, by pointing `BACKUP_DB_URL` at it.
- **Files:** only to the disks and prefixes listed in `storage`, never into the backup folder. An archive holding anything else is refused before anything is restored. A file comes back public only on a disk `config/filesystems.ts` marks public. Files created after the backup are left alone.

`--only=database` or `--only=storage` restores one part.

### Recovering without a working app

If the app can't start, `backup:extract` decrypts an archive into plain files, on any machine with the package and the key:

```bash
node strut backup:extract 2026-12-28-013000-<key id>-<random> --to=recovery
```

**What you'll see** (something like this):

```text
✔ Extracted 3 entries into /srv/shop/recovery.
The extracted files are not encrypted: delete them when you are done.
```

The folder holds `database/dump.pgdump` (for `pg_restore`), `database/dump.sql` (for `mysql`) or `database/database.sqlite`, plus `storage/<disk>/<key>` for each file. The `--to` folder must not exist yet: it's created private (on Windows it inherits its parent folder's permissions, so pick a private parent). If the extraction fails, the folder is removed again.

## Keys and rotation

`BACKUP_KEY` is separate from `APP_KEY` on purpose: rotating `APP_KEY` must never make backups unreadable, and someone who only has `APP_KEY` can't open them. To rotate the backup key:

1. Make a new key (see [Configuration](#configuration)).
2. Put the old key first in `BACKUP_PREVIOUS_KEYS` and the new one in `BACKUP_KEY`.

```ini title=".env"
BACKUP_KEY=base64:<the new key>
BACKUP_PREVIOUS_KEYS=base64:<the old key>
```

New archives use the new key; older ones still verify and restore. Remove the old key only once every archive made with it has aged out of retention: archives whose key is in neither variable are treated as another app's and are never listed or cleaned.

:::danger[A lost key means lost backups]
There is no way to recover an archive without the key that made it. Keep every key that still has archives, `BACKUP_KEY` and each entry of `BACKUP_PREVIOUS_KEYS`, in your password manager or vault.
:::

## Who can do what, and what is protected

- **Encryption at rest:** AES-256-GCM in a chunked construction, with a fresh key per archive. Every chunk is authenticated, together with the archive's name, so a changed, cut, reordered or renamed archive fails before any of it is used.
- **Passwords never on a command line:** PostgreSQL tools get `PGPASSWORD` and MySQL tools `MYSQL_PWD` in their environment only, and that environment holds nothing else of the app's (no `APP_KEY`, no `BACKUP_KEY`). Tool errors have passwords replaced by `***` before they reach a log or a message.
- **Strict reading:** only plain files with safe relative paths are accepted from an archive: no `..`, no absolute or Windows paths, no links or devices, no duplicates. Size and entry limits apply while reading, so an oversized archive stops at the limit.
- **Teams on PostgreSQL:** with teams, tenant tables have forced row-level security, which binds even the table owner. `pg_dump` then **fails** rather than write a dump that silently holds only some teams' rows. Give backups a read-only user that bypasses row-level security:

  ```sql
  CREATE ROLE shop_backup LOGIN PASSWORD 'choose-a-password' BYPASSRLS;
  GRANT pg_read_all_data TO shop_backup;   -- PostgreSQL 14+
  ```

  and set `BACKUP_DB_USERNAME=shop_backup` and `BACKUP_DB_PASSWORD` in `.env`. See [Tenancy](../tenancy/).
- **Connections:** in production, a `BACKUP_DB_URL` or `BACKUP_DRILL_DB_URL` that points at another machine uses verified TLS by default, and plain text is refused unless you set `…_UNSAFE_NO_TLS=true`.
- **Untrusted disk contents:** the package keeps the last outcomes in a `status.json` next to the archives. Because others may be able to write to that disk, a malformed or future-dated status is reported by `backup:monitor` as a problem.

:::caution[Keep BACKUP_KEY as secret as your database password]
Whoever has `BACKUP_KEY` and can write to the backup disk can make an archive that a drill or a restore will run. That's why production drills need their own limited database user.
:::

:::caution[Limits of 0.1]
0.1 backs up only the default database connection, writes to one disk per run, and makes full backups only: no incremental backups and no point-in-time recovery. It can't re-encrypt old archives with a new key, back up or restore one team at a time, or show anything in the admin. MySQL and MariaDB restores aren't all-or-nothing.
:::

## Removing backup

```bash
node strut remove backup
```

**What you'll see:** the provider and the config registration removed, and `BACKUP_DISK`, `BACKUP_ALLOW_RESTORE`, `BACKUP_DB_URL` and `BACKUP_DRILL_DB_URL` removed from `.env` (note the two URLs first if you set them). It keeps `config/backup.ts`, `BACKUP_KEY`, `BACKUP_PREVIOUS_KEYS` and every archive, because without the keys the archives can't be read:

```text
Removed BACKUP_DISK, BACKUP_ALLOW_RESTORE, BACKUP_DB_URL, BACKUP_DRILL_DB_URL from .env. Kept config/backup.ts, BACKUP_KEY, BACKUP_PREVIOUS_KEYS and every archive: without the keys the archives can't be read. Remove them yourself if you no longer need them.
```

## Common mistakes

### Every backup command says the key isn't set

```text
BACKUP_KEY is not set.
```

The hint under it says: `Set BACKUP_KEY in .env to "base64:" followed by 32 random bytes in base64 (node strut install:backup generates one), and keep a copy away from this server.`

**Why:** the commands need the key to write archives, and also to know which archives are this app's. The app still boots without it, so this shows up only when a command runs.

**Fix:** add the key you saved to `.env`. Only make a new one if you have no archives you need, because a new key can't read old archives:

```ini title=".env"
BACKUP_KEY=base64:<your saved key>
```

### `backup:run` says pg_dump wasn't found

```text
pg_dump was not found on PATH.
```

**Why:** the PostgreSQL client tools aren't installed on the machine that runs `node strut`, or their folder isn't on `PATH`. The same happens for `mysqldump` and the other tools.

**Fix:** install the client tools (see [Installing the database tools](#installing-the-database-tools)), or point at the program:

```ts title="config/backup.ts (excerpt)"
tools: { pg_dump: ['C:/Program Files/PostgreSQL/18/bin/pg_dump.exe'] },
```

### The restore is refused in production

```text
Restoring is refused in production unless BACKUP_ALLOW_RESTORE=true.
```

**Why:** a restore replaces live data for every team, so production needs a deliberate switch on top of `--force` and the typed phrase. Any `APP_ENV` other than `local`, `development`, `dev`, `testing` or `test` counts as production, `staging` included, and so does an unset `APP_ENV`.

**Fix:** set `BACKUP_ALLOW_RESTORE=true` in `.env` for the restore, run it, then set it back to `false`:

```bash
node strut backup:restore <id> --force --i-understand
```

### The drill fails in production with "needs its own connection"

```text
In production a drill needs its own connection: set BACKUP_DRILL_DB_URL to a role that can only create databases (README: Drills).
```

**Why:** a drill runs the archive's SQL, and in production it must never do that with your app's own database user.

**Fix:** create a limited drill user (see [Drills in production](#drills-in-production)) and set its URL:

```ini title=".env"
BACKUP_DRILL_DB_URL=postgres://strutvane_drill:choose-a-password@drill-db:5432/postgres
```

### An older backup won't open after I changed the key

```text
The archive was made with key <key id>, which is neither BACKUP_KEY nor in BACKUP_PREVIOUS_KEYS.
```

**Why:** the archive was encrypted with a key that is no longer configured.

**Fix:** put the old key back, in `BACKUP_PREVIOUS_KEYS` (see [Keys and rotation](#keys-and-rotation)):

```ini title=".env"
BACKUP_PREVIOUS_KEYS=base64:<the old key>
```

## Links

- npm: [@strutvane/backup](https://www.npmjs.com/package/@strutvane/backup)
- Repository: [vishwajit-vm/strutvane-backup](https://github.com/vishwajit-vm/strutvane-backup)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-backup/blob/main/CHANGELOG.md)

## Next steps

- [Scheduling](../scheduling/): the one cron entry that runs backups, cleans and drills.
- [Storage](../storage/): disks, and how to add one on another machine for your archives.
- [Tenancy](../tenancy/): row-level security, and why backups need their own PostgreSQL user.
- [@strutvane/backup](../packages/backup/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.4 (2027-01-02)

- Works with framework 0.8 as well.
- The `config/backup.ts` file it writes names the cloud-disk add-on by its new name, `@strutvane/storage` (it was `@strutvane/files`, which was never released).

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well.
- A missing or too-old database tool (for example a `pg_dump` older than your PostgreSQL server) is now a clear setup message with the fix, shown before anything is written, instead of an unexpected error.
- The installer lists what the first backup needs: the client tools, a backup role for PostgreSQL with teams, and the schedule table.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- The `backup:*` commands work now (they answered "Unknown command"), so the nightly backup, clean-up and drill really run.
- Help texts show archive ids in their real shape.

### 0.1.0 (2026-12-28)

- First release: encrypted backups, retention, drills, a guarded restore and scheduled runs.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-backup/blob/main/CHANGELOG.md).
