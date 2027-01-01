---
title: "Deployment"
description: "Put your app on a real server: build it, set production settings, migrate safely, run it on any Node host or as a Docker image, check health with /up, shut down gracefully, and go through a production checklist before launch."
---

**Deploying** means taking the app that runs on your laptop and running it on a server where your users can reach it. With Strutvane that's four steps: **build** the app, give the server its **settings** (environment variables), **migrate** the database, and **start** it with `node strut start`. This page walks through each, for a plain Node host and for a Docker image, and ends with a checklist to go through before launch.

:::tip[In short]
On the server: `npm ci --ignore-scripts`, `node strut build`, `node strut migrate --force`, then `npm start`.
Settings come from environment variables, never from an uploaded `.env`.
Point your host's health check at `/up`.
:::

## The smallest example

On any server with Node 24.3 or newer, from a fresh copy of your repository:

```bash
npm ci --ignore-scripts          # exact dependencies from package-lock.json, no install scripts
node strut build                 # checks the app boots and builds the UI into dist/web
node strut migrate --force       # applies new migrations (--force: yes, this is production)
npm start                        # runs node strut start
```

**What you'll see** (something like this):

```text
✔ App boots: 18 route(s)
✔ Web UI built
✔ Migrated 2026_11_14_093000_create_posts_table (batch 3)
✔ Listening on http://0.0.0.0:3000 (APP_ENV=production)
```

Check it's alive:

```bash
curl -i http://your-server:3000/up
```

**What you'll see:**

```text
HTTP/1.1 200 OK
content-type: application/json

{"status":"ok"}
```

Your load balancer or host calls `/up` the same way.

This is the recipe the installer writes to `deploy/README.md` when you pick "Any Node host".

## Step 1: build

```bash
node strut build
```

`node strut build` does two things. First it **boots your app once** (config, providers, routes), so a broken setting or route fails the build instead of the first request. Then it builds the React UI with Vite into `dist/web`, which `node strut start` serves next to the API. An API-only app has no UI to build.

Node runs your TypeScript files directly, so there's no separate compile step for the server. Build on the same Node major version you run in production.

## Step 2: production settings

Settings come from **environment variables**, set in your host's dashboard (or a systemd unit, or your container platform). `.env.example` lists every key your app reads. **Never upload `.env`**, and never put secrets in the image or the repository.

The keys that must change for production:

| Key | Production value | Why |
|---|---|---|
| `APP_ENV` | `production` | turns off developer pages and hints |
| `APP_DEBUG` | `false` | the app **refuses to start** with `APP_DEBUG=true` in production unless you pass `--force-debug` |
| `APP_KEY` | a new key, made with `node strut key:generate --show` (never the development one) | signs and encrypts everything. The same on every server |
| `APP_PREVIOUS_KEYS` | old keys after a rotation | keeps old cookies, tokens and encrypted values working |
| `APP_URL` | `https://app.example.com` | links in mails, `Secure` cookies, HSTS, CSRF origin checks; an address that isn't `https://` stops the start (below) |
| `APP_REQUIRE_HTTPS` | leave it unset | on by default since framework 0.6: the app refuses to start when `APP_URL` isn't `https://`. `false` is the opt-out, only for a proxy that makes the cookies `Secure` itself |
| `APP_HOST` | `0.0.0.0` when traffic comes from outside the machine | the server listens on `127.0.0.1` by default, so it's private until you say otherwise |
| `TRUST_PROXY` | the number of proxies in front of the app, usually `1` | so the app sees the visitor's real address and `https` |
| `DB_*` | your production database | see [Configuration](../configuration/) |
| `MAIL_*` | your production mailer | see [Mail](../mail/) |
| `LOG_CHANNEL`, `LOG_FORMAT` | `stderr` and `json` in containers; `daily` on a VPS | lets the platform collect logs |

The app checks every setting at start-up and lists **all** problems at once, so a missing key fails the deploy instead of the first request:

```text
The app refuses to start: APP_DEBUG=true with APP_ENV=production.
Set APP_DEBUG=false in the production environment. To start anyway for a short investigation, pass --force-debug (debug pages stay off in production either way).
```

**`APP_URL` must be the `https://` address people open.** The session, CSRF and maintenance-bypass cookies get `Secure` and the `__Host-` prefix only from an `https://` `APP_URL`. Behind a proxy that handles HTTPS (a load balancer, a platform's router), it's still the `https://` address, with `TRUST_PROXY` set. Since framework 0.6, with `APP_ENV=production` (or no `APP_ENV`, which counts as production) and any other `APP_URL`, or none, `node strut start` and `dev` **refuse to start**, before the port opens, with exit code 3:

```text
The app refuses to start: APP_ENV=production with an APP_URL that is not https (http://app.example.com): session and CSRF cookies can't be Secure.
Set APP_URL to the public https URL people open. Behind a TLS-terminating proxy that is still the https URL (and set TRUST_PROXY to the number of proxies). Only if a proxy in front rewrites the scheme and makes the cookies Secure itself, set APP_REQUIRE_HTTPS=false to start anyway.
```

The code is `app_url_not_https`. Local addresses such as `http://localhost` are refused in production too; other environments (`local`, `testing`, `staging`, …) aren't checked, and commands such as `migrate` still run. To try a production build on your own computer, use an `https://localhost` address. `APP_REQUIRE_HTTPS=false` (or `0`, `no`, `off`) starts the app anyway with one warning on every start; anything else, a typo included, keeps the refusal on. `node strut security:check` and `node strut doctor` (check `app-url-https`) fail with the same text, with or without the opt-out, so run them before you deploy. Only the address's origin is ever printed, so a password pasted into `APP_URL` never reaches a log. The scheme counts in any letter case (`HTTPS://…` is https too).

Want to commit production settings safely? `node strut env:encrypt --env production` encrypts `.env.production` so the encrypted file can live in Git; the server decrypts it with a key you keep in the host's secrets. See [Configuration](../configuration/#committing-an-encrypted-envproduction).

## Step 3: migrate safely

```bash
node strut migrate --force --isolated
```

- In production, `migrate` asks for confirmation; `--force` answers yes for you, which a deploy script needs because nobody is there to type it. (`--seed` in production also needs `--force`; nothing is seeded there otherwise.)
- `--isolated` takes a lock, so when several servers deploy at the same moment, **only one** migrates and the others wait.
- **PostgreSQL and SQLite** run each migration in a transaction: a failure leaves nothing behind.
- **MySQL** applies schema changes one statement at a time. If a migration fails halfway, the next `migrate` resumes after the last statement that worked, and says so.

Before a risky change, preview the SQL:

```bash
node strut migrate --pretend
```

The pre-flight check flags dangerous changes before anything runs, such as a required column without a default on a table that already has rows. See [Migrations](../migrations/).

**Order matters for zero-downtime deploys:** migrate **before** switching traffic to the new code, and make each migration safe for the old code too (add columns first, remove them in a later release).

## Step 4: run it

```bash
npm start
```

That runs `node strut start`, which serves the API and the built UI on `APP_PORT`. Keep it running with whatever your host offers: the platform's process manager (Railway, Render, Fly, Cloud Run, Kubernetes), or systemd on a VPS:

```ini title="/etc/systemd/system/my-app.service"
[Unit]
Description=my-app
After=network.target

[Service]
User=myapp
WorkingDirectory=/srv/my-app
EnvironmentFile=/etc/my-app/env
ExecStart=/usr/bin/node node_modules/.bin/strutvane start
Restart=always
KillSignal=SIGTERM
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now my-app
```

The unit starts the framework's own `strutvane` program directly, so it receives the stop signal itself and can shut down cleanly.

### Graceful shutdown

When the host stops or replaces your app, it sends `SIGTERM`. The server then stops accepting new requests, lets the requests in flight finish, closes database connections, and exits with code 143, so a process manager can tell a requested stop from a crash. Give it time: `TimeoutStopSec=30` above, or your platform's grace period. Avoid `kill -9` unless it's stuck.

### Behind a proxy or load balancer

Most hosts put a proxy in front of your app that handles HTTPS. Two settings then matter:

- **Trusted proxies:** set `TRUST_PROXY` to the number of proxies in front of the app. Without it, every visitor seems to have the proxy's IP (so rate limits hit everyone at once), and the app can't see that the request used `https`. `node strut doctor` warns you (`proxy-https`) when `APP_URL` is `https://` but no proxy is trusted.
- **Trusted hosts:** the app answers only for your own domain names (from `APP_URL`), and refuses others with `400`.

Both are covered in [Security Features](../security/).

### Server limits

The server protects itself from slow or greedy clients: headers must arrive within 15 seconds, the whole request within 130 seconds, at most 100 headers are read and at most 1024 connections are open. Behind a reverse proxy that enforces its own limits, you can change them or turn them off (`0`) with the `SERVER_*` keys. See [Configuration](../configuration/#server-limits).

### More than one server

- Use the **same `APP_KEY`** (and `APP_PREVIOUS_KEYS`) everywhere, or sessions and signed links made by one server fail on another.
- Rate limits and lockouts live in the **cache store** (the database by default, Redis with `@strutvane/redis`), so they hold across servers. A per-process store would multiply every limit by the number of servers.
- Files written to the local disk exist only on that server. Use shared storage or a cloud disk (`@strutvane/storage`) when several servers serve uploads.

## Health checks: `/up`

`/up` answers `200 {"status":"ok"}` to `GET` and `HEAD` as soon as the app is running, and says nothing else (no versions, no settings), so it's safe to leave public. It stays reachable during [maintenance mode](../maintenance-mode/), so your platform doesn't restart a container that's down on purpose. Point your host's health check, your load balancer and the `Dockerfile`'s `HEALTHCHECK` at it.

`/up` only tells you the process is alive. For a detailed health page that also checks the database and other services, add the `@strutvane/health` package (`node strut add health`); its page is protected, never public by default.

To see how requests, queries and jobs behave over time, add `@strutvane/observability` (`node strut add observability`): it sends traces and metrics to any OpenTelemetry collector and can open a protected Prometheus endpoint. See [Observability](../observability/).

## Deploying as a Docker image

Pick **Docker image** when the installer asks "Where will you deploy?". You get three committed files:

- `Dockerfile`, which builds in three stages: build, production dependencies only, then a clean runtime image;
- `.dockerignore`, which keeps `.env*`, `.git`, `node_modules`, `storage/`, tests and `.strutvane/local/` out of the image (the rest of `.strutvane/` is generated metadata the app needs);
- `deploy/README.md`, the recipe.

Both Docker files are yours: edit them as the app grows, nothing regenerates them. Here's the generated `Dockerfile`, with some comments shortened:

```dockerfile title="Dockerfile"
# Secrets are never copied in: .dockerignore excludes every .env* file, and the platform passes
# settings as environment variables when the container starts.

# 1. Build: install everything (dev dependencies too), check that the app loads and build the web
#    UI into dist/ (an API-only app has none: the folder is created empty).
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV STRUTVANE_IN_CONTAINER=1
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN node strut build && mkdir -p dist

# 2. Production dependencies only.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts

# 3. Run: the app's sources, the built UI and production dependencies, as the non-root "node" user.
FROM node:24-bookworm-slim
ENV NODE_ENV=production
ENV STRUTVANE_IN_CONTAINER=1
ENV LOG_CHANNEL=stderr
ENV LOG_FORMAT=json
ENV APP_HOST=0.0.0.0
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/strut.js ./
COPY --from=build /app/app ./app
COPY --from=build /app/bootstrap ./bootstrap
COPY --from=build /app/config ./config
COPY --from=build /app/database ./database
COPY --from=build /app/routes ./routes
COPY --from=build /app/public ./public
COPY --from=build /app/.strutvane ./.strutvane
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --start-interval=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.APP_PORT || 3000) + '/up').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "node_modules/.bin/strutvane", "start"]
```

Build and run it:

1. Generate a production key **once**, and store it in your host's secret settings (never in the image or in Git):

   ```bash
   node strut key:generate --show
   ```

   `--show` prints a new key instead of writing it to `.env`.

2. Build the image and run it, passing settings from your environment:

   ```bash
   docker build -t my-app .
   docker run -p 3000:3000 --env APP_KEY --env DB_HOST --env APP_URL my-app
   ```

   `--env APP_KEY` with no value copies `APP_KEY` from your shell's environment (set it from your secrets manager first), so the key never appears in your shell history or in this command.

**What you'll see:** Docker builds the three stages, then `docker ps` shows the container as `healthy` once `/up` answers.

Why it's built this way:

| Choice | Protects against |
|---|---|
| non-root `node` user, files owned by root | a bug in the app becoming root, or changing its own code |
| only production dependencies, no tests | a bigger attack surface and image |
| `.env*` excluded, settings at runtime | secrets baked into image layers, readable by anyone who pulls the image |
| `npm ci --ignore-scripts` | dependency install scripts running during the build |
| `HEALTHCHECK` on `/up` | a hung container staying in rotation |
| the framework's program as the main process | `docker stop` killing the app before it can shut down cleanly |

Logs: the image writes logs to the process output as JSON lines (`LOG_CHANNEL=stderr`, `LOG_FORMAT=json`), and the platform collects them. See [Logging](../logging/).

**Run migrations as a separate step,** not when each container starts: a one-off job (`docker run my-app node strut migrate --force --isolated`), a Kubernetes Job, or your platform's release command.

**Persistent files:** the container's own disk is thrown away on every deploy. Mount a volume at `storage/` or use a cloud disk.

## Every deploy, in order

1. Build (or pull the new image).
2. Optional: `node strut down` for maintenance mode on risky deploys. See [Maintenance Mode](../maintenance-mode/).
3. `node strut migrate --force --isolated`.
4. `node strut optimize` to cache config and routes for a faster start. See [Optimization](../optimization/).
5. Start the new version; let the old one shut down gracefully.
6. `node strut queue:restart`, so workers pick up the new code after their current job.
7. `node strut up` if you used maintenance mode.
8. Watch `/up`, the logs and your error rate for a few minutes.

**Rolling back:** deploy the previous build or image. Only roll a migration back (`node strut migrate:rollback`) if it can't work with the old code, and only after checking what it drops.

## Background work

Production apps that use [queues](../queues/) or the [scheduler](../scheduling/) run extra processes next to the web server:

- one or more **queue workers** (`node strut queue:work`), restarted on deploy (`queue:restart`);
- the **scheduler**: one cron entry calling `node strut schedule:run` every minute, or a `node strut schedule:work` process.

See [Queues](../queues/#running-workers) and [Task Scheduling](../scheduling/#running-the-scheduler-on-a-server).

## Production checklist

Go through this before launch, and again before big releases.

**Settings and secrets**

- [ ] `APP_ENV=production`, `APP_DEBUG=false`.
- [ ] A fresh `APP_KEY` (not the development one), the same on every server, stored in a password manager.
- [ ] `APP_URL` is `https://…`, and `TRUST_PROXY` matches the proxies in front of the app.
- [ ] No secrets in Git, in `.env.example` or in the image; `.env*` is in `.dockerignore`.
- [ ] `node strut security:check` passes.

**Data**

- [ ] Migrations applied with `--isolated`; `migrate --pretend` reviewed for risky changes.
- [ ] Database backups run and a restore has been **tested**.
- [ ] The database connection uses TLS when the server is on another machine (`DB_SSLMODE`).
- [ ] Uploaded files live on a persistent volume or cloud disk.

**Traffic**

- [ ] HTTPS everywhere; trusted proxies configured.
- [ ] Health checks point at `/up`.
- [ ] Rate limits use the shared cache store, not memory.

**Operations**

- [ ] Logs reach your platform (`stderr` + `json` in containers, `daily` with retention on a VPS), and nothing secret is in them.
- [ ] A rollback plan: the previous build or image is kept.
- [ ] Graceful shutdown has time to finish (30 seconds or more).
- [ ] `npm audit --omit=dev` shows no high or critical issues.
- [ ] Mail: SPF, DKIM and DMARC set for your sending domain.

## Platform notes

- **Building on Windows, deploying to Linux:** fine. Run `npm ci` on the server (or in the image) so platform-specific packages match Linux.
- **macOS or Windows with Docker Desktop:** `docker build` works the same; images target Linux.
- **Node version:** Node 24.3 or newer (earlier 24.x releases break arguments in PowerShell); the image uses Node 24.

## Common mistakes

### The app won't start in production: "APP_DEBUG=true with APP_ENV=production"

```text
The app refuses to start: APP_DEBUG=true with APP_ENV=production.
```

**Why:** the debug setting from development reached production. The app refuses to start rather than risk showing debug details.
**Fix:** set `APP_DEBUG=false` in the production environment.

### The app runs, but nobody outside the server can reach it

**Why:** the server listens on `127.0.0.1` by default, so only the machine itself can connect. That keeps a fresh server private until you decide otherwise.
**Fix:** set the address to listen on, in the environment or on the command line:

```bash
APP_HOST=0.0.0.0 npm start
# or
node strut start --host 0.0.0.0
```

### Everyone was signed out after the deploy

**Why:** the new servers got a different `APP_KEY`.
**Fix:** use the same `APP_KEY` everywhere. When you do rotate it, move the old one to `APP_PREVIOUS_KEYS` with `node strut key:rotate`.

### The container is "unhealthy" and keeps restarting

**Why:** `/up` doesn't answer: the app failed to start (look at the container's logs for the start-up error), or it listens on another port than the health check calls.
**Fix:** read the logs, and make `APP_PORT` match the port you expose:

```bash
docker logs <container>
```

### Uploaded files disappear after every deploy

**Why:** they were written inside the container.
**Fix:** mount a volume at `storage/`, or use a cloud disk.

### Every visitor is rate-limited at once

**Why:** the app sees the proxy's IP for everyone, because trusted proxies aren't configured.
**Fix:** set the number of proxies in front of the app:

```ini
TRUST_PROXY=1
```

### Links in mails point at localhost

**Why:** `APP_URL` still has its development value.
**Fix:** set `APP_URL=https://app.example.com` in production.

## Next steps

- [Docker](../docker/): local Docker mode and the production image.
- [Configuration](../configuration/): every `.env` key.
- [Security Features](../security/): proxies, hosts, headers and `security:check`.
- [Logging](../logging/): logs in production and containers.
