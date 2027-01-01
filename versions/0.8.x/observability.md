---
title: "Observability"
description: "See how your app behaves in production: install @strutvane/observability, send traces and metrics to any OpenTelemetry collector, and open a protected Prometheus metrics endpoint."
---

**Observability** (`@strutvane/observability`) lets you watch your running app from the outside. It sends **traces** (the timeline of one request: the route, each SQL query, each queue job) and **metrics** (counts and durations over time) to an **OpenTelemetry collector**, the standard program that receives this data and forwards it to your monitoring tool. It can also open a protected `/_strutvane/metrics` endpoint for Prometheus.

:::tip[In short]
`node strut add observability`, then set `OTEL_EXPORTER_OTLP_ENDPOINT` in `.env` to your collector.
Nothing is sent, and no endpoint opens, until you configure it.
:::

:::note[What 0.1 has]
`@strutvane/observability` 0.1.5 is on npm (released 2027-01-01) and needs `@strutvane/framework` `^0.4.0 || ^0.5.0 || ^0.6.0 || ^0.7.0`, so `node strut add observability` (or `npm install @strutvane/observability`, then `node strut install:observability`) works in a 0.4 to 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. It has no runtime dependencies of its own.
:::

## What you get

- Traces for every request, database query and queue job.
- Metrics: how long requests, queries and jobs take, and how many there are.
- Sent to any OpenTelemetry collector, and off until you set an endpoint.
- A protected Prometheus endpoint, with everything exported redacted first.

## The smallest example

Add it to an existing app:

```bash
node strut add observability
```

**What you'll see:** the package installed and these changes to your app (`node strut remove observability` undoes them and keeps `config/observability.ts`, which is yours):

- `config/observability.ts`, the settings;
- three **empty** keys in `.env` and `.env.example`: `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME` and `OBSERVABILITY_METRICS_TOKEN`;
- the provider in `bootstrap/providers.ts`.

Installing starts nothing. Point it at a collector (4318 is the collector's usual OTLP/HTTP port):

```ini title=".env"
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
OTEL_SERVICE_NAME=shop
```

**What you'll see** in your monitoring tool after a restart and a few requests: one trace per request named after its route, such as `GET /posts/{id}`, with one child span per SQL statement.

:::note
`node strut add` installs the package and runs its installer in one step. From framework 0.5 on, `npm install @strutvane/observability` followed by `node strut install:observability` does the same.
:::

## What gets recorded

| Signal | Name | Labels |
|---|---|---|
| A span per request | the route template, such as `GET /posts/{id}` | method, route, status, scheme, request id |
| A span per SQL statement | `SELECT`, `INSERT`, … | system, operation, SQL text **without values** |
| A span per processed job | `process send-invoice` | queue, job, attempt, error code |
| `http.server.request.duration` (seconds) | | method, route, status |
| `db.client.operation.duration` (seconds) | | system, operation |
| `messaging.process.duration` (seconds) | | queue, job, outcome |
| `strutvane.queue.jobs` (a count) | | queue, job, event |
| `strutvane.observability.dropped` (a count) | | signal, reason |

## Sending to a hosted service

Most hosted monitoring services take OTLP/HTTP with an API key in a header. Put the key in `.env` only, never in `.env.example`:

```ini title=".env"
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.example.com
OTEL_SERVICE_NAME=shop
OTEL_EXPORTER_OTLP_HEADERS=x-api-key=your-key-here
```

**What you'll see:** the same traces and metrics in that service. Headers are sent only to an `https` collector or one on this machine, and they're never logged.

The standard `OTEL_*` settings work too, for example `OTEL_SDK_DISABLED=true` to switch everything off, `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG` to keep only a share of traces, and `OTEL_RESOURCE_ATTRIBUTES` to add your own labels. Only the `http/json` protocol is spoken; collectors accept it on port 4318.

## The Prometheus endpoint

**Prometheus** is a monitoring server that collects metrics by reading an address on your app every few seconds. The endpoint `GET /_strutvane/metrics` stays closed until you choose who may read it. The simplest way is a long random token:

```bash
openssl rand -hex 32
```

```ini title=".env"
OBSERVABILITY_METRICS_TOKEN=paste-the-64-characters-here
```

Then give Prometheus the same token:

```yaml title="prometheus.yml"
scrape_configs:
  - job_name: shop
    metrics_path: /_strutvane/metrics
    authorization: { credentials: paste-the-64-characters-here }
    static_configs: [{ targets: ['shop.internal:3000'] }]
```

**What you'll see:** Prometheus lists the target as up, and the metrics from the table above appear in it.

To let signed-in operators read it instead, bind the permission gate in a provider's `register()`. It needs the permission `observability.view`, granted by name:

```ts title="app/providers/app.provider.ts (excerpt)"
import { ObservabilityMetricsGateToken, permissionGate } from '@strutvane/observability/provider'

// inside register():
app.container.value(ObservabilityMetricsGateToken, permissionGate())
```

## Safe by default

- **Off until configured.** With no collector, no token and no gate, nothing is loaded at boot and the metrics address answers exactly like a page your app doesn't have.
- **Nothing secret leaves your app.** Only route templates (no real paths or query strings), SQL without its values, no request bodies, no user ids, IP addresses or team ids, and no credential headers. Every exported text goes through redaction.
- **Never slows your app down.** Spans wait in a bounded queue that drops (and counts) instead of blocking; one export at a time, with a timeout and no retries.
- **Never crashes your app.** A collector that's down gives one warning a minute in your logs. A wrong `OTEL_*` value switches that part off with a warning that names the setting, never its value.
- **Bounded memory.** At most 1,000 label combinations per metric; the rest are folded into one overflow series.
- **Upstream traces are trusted carefully.** An incoming `traceparent` header (a trace started by a service in front of yours) is continued only when your app trusts the proxies in front of it (`TRUST_PROXY`). To decide yourself, set `acceptTraceparent` in `config/observability.ts`.

## Common mistakes

### Nothing arrives in my monitoring tool

**Why:** `OTEL_EXPORTER_OTLP_ENDPOINT` is empty, or the collector isn't reachable. The app logs this once a minute:

```text
observability: export failed
```

**Fix:** set the endpoint to the collector's base address (without `/v1/traces`), check that it listens on port 4318, then restart the app.

```ini title=".env"
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
```

### The app warns that only http/json is supported

```text
observability: OTEL_EXPORTER_OTLP_PROTOCOL only http/json is supported; export stays off
```

**Why:** `OTEL_EXPORTER_OTLP_PROTOCOL` is set to `grpc` or `http/protobuf`.

**Fix:** remove the line, or set it to `http/json` and use the collector's port 4318.

### My API key header isn't sent

```text
observability: OTEL_EXPORTER_OTLP_TRACES_HEADERS are not sent to a non-loopback collector over plain http; use an https endpoint
```

**Why:** headers usually carry credentials, so they never travel over plain `http` to another machine.

**Fix:** use the collector's `https://` address.

### My app continues every upstream trace

**Why:** the app installed 0.1.0, whose generated `config/observability.ts` set `acceptTraceparent: true`. That continues `traceparent` headers from anyone, even without trusted proxies. 0.1.1 leaves the setting out, so the safe default applies. Updating the package doesn't rewrite your config file, because it's yours.

**Fix:** delete that line from your config file:

```ts title="config/observability.ts (excerpt)"
  acceptTraceparent: true, // delete this line
```

### `/_strutvane/metrics` answers 404

**Why:** no token and no gate is set, or the token is too short. A token needs at least 32 characters, without spaces, and the app warns when it's refused.

**Fix:** generate one with `openssl rand -hex 32`, put it in `OBSERVABILITY_METRICS_TOKEN`, and restart the app.

## Next steps

- [Logging](../logging/): your app's own logs, next to the traces.
- [Deployment](../deployment/): running the app in production.
- [Inspector](../inspector/): seeing every request while you develop.
- [@strutvane/observability](../packages/observability/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.5 (2027-01-01)

- Works with framework 0.7 as well.
- A platform admin whose role holds `*` can read `/_strutvane/metrics` once `observability` is in `wildcardExclude` and `observability.view` is granted by name.

### 0.1.4 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.3 (2026-12-27)

- Your telemetry reports the installed package version (it said 0.1.0).

### 0.1.2 (2026-12-13)

- Works with framework 0.5 as well. Nothing else changed.

### 0.1.1 (2026-12-12)

- The generated `config/observability.ts` keeps the safe default for incoming trace headers. See "Common mistakes" above if you installed 0.1.0.

### 0.1.0 (2026-12-08)

- First release: traces and metrics over OpenTelemetry, with no runtime dependencies, and a closed-by-default Prometheus endpoint.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-observability/blob/main/CHANGELOG.md).
