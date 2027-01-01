---
title: "Database: Getting Started"
description: "Connect your app to MySQL, MariaDB, PostgreSQL or SQLite, on your own server (XAMPP, WAMP, MAMP, Laragon, Postgres.app, a local install, the cloud) or in Docker, run safe raw SQL, watch every query, and know which database commands exist."
---

Almost every app keeps its data in a **database**: a program that stores tables of rows and answers questions about them. Strutvane talks to four of them: **MySQL 8.4+** (the default), **MariaDB**, **PostgreSQL** and **SQLite**, on your own server or in Docker. This page shows how to connect, how to pick one, how to run your own SQL safely, and which database commands you have.

Most of the time you won't write SQL at all: [migrations](../migrations/) create your tables and [models](../orm/) read and write rows. This page is about the layer underneath.

:::tip[In short]
Your database settings live in `.env` (`DB_CONNECTION`, `DB_HOST`, `DB_DATABASE`, …), and the installer already filled them in. `node strut migrate:status` tells you if the connection works.
For your own SQL, use the `sql` tag: values are always sent separately, so SQL injection can't happen.
:::

## The smallest working setup

A new app is already connected: the installer asked which database you want and wrote `.env` for you. For SQLite, the whole configuration is two lines:

```bash title=".env"
DB_CONNECTION=sqlite
DB_DATABASE=database/database.sqlite
```

Check that it works:

```bash
node strut migrate:status
```

**What you'll see:** a list of your migrations with "Ran" or "Pending". If the database can't be reached, you'll see what to fix instead (see [Common mistakes](#common-mistakes)).

## Which database should I use?

| | MySQL 8.4+ | MariaDB 11+ | PostgreSQL | SQLite |
|---|---|---|---|---|
| **Pick it when** | You want the default, the most hosting choices, or you know MySQL | You already have it (XAMPP, WAMP and many Linux systems ship MariaDB) | You have **teams**: PostgreSQL adds a second wall between teams' data (row-level security) | You want zero setup: a demo, a quick experiment, a tiny internal tool |
| **`DB_CONNECTION`** | `mysql` | `mariadb` | `pgsql` | `sqlite` |
| **Runs as** | A server: your own, or Docker | A server: your own, or Docker | A server: your own, or Docker | A single file in your project |
| **Production** | Yes | Yes | Yes | Small, single-server apps only |
| **Failed migration** | May leave earlier steps of that migration applied | Same as MySQL | Rolled back completely | Rolled back completely |

Your migrations, models and queries are the same on all of them; Strutvane smooths over the differences (booleans, decimals, dates, text length). Switching later means changing `.env` and running `node strut migrate` on the new database.

**Docker is optional.** Every server database works with a server you already have (XAMPP, WAMP, MAMP, Laragon, Postgres.app, a normal install, or a cloud database) or with the Docker container the installer can set up for you. Pick whichever you like; nothing else in your app changes.

## Connection settings

The settings live in `.env`, and `config/database.ts` reads them with typed defaults. See [Configuration](../configuration/) for how `.env` and `config/*.ts` work together.

| Key | What it is | Example |
|---|---|---|
| `DB_CONNECTION` | Which database: `mysql`, `mariadb`, `pgsql` or `sqlite` (`postgres` is accepted as another name for `pgsql`) | `mysql` |
| `DB_HOST` | Where the server is: `127.0.0.1` for a server on your computer, `db` with Docker, a host name for a remote server | `127.0.0.1` |
| `DB_PORT` | The server's port | `3306` (MySQL, MariaDB), `5432` (PostgreSQL), `8889` (MAMP) |
| `DB_DATABASE` | The database's name, or the file for SQLite | `my_app`, `database/database.sqlite` |
| `DB_USERNAME`, `DB_PASSWORD` | How the app signs in. An empty password is allowed for a server on your own computer, with a warning | `root` and an empty password (XAMPP) |
| `DB_URL` | Everything above in one **connection string**; wins over the separate keys when set | `mysql://my_app:<password>@db.example.com:3306/my_app` |
| `DB_SOCKET` | A Unix **socket** file instead of host and port (macOS and Linux only) | `/Applications/MAMP/tmp/mysql/mysql.sock` |
| `DB_SSLMODE` | Whether to encrypt the connection: `disable`, `prefer`, `require`, `verify-ca` or `verify-full` | `verify-full` for a cloud database |
| `DB_SSL_CA` | The path to the server's certificate authority file, for `verify-ca` and `verify-full` | `storage/certs/ca.pem` |
| `DB_TEST_DATABASE` | A separate database for `npm test`, so tests never touch your local data | `my_app_test` |
| `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD` | The **owner** account `migrate`, `migrate:*` and `db:seed` run as, so the app's own account needs no right to change tables. Needed on PostgreSQL (see [PostgreSQL: two database users](#postgresql-two-database-users)); optional on MySQL and MariaDB | `my_app_owner` |
| `FORWARD_DB_PORT` | Docker only: the port on **your computer** for a database client like TablePlus | `3306` |

A **socket** is a file the database server listens on when the app runs on the same machine; it skips the network. A **connection string** is the address of a database written as one line, the way cloud providers hand it to you. In a connection string, letters like `@`, `:` or `/` inside the password must be written in percent form (`@` is `%40`).

A new app's `config/database.ts` reads them like this (shortened; your file has a comment on every key):

```ts title="config/database.ts"
import { defineConfig } from '@strutvane/framework'

const CONNECTIONS = ['mysql', 'mariadb', 'pgsql', 'postgres', 'sqlite'] as const

export default defineConfig((env) => ({
  /** The engine: mysql, mariadb, pgsql (postgres) or sqlite. */
  default: env.oneOf('DB_CONNECTION', CONNECTIONS, 'mysql'),   // the installer writes your choice here
  host: env.string('DB_HOST', '127.0.0.1'),
  /** Empty means the engine's default (3306 or 5432). */
  port: env.optional('DB_PORT'),
  /** Database name, or the SQLite file relative to the project root. */
  database: env.string('DB_DATABASE', 'database/database.sqlite'),
  username: env.string('DB_USERNAME', ''),
  socket: env.optional('DB_SOCKET'),
  sslmode: env.optional('DB_SSLMODE'),
  ssl_ca: env.optional('DB_SSL_CA'),
  /** The database `npm test` uses, so tests never touch your local data. */
  test_database: env.optional('DB_TEST_DATABASE'),
  /** More databases at once; see "Several databases" below. */
  connections: {},
  migrations: {
    table: 'migrations',
    lock_timeout: env.string('DB_MIGRATION_LOCK_TIMEOUT', '10s'),
  },
}))
```

**Why the password isn't in this file:** the config is kept in memory for every request, can be cached to `bootstrap/cache` and is easy to print while debugging. So the secrets (`DB_PASSWORD`, `DB_URL`, `DB_MIGRATION_URL`, `DB_MIGRATION_PASSWORD`) are read from the environment only at the moment a connection opens, and the framework refuses a `password` or `url` here.

A connection is checked when it's first used. A missing or wrong value then fails with an error that names the key to fix. In production, a connection to **another machine** without TLS (encryption) is refused unless you opt out on purpose with `DB_UNSAFE_NO_TLS`, and `DB_SSLMODE` defaults to `verify-full` there.


## Using your own database server (no Docker)

This is the most common setup on a laptop: you already have a database server, and Strutvane uses it. The installer asks for the connection details, tests them, and creates the database if it's missing. You can also do every step by hand, as shown below.

The general recipe, whatever your server:

1. **Start the server** (each tool below says how).
2. **Find its port, user and password.** The tables below list each tool's usual defaults; your install may differ.
3. **Create the database** and the test database (or let the installer do it).
4. **Fill in `.env`** with the values.
5. **Check it:** `node strut migrate:status`, then `node strut migrate`.

### XAMPP (Windows, macOS, Linux)

XAMPP ships **MariaDB** (shown as "MySQL" in its control panel).

1. Open the **XAMPP Control Panel** and click **Start** next to **MySQL**. The row turns green.
2. The usual defaults: user `root`, **empty password**, port `3306`.
3. Create the databases in phpMyAdmin (`http://localhost/phpmyadmin`, the **SQL** tab) or let the installer do it:

   ```sql
   CREATE DATABASE my_app CHARACTER SET utf8mb4;
   CREATE DATABASE my_app_test CHARACTER SET utf8mb4;
   ```

4. Fill in `.env`:

   ```bash title=".env"
   DB_CONNECTION=mariadb
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_DATABASE=my_app
   DB_TEST_DATABASE=my_app_test
   DB_USERNAME=root
   DB_PASSWORD=
   ```

**What you'll see** on `node strut migrate`: the migration lines, plus a warning that the password is empty. That's fine on your own computer; never on a server.

`DB_CONNECTION=mysql` works too: Strutvane notices from the server's version that it's MariaDB and adapts.

### WAMP (Windows)

WampServer can run **MySQL and MariaDB side by side**, each on its own port.

1. Start WampServer and wait for its tray icon to turn **green**.
2. Left-click the tray icon, open **MySQL** or **MariaDB**, and note the **port** it shows (each engine has its own). The user is `root`, usually with an empty password.
3. Create the databases in phpMyAdmin (`http://localhost/phpmyadmin`) with the same SQL as XAMPP.
4. Fill in `.env` with `DB_CONNECTION=mysql` or `mariadb`, the port you noted, `DB_USERNAME=root` and an empty `DB_PASSWORD`.

If both engines run, make sure `DB_PORT` points at the one you mean: the wrong one answers with "Unknown database".

### MAMP (macOS, Windows)

MAMP's MySQL listens on port **8889** by default, not 3306, and its user is `root` with the password `root`.

1. Open MAMP and click **Start**.
2. Create the databases in phpMyAdmin (from MAMP's start page) with the same SQL as XAMPP.
3. Fill in `.env`:

   ```bash title=".env"
   DB_CONNECTION=mysql
   DB_HOST=127.0.0.1
   DB_PORT=8889
   DB_DATABASE=my_app
   DB_TEST_DATABASE=my_app_test
   DB_USERNAME=root
   DB_PASSWORD=root
   ```

On macOS you can use MAMP's socket instead of the port: `DB_SOCKET=/Applications/MAMP/tmp/mysql/mysql.sock` (then `DB_HOST` and `DB_PORT` are ignored).

### Laragon (Windows)

1. Open Laragon and click **Start All**.
2. The usual defaults: MySQL on port `3306`, user `root`, **empty password**. Laragon's **Database** button opens a client where you can run the `CREATE DATABASE` lines.
3. Fill in `.env` like XAMPP's, with `DB_CONNECTION=mysql`.

### A normal MySQL or MariaDB install

**Windows:** the MySQL Installer (or the MariaDB `.msi`) asks for a root password and installs a Windows service that starts with the computer. **macOS:** `brew install mysql` (or `mariadb`), then `brew services start mysql`. **Linux:** your package manager (`sudo apt install mysql-server` or `mariadb-server`), then `sudo systemctl start mysql` (or `mariadb`).

Don't use `root` for your app. Create a user that can only reach its own databases:

```sql
CREATE DATABASE my_app CHARACTER SET utf8mb4;
CREATE DATABASE my_app_test CHARACTER SET utf8mb4;
CREATE USER 'my_app'@'localhost' IDENTIFIED BY 'a-long-random-password';
GRANT ALL PRIVILEGES ON my_app.* TO 'my_app'@'localhost';
GRANT ALL PRIVILEGES ON my_app_test.* TO 'my_app'@'localhost';
```

Run it in the `mysql` shell (`mysql -u root -p`; on Ubuntu `sudo mysql`, because root signs in through the system account there), then:

```bash title=".env"
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=my_app
DB_TEST_DATABASE=my_app_test
DB_USERNAME=my_app
DB_PASSWORD=a-long-random-password
```

`localhost` in `CREATE USER` matches connections from the same computer. If the app runs elsewhere, use its address, or `'%'` for any host (only behind a firewall).

### A normal PostgreSQL install

**Windows:** the PostgreSQL installer asks for a password for the `postgres` user and installs a service. **macOS:** `brew install postgresql@17`, then `brew services start postgresql@17`. **Linux:** `sudo apt install postgresql`, then `sudo -u postgres psql` opens a shell as the `postgres` user.

Then create the two roles and the databases, as in [PostgreSQL: two database users](#postgresql-two-database-users) below. **Don't connect the app as `postgres`**: it's a superuser, and a superuser switches off the protection between teams.

### Postgres.app (macOS)

1. Open Postgres.app and click **Initialize** (the first time), then **Start**.
2. It listens on port `5432`, and its first user has **your macOS user name** and no password.
3. Open a shell with `psql` (Postgres.app's "Open psql" button, or after adding its `bin` folder to your `PATH`) and create the two roles and databases below.

That first user is a **superuser**. Use it only to create the roles; the app connects as the app role.

### A remote or cloud database (with SSL)

Cloud providers (AWS RDS, Azure, Google Cloud SQL, DigitalOcean, Neon, PlanetScale and others) give you a host name, a port, a user, a password, and often a certificate. Their connections should be **encrypted**, so set an SSL mode:

```bash title=".env"
DB_CONNECTION=pgsql
DB_HOST=my-app.abc123.eu-west-1.rds.amazonaws.com
DB_PORT=5432
DB_DATABASE=my_app
DB_USERNAME=my_app_app
DB_PASSWORD=the-password-from-your-provider
DB_SSLMODE=verify-full
DB_SSL_CA=storage/certs/rds-ca.pem
```

Or, if your provider gives you one connection string:

```bash title=".env"
DB_URL=postgresql://my_app_app:<password>@my-app.abc123.eu-west-1.rds.amazonaws.com:5432/my_app?sslmode=verify-full
DB_SSL_CA=storage/certs/rds-ca.pem
```

| `DB_SSLMODE` | Encrypted | Checks the server is who it says | Use it for |
|---|---|---|---|
| `disable` | No | No | A server on your own computer |
| `prefer` | If the server offers it | No | Local servers that may or may not have SSL |
| `require` | Yes | No | A private network you trust |
| `verify-ca` | Yes | The certificate is signed by `DB_SSL_CA` | Cloud databases |
| `verify-full` | Yes | `verify-ca`, plus the host name matches | Cloud databases (best) |

Keep the certificate file out of git if your provider says it's private (most CA files are public). Allow your computer's IP address in the provider's firewall or "trusted sources", or the connection times out.

## Creating the databases by hand

The installer creates the development database and the **test database** (`DB_TEST_DATABASE`, used by `npm test` so tests never touch your local data) if your user has the rights. If it hasn't, it prints the SQL for you to run. Here it is for each engine.

**MySQL and MariaDB:**

```sql
CREATE DATABASE my_app CHARACTER SET utf8mb4;
CREATE DATABASE my_app_test CHARACTER SET utf8mb4;
```

**PostgreSQL** (with the owner role from the next section):

```sql
CREATE DATABASE my_app OWNER my_app_owner;
CREATE DATABASE my_app_test OWNER my_app_owner;
```

**SQLite:** nothing to create. `npm run setup` creates the files (`database/database.sqlite` and the test file).

`utf8mb4` is full Unicode, so emoji and every alphabet are stored correctly; older MySQL defaults (`utf8`, `latin1`) can't store them.

### PostgreSQL: two database users

On PostgreSQL, Strutvane uses two database **roles** (users):

- **migrations** run as the **owner** role (`DB_MIGRATION_USERNAME`), which may create and change tables;
- **the app** connects as a plain role (`DB_USERNAME`) that can read and write rows but can't change tables or switch off row-level security.

**Why it matters.** Row-level security (RLS) is the database rule that hides other teams' rows (see [Multi-tenancy](../tenancy/)). PostgreSQL **always skips** that rule for a **superuser** (like `postgres`, or Postgres.app's first user) and for a role with `BYPASSRLS`, and a table's **owner** can switch it off. So if the app connected as one of those, the second wall between teams would silently be gone. With Docker, the installer creates both roles and generates both passwords. Without Docker, it creates them when your account may create roles; otherwise it prints this SQL for you to run as a superuser:

```sql
-- 1. The two roles. Replace the passwords with long random ones.
CREATE ROLE my_app_owner LOGIN PASSWORD 'owner-password';
CREATE ROLE my_app_app LOGIN PASSWORD 'app-password' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

-- 2. The databases belong to the owner.
CREATE DATABASE my_app OWNER my_app_owner;
CREATE DATABASE my_app_test OWNER my_app_owner;

-- 3. In each database (\c my_app, then again after \c my_app_test):
--    the app role may use the tables the owner creates, and nothing more.
GRANT CONNECT ON DATABASE my_app TO my_app_app;
GRANT USAGE ON SCHEMA public TO my_app_app;
ALTER DEFAULT PRIVILEGES FOR ROLE my_app_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO my_app_app;
ALTER DEFAULT PRIVILEGES FOR ROLE my_app_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO my_app_app;
```

(In the test database, write `GRANT CONNECT ON DATABASE my_app_test`.) Then:

```bash title=".env"
DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5432
DB_DATABASE=my_app
DB_TEST_DATABASE=my_app_test
DB_USERNAME=my_app_app
DB_PASSWORD=app-password
DB_MIGRATION_USERNAME=my_app_owner
DB_MIGRATION_PASSWORD=owner-password
```

**What you'll see** if the app still connects as a superuser: `node strut security:check` reports a `database-role` finding (the runtime role is a superuser, has `BYPASSRLS` or owns a team table), and keeps reporting it until you switch to the app role. In production that stops the app from starting, unless you opt out on purpose with `DB_UNSAFE_PRIVILEGED_ROLE`.


## MySQL 8 without TLS

MySQL needs the `mysql2` driver **3.27 or newer**; since framework 0.5.9 that's the lowest release the framework accepts, because older ones have a security advisory. New apps get `mysql2` `^3.27.0`. On an older app:

```bash
npm install mysql2@^3.27.0
```

MySQL 8's default sign-in (`caching_sha2_password`) needs the server's **public key** for a full sign-in: after the server restarts, for a new account, and for every wrong password. Since `mysql2` 3.26, the driver no longer asks the server for that key over a connection without TLS (encryption). So a plain connection can fail to sign in even with the right password:

```text
The MySQL server at 127.0.0.1:3306 needs its RSA public key to sign in user "my_app", and the connection has no TLS: …
```

The code is `database_public_key_required` (exit code 5). Fix it in `.env` with one of these, best first:

| Setting | When to use it |
|---|---|
| `DB_SSLMODE=verify-full` (with `DB_SSL_CA` for a private certificate authority) | Any server, especially one on another machine. `DB_SSLMODE=require` also signs in, but doesn't check the server's certificate |
| `DB_SERVER_PUBLIC_KEY=/path/to/public_key.pem` | A server without TLS whose key you pin: the server's `public_key.pem`, or the value of `SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key'` saved as a file. It must be an RSA public key of at most 16 KiB, never a private key |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` | Only for a server on your own computer or a network you trust: lets the driver ask the server for its key. `node strut security:check` fails when it's on for a plain connection to another machine |

All three apply to MySQL and MariaDB only, are read from `.env` only, and work per connection (`DB_<NAME>_SERVER_PUBLIC_KEY`). A socket (`DB_SOCKET`) isn't affected. In Docker mode, new MySQL apps (installer 0.5.8) connect with `DB_SSLMODE=require`, because the MySQL container serves its own TLS.

A MySQL or MariaDB `DB_URL` may carry only `connectTimeout`, `socketPath` and the TLS mode as parameters; anything else (`charset`, `timezone`, …) is refused with the parameter named. The framework already sets the character set and time zone on every connection.

## MariaDB and MySQL: the differences

MariaDB started as a copy of MySQL and is still very close, so the same migrations and queries work on both. Strutvane detects which one it's talking to from the server's version and adapts its SQL. The differences you might notice:

| | MySQL 8.4 | MariaDB 11 |
|---|---|---|
| Reading back a new row | No `RETURNING`: Strutvane reads the row again by its id | `RETURNING` on inserts: one query fewer |
| `t.json()` columns | A real `JSON` type | Stored as text with a JSON check; works the same through Strutvane |
| Enum `CHECK` constraints | Enforced (8.0.16+) | Enforced |
| Default sorting rules for text (collations) | `utf8mb4_0900_ai_ci` | Different names; Strutvane picks the right ones in the tables it creates |
| Tools that ship it | MySQL Installer, Homebrew, Laragon, MAMP | XAMPP, WAMP (optional), many Linux distributions |

In both, schema changes can't be rolled back, so a migration that fails halfway can leave some steps applied (see [Migrations](../migrations/#when-a-migration-fails)).

The table describes MariaDB 11 in general terms (2026-11); check your version's notes for details.

## With Docker

If you'd rather not install a database at all, answer **with Docker** in the installer. It adds a database container, generates its passwords, and sets `DB_HOST=db`.

| | With Docker | Your own server |
|---|---|---|
| Where the database runs | In a `db` container | XAMPP, WAMP, MAMP, Laragon, Postgres.app, a normal install, or the cloud |
| `DB_HOST` | `db` | `127.0.0.1`, a socket, or the remote host |
| Passwords | **Generated** by the installer, stored only in `.env` | Yours (empty is allowed locally, with a warning) |
| Start it | `docker compose --env-file .env -f docker/compose.yaml up -d` | The tool's control panel, or the system service |
| Connect a GUI client | `127.0.0.1` and `FORWARD_DB_PORT` | `DB_HOST` and `DB_PORT` |
| Where `node strut migrate` runs | Inside the app container | On your computer |

See [Docker](../docker/) for the containers themselves. If Docker isn't installed or isn't running, the installer offers, in this order: use your own database server, start Docker, or SQLite.

## Windows, macOS and Linux

`.env`, the commands and the paths are the same on every system. SQLite paths in `.env` use forward slashes (`database/database.sqlite`) on Windows too. `DB_SOCKET` only exists on macOS and Linux; on Windows, use host and port. A database service must be **running** before `node strut migrate`: on Windows check the Services app (or the tool's control panel), on macOS `brew services list`, on Linux `systemctl status mysql` (or `mariadb`, `postgresql`).

## MySQL and MariaDB: strict and UTC

Every MySQL or MariaDB connection Strutvane opens is set up the same way, so they behave like the other databases:

- a **strict mode**: a value that doesn't fit (text too long, a bad date) is an error, never silently cut;
- **UTC** as the time zone, so dates mean the same thing on every server;
- full Unicode (`utf8mb4`).

You don't configure any of this, and nothing needs changing on your server.

## How Strutvane talks to the database

When your app starts, the framework opens one **connection** (a pool of sessions to the database, shared by all requests) from `config/database.ts` and hands it to the ORM. Every model, query and command uses it. Importing a model never opens a database; the connection is used only when a query runs.

Queries go through three layers:

1. the **query builder** turns `Post.query().where('status', 'draft')` into a plain description of the query;
2. a **grammar** (one per database) turns it into SQL with placeholders (`?` on MySQL and SQLite, `$1` on PostgreSQL);
3. the **connection** sends the SQL and the values **separately**.

Because values never become part of the SQL text, **SQL injection is impossible by construction**. Before any SQL runs, a check also makes sure no query can reach another team's rows (see [Multi-tenancy](../tenancy/)).

## Running your own SQL

Use the ORM for everyday work. For the rare query it can't express (a report with a window function, a database-specific feature), write SQL with the `sql` tag:

```ts title="app/http/controllers/stats.controller.ts (excerpt)"
import { defaultConnection, sql } from '@strutvane/framework/database'

const since = new Date('2026-11-01T00:00:00Z')
const { rows } = await defaultConnection().run(
  sql`SELECT ${sql.id('status')}, COUNT(*) AS total FROM ${sql.id('posts')} WHERE ${sql.id('created_at')} >= ${since} GROUP BY ${sql.id('status')}`,
)
console.log(rows)
```

**What you'll see** (on MySQL; PostgreSQL returns `COUNT(*)` as text, `'3'`):

```text
[ { status: 'draft', total: 3 }, { status: 'published', total: 12 } ]
```

How the `sql` tag works:

| You write | It becomes | Why |
|---|---|---|
| `${value}` | a placeholder, with the value sent separately | Values can never become SQL |
| `${sql.id('title')}` | a quoted name: `` `title` `` on MySQL, `"title"` elsewhere | Names are checked (letters, digits, `_`) and quoted for your database |
| `${otherFragment}` | that fragment's SQL, spliced in | Fragments compose |
| `sql.join([a, b], ' AND ')` | `a AND b` | Build lists of conditions |

There is **no** way to pass a plain string: `sql('SELECT 1')` and `run('SELECT 1')` are refused. That's on purpose; it's the one rule that makes injection impossible.

### Conditions inside a model query

To add one hand-written condition to an ORM query, use `whereRaw` with the same tag:

```ts
import { sql } from '@strutvane/framework/database'
import { Post } from '../models/post.ts'

const longTitles = await Post.query()
  .whereRaw(sql`length(${sql.id('title')}) > ${60}`)
  .get()
```

See [Query Builder](../queries/) for everything else the builder can do.

### Raw SQL and teams

If your app has teams, hand-written SQL that names a team's table is **refused** inside a request, because Strutvane can't check it for the team condition:

```text
TenantScopeMissingError: Refusing to run SQL on "projects": hand-written SQL that names a tenant table cannot be checked for a tenant condition. Tenant data may only be read or written for the active tenant. If this really must cross tenants (a maintenance job), use unsafeWithoutTenancy(reason) or unsafeRaw(reason, …): both are audited.
```

With no team active at all, the same SQL (and `whereRaw`) stops with `tenant_required` instead, so "no team" never means "every team". Migrations, seeders and the `migrate` / `db:seed` commands set up a no-team scope for you. Your own deliberate no-team work runs inside `runWithoutTenant(reason, fn)` from `@strutvane/framework/database`; HTTP requests never inherit it.

Use the ORM for team tables, or, for a deliberate cross-team job, the audited escape hatch described in [ORM: Tenancy](../orm-tenancy/).

## Transactions

A **transaction** groups several changes so they're saved all together or not at all:

```ts
import { transaction } from '@strutvane/framework/database'

await transaction(async () => {
  const post = await Post.forceCreate({ title: 'Launch', author_id: author.id })
  await post.tags().attach([news.id])
})
```

If anything inside throws, every change inside is undone. Nested `transaction()` calls become **savepoints** (an inner transaction that can be undone on its own). The full guide is [Transactions](../orm-transactions/).

On MySQL and MariaDB, a deadlock or lock wait timeout ends the **whole** transaction, savepoints included. Since framework 0.5.9 you get the server's own error in that case, every later statement in that transaction is refused with `transaction_rolled_back`, and the outermost `transaction()` rolls back and throws the original error, even if your code caught it. So retry the whole transaction, never only the inner part.

## Seeing every query

To see each query with its time, for example while hunting a slow page, listen on the connection:

```ts title="app/providers/app.provider.ts (excerpt)"
import { defaultConnection } from '@strutvane/framework/database'

const stop = defaultConnection().onQuery((event) => {
  console.log(`${event.durationMs.toFixed(1)} ms  ${event.sql}`)
})
// later, to stop listening:
stop()
```

**What you'll see:**

```text
0.4 ms  SELECT `posts`.* FROM `posts` WHERE `posts`.`deleted_at` IS NULL ORDER BY `posts`.`created_at` DESC LIMIT ?
```

`event.params` holds the values too. In a real app, log them through the logger, which hides secrets (see [Logging](../logging/)), never with `console.log` in production.

Each event also says **when** the statement was sent and **which connection** ran it (since framework 0.7.0):

| Field | What it holds |
|---|---|
| `sql`, `params` | the statement and its values as sent (redact the values before you store them) |
| `durationMs` | how long it took |
| `startedAt` | when it was sent, in milliseconds since 1970; `startedAt + durationMs` is when it ended. Always real time, never the test clock |
| `connection` | the connection's name: `default` for `DB_*`, or the name of one of [several databases](#several-databases) (also during `migrate --database` and `db:seed`) |

A listener that throws (or, since 0.7.1, an `async` listener that rejects) no longer fails the statement, which has already run. It's reported once as a process warning, `STRUTVANE_QUERY_LISTENER_FAILED`, naming only the error's class, so the values it saw never reach the terminal.

If your tests build query events by hand, add `startedAt` and `connection`: both are required since 0.7.0.

## Several databases

Some apps need a second database: a read-only reporting copy, or an old system you import from. Name each extra one in `config/database.ts`, and give it its own `DB_<NAME>_*` keys in `.env`:

```ts title="config/database.ts"
// the rest of the file is unchanged
connections: {
  reports: { driver: 'pgsql' },
},
```

```bash title=".env"
DB_REPORTS_HOST=reports.internal
DB_REPORTS_DATABASE=reporting
DB_REPORTS_USERNAME=reader
DB_REPORTS_PASSWORD=a-long-random-password
```

Then use it with `db.connection('reports')`, a model's `connection: 'reports'` option, or `node strut migrate --database=reports`. Under `APP_ENV=testing` each one uses its own test database too (`DB_REPORTS_TEST_DATABASE`).

## The test database

Tests should never touch the data you work with. So when `APP_ENV=testing`, every connection uses its **test database**: `test_database` in `config/database.ts`, which reads `DB_TEST_DATABASE` from `.env`. The database commands follow the same rule:

```bash
APP_ENV=testing node strut migrate
```

**What you'll see:** the migrations run on `my_app_test`, and your development database stays as it was.

Strutvane fails closed here. If the test database is missing, is the same as `DB_DATABASE`, or a `DB_URL` that names its own database would win over it, the destructive commands (`migrate:fresh`, `migrate:reset`, `migrate:refresh`, `migrate:rollback`) refuse with `test_database_required` and change nothing. `migrate`, `migrate:status` and `db:seed` carry on with the database the app itself would use, and say so. See [Database Testing](../database-testing/).

## Database commands

| Command | What it does |
|---|---|
| `node strut migrate` and friends | Run, check and undo migrations. See [Migrations](../migrations/#the-commands-at-a-glance) |
| `node strut db:seed` | Run the seeders. See [Seeding](../seeding/) |
| `node strut models` | Every model, its table and its policy |
| `node strut security:check` | Deployment checks, including the PostgreSQL roles and row-level security |
| `node strut db:shell` | In Docker mode, the database's own shell with your `.env` settings (see [CLI Reference](../cli-reference/#dbshell)) |
| `node strut services:up`, `services:down`, `services:status`, `services:logs` | The Docker services, in Docker mode (see [CLI Reference](../cli-reference/#servicesup)) |

:::caution[Not yet available]
`db:show`, `db:table` and `db:monitor` aren't built yet. `db:shell` without Docker, `db:backup`, `db:restore`, `db:pull`, `db:studio`, `db:wipe` and `migrate:squash` are planned: since framework 0.6.1 `node strut list` hides them, and running one answers `framework_command_planned`.
:::

## Coming later

| Feature | Status |
|---|---|
| Read and write hosts (`read` / `write` in `config/database.ts`) | Not yet available |
| Redis | The `@strutvane/redis` add-on (see [Redis](../redis/)) |
| MongoDB and other non-SQL databases | Not planned: Strutvane focuses on relational databases |

## Time limits and cancelled queries

Since 0.5, every statement gets a time limit on the database server, so one runaway query can't hold a connection forever: 5 seconds by default, set with `DB_STATEMENT_TIMEOUT_MS` in `.env` (`0` means no limit, and the app warns about that at start-up). A query can ask for its own limit with `timeout(ms)`, or be cancelled with `withSignal(signal)`; see [Giving a query a time limit](../orm-querying/#giving-a-query-a-time-limit).

```ini title=".env (excerpt)"
DB_STATEMENT_TIMEOUT_MS=5000
DB_QUERY_CANCEL=false
```

A cancelled or timed-out query fails with `query_aborted` or `query_timed_out` (a 503 if it reaches the client), and is never retried for you. With `DB_QUERY_CANCEL=true`, Strutvane also asks the server to stop the statement at once (a PostgreSQL cancel request, or MySQL and MariaDB `KILL QUERY`). Keep that off behind a connection pooler such as PgBouncer until you've tried it there. The other keys (`DB_MAX_CANCELS`, `DB_CLIENT_CHECK_INTERVAL_MS`, `DB_RELEASE_CEILING_MS`) are on [Configuration](../configuration/#database).

## When the database is busy

A database that is briefly busy or unreachable (all connections in use, a timeout, a lost connection, a deadlock) answers **503** with `Retry-After: 2` and the code `service_unavailable`, never a bare 500. That tells API clients "try again in a moment", which is exactly what works. The driver's own message goes only to your server log. Real bugs and setup mistakes (a syntax error, missing permissions, an unknown host) stay 500, so they don't hide.

## Common mistakes

### Connection errors at a glance

The exact wording comes from the database driver; these are the messages you'll meet most, and what each one means. If you see one of them, don't worry: it's almost always a setting, not a bug.

| You see | It means | Fix |
|---|---|---|
| `connect ECONNREFUSED 127.0.0.1:3306` | Nothing is listening there: the server isn't running, or it's on another port | Start the server (the XAMPP/WAMP/MAMP/Laragon control panel, the system service, or `docker compose … up -d` with Docker); check `DB_PORT` (MAMP uses `8889`) |
| `Access denied for user 'root'@'localhost'` (MySQL, MariaDB) | Wrong user name or password, or the user may not connect from this host | Fix `DB_USERNAME` / `DB_PASSWORD`; XAMPP and Laragon use `root` with an **empty** password, MAMP `root` / `root` |
| `password authentication failed for user "my_app_app"` (PostgreSQL) | Wrong password, or the role doesn't exist | Fix `DB_PASSWORD`, or create the role (see [two database users](#postgresql-two-database-users)) |
| `Unknown database 'my_app'` / `database "my_app" does not exist` | The server is fine, the database isn't there | Create it (see [Creating the databases by hand](#creating-the-databases-by-hand)) or let `npm run setup` do it; with WAMP, check you're on the right engine's port |
| `getaddrinfo ENOTFOUND db.example.com` | The host name doesn't exist (a typo, or `db` outside Docker) | Fix `DB_HOST`; `db` only works inside Docker |
| `ETIMEDOUT` | A firewall drops the connection (typical for cloud databases) | Allow your IP in the provider's firewall or "trusted sources" |
| `Host '192.168.1.20' is not allowed to connect to this MySQL server` | The user exists only for `localhost` | `CREATE USER 'my_app'@'%' …` or the app's exact address, then `GRANT` again |
| `no pg_hba.conf entry for host … no encryption` | The server only accepts encrypted connections | Set `DB_SSLMODE=require` (or `verify-full` with `DB_SSL_CA`) |
| `self-signed certificate in certificate chain` / `unable to verify the first certificate` | Encryption is on, but the server's certificate can't be checked | Download your provider's CA file and set `DB_SSL_CA`; use `require` only on a network you trust |
| `The server does not support SSL connections` | You asked for SSL on a server without it (most local servers) | `DB_SSLMODE=disable` or `prefer` for local servers |
| `connect ENOENT /Applications/MAMP/tmp/mysql/mysql.sock` | The socket file isn't there (server stopped, or another path) | Start the server, or remove `DB_SOCKET` and use host and port |
| a `database-role` finding from `security:check` | PostgreSQL: the app connects as a superuser, a `BYPASSRLS` role or a table owner | Connect as the app role (see [two database users](#postgresql-two-database-users)) |

### `migrate` says "database_permission_denied"

The database accepted the login, but refused something a command needs: creating a table, changing one, or even connecting to the database. Since framework 0.5.6, `migrate`, `migrate:*` and `db:seed` say what to do (exit code `5`) instead of "Unexpected error … report the bug". On MySQL, for the app's own account, something like this:

```text
MySQL refused the role "my_app" on database "my_app": CREATE command denied to user 'my_app'@'localhost' for table 'posts'
→ Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example). Or, to let the app's own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `my\_app`.* TO 'my_app'@'localhost';
```

**Why:** the code is `database_permission_denied`. The account in `.env` is missing a `GRANT`. It's a setting on the database server, not a bug in your app. (`\_` in the database name is on purpose: in a `GRANT`, `_` would match any letter, so it's escaped to cover exactly this database.)

**Fix:** do one of the two things the hint says:

- **A separate owner account for migrations** (what PostgreSQL always needs, and the safer choice everywhere): set `DB_MIGRATION_USERNAME` and `DB_MIGRATION_PASSWORD` in `.env` to an account that owns the database. The app keeps connecting as `DB_USERNAME`.
- **Or grant the rights** by running the printed statement as an account that may grant them (`root`, or `postgres` on PostgreSQL), then run the command again.

On PostgreSQL, when the app's own role was refused, the hint leads with `DB_MIGRATION_USERNAME`, and only ever offers the app's role `GRANT CONNECT ON DATABASE …`: the role the app runs as must own nothing, so row-level security keeps applying to it. When the migration role was refused, it prints the `GRANT USAGE, CREATE ON SCHEMA …` (PostgreSQL 15 and later give a new role no `CREATE` there) or `ALTER TABLE … OWNER TO …` that role needs.

**For tools and scripts:** since framework 0.5.8, `--json` lists the statements too. `data.grants` holds one complete statement per entry (`[]` when there is nothing safe to write; the hint then says what to do in words), and `data.grantsFor` is `runtime` (the app's own account, `DB_USERNAME`) or `migration` (the owner account of `DB_MIGRATION_*`). Show them one per line, **with the hint**, never alone: the hint says who runs them.

### `migrate` says "database_unreachable" or "database_login_failed"

Since framework 0.5.8, `migrate`, `migrate:*` and `db:seed` name these two failures instead of "Unexpected error … report the bug", and exit with code `5`. For a refused login on MySQL, something like this:

```text
The MySQL server at 127.0.0.1:3306 refused the login for user "my_app": ER_ACCESS_DENIED_ERROR (errno 1045)
→ Check the user name and password in DB_USERNAME / DB_PASSWORD in .env (the account must exist on the server and be allowed to sign in from this machine), then run the command again.
```

**Why:**

- `database_unreachable`: the server didn't answer (a refused or reset connection, an unknown host, a timeout, a PostgreSQL server that is still starting). On SQLite it means the file can't be opened (its folder is missing, the path is a folder, no permission), isn't a SQLite database, or can't be written. A SQLite file that doesn't exist yet, in a folder that does, isn't an error: SQLite creates it.
- `database_login_failed`: the server refused the login (PostgreSQL `28P01` and `28000`; MySQL and MariaDB errno 1045 and 1698). SQLite never reports it.

The message names the engine, where the command connected (host and port, socket or file) and the user; the hint names the `.env` keys to check. Neither prints a password, `DB_URL` or connection string. For a refused login only the driver's error code is shown, never its text.

**Fix:** start the database server, or correct the keys the hint names (see [Connection errors at a glance](#connection-errors-at-a-glance)), then run the command again. With `--json`, `data` is `{ code, engine, where, keys }` (plus `user` for a refused login), so a script can tell the two apart. A database that doesn't exist yet has its own code since framework 0.5.9: see below.

### `migrate` says "database_missing"

Something like this:

```text
The PostgreSQL server at 127.0.0.1:5432 has no database my_app: database "my_app" does not exist
→ Create it as a database administrator (the app never creates databases): CREATE DATABASE "my_app"; Or point DB_DATABASE in .env at a database that exists. Then run the command again.
```

**Why:** the server answered, but the database named in `.env` doesn't exist (PostgreSQL `3D000`, MySQL and MariaDB errno 1049). The exit code is `5`. The app never creates databases itself, so a typo in `DB_DATABASE` can't quietly create a second, empty one.

**Fix:** run the printed statement as a database administrator (see [Creating the databases by hand](#creating-the-databases-by-hand)), or correct the key the hint names (`DB_DATABASE`, `DB_URL` or `DB_MIGRATION_URL`). With `--json`, `data.statements` holds that one statement, or `[]` when the name can't be written safely.

### "APP_ENV is testing, but DB_TEST_DATABASE is not set"

```text
APP_ENV is testing, but DB_TEST_DATABASE is not set, so `node strut migrate:fresh` uses the development database (my_app).
```

**Why:** the code is `test_database_required`. Under `APP_ENV=testing` the commands want a database of their own, so a test run can't wipe your local data.

**Fix:** set one in `.env`, and create it:

```bash title=".env"
DB_TEST_DATABASE=my_app_test
```

### `DB_HOST=db` works in the app but not in my GUI client

**Why:** `db` is the container's name, which only other containers know. Your computer reaches the database through a forwarded port.

**Fix:** in TablePlus or DBeaver, use host `127.0.0.1` and the port in `FORWARD_DB_PORT`.

### "No database connection is set yet"

```text
OrmUsageError: No database connection is set yet. Inside an application, models use the connection from config/database.ts and DB_* in .env; outside one (a script), call useConnection(connection) first.
```

**Why:** a model was used before the app booted, for example from a stand-alone script that imports a model directly.

**Fix:** run scripts as `node strut` commands (see [Console Commands](../strut-console/)), which boot the app first, instead of `node my-script.ts`.

### "sql must be used as a tagged template"

```text
OrmUsageError: sql must be used as a tagged template (sql`...`), never called with a string. Put values in ${…} so they are bound.
```

**Why:** you called `` sql('SELECT …') `` or built the SQL with `+`. Strings could let user input become SQL.

**Fix:** write ``sql`SELECT … WHERE id = ${id}` ``, with every value inside `${…}`.

## Next steps

- [Migrations](../migrations/): create your tables.
- [Query Builder](../queries/): every way to build a query.
- [ORM: Getting Started](../orm/): read and write rows with models.
- [Multi-tenancy](../tenancy/): keep each team's data apart.
