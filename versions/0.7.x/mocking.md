---
title: "Mocking"
description: "Replace slow or outside services in tests: swap anything in the container, control the clock, fake outgoing HTTP calls and block stray ones, fake mail and notifications, and check what your code tried to do."
---

Some things your code does shouldn't really happen in a test: sending mail to a customer, charging a card, calling a partner's API, waiting a week for a link to expire. **Mocking** means swapping the real thing for a stand-in during the test. A **fake** is a stand-in that records what your code asked of it, so you can check it afterwards: "a welcome mail went to Asha", "nothing called the internet".

Strutvane is built for this. Services come from the app's **container** (a registry of the app's services), so a test can replace any of them for **that app only**, without touching anything global.

:::tip[In short]
`Mail.fake()`, `Notification.fake()` and `Http.fake()` (from `@strutvane/framework/facades`) record instead of sending; call them inside `app.run(…)`, then assert.
To swap anything else, bind your stand-in with `app.container.value(token, value)` before the code uses it.
:::

## The smallest example: fake the mail

```ts title="tests/feature/welcome-mail.test.ts (excerpt)"
import { Mail } from '@strutvane/framework/facades'
import { expect, it } from 'vitest'
import { WelcomeMail } from '../../app/mail/welcome-mail.ts'
import { registerUser } from '../../app/services/register-user.ts'

it('welcomes a new user', async () => {
  await app.run(async () => {
    const mail = Mail.fake()
    await registerUser({ name: 'Asha', email: 'asha@example.test' })
    mail.assertSent(WelcomeMail, (sent) => sent.hasTo('asha@example.test'))
  })
})
```

**What you'll see:**

```text
 ✓ tests/feature/welcome-mail.test.ts (1 test) 9ms
```

Nothing left the machine: the fake recorded the message instead of handing it to a mail server. If the mail wasn't sent, the test fails with a message such as `Expected a WelcomeMail mail to be sent …`.

`app.run(…)` makes your test's app the current one, which the facades need (see Common mistakes).

## Mail

`Mail.fake()` returns the fake, with these checks:

| Check | Passes when… |
|---|---|
| `assertSent(WelcomeMail, (sent) => …)` | a mail of that class was sent (and the function, if given, returns `true`) |
| `assertNotSent(PasswordChanged)` | no mail of that class was sent |
| `assertSentCount(2)` | exactly that many mails were sent |
| `assertNothingSent()` | nothing was sent |
| `assertQueued(WelcomeMail)` / `assertNothingQueued()` | a mail was (or wasn't) queued |
| `sentOf(WelcomeMail)` | (not a check) the sent mails of that class, to look at yourself |

A sent mail answers `hasTo()`, `hasCc()` and `hasBcc()`. See [Mail](../mail/).

## Notifications

```ts
import { Notification } from '@strutvane/framework/facades'

await app.run(async () => {
  const fake = Notification.fake()
  await notify(user, InvoicePaid.with({ invoiceId: 'inv_1' }))
  fake.assertSentTo(user, InvoicePaid, (notification) => notification.data.invoiceId === 'inv_1')
})
```

| Check | Passes when… |
|---|---|
| `assertSentTo(user, InvoicePaid, (n, channels) => …)` | that notification went to that user |
| `assertNotSentTo(bob, InvoicePaid)` | it didn't go to Bob |
| `assertSentOnDemand(DiskAlert, (n, routes) => …)` | it was sent to an address with `Notification.route()` |
| `assertSentTimes(InvoicePaid, 2)` | it was sent exactly that many times |
| `assertCount(3)` / `assertNothingSent()` / `assertNothingSentTo(bob)` | the totals |

See [Notifications](../notifications/).

## Outgoing HTTP calls

Your code may call other services: a payment provider, an exchange-rate API, a webhook. In tests, those calls must **never reach the internet**: they'd be slow and flaky, and could change real data.

```ts title="tests/feature/rates.test.ts (excerpt)"
import { Http } from '@strutvane/framework/facades'
import { it } from 'vitest'
import { convertPrice } from '../../app/services/convert-price.ts'

it('reads the rate from the partner', async () => {
  await app.run(async () => {
    Http.fake({ 'rates.example.com/*': { body: { rate: 1.08 } } }).preventStrayRequests()

    expect(await convertPrice('100.00', 'USD')).toBe('108.00')
    Http.assertSent((request) => request.url.startsWith('https://rates.example.com/'))
  })
})
```

**What you'll see:** the test passes without any network. `fake()` takes URL patterns (`*` matches anything; a pattern without `http://` or `https://` matches both) mapped to an answer (`status`, `body`, `headers`) or to a function of the request. `preventStrayRequests()` makes any call without a fake fail loudly instead of quietly reaching a real server:

```text
HttpClientError: GET https://api.other.example/v1 has no fake, and stray requests are prevented.
```

The other checks: `assertNotSent(…)`, `assertNothingSent()`, `assertSentCount(n)`, and `recorded()` for the list of requests. See [HTTP Client](../http-client/).

### Faking failures

Test what happens when the partner is down:

```ts
Http.fake({ 'rates.example.com/*': { status: 503, body: 'Service Unavailable' } })
```

The status your app answers then is yours to choose; the point is that the test proves you handle it.

### The address guard still works while faking

Faked requests still go through the client's address checks, so a test can prove your code refuses internal addresses. Outside the fake, `safeFetch` takes a `resolver` for tests, so no real DNS lookup happens:

```ts
import { safeFetch } from '@strutvane/framework'
import { expect, it } from 'vitest'

it('refuses a webhook URL that points at the cloud metadata service', async () => {
  const resolver = async () => ['169.254.169.254']   // the name "resolves" to a metadata address
  await expect(safeFetch('https://hooks.example.com/x', { resolver })).rejects.toMatchObject({ code: 'ssrf_blocked' })
})
```

`ssrf_blocked` means nothing was sent at all.

## The clock

Everything in the app that asks "what time is it?" through `now()` reads the **clock** service. Bind a test clock, and time does what you say:

```ts title="tests/feature/expiry.test.ts (excerpt)"
import { ClockToken, createTestClock } from '@strutvane/framework/core'
import { now } from '@strutvane/framework'

const clock = createTestClock(Date.UTC(2026, 10, 15, 10, 0, 0))
app.container.value(ClockToken, clock)

await app.run(async () => {
  console.log(now().toISOString())   // → 2026-11-15T10:00:00.000Z
  clock.advance(11 * 60_000)         // eleven minutes later
  console.log(now().toISOString())   // → 2026-11-15T10:11:00.000Z
})
```

**What you'll see:** the two times above, the same on every run. `clock.set(ms)` jumps to a moment. Use `now()` instead of `new Date()` in app code, so the clock can be swapped. Bind the test clock before the app boots when the services that keep a clock should use it too.

**Rows follow the test clock too** (since framework 0.7.0). `created_at`, `updated_at` and `deleted_at` come from the same clock, so a test that binds a test clock **before the app boots** sees that time in the rows it writes:

```ts title="tests/feature/post-dates.test.ts (excerpt)"
import { ClockToken, createTestClock } from '@strutvane/framework/core'

const clock = createTestClock(Date.UTC(2030, 0, 1))
app.container.value(ClockToken, clock) // before app.boot()
await app.boot()

const post = await Post.create({ title: 'Hi' })
console.log(post.created_at?.toISOString()) // → 2030-01-01T00:00:00.000Z
clock.advance(60_000)
await post.save()                           // updated_at is one minute later
```

In production nothing changes, because the default clock is the system clock. The ORM keeps **one** clock per process, so two apps booted in the same test worker share the clock of the one booted last. Time limits (`timeout()`) and UUIDv7 keys stay on real time on purpose.

## Swapping any service

Anything registered in the container can be replaced with `app.container.value(token, value)` before the code that uses it runs:

```ts title="tests/feature/exchange-rate.test.ts (excerpt)"
import { RatesToken, type Rates } from '../../app/services/rates.ts'

const fixedRates: Rates = { rate: async () => 1.08 }   // a hand-written stand-in
app.container.value(RatesToken, fixedRates)
```

This works because your code asks the container for `RatesToken` instead of creating the service itself. That's the main reason Strutvane uses injection: **anything injected can be swapped in a test**. See [Service Container](../container/).

| Container method | Use in tests for |
|---|---|
| `value(token, value)` | "use exactly this object" (the usual choice) |
| `singleton(token, factory)` | "build it once, when first needed" |
| `bind(token, factory)` | "build a new one every time" |
| `has(token)` | checking whether something is registered |

## Plain functions: Vitest's own mocks

For your own modules that aren't in the container, Vitest's `vi.fn()` and `vi.spyOn()` work as usual:

```ts
import { vi } from 'vitest'
import * as slugs from '../../app/support/slugs.ts'

vi.spyOn(slugs, 'randomSuffix').mockReturnValue('ab12')
```

Restore them with `vi.restoreAllMocks()` in `afterEach`, so one test's mock never leaks into the next.

:::caution[Not yet available]
Fakes for queues, events, storage and processes, and time-travel helpers that set the clock for you, are designed but not built yet. Under `APP_ENV=testing`, queued jobs already run at once (see [Queues](../queues/)), so you can check their effects directly.
:::

## Platform and Docker differences

Fakes are plain in-process objects: they behave the same on Windows, macOS and Linux, with or without Docker. One difference matters: in Docker mode, a test that accidentally makes a real HTTP call goes out through the container's network. `preventStrayRequests()` catches that in both modes.

## Common mistakes

### "Mail.fake() was called outside a request or console command"

```text
✖ Mail.fake() was called outside a request or console command, so there is no current app.
→ Call it from a controller, middleware or command, or wrap the code in app.run(() => …) (tests: await app.run(async () => …)).
```

**Why:** facades use the current app, and test code runs outside one.

**Fix:** wrap the test body:

```ts
await app.run(async () => { const mail = Mail.fake() /* … */ })
```

### "Cannot rebind … it was already resolved"

```text
ContainerError: Cannot rebind "rates": it was already resolved, so existing users hold the old instance.
```

**Why:** the real service was already built and handed out, so swapping it now would leave some code with the old one.

**Fix:** bind your stand-in earlier, before `app.boot()` or before the first request:

```ts
app.container.value(RatesToken, fixedRates)
await app.boot()
```

### Time-based tests fail around midnight

**Why:** the code uses `new Date()` instead of `now()`, so the test clock has no effect.

**Fix:** use `now()` in app code:

```ts
import { now } from '@strutvane/framework'

const expiresAt = new Date(now().getTime() + 10 * 60_000)
```

### The test passed, but a real request went out

**Why:** the fake answered only the patterns you listed, and nothing stopped the others.

**Fix:** always add `preventStrayRequests()`:

```ts
Http.fake({ 'rates.example.com/*': { body: { rate: 1.08 } } }).preventStrayRequests()
```

## Next steps

- [HTTP Tests](../http-tests/): request helpers and assertions.
- [Service Container](../container/): tokens, injection and swapping.
- [HTTP Client](../http-client/): the guarded client and its errors.
- [Testing](../testing/): how tests are organised and run.
