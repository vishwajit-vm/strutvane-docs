---
title: "Webhooks"
description: "Send signed webhooks to the endpoints each team registers and verify the ones you receive: install @strutvane/webhooks, list your events, send them safely inside a transaction, and decide who may manage endpoints."
---

**Webhooks** (`@strutvane/webhooks`) let your app tell other systems that something happened. A **webhook** is an HTTP request your app sends to an address someone else chose, the **endpoint**, when an event such as `invoice.paid` happens. Each team registers its own endpoints and picks the events it wants. The package also checks webhooks that other services send to you. Use it when customers want your app to notify their systems, or when you receive signed events from a service you use.

:::tip[In short]
`npm install @strutvane/webhooks`, then `node strut install:webhooks` and `node strut migrate`.
List the events teams may subscribe to under `events` in `config/webhooks.ts`, and send one with `webhooks().send('invoice.paid', data, { idempotencyKey })` inside the transaction that makes the change.
Receive signed webhooks with `verifiedWebhook('billing', handler)`. Nobody may manage endpoints until you say who in `app/policies/webhook-endpoint.policy.ts`.
:::

:::note[Which version you get]
`@strutvane/webhooks` 0.1.4 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every 0.5, 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.1.
:::

Every request the package sends follows the **Standard Webhooks 1.0.0** specification: it carries a `webhook-id`, a `webhook-timestamp` and a `webhook-signature` header. The signature is `v1,` followed by an HMAC-SHA256 over `id.timestamp.body`, made with a secret only your app and the receiver know. So a receiver can check it with any Standard Webhooks library and know the request really came from you.

## What you get

- Signed outgoing webhooks to the endpoints each team registers.
- Retries with backoff, a delivery log, and secret rotation.
- Checks for incoming webhooks, with protection against replays.
- Outgoing requests guarded so they never reach your internal network.

## The smallest example

Install the package, run its installer and create its tables:

```bash
npm install @strutvane/webhooks
node strut install:webhooks
node strut migrate
```

**What you'll see:** these changes to your app:

- `config/webhooks.ts`, the settings, registered in `config/index.ts`;
- `app/policies/webhook-endpoint.policy.ts`, which says who may manage endpoints. It **denies everyone** until you edit it;
- `database/migrations/2026_12_28_000100_create_webhook_tables.ts`, the migration for the webhook tables;
- `WebhooksServiceProvider` from `@strutvane/webhooks/provider`, listed in `bootstrap/providers.ts`.

No `.env` keys are added. The installer never overwrites a file you already have, and running it twice changes nothing. Its last messages look something like this:

```text
Run `node strut migrate` to create the webhook tables.
List the events teams may subscribe to in config/webhooks.ts, and decide who manages endpoints in app/policies/webhook-endpoint.policy.ts.
Run a queue worker (node strut queue:work) and the scheduler (webhooks:retry runs every minute).
```

When `config/tenancy.ts` turns tenancy on, the webhook tables also get your **tenant column** (the column that says which team a row belongs to), and the installer says so:

```text
Tenancy is on: the webhook tables get a tenant column (and row-level security on PostgreSQL); webhooks:retry and webhooks:prune visit every tenant with endpoints.
```

Before it writes anything, the installer checks that the package's table names are free: `webhook_endpoints`, `webhook_deliveries`, `webhook_attempts`, `webhook_receipts` and `webhook_tenants`. If a migration or model of yours already declares one, it refuses and changes nothing (see [Common mistakes](#the-installer-refuses-because-a-table-name-is-taken)).

### Run a worker and the scheduler

Webhooks are sent by a background process, so nothing goes out until a **queue worker** (a long-running process that takes jobs off the queue and runs them) is running. Delivery jobs go to their own queue, `webhooks`, so slow receivers only hold the workers you run for it:

```bash
node strut queue:work --queue=webhooks
```

Run the scheduler too: `webhooks:retry` runs every minute and sends the retries that are due. See [Queues](../queues/) and [Task scheduling](../scheduling/).

:::caution[Use a real queue connection in production]
With the `sync` queue connection, each delivery runs inside the request that emitted the event, holding it for up to `delivery.timeoutMs` per endpoint, and retries wait for `webhooks:retry`.
:::

## Listing your events

The **catalogue** is the list of events teams may subscribe their endpoints to. It lives under `events` in `config/webhooks.ts`, and nothing outside it is ever sent:

```ts title="config/webhooks.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig(() => ({
  events: {
    'invoice.paid': { description: 'An invoice was paid', fields: ['id', 'total', 'currency'] },
    'post.created': { description: 'A post was published', fields: ['id', 'title'] },
  },
}))
```

Each entry can take:

| Key | What it does |
|---|---|
| `description` | A short sentence shown to people who pick events |
| `fields` | The columns a model event sends. Without it, a model event sends only the record's `id` |
| `permission` | A permission someone needs to subscribe to this event (see [Who may manage endpoints](#who-may-manage-endpoints)) |
| `tenant` | `'context'` also accepts the team the emitting code runs in, for events from the event bus |

## Sending a webhook

### Guaranteed delivery with `send()`

When a lost webhook matters, call `webhooks().send()` inside the transaction that makes the change. The deliveries are rows written in that same transaction, so they commit (and their jobs go out) with your change, or roll back with it:

```ts title="app/http/controllers/invoice.controller.ts (excerpt)"
import { transaction } from '@strutvane/framework/database'
import { webhooks } from '@strutvane/webhooks'

await transaction(async () => {
  await invoice.save()
  await webhooks().send(
    'invoice.paid',
    { id: invoice.id, total: invoice.total },
    { idempotencyKey: `invoice-paid:${invoice.id}` },
  )
})
```

**What you'll see:** one delivery per endpoint of the team that subscribed to `invoice.paid`, sent by the worker. Each receiver gets a signed `POST` with your data.

- **`idempotencyKey`** makes a retry of your code safe: the same key never creates two deliveries per endpoint. The message id (`webhook-id`) is made from it: `msg_` plus its hex when it's a UUID, otherwise `msg_` plus the first 32 hex digits of its SHA-256. Without a key, every call gets a fresh id.
- **Teams:** with tenancy on, `send()` runs in the current team. Outside one (a job, a command), pass `{ tenantId }`. Without it, or with a malformed id, or one that differs from the current team, it throws `webhooks_tenant_required`. Switching teams is refused while a transaction is open, because the transaction's connection keeps the team it began with.

### Events from the event bus

Any listed event emitted on the [event bus](../events/), model events such as `post.created` included, is also sent to the subscribed endpoints, with no code of yours. This path is **at most once**: if the process stops between the change and the listener (a crash, a deploy), that event isn't sent, because the framework has no outbox yet. Use `send()` where a lost webhook matters.

- **The message id** comes from the event's `idempotencyKey`, or its `id` when it has none, so an emitter that retries with the same key creates no second delivery.
- **Which team:** an event is delivered only to the team its `tenantId` names. Emit with `{ tenantId }`, or set `tenant: 'context'` on the catalogue entry to also accept the team the emitting code runs in. Model events carry their team.
- **What a model event sends:** only the record's `id`, unless you list `fields`. With `fields`, the listed columns, plus `changed` (the listed columns that changed, on updates) and `soft` (on deletes). The names `changed` and `soft` are reserved in model-event data.
- **Cost:** each process remembers for up to 30 seconds which events a team has subscribed endpoints for, so a team without subscriptions costs no query per event. A subscription made in another process can take up to 30 seconds to receive bus events.

### Retries and switching endpoints off

Delivery goes through the queue, and failed attempts are retried with growing waits: 5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 14 h, 20 h and 24 h, with some randomness added. `Retry-After` is honoured on 429, 502, 503 and 504, and retries stop after `delivery.maxAttempts`. Every attempt is logged with its status, duration and error code, never the response body. A `3xx` answer counts as a failure and is never followed.

An endpoint **switches itself off** after a `410 Gone`, when its address turns out to be internal, or after `endpoints.disableAfterFailures` failures in a row (30) **once** `endpoints.disableAfterHours` (24) have also passed since its last success. So a short outage at a busy endpoint never disables it. The event `webhooks.endpoint.disabled` is emitted when it happens.

A manual retry (`POST /api/_webhooks/deliveries/{id}/retry`) gives a failed or cancelled delivery a new series of attempts, due at once.

### Sharing the work fairly between teams

Each team may have at most `delivery.maxInFlightPerTenant` attempts in flight (10 by default with tenancy; no limit without, unless you set one). Over it, deliveries are stored and wait, never dropped, and each finished attempt hands its slot to the team's oldest waiting delivery. So one team's slow receivers can't hold every worker, and a burst of events doesn't flood the queue. The cap is exact on SQLite and close on PostgreSQL. There's no per-endpoint cap yet.

## Receiving webhooks

When another service sends you signed webhooks, name the source and its secret in the config, then wrap your route's handler in `verifiedWebhook`:

```ts title="config/webhooks.ts"
import { defineConfig } from '@strutvane/framework'

export default defineConfig((env) => ({
  incoming: { billing: { secrets: [env.string('BILLING_WEBHOOK_SECRET', '')] } },
}))
```

```ts title="routes/api.ts"
import { defineRoutes, Route } from '@strutvane/framework'
import { verifiedWebhook } from '@strutvane/webhooks'

export default defineRoutes([
  Route.post('/webhooks/billing', verifiedWebhook('billing', async ({ payload }) => {
    // payload is unknown: validate it like any input.
  })),
])
```

Add `BILLING_WEBHOOK_SECRET` to your `.env` (and an empty `BILLING_WEBHOOK_SECRET=` to `.env.example`). The handler also gets the message's `id`, its `timestamp` and the exact signed body as `raw`.

**What you'll see:** when the signature is right, your handler runs and the sender gets `200 { received: true }`. Otherwise:

| What arrived | The answer |
|---|---|
| A bad signature, or a timestamp more than 5 minutes off | `401` |
| A body that is too large | `413` |
| A message id that was already accepted (a replay) | `200 { received: true, duplicate: true }`, without calling your handler |

The signature is checked in constant time, so its timing reveals nothing. If your handler throws, the message id is forgotten again, so the sender's retry is accepted.

## Configuration

`config/webhooks.ts` holds the settings. Every value has a safe default.

| Setting | Default | What it does |
|---|---|---|
| `events` | `{}` | The catalogue of events teams may subscribe to |
| `delivery.timeoutMs` | `15000` | The whole attempt, DNS included, in milliseconds (1,000 to 60,000) |
| `delivery.maxAttempts` | `10` | Attempts in total before a delivery fails |
| `delivery.maxPayloadBytes` | `65536` | The largest body sent, in bytes |
| `delivery.maxResponseBytes` | `1048576` (1 MiB) | The most of a response read, then thrown away (1 KiB to 4 MiB). A larger response, even a `2xx`, is a retried failure |
| `delivery.queue` | `'webhooks'` | The queue delivery jobs go to |
| `delivery.connection` | not set | Optionally, the queue connection for delivery jobs (such as `'database'`) |
| `delivery.maxInFlightPerTenant` | `10` with tenancy, no limit without | Attempts one team may have in flight at once (`0`: no limit) |
| `endpoints.maxPerTenant` | `25` | The most endpoints one team may register |
| `endpoints.disableAfterFailures` | `30` | Failed attempts in a row before an endpoint is disabled… |
| `endpoints.disableAfterHours` | `24` | …once this many hours (1 to 720) have also passed since its last success |
| `endpoints.allowHttp` | `false` | Allow `http:` endpoints. For local development only |
| `endpoints.allowIpLiterals` | `false` | Allow IP addresses as hosts (the address checks still run on every attempt) |
| `endpoints.ports` | `[443]`, plus `80` with `allowHttp` | The only ports deliveries connect to |
| `endpoints.allow` | `[]` | CIDR ranges or host names deliveries may reach despite the address guard |
| `secrets.overlapHours` | `24` | Hours a rotated-out secret is still sent next to the new one |
| `retentionDays` | `30` | Days finished deliveries stay in the log |
| `payloadRetentionDays` | `7` | Days finished deliveries keep their payload |
| `incoming` | `{}` | The senders whose webhooks you receive, each with its `secrets` |
| `path` | `'/api/_webhooks'` | Where the admin API lives |
| `uiPath` | `'/webhooks'` | Where the admin screens live |
| `permissions.view` | `'webhooks.view'` | The permission the admin screens need |

The only `.env` keys involved are the ones you choose for incoming secrets (such as `BILLING_WEBHOOK_SECRET`) and the app's own `APP_KEY` and `APP_PREVIOUS_KEYS`, which seal endpoint secrets.

## The admin API

The admin API lives under `/api/_webhooks`, in your app's `api` group, so sessions with [CSRF protection](../csrf/), bearer tokens and rate limiting apply. Endpoints and deliveries are addressed by public UUIDv7 ids, never by auto-increment ids, so the API never shows how many rows a team has.

| Request | Body | What it does |
|---|---|---|
| `GET /api/_webhooks/events` | | The events the caller may subscribe to |
| `GET /api/_webhooks/endpoints` | | The team's endpoints |
| `POST /api/_webhooks/endpoints` | `{ url, description, events }` | Registers an endpoint |
| `GET /api/_webhooks/endpoints/{id}` | | One endpoint |
| `PATCH /api/_webhooks/endpoints/{id}` | `{ url?, description?, events?, enabled? }` | Changes an endpoint; `enabled: true` switches it back on |
| `DELETE /api/_webhooks/endpoints/{id}` | | Deletes an endpoint and its delivery log |
| `POST /api/_webhooks/endpoints/{id}/rotate` | `{ keepPrevious? }` | Makes a new secret |
| `POST /api/_webhooks/endpoints/{id}/ping` | | Sends a test message (once a minute per endpoint) |
| `GET /api/_webhooks/deliveries` | | The delivery log |
| `GET /api/_webhooks/deliveries/{id}` | | One delivery with its attempts |
| `POST /api/_webhooks/deliveries/{id}/retry` | | Retries a failed or cancelled delivery |

**What you'll see:** registering an endpoint answers `201` with `{ "data": …, "secret": … }`. The secret is shown **only this once**, so hand it to the receiver right away. Rotating answers `200` the same way, ping and retry answer `202`, and delete answers `204` with no body.

### Rotating a secret

`POST …/rotate` makes a new secret. The old one is still sent next to the new one for `secrets.overlapHours` (24 by default), so the receiver can switch without dropping a message. When a secret has leaked, revoke the old one at once:

```http
POST /api/_webhooks/endpoints/{id}/rotate
Content-Type: application/json

{ "keepPrevious": false }
```

### The admin screens

Two screens are registered for `@strutvane/ui`: the endpoints under `uiPath` (`/webhooks` by default) and the delivery log at `/webhooks/deliveries`. They need the `permissions.view` permission (`webhooks.view` by default) as well as `viewAny` in the policy. Change `uiPath` when a resource of your app already uses that path.

## Who may manage endpoints

Two checks, and both deny by default:

1. **The policy** in `app/policies/webhook-endpoint.policy.ts`: `viewAny` (see endpoints with full URLs and the delivery log), `create` (also asked when an update changes the URL or the events), `update` (also rotate, ping and retry) and `delete`.
2. **The screen permission**, `webhooks.view` by default.

Here's a policy where only admins manage endpoints:

```ts title="app/policies/webhook-endpoint.policy.ts"
import { type AuthUser, hasAdminRole } from '@strutvane/framework'

interface EndpointDraft {
  readonly url: string
  readonly description: string
  readonly events: readonly string[]
}

export default class WebhookEndpointPolicy {
  viewAny(user: AuthUser | null): boolean {
    return hasAdminRole(user)
  }

  create(user: AuthUser | null, draft: EndpointDraft): boolean {
    void draft
    return hasAdminRole(user)
  }

  update(user: AuthUser | null, endpoint: object): boolean {
    void endpoint
    return hasAdminRole(user)
  }

  delete(user: AuthUser | null, endpoint: object): boolean {
    void endpoint
    return hasAdminRole(user)
  }
}
```

See [Authorization](../authorization/) for how policies work.

### Events that need a permission

`create` is a team-wide data-export power: a subscription sends the listed fields of every such event in the team, for as long as the endpoint exists, even after its creator loses access. For events whose data not every member may read, name a permission in the catalogue:

```ts title="config/webhooks.ts (excerpt)"
events: {
  'payroll.run': { description: 'Payroll ran', fields: ['id', 'total'], permission: 'payroll.view' },
},
```

Subscribing an endpoint to that event then also needs that permission from your app's permission provider (bound by `@strutvane/auth` or your app). Otherwise the request fails with `422` and the issue `event_not_permitted`. Retrying a delivery of that event needs the permission too, and its payload is shown only with it. `GET /api/_webhooks/events` lists only the events the caller may subscribe to. Without a permission provider, nobody can subscribe to an event that names a permission.

## Security

Endpoint URLs come from your teams, so the package treats every delivery as a request to an untrusted address.

- **When a URL is saved**, it must be `https:` (`http:` only with `endpoints.allowHttp`) on an allowed port, with no user name, password or fragment, at most 2,048 characters long. The host must be a name of at least two labels, not an IP address (unless `endpoints.allowIpLiterals`), not a local or internal name (`localhost`, `*.local`, `*.internal`, `*.home.arpa`) and not your app's own host. A refused host is the issue `url_host_not_allowed`.
- **On every attempt**, the host is looked up again and private, loopback, link-local, cloud metadata and shared-network (CGNAT) addresses are refused, plus your app's own address. One refused answer blocks the delivery (`ssrf_blocked`) and disables the endpoint. The client then connects to the exact address it checked, so a DNS answer can't change between the check and the request.
- **Nothing is followed or kept:** redirects are never followed, responses are read only up to `delivery.maxResponseBytes` and thrown away, and the whole attempt ends within `delivery.timeoutMs`.
- **TLS** verification is never relaxed, and proxy environment variables are not used. If the process runs with `NODE_TLS_REJECT_UNAUTHORIZED=0`, the app logs a warning at boot.
- **Its own HTTP client:** deliveries never use the app's own HTTP client, so hosts your app allows for its own integrations stay out of reach of teams' endpoints. See [HTTP client](../http-client/).
- **Secrets** are generated by the package, stored encrypted with the app key, bound to their endpoint (a sealed value copied to another row doesn't open there), and shown only once. See [Encryption](../encryption/).
- **Audit log:** creating, rotating, deleting, changing the URL or events, and switching an endpoint on or off each log one line with the endpoint's id, the actor and the team, never the URL or a secret.
- **Payloads** may hold customer data, so finished deliveries keep theirs for only `payloadRetentionDays` (7). After that, `webhooks:prune` clears it; such a delivery stays in the log but can't be retried.
- **Teams stay apart:** with tenancy on, the ORM's tenant scope and, on PostgreSQL, row-level security only find the team's own rows. See [Multi-tenancy](../tenancy/).

:::danger[`endpoints.allow` opens a door for every team]
Every team's endpoints can reach what `endpoints.allow` lists. List only receivers meant for all of them, never internal services.
:::

:::caution[`allowHttp` is for local development]
With `endpoints.allowHttp`, payloads and signatures cross the network unencrypted, and the app logs a warning at boot outside the `local` environment.
:::

## Commands

| Command | What it does |
|---|---|
| `node strut webhooks:retry [--tenant=<uuid>]` | Sends deliveries whose retry is due (scheduled every minute) |
| `node strut webhooks:prune [--tenant=<uuid>] [--resume-after=<uuid>]` | Deletes expired receipts and old finished deliveries, and clears old payloads (daily) |
| `node strut webhooks:reseal [--tenant=<uuid>] [--resume-after=<uuid>]` | Seals every endpoint secret again with the current `APP_KEY` |

`webhooks:retry` and `webhooks:prune` are scheduled so they never overlap and run on one server only. When `webhooks:prune` or `webhooks:reseal` stops on an error, it prints the last team it finished: run it again with `--resume-after=<that team>`. Both are safe to re-run.

**Rotating `APP_KEY`:** put the old key in `APP_PREVIOUS_KEYS`, deploy the new `APP_KEY`, run `node strut webhooks:reseal` (it reports endpoints whose secret no key opens: rotate those), then remove the old key.

## Databases

0.1 is tested on SQLite and PostgreSQL (with row-level security). **MySQL and MariaDB are not supported in 0.1**, because some of its statements still need a test run on a real MySQL server.

## Removing webhooks

```bash
node strut remove webhooks
```

**What you'll see:** the provider and the config entry removed, then the package uninstalled, with this message:

```text
Kept config/webhooks.ts, app/policies/webhook-endpoint.policy.ts, the migration and the webhook tables. Remove them yourself if you no longer need them.
```

The delivery log is your app's data, so it stays in the database.

## Common mistakes

### Every admin request answers 403

```json
{"title":"Not allowed","status":403,"code":"webhooks_forbidden","hint":"Ask for the permission in app/policies/webhook-endpoint.policy.ts."}
```

The answer looks something like this.

**Why:** the installer's policy denies everyone until you edit it, and every route checks `viewAny` first.

**Fix:** say who may manage endpoints (see [Who may manage endpoints](#who-may-manage-endpoints)):

```ts title="app/policies/webhook-endpoint.policy.ts (excerpt)"
viewAny(user: AuthUser | null): boolean {
  return hasAdminRole(user)
}
```

### My endpoint URL is refused

```text
The :attribute must use a public host name that webhooks may reach (not an IP address, a local or internal name, or this app).
```

This is the issue `url_host_not_allowed`, inside a `422` answer (`:attribute` is the field's name).

**Why:** the address guard refuses IP addresses, single-label and internal names such as `localhost`, and your app's own host, because a team could otherwise point webhooks at your internal services.

**Fix:** use a public HTTPS address. For a receiver every team may reach on purpose, list it in `endpoints.allow`:

```ts title="config/webhooks.ts (excerpt)"
endpoints: {
  allow: ['*.hooks.example.com'],
},
```

### `send()` throws "This event is not in the webhook catalogue"

```text
This event is not in the webhook catalogue
List the event under events in config/webhooks.ts before sending it.
```

**Why:** only events listed in the catalogue are ever sent, so a typo can't leak data to receivers.

**Fix:** list the event:

```ts title="config/webhooks.ts (excerpt)"
events: {
  'invoice.paid': { description: 'An invoice was paid', fields: ['id', 'total', 'currency'] },
},
```

### The installer refuses because a table name is taken

```text
The app already declares a table named "webhook_endpoints" (in database/migrations/…). The webhooks package needs that name for its own table and will not share it: rename the app’s table (a migration with schema.rename) and its model, then install again.
```

The table and file in the message are the ones it found in your app.

**Why:** the package needs its own fixed table names, and sharing one with your data could mix the two up.

**Fix:** rename your table in a migration (and its model), then run `node strut install:webhooks` again. See [Migrations](../migrations/).

### The API answers 503 `webhooks_unavailable`

```text
Webhooks are not available
Run node strut migrate to create the webhook tables; the app log (module webhooks) has the details.
```

**Why:** the webhook tables don't exist yet.

**Fix:**

```bash
node strut migrate
```

## Links

- npm: [https://www.npmjs.com/package/@strutvane/webhooks](https://www.npmjs.com/package/@strutvane/webhooks)
- Repository: [https://github.com/vishwajit-vm/strutvane-webhooks](https://github.com/vishwajit-vm/strutvane-webhooks)
- Changelog: [https://github.com/vishwajit-vm/strutvane-webhooks/blob/main/CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-webhooks/blob/main/CHANGELOG.md)

## Next steps

- [Queues](../queues/): run the workers that send deliveries.
- [Events](../events/): emit the events the catalogue lists.
- [Authorization](../authorization/): policies, which decide who manages endpoints.
- [@strutvane/webhooks](../packages/webhooks/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.4 (2027-01-01)

- Works with framework 0.7 as well. On 0.7, deliveries still reach every port you allowed in `endpoints.ports`.

### 0.1.3 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.2 (2026-12-31)

- Deliveries go through a real queue whatever `delivery.timeoutMs` you set (a high value made every send wait for the retry sweep).

### 0.1.1 (2026-12-31)

- `node strut webhooks:retry`, `webhooks:prune` and `webhooks:reseal` work now, so scheduled retries and clean-ups really run.
- **Teams apps** get the team column.
- `endpoints.allow` lets the internal names you list through, as documented.

### 0.1.0 (2026-12-29)

- First release: signed outgoing webhooks per team, retries, secret rotation and checks for incoming ones. SQLite and PostgreSQL only.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-webhooks/blob/main/CHANGELOG.md).
