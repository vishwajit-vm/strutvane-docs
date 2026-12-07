---
title: Optimization
description: Make your app start faster in production with `node strut optimize` and the cache commands (config, routes, events, the application cache, generated files, queues, the scheduler, logs and storage). What each one builds or clears, where the caches live, why they're encrypted, when to run them, and what to do when something looks stale.
---

In development, Strutvane reads everything fresh on every start: your config files, your routes, your event listeners. That's exactly what you want while you're changing things. In production nothing changes between deploys, so it's faster to **build those once** and reuse them. **Optimizing** means building these production caches; **clearing** means throwing them away so everything is read fresh again.

One command builds them all, and one clears them all:

```bash
node strut optimize          # on the server, after each deploy
node strut optimize:clear    # back to "read everything fresh"
```

:::tip[In short]
Run `node strut optimize` on the server after each deploy, and `node strut queue:restart` so workers pick up the new code. Don't build the caches on your own computer: they'd hide your `.env` and route changes.
:::

:::caution[What exists, and when]
- **In 0.4:** `optimize`, `optimize:clear`, `config:cache`/`config:clear`, `route:cache`/`route:clear`, `event:cache`/`event:clear`/`event:list`, `cache:clear`, `cache:forget`, `cache:prune-stale`, `sync`, `log:clear`, `storage:link`, and the queue and scheduler commands.
- **Not yet available:** a command that clears the UI build and Vite's cache, a command that removes unfinished uploads, faster loading of `node strut` commands, and a cluster mode that uses every CPU core.
:::

## The smallest example

After deploying a new version to your server:

```bash
node strut optimize
```

**What you'll see:**

```text
  ✔ Cached: configuration, 15 routes, 2 listeners.
```

To undo it (for example while you debug on the server):

```bash
node strut optimize:clear
```

```text
  ✔ Configuration cache cleared (bootstrap/cache/config.json).
  ✔ Route cache cleared (bootstrap/cache/routes.json).
  ✔ Event cache cleared (bootstrap/cache/events.json).
```

`optimize:clear` removes only these start-up caches. The application cache (what your code stored with `Cache`) is separate: clear it with `node strut cache:clear`.

## Why it's fast without caches too

Strutvane already does a lot of work once, at start-up, instead of on every request:

- **Config** is read, checked and frozen once when the app boots. A typo in `.env` stops the start, not a request.
- **Routes** are compiled once, and every route is checked (middleware names, bindings, policies) before the first request.
- **Controllers and middleware** are built fresh per request. That's cheap, and it keeps one request from leaking state into the next.

Node runs your app as a long-lived process, so the app boots once per process, not once per request. The caches matter most for **start-up time** (many servers, short-lived containers, `node strut` commands) rather than for each request.

## Where the caches live, and why they're encrypted

| Cache | File | Built by |
|---|---|---|
| Configuration | `bootstrap/cache/config.json` | `config:cache` |
| Route table | `bootstrap/cache/routes.json` | `route:cache` |
| Event listeners | `bootstrap/cache/events.json` | `event:cache` |

`bootstrap/cache/` is git-ignored, because caches belong to one deployment. Each file is **encrypted and authenticated** with a subkey of your `APP_KEY` (a key derived from it for this one job), and stamped with the key it was made with and a **fingerprint of your code**. The config cache holds every secret your config reads (database passwords, API keys), so a copied `bootstrap/cache` is useless without the key.

A cache is **ignored** (and your app reads everything fresh) with a warning in the log when:

| Reason | Warning |
|---|---|
| It was built with a different `APP_KEY` (copied from another server, or the key was rotated) | `Ignoring bootstrap/cache/config.json: it was built with a different APP_KEY. Run \`node strut config:cache\` (or \`node strut optimize\`) again.` |
| It was built from another version of your code (a deploy that forgot `optimize`) | `… it was built from another version of the code. …` |
| It was edited, truncated or damaged | `… it was changed after it was written. …` |
| Your routes changed since it was built | `Ignoring bootstrap/cache/routes.json: the routes changed since it was built. Run \`node strut route:cache\` again.` |

So a stale cache can make the app slower to start, but never wrong.

## Every command

| Command | Builds or clears | Run it |
|---|---|---|
| `optimize` / `optimize:clear` | Config, routes and events in one go / those three caches | after each deploy / when debugging on a server |
| `config:cache` / `config:clear` | The configuration snapshot | part of `optimize` |
| `route:cache` / `route:clear` | The checked route table (boot can then skip the route checks) | part of `optimize` |
| `event:cache` / `event:clear` / `event:list` | The listeners found in `app/listeners` | part of `optimize`; `event:list` to see them |
| `cache:clear [--store=<name>]` / `cache:forget <key>` | The application cache (what your code stored) | when cached data is wrong or stale |
| `cache:prune-stale` | Expired entries of the file and database cache stores | daily, from the scheduler |
| `sync` | The generated files in `.strutvane/`, from your migrations | when generated files are missing or stale |
| `queue:restart` / `queue:clear` / `queue:retry <id\|all>` / `queue:flush` | Queue workers and jobs | after each deploy (`queue:restart`) |
| `schedule:list` / `schedule:run` / `schedule:work` | The scheduler | `schedule:run` every minute from cron |
| `log:clear` | Local log files | when `storage/logs/` grows too big on your machine |
| `storage:link` | The link from `public/storage` to the public disk | once per server, if a web server serves `public/` |

### `config:cache`: the config snapshot

```bash
node strut config:cache
```

```text
  ✔ Configuration cached (bootstrap/cache/config.json, encrypted with an APP_KEY subkey).
```

This builds every `config/*.ts` file from the environment once and saves the result, so the next start reads one snapshot instead of working through each file.

**Watch out:** after `config:cache`, changing `.env` does nothing until you run it again (or `config:clear`), because the snapshot holds the old values. That's also why you don't run it on your development machine.

### `route:cache`: the route table

```bash
node strut route:cache
```

```text
  ✔ 15 routes cached (bootstrap/cache/routes.json, encrypted with an APP_KEY subkey).
```

This saves the compiled, **already checked** route table, so start-up can skip compiling and checking every route. It's only used when your live routes match it exactly; otherwise it's ignored with a warning, and the routes are checked as usual.

### `event:cache` and `event:list`: listeners

```bash
node strut event:cache
node strut event:list
```

```text
  ✔ 2 listeners cached (bootstrap/cache/events.json, encrypted with an APP_KEY subkey).
```

Listeners are found in the `*.listener.ts` files in `app/listeners/`, and each one is only imported when its event fires. `event:list` prints a table of each event and its listeners (or `No listeners. Add a *.listener.ts file in app/listeners.`). See [Events](../events/).

### `cache:clear` and `cache:forget`: the application cache

```bash
node strut cache:clear                    # everything in the default store
node strut cache:clear --store=file       # one store
node strut cache:forget dashboard:stats   # one key
```

```text
  ✔ Application cache cleared (the "database" store).
  ✔ Removed "dashboard:stats" from the "database" store.
```

This clears what **your code** stored in the cache (for example, expensive dashboard numbers). It's different from the start-up caches above. With teams, add `--tenant=<id>` to clear one team's entries. See [Cache](../cache/).

### `sync`: the generated files

```bash
node strut sync
```

```text
  ✔ .strutvane/ is up to date.
```

This regenerates every machine-owned file in `.strutvane/` (types, `resources.json`, the schema and SQL) from your migrations, without touching the database. `migrate` does this for you; use `sync` after resolving a merge conflict in generated files. Files you own are never overwritten.

### `queue:restart`: after every deploy

Queue workers are long-running processes, so they keep running your **old** code after a deploy until they restart:

```bash
node strut queue:restart
```

Each worker finishes its current job, then exits, and your process manager starts it again with the new code. See [Queues](../queues/).

### The scheduler

```bash
node strut schedule:list    # what runs when
node strut schedule:work    # development: run the scheduler in the foreground
node strut schedule:run     # production: run from cron every minute
```

See [Task Scheduling](../scheduling/).

### `storage:link`

```bash
node strut storage:link
```

```text
  ✔ public/storage → storage/app/public (created)
```

The app already serves public files itself. You only need this link when a web server or a CDN serves your `public/` folder. See [File Storage](../storage/).

## A deploy routine

```bash
npm ci                          # exact versions from package-lock.json
npm run build                   # compiled server and UI in build/
node strut migrate --force      # production asks for confirmation unless --force
node strut optimize             # build the production caches
node strut queue:restart        # workers pick up the new code
npm start                       # or let your process manager restart the app
```

On a platform that runs several copies of your app, run `migrate` with `--isolated`, so only one copy migrates while the others wait. When a deploy needs downtime, wrap it in [maintenance mode](../maintenance-mode/). See [Deployment](../deployment/).

## Development, production and Docker

| | Development | Production |
|---|---|---|
| Caches | Don't build them: you'd see stale config and routes | `node strut optimize` after each deploy |
| `.env` changes | Picked up on the next start | Need `config:cache` again (or `config:clear`) |
| Where commands run | With Docker, inside the `app` container (forwarded for you) | On the server, or in your container's start step |

In a production **Docker image**, run `node strut optimize` when the container starts, not while building the image. The config snapshot needs the real environment variables and `APP_KEY`, and those only exist when the container runs.

## Faster processes

- **The framework ships compiled JavaScript.** Your app's own files can stay TypeScript (Node strips the types), but `@strutvane/framework` is published as JavaScript, because Node won't strip types inside `node_modules`.
- **JSON logs** in production (`LOG_FORMAT=json`), which log tools read without parsing text. See [Logging](../logging/).
- **Several processes per server.** Node runs your code on one CPU core per process. A cluster mode that uses every core is planned for 1.0. Until then, your process manager or platform can start one copy per core.

## Common mistakes

### I changed `.env` on the server and nothing happened

**Why:** you ran `config:cache` (or `optimize`) earlier, so the app reads the snapshot, not `.env`.
**Fix:** rebuild the snapshot with the new values:

```bash
node strut config:cache
```

### The log says "Ignoring bootstrap/cache/…"

```text
Ignoring bootstrap/cache/config.json: it was built with a different APP_KEY. Run `node strut config:cache` (or `node strut optimize`) again.
```

**Why:** the cache was built with another `APP_KEY`, from other code, or was changed by hand. Don't worry: the app ignored it and read everything fresh, so it's working, only slower to start.
**Fix:** build the caches again on this server, after the deploy:

```bash
node strut optimize
```

### I ran `optimize` on my laptop and now my `.env` changes don't show

**Why:** the caches are meant for production; in development they hide your edits.
**Fix:**

```bash
node strut optimize:clear
```

### Cached data is still old after `optimize:clear`

**Why:** `optimize:clear` removes the start-up caches only. What your code stored with `Cache` lives in the application cache.
**Fix:**

```bash
node strut cache:clear
```

### Queue jobs still run the old code after a deploy

**Why:** workers are long-running and loaded the old code when they started.
**Fix:** add this to your deploy steps:

```bash
node strut queue:restart
```

### TypeScript errors about missing types after `git pull`

**Why:** the generated files in `.strutvane/` don't match the migrations you pulled.
**Fix:** run `migrate` if there are new migrations, or `sync` to regenerate without touching the database:

```bash
node strut sync
```

## Next steps

- [Deployment](../deployment/): building and running in production.
- [Maintenance Mode](../maintenance-mode/): pause the app during a risky deploy.
- [CLI Reference](../cli-reference/): every command and option.
- [Configuration](../configuration/): how config and `.env` work.
