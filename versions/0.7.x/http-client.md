---
title: HTTP Client
description: Call other servers from your app safely with the `Http` client and `safeFetch`, which block requests to your private network (SSRF), pin DNS, re-check redirects, enforce time and size limits, and can be faked in tests.
---

Your app often needs to call **other servers**: a payment provider, a currency-rate API, a customer's webhook address, an image someone pasted a link to. Strutvane's HTTP client makes those calls with safety checks that a plain `fetch()` doesn't have.

The most important one: it refuses to call **your own private network**. When a URL comes from a user (a webhook address, an "import from URL" field), someone could type `http://169.254.169.254/` (the cloud's secret metadata service) or `http://localhost:6379/` (your Redis) and get **your server** to fetch it for them. That attack is called **SSRF** (server-side request forgery). Strutvane's client blocks it on every request, and you can't turn it off by accident.

:::tip[In short]
Use `Http.get(url)` or `Http.post(url, data)` from `@strutvane/framework/facades` to call another server. Private addresses are always blocked. In tests, `Http.fake()` answers instead of the internet.
:::

:::caution[What exists, and when]
- **In 0.7:** the `Http` client (headers, tokens, JSON and form bodies, timeouts, size limits, redirects, an allow list, fakes and assertions) and the lower-level `safeFetch()`. Both share the same SSRF guard. Since framework 0.7.0 they also reach only ports 80 and 443 unless you allow more, count name lookups inside the timeout, and offer `untrusted()`, `check(url)` and an optional `config/http.ts` ([below](#user-supplied-urls-untrusted-and-check)).
- **Not yet available:** automatic retries, sending several requests as a pool, request middleware, and webhook signatures.
:::

## The smallest example

```ts title="app/services/exchange-rates.ts"
import { Http } from '@strutvane/framework/facades'

export async function euroRate(): Promise<number> {
  const response = await Http.acceptJson().get('https://rates.example.com/latest', { base: 'EUR' })
  if (!response.ok) throw new Error(`Rates answered ${response.status}`)
  const body = response.json() as { rate: number }
  return body.rate
}
```

**What you'll see:** `1.08` (or whatever the service answers). The response is already read in full (up to the size limit), so `response.json()`, `response.text()` and `response.body` are ready straight away.

`Http` is a **facade**: a small ready-made object that finds your app's HTTP client for you. Because each app has its own client, a fake in one test never leaks into another.

## What you get back

| Field | Type | Means |
|---|---|---|
| `status` | `number` | The HTTP status, such as `200` |
| `ok` | `boolean` | `true` for any `2xx` status |
| `headers` | `Headers` | The response headers (`response.headers.get('content-type')`) |
| `url` | `string` | The final URL, after redirects |
| `body` | `Buffer` | The raw bytes |
| `text()` | `string` | The body as UTF-8 text |
| `json()` | `unknown` | The body parsed as JSON, with the same guards as incoming requests. It's `unknown` on purpose: check it like any outside data |

A `4xx` or `5xx` answer is **not** an error: you get the response and decide what to do. Errors are only for things that stopped the call (see [When a call fails](#when-a-call-fails)).

## Sending data

Use `post()`, `put()`, `patch()` or `delete()` with an object, and it's sent as JSON:

```ts title="app/services/webhooks.ts"
import { Http } from '@strutvane/framework/facades'

export async function notifyPartner(url: string, event: { type: string; id: number }): Promise<number> {
  const response = await Http.timeout(5_000).post(url, event)
  return response.status
}
```

**What you'll see:** the partner's status code, such as `200` or `204`.

How the body is sent depends on what you pass:

| You pass | Sent as | `content-type` |
|---|---|---|
| an object | JSON | `application/json` |
| an object, after `asForm()` | a form | `application/x-www-form-urlencoded` |
| a string | as is | `text/plain; charset=utf-8` |
| bytes (`Uint8Array`) | as is | `application/octet-stream` |

A `content-type` you set yourself with `withHeaders()` always wins.

## Building a request

Each of these returns a new request you can keep chaining, then finish with a verb (`get`, `head`, `post`, `put`, `patch`, `delete`):

| Method | What it does | Example |
|---|---|---|
| `withHeaders(headers)` | adds headers | `Http.withHeaders({ 'x-request-id': id })` |
| `withToken(value, type?)` | sets `Authorization` (default type `Bearer`) | `Http.withToken(apiKey)` |
| `acceptJson()` | asks for JSON back | `Http.acceptJson()` |
| `asForm()` | sends objects as a form | `Http.asForm().post(url, { q: 'hi' })` |
| `timeout(ms)` | the time for the **whole** exchange, name lookup and redirects included (1 ms to 10 minutes; default 10 s) | `Http.timeout(3_000)` |
| `maxBytes(bytes)` | the largest response body read (default 5 MiB) | `Http.maxBytes(64 * 1024)` |
| `maxRedirects(count)` | redirects followed, 0 to 20 (default 3) | `Http.maxRedirects(0)` |
| `allow(entries)` | private ranges or hosts this request may reach | `Http.allow(['10.20.0.0/16'])` |
| `ports(list)` | the ports this request may reach (default `[80, 443]`; `'any'` for every port), since framework 0.7.0. Chain it after another method: the `Http` facade itself has no `ports()` | `Http.acceptJson().ports([443, 8443])` |
| `untrusted()` | treat the URL as one a user typed: drop the app's allow list, go back to ports 80 and 443, look names up with DNS directly. Call it first | `Http.untrusted()` |

Here's a typical call to a partner API with a token:

```ts title="app/services/billing.ts"
import { Http } from '@strutvane/framework/facades'

export async function invoiceStatus(apiKey: string, invoiceId: string): Promise<string> {
  const response = await Http.withToken(apiKey).acceptJson().timeout(5_000).get(`https://billing.example.com/invoices/${invoiceId}`)
  if (!response.ok) return 'unknown'
  return (response.json() as { status: string }).status
}
// → 'paid'
```

## What the guard blocks

Before connecting, the client looks up the host name **once**, checks **every** address it resolves to, and then connects to the address it checked. It refuses:

| Range | Example | Why |
|---|---|---|
| Loopback | `127.0.0.1`, `::1`, `localhost` | Your own server's private services |
| Private networks | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | Your internal network |
| Link-local and cloud metadata | `169.254.169.254` | The cloud's credentials service |
| Other special ranges | multicast, reserved, IPv4 hidden inside IPv6 | Never a real public server |

It also refuses URLs that aren't `http` or `https`, and URLs with a user name or password in them.

**Tricks it handles:**

- **Odd spellings of an address:** `http://2130706433/` and `http://0177.0.0.1/` both mean `127.0.0.1`, and both are blocked.
- **DNS rebinding:** a host name that points to a public address when checked and to `127.0.0.1` a moment later. The client connects to the **checked** address itself, so a second lookup can't change it. TLS still uses the real host name, so certificates are checked as usual.
- **Redirects into your network:** a public URL that redirects to `http://localhost/` is checked again at each hop, and blocked.
- **One bad address:** if a name points to one public and one private address, it's blocked, because the system could pick either.

### Allowing an internal service on purpose

Sometimes you really do want to call a service on your own network. Name it in `allow()`, by address range or host name:

```ts title="app/services/inventory.ts"
import { Http } from '@strutvane/framework/facades'

export async function stockLevel(sku: string): Promise<number> {
  const response = await Http.allow(['10.20.0.0/16']).get('http://inventory.internal:8080/stock', { sku })
  return (response.json() as { level: number }).level
}
```

Allow the narrowest range you can, and never for a URL a user typed. `*` on its own is refused, because it would switch the guard off.

Each kind of entry is trusted differently (since framework 0.5.9):

| Entry | What it lets through |
|---|---|
| An exact host name (`billing.internal`) | That name, whatever address it resolves to |
| An address or range (`10.20.0.0/16`) | Any name that resolves into it |
| A wildcard host (`*.internal`) | Only the names: the addresses they resolve to are checked like any other, so a private, loopback or metadata address under a wildcard is still refused |

So when you reach internal services through a wildcard, add their range next to it: `allow(['*.internal', '10.20.0.0/16'])`. `*.localhost` likewise needs `127.0.0.0/8` or `::1/128`. The same rules apply to `safeFetch` and to the webhook and Slack log channels.

An exact allowed host, or a name whose addresses are all in an allowed range, is reached on **any port**. That's why `inventory.internal:8080` above works: it resolves into `10.20.0.0/16`.

## Ports: 80 and 443 unless you say more

Since framework 0.7.0 the client reaches only ports **80 and 443** by default. It checks the port before any connection opens, and again on every redirect. Other ports are where databases, caches and admin panels listen, so a URL someone typed with `:6379` or `:22` in it is refused before anything is sent.

For a public service on another port, say so for that request:

```ts title="app/services/partner-feed.ts"
import { Http } from '@strutvane/framework/facades'

const response = await Http.acceptJson().ports([443, 8443]).get('https://feeds.partner.example.com:8443/daily')
```

**What you'll see:** the normal response. Without `ports()`, the same call throws `port_not_allowed`:

```text
HttpClientError [port_not_allowed]: feeds.partner.example.com on port 8443 is not reached: only ports 80, 443 are allowed. Pass ports (or allow the exact host) to reach it.
```

`ports('any')` allows every port. Keep it to addresses your own code chose.

## One deadline, name lookup included

Since framework 0.7.0, `timeout(ms)` covers the **whole** call: looking up the name, connecting, redirects and reading the body. A DNS server that never answers ends in `timeout` at the deadline, and no connection is opened. If a lookup sometimes eats most of your time, give the call a little more, or ask DNS servers directly (the `'dns'` resolver below), which can be cancelled at the deadline.

When a name points at several addresses and the connection to one fails, the client tries up to four of the addresses it already checked. It never looks the name up again in between, and never retries once a byte was sent.

## User-supplied URLs: `untrusted()` and `check()`

Some URLs come from your users: a webhook address, an avatar link, an "import from URL" field. Send those through `untrusted()`. It starts the request **without** your app's own allow list, goes back to ports 80 and 443, and looks the name up with DNS servers directly (cancelled at the deadline). So an internal service you allowed for your own code can never be reached through a link someone typed.

Check the URL when it's **saved** too, so people learn at once that it won't work. `check(url)` runs every check a request would run (the URL, the address, the port, the name lookup) without sending anything:

```ts title="app/http/controllers/webhook-endpoints.controller.ts (excerpt)"
import { HttpClientError } from '@strutvane/framework'
import { Http } from '@strutvane/framework/facades'

try {
  await Http.untrusted().check(input.url)
} catch (error) {
  if (error instanceof HttpClientError) return ctx.json({ error: error.message }, 422)
  throw error
}

// later, when an event happens
await Http.untrusted().timeout(5_000).post(endpoint.url, payload)
```

**What you'll see** for a URL whose name points into your network, such as `http://intranet.example.com/hook`: a 422 with a message like `intranet.example.com resolves to a private (10/8) address, which this client never connects to.` Since framework 0.7.0, messages name the host and the reason only, never the address a name resolved to, so they're safe to show. The address is in the error's `cause`, for your logs.

The request checks again when it's sent, so a name that later starts pointing inside your network is still refused.

## App-wide settings: `config/http.ts`

Since framework 0.7.0 you can give the app's client its settings once, instead of on every call. The file is optional:

```ts title="config/http.ts"
export default {
  allow: ['billing.internal'],   // exact hosts, ranges, *.domain (addresses still checked)
  ports: [80, 443, 8443],        // or 'any'
  resolver: 'dns',               // or 'system' (the default)
  timeoutMs: 5_000,
  maxBytes: 2 * 1024 * 1024,
}
```

List it in `config/index.ts` like every config file (`http`), or it isn't read. Each key is optional. A wrong value, or a key the client doesn't know (a typo), stops the app at start with `invalid_http_config`, naming the key, so a setting never silently falls back to a default.

:::caution[Once `allow` is set, user URLs need `untrusted()`]
These settings apply to **every** call through `Http`, and an allowed host or range is reached on any port. They're meant for your own services. Send every URL a user typed through `Http.untrusted()`, never through `Http` as it is.
:::

## When a call fails

Every failure throws an `HttpClientError` with a `code`:

| `code` | Means | Sent anything? |
|---|---|---|
| `ssrf_blocked` | The address is private or special | **No**, nothing was sent |
| `port_not_allowed` | The port isn't 80, 443 or one you allowed (since framework 0.7.0) | **No** |
| `invalid_url` | Not a valid http(s) URL, or it has credentials | No |
| `invalid_header` | A header name or value isn't allowed | No |
| `stray_request` | A test prevents real requests, and no fake matched | No |
| `dns_failed` | The host name couldn't be looked up | No |
| `connection_failed` | The connection failed or broke | Maybe |
| `timeout` | The whole exchange took longer than the timeout | Maybe |
| `response_too_large` | The body was bigger than `maxBytes` | Yes |
| `too_many_redirects` | More redirects than allowed | Yes |

Left uncaught, an `HttpClientError` becomes a plain 500 for your visitor, so the addresses in its message never reach them. Catch it when you have a better answer:

```ts title="app/services/link-preview.ts"
import { HttpClientError } from '@strutvane/framework'
import { Http } from '@strutvane/framework/facades'

export async function preview(url: string): Promise<string | undefined> {
  try {
    const response = await Http.timeout(3_000).maxBytes(512 * 1024).get(url)
    return /<title>([^<]*)<\/title>/i.exec(response.text())?.[1]
  } catch (error) {
    if (error instanceof HttpClientError && error.code === 'ssrf_blocked') return undefined   // a hostile link: ignore it
    throw error
  }
}
```

**What you'll see** for `preview('http://169.254.169.254/latest/meta-data/')`: `undefined`, and nothing was sent. The error's message says why: `169.254.169.254 resolves to a link-local (includes cloud metadata 169.254.169.254) address, which this client never connects to.`

## Redirects

`301`, `302`, `303`, `307` and `308` are followed, up to the redirect limit. A `303` (and a `301` or `302` after a POST) continues as a GET without a body, the way browsers do it. The final address is `response.url`.

Since framework 0.6.1, a redirect to **another origin** carries only harmless request headers (`accept`, `accept-language`, `cache-control`, `content-type`, `pragma`, `user-agent`). Your tokens, API keys, signatures and other custom headers stay with the origin you named. A `307` or `308` redirect of a request with a body to another origin isn't followed: you get that response back and decide yourself, so the body is never resent somewhere else by surprise. Headers the client sets itself from the URL and body (`host`, `content-length`, `transfer-encoding` and the like) are refused with `invalid_header`.

## Faking requests in tests

In a test you don't want to reach the real internet: it's slow, and the answer can change. `Http.fake()` answers from a list of URL patterns instead, and `preventStrayRequests()` makes any request without a matching fake throw:

```ts title="tests/unit/exchange-rates.test.ts"
import { Http } from '@strutvane/framework/facades'
import { expect, it } from 'vitest'
import { euroRate } from '../../app/services/exchange-rates.ts'

it('reads the euro rate', async () => {
  Http.fake({ 'rates.example.com/*': { status: 200, body: { rate: 1.08 } } }).preventStrayRequests()

  expect(await euroRate()).toBe(1.08)
  Http.assertSent((request) => request.method === 'GET' && request.url.includes('base=EUR'))
  Http.assertSentCount(1)
})
```

**What you'll see:** the test passes without any network call.

- A pattern without a scheme (`rates.example.com/*`) matches `http` and `https`. `*` matches anything, so `'*': { status: 404 }` is a handy catch-all.
- A fake can also be a function that gets the request and returns `{ status, body, headers }`.
- `Http.recorded()` lists every request sent so far. `assertNotSent()` and `assertNothingSent()` check the opposite.
- Faked requests still go through the URL and address checks, so `http://169.254.169.254/` still gives `ssrf_blocked` in a test.

The fake must be set up in the same app the code runs in; see [Facades](../facades/) and [Mocking](../mocking/).

## The lower-level `safeFetch`

`safeFetch()` is the building block under `Http`. Reach for it in code that can't use a facade, such as a small script or a package that gets no app. It takes the same limits as options and returns the same response:

```ts title="scripts/check-status.ts"
import { safeFetch } from '@strutvane/framework'

const response = await safeFetch('https://status.example.com/api', { timeoutMs: 5_000, maxBytes: 64 * 1024 })
console.log(response.status, response.text())
// → 200 {"status":"ok"}
```

| Option | Default | Means |
|---|---|---|
| `method` | `'GET'` | The HTTP method |
| `headers` | `{}` | Request headers |
| `body` | none | A string or bytes |
| `timeoutMs` | `10000` (10 s) | The time for the **whole** exchange, every redirect included |
| `maxBytes` | 5 MiB | The largest response body read; more is an error, and reading stops at once |
| `maxRedirects` | `3` | Redirects followed; each one is checked like the first |
| `allow` | `[]` | Private ranges or hosts you deliberately allow |
| `ports` | `[80, 443]` | The ports it may reach, or `'any'` (since framework 0.7.0) |
| `resolver` | `'system'` | `'dns'` asks DNS servers directly and is cancelled at the deadline (since framework 0.7.0); tests can pass their own function |

## Windows, macOS, Linux and Docker

- The guard works the same on every system. It uses the system's DNS resolver unless you pick `resolver: 'dns'`, which skips the hosts file and local network names.
- **With Docker,** your app runs inside the `app` container, so `localhost` means the container, not your computer. To call a service on your computer from the container, use its Docker host name. That address is private, so it must be in `allow()` (only in development).

## Common mistakes

### My call to `http://localhost:4000` is blocked in development

```text
HttpClientError [ssrf_blocked]: localhost is a loopback name.
```

**Why:** loopback addresses are always blocked, and your local mock service lives on one.
**Fix:** allow it on purpose while developing, never for URLs a user typed:

```ts title="app/services/mock-check.ts"
await Http.allow(['127.0.0.1/32']).get('http://127.0.0.1:4000/mock')
```

### "The response is larger than … bytes"

```text
HttpClientError [response_too_large]: The response is larger than 5242880 bytes.
```

**Why:** the body is bigger than the size limit (5 MiB by default).
**Fix:** raise the limit for that call if you really expect big answers:

```ts title="app/services/catalogue-import.ts"
const response = await Http.maxBytes(50 * 1024 * 1024).get(feedUrl)
```

### The call times out although the server answers

```text
HttpClientError [timeout]
```

**Why:** the timeout counts the **whole** exchange, redirects included, and it's in **milliseconds**. `timeout(5)` means 5 ms, not 5 seconds.
**Fix:** give slow partners more time:

```ts title="app/services/webhooks.ts"
await Http.timeout(15_000).post(url, event)
```

### My test fails with `stray_request`

```text
HttpClientError [stray_request]: GET https://rates.example.com/latest?base=EUR has no fake, and stray requests are prevented.
```

**Why:** the code called a URL that none of your fake patterns match.
**Fix:** add a pattern for it, or a catch-all:

```ts title="tests/unit/exchange-rates.test.ts"
Http.fake({ 'rates.example.com/*': { body: { rate: 1.08 } }, '*': { status: 404 } })
```

### A call to another port fails with `port_not_allowed`

```text
HttpClientError [port_not_allowed]: status.partner.example.com on port 8080 is not reached: only ports 80, 443 are allowed. Pass ports (or allow the exact host) to reach it.
```

**Why:** since framework 0.7.0 the client reaches only ports 80 and 443 unless you allow more. Other ports are where databases and admin panels listen.
**Fix:** allow the port for that call, or the exact host when it's your own service:

```ts title="app/services/partner-status.ts"
await Http.acceptJson().ports([80, 443, 8080]).get('http://status.partner.example.com:8080/health')
```

### I used plain `fetch()` for a user-supplied URL

**Why:** `fetch()` has no SSRF guard, so a user could make your server read your internal services.
**Fix:** use `Http` (or `safeFetch()`) for any URL that came from outside your code:

```ts title="app/services/avatar-import.ts"
const response = await Http.maxBytes(2 * 1024 * 1024).get(userSuppliedUrl)
```

## Next steps

- [Security Features](../security/): the other protections.
- [Helpers](../helpers/): small utilities for everyday code.
- [Mocking](../mocking/): fakes in tests.
