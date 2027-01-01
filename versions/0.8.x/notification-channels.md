---
title: "Notification Channels"
description: "Send your notifications to Slack, Microsoft Teams, SMS and web push as well: install @strutvane/notification-channels, add a message per channel, and let each user choose what reaches them and when."
---

**Notification channels** (`@strutvane/notification-channels`) add four more ways for a [notification](../notifications/) to arrive: **Slack**, **Microsoft Teams**, **SMS** (text messages) and **web push** (a pop-up from the browser, even when the app's tab is closed). They sit next to the framework's own `mail`, `database` and `broadcast` channels. The package also adds a **preference centre**: each user turns notification types on or off per channel and sets **quiet hours**, a time window when nothing non-urgent reaches them. Use it when people want alerts in the tools they already watch, and want a say in which ones.

:::tip[In short]
`npm install @strutvane/notification-channels`, then `node strut install:notification-channels` and `node strut migrate`.
In a notification, list `'slack'`, `'teams'`, `'sms'` or `'web-push'` in `via()` and add `toSlack()`, `toTeams()`, `toSms()` or `toWebPush()`.
The types you list under `preferences.types` in `config/notification-channels.ts` are the ones users can switch off.
:::

:::note[Which version you get]
`@strutvane/notification-channels` 0.1.3 is on npm (released 2027-01-01). It needs `@strutvane/framework` `^0.5.0 || ^0.6.0 || ^0.7.0`, so it works in every 0.5, 0.6 and 0.7 app. Framework 0.8 isn't in that range yet, so npm won't install this version next to framework 0.8: keep your app on framework 0.7 while you use it, until a release of this package accepts 0.8. This page describes 0.1. It builds on the framework's notifications, so read [Notifications](../notifications/) first if you haven't written one yet.
:::

## What you get

- Slack, Microsoft Teams, SMS and web push as channels for your notifications.
- A preference centre: each person picks channels per notification and sets quiet hours.
- Outgoing requests go only to allowed hosts, and logs never carry message bodies or full phone numbers.
- A rate limit per channel, and a JSON API for each person's own choices.

## The smallest example

Install the package, run its installer and create its tables:

```bash
npm install @strutvane/notification-channels
node strut install:notification-channels --allowed-countries=+1,+44
node strut migrate
```

**What you'll see:** these changes to your app:

- `config/notification-channels.ts`, the settings, listed as `notificationChannels` in `config/index.ts`;
- the package's `.env` key names, with empty values, in `.env` and `.env.example`;
- three migrations, for the tables `notification_preferences`, `notification_quiet_hours` and `notification_push_subscriptions`;
- the package's service provider.

`--allowed-countries` fills `sms.allowedCountries`, the country codes texts may go to. Without it the list is empty, and the installer says so. With [tenancy](../tenancy/) on, each table gets the tenant column (and row-level security on PostgreSQL).

Then tell your user model where Slack messages go, and add a Slack message to a notification:

```ts title="app/models/user.ts"
import { Model } from '@strutvane/framework/database'

export class User extends Model('users', {
  fillable: ['name', 'email'],
  hidden: ['password', 'remember_token'],
}) {
  // An incoming-webhook URL such as https://hooks.slack.com/services/…
  routeNotificationForSlack() {
    return this.slack_webhook_url
  }
}
```

```ts title="app/notifications/invoice-paid.notification.ts"
import { Notification } from '@strutvane/framework'
import { SlackMessage } from '@strutvane/notification-channels'

/** Tells a customer that their invoice was paid. */
export class InvoicePaid extends Notification<{ number: string }> {
  static override readonly type = 'invoice-paid'

  override via(): readonly string[] {
    return ['slack']
  }

  toSlack() {
    return new SlackMessage(`Invoice ${this.data.number} was paid`)
      .header('Invoice paid')
      .button('Open', `https://app.example.com/invoices/${this.data.number}`)
  }
}
```

`slack_webhook_url` is a column you add to `users` yourself. Send the notification the usual way, with `notify(user, new InvoicePaid({ number: '1042' }))`.

**What you'll see:** a message in that Slack channel with the header "Invoice paid", the line "Invoice 1042 was paid" and an "Open" button.

## Sending to every channel

A **route** is where a channel reaches a person: a webhook URL, a phone number, a browser. Each channel reads it from a `routeNotificationFor…()` method on your notifiable (the [notifications page](../notifications/#who-can-be-notified) explains notifiables):

| Channel | Route | What it sends |
|---|---|---|
| `slack` | an incoming-webhook URL | Block Kit. `<`, `>` and `&` are escaped, so `<!channel>` in your data never pings anyone |
| `teams` | a Workflows webhook URL | an Adaptive Card 1.4, at most 28 KB. Markdown in text is escaped |
| `sms` | a phone number in **E.164** form (`+15551234567`: a plus, the country code, the number) | a text, through the `log` driver or Twilio, or your own provider |
| `web-push` | the user's saved browsers (or a `PushSubscription`) | a push message with VAPID (RFC 8292) and aes128gcm (RFC 8291). Opt-in: see [Web push](#web-push) |

WhatsApp is planned for 0.2.

Here is a notification that goes out on mail and on all four of this package's channels:

```ts title="app/models/user.ts (excerpt)"
routeNotificationForSlack() {
  return this.slack_webhook_url // https://hooks.slack.com/services/…
}

routeNotificationForSms() {
  return this.phone // E.164: +15551234567
}
```

```ts title="app/notifications/invoice-paid.notification.ts"
import { Notification } from '@strutvane/framework'
import { SlackMessage, SmsMessage, TeamsMessage, WebPushMessage } from '@strutvane/notification-channels'

export class InvoicePaid extends Notification<{ number: string }> {
  static override readonly type = 'invoice-paid'

  override via(): readonly string[] {
    return ['mail', 'slack', 'teams', 'sms', 'web-push']
  }

  // toMail() as on the notifications page

  toSlack() {
    return new SlackMessage(`Invoice ${this.data.number} was paid`)
      .header('Invoice paid')
      .button('Open', `https://app.example.com/invoices/${this.data.number}`)
  }

  toTeams() {
    return new TeamsMessage('Invoice paid').text(`Invoice ${this.data.number}`)
  }

  toSms() {
    return new SmsMessage(`Invoice ${this.data.number} was paid.`)
  }

  toWebPush() {
    return new WebPushMessage('Invoice paid').url(`/invoices/${this.data.number}`)
  }
}
```

**What you'll see:** the mail, a Slack message, a Teams card titled "Invoice paid", a text "Invoice 1042 was paid." on the user's phone, and a browser notification that opens `/invoices/1042` when clicked. Each channel shows up in the send report like the framework's own channels.

:::caution[Trusted text only in `mrkdwn()` and `markdown()`]
Slack text is escaped and sent with `verbatim: true`, and Teams text is Markdown-escaped, so your users' words can't turn into formatting or pings. `SlackMessage.mrkdwn()` and `TeamsMessage.markdown()` send text exactly as written. Never pass user text to them.
:::

### SMS: log in development, Twilio in production

`SMS_DRIVER` in `.env` chooses how texts go out:

| `SMS_DRIVER` | What happens |
|---|---|
| `log` | for development: logs a masked number (`+15*****4567`) and sends nothing. It keeps the last 50 texts in memory for tests |
| `twilio` | sends through Twilio over plain HTTPS |

The `log` driver is refused in production unless you set `sms.allowLogInProduction`, so a forgotten setting can't silently drop every text. To use another SMS service, bind your own `SmsProvider` to `SmsProviderToken`.

`sms.allowedCountries` (for example `['+1', '+44']`) limits where texts may go. Production boot warns when the Twilio driver may text any country.

### Web push

Web push is off until you turn it on, because it needs a key pair. Create one:

```bash
node strut notification-channels:vapid
```

**What you'll see:** a **VAPID** key pair (the keys that prove the pushes come from your app) to copy into `.env`. Then add `'web-push'` to `channels` in `config/notification-channels.ts`.

:::danger[The private key is a secret]
`vapid` prints the private key. After copying it into `.env`, clear it from your terminal history and from any CI log.
:::

In the browser, your page asks `GET /api/_notification-channels/web-push/key` for the public key, passes it to `pushManager.subscribe()`, and saves the result with `subscription.toJSON()` through `POST /api/_notification-channels/push-subscriptions`. Call `POST /api/_notification-channels/push-subscriptions/forget` with the browser's `endpoint` when the user signs out (see [Security](#security) for why).

A click URL (`.url()`) must be an app path or a URL on your `APP_URL`, unless `webPush.allowExternalUrls` is set.

### Trying a channel from the terminal

`notification-channels:test` sends one test message, so you can check a webhook or a number before any real notification uses it:

```bash
node strut notification-channels:test slack --to=https://hooks.slack.com/services/T000/B000/XXXX
node strut notification-channels:test sms --to=+15551234567 --message="Hello"
node strut notification-channels:test slack --to-env=SLACK_TEST_WEBHOOK   # keeps the URL out of shell history
```

**What you'll see:** a test message in that Slack channel, or a text on that phone (with `SMS_DRIVER=log`, a log line with the masked number instead). `--to-env` reads the route from an `.env` key you name, here `SLACK_TEST_WEBHOOK`.

## Letting users choose: preferences

List the notification types users may switch in `config/notification-channels.ts`:

```ts title="config/notification-channels.ts (excerpt)"
preferences: {
  types: {
    'invoice-paid': { label: 'Invoice paid', channels: ['mail', 'slack', 'sms'] },
    'security-alert': { label: 'Security alerts', locked: true },   // always delivered
    digest: { label: 'Weekly digest', default: false },             // off until chosen
  },
},
```

| Key of a type | What it does |
|---|---|
| `label` | the name users see. A label written as a `notification-channels.*` key is translated by your catalog; otherwise the catalog entry `notification-channels.types.<type>` is used |
| `channels` | the channels users may switch for this type |
| `locked` | `true`: always delivered, users can't turn it off |
| `default` | `false`: off until the user turns it on |

**Only the types you list are governed.** A type that isn't listed (a sign-in code, say) is always sent, and neither "everything off" nor quiet hours touch it, so a user can't lock themselves out. `preferences.notifiable` (`users`) names the notifiable type whose choices apply; other notifiables, and on-demand routes, are never filtered.

This package's four channels check the user's choices and quiet hours before they even read the route. Choices are kept per user and per team: with tenancy on, an opt-out in one team doesn't apply in another, because the same person may want one company's alerts and not another's.

### Quiet hours

During a user's quiet hours, a delivery waits until the window ends, plus 0 to 10 minutes of random delay so a whole team's messages don't land at the same second. The setting is `quietHours: 'defer'`; the report says `deferred_quiet_hours`. With `'skip'`, the delivery is dropped instead (`quiet_hours`). Types listed in `urgentTypes` ignore quiet hours.

A deferred delivery goes on the notification class's own queue connection, or the default one. See [Queueing notifications](../notifications/#queueing-notifications).

### Preferences for mail and the bell

`preferences.builtIns` is meant to govern the framework's own channels (`mail`, `database`, `broadcast`) once the framework has a delivery hook for it. It's off by default, so an upgrade never changes an existing app's mail and bell; the installer writes `true` for new apps. Until then, apply the preferences yourself in `shouldSend()`:

```ts title="app/notifications/invoice-paid.notification.ts (excerpt)"
import { type Notifiable, Notification } from '@strutvane/framework'
import { respectsPreferences } from '@strutvane/notification-channels'

export class InvoicePaid extends Notification<{ number: string }> {
  static override readonly type = 'invoice-paid'

  override shouldSend(notifiable: Notifiable, channel: string) {
    return respectsPreferences(notifiable, channel, this)
  }

  // via(), toMail() and the to…() methods as above
}
```

**What you'll see:** a user who turned "Invoice paid" off for mail gets no mail for it; the framework reports the channel as skipped. See [Choosing channels per person](../notifications/#choosing-channels-per-person).

### The preferences API

Signed-in users read and change their own choices (and only their own) under `/api/_notification-channels`:

| Method | Path | What it does |
|---|---|---|
| `GET` / `PUT` / `DELETE` | `/preferences` | what's on offer and your choices; set them; clear them (all, or `?type=&channel=`) |
| `GET` | `/preferences/changes` | your choices as a list (the screen reads this) |
| `GET` / `PUT` / `DELETE` | `/quiet-hours` | your quiet hours, such as `{ "start": "22:00", "end": "07:00", "timezone": "Europe/Berlin" }` |
| `GET` / `POST` | `/push-subscriptions` | your browsers (host only); save one with `subscription.toJSON()` |
| `DELETE` | `/push-subscriptions/{id}` | remove one of yours (anyone else's answers 404) |
| `POST` | `/push-subscriptions/forget` | `{ "endpoint": "…" }`: drop this browser, whoever saved it; call it on sign-out (always 204) |
| `GET` | `/web-push/key` | the VAPID public key for `pushManager.subscribe()` |

Setting quiet hours from 22:00 to 07:00 in Berlin time:

```http
PUT /api/_notification-channels/quiet-hours
Content-Type: application/json

{"start":"22:00","end":"07:00","timezone":"Europe/Berlin"}
```

**What you'll see:** a later `GET /api/_notification-channels/quiet-hours` returns these hours, and non-urgent governed notifications to that user wait until 07:00 Berlin time.

The API allows 30 writes a minute per user.

### The preferences screen

`@strutvane/ui` shows a read-only "Notification preferences" screen at `uiPath` (`/notification-preferences`) to users granted `permissions.view` (`notification_channels.view`). Set `uiPath` to `null` to register no screen.

## Configuration

`config/notification-channels.ts` holds the settings. These are the keys the package documents:

| Key | Default | What it does |
|---|---|---|
| `channels` | | the package channels that are on; add `'web-push'` after `notification-channels:vapid` |
| `preferences.types` | | the governed notification types (see [above](#letting-users-choose-preferences)) |
| `preferences.notifiable` | `users` | the notifiable type whose choices apply |
| `preferences.builtIns` | `false` (`true` in a new app's file) | govern the framework's own channels, once the framework has a hook for it |
| `quietHours` | `'defer'` | `'defer'` moves a delivery to the end of quiet hours; `'skip'` drops it |
| `urgentTypes` | | types that ignore quiet hours |
| `uiPath` | `/notification-preferences` | the preferences screen; `null` registers none |
| `permissions.view` | `notification_channels.view` | the permission that shows the screen |
| `sms.allowedCountries` | `[]` (or what `--allowed-countries` wrote) | country codes texts may go to, such as `['+1', '+44']` |
| `sms.dailyMax` | `1000` | the most texts the whole app sends per UTC day; `null` removes the cap |
| `sms.perTenantDailyMax` | `200` | the most texts one team sends per UTC day; `null` removes the cap |
| `sms.allowLogInProduction` | | allow the `log` SMS driver in production |
| `sms.retryAfterWrite` | `false` | whether the Twilio driver retries after the request went out |
| `http.timeoutMs` | | the time one request may take; one send gets `http.timeoutMs` + 10 s across its retries |
| `http.allow` | | CIDR ranges or exact host names a webhook may reach inside your network |
| `webPush.allowExternalUrls` | | allow push click URLs outside your `APP_URL` |

Each channel also has an allow-list of hosts (`hosts`): a route must be `https` to a host on it.

The `.env` key the package documents is `SMS_DRIVER` (`log` or `twilio`). The installer adds the package's other key names to `.env` and `.env.example` with empty values; fill them in `.env` only.

## When a send fails or waits

A failed send throws a `ChannelDeliveryError` with a stable `code` (starting with `notification_channels_`) and `retryable`. The package retries timeouts, 429 and 5xx answers within one deadline.

| What happened | What the package does |
|---|---|
| over a channel's rate limit, for a queued notification class (`static queue`) to a notifiable with a key | puts it back on the queue until the window opens (`skipped`, `deferred_rate_limited`) |
| over a channel's rate limit, anything else | fails |
| over the per-number or daily SMS limit | fails for good; it is never queued to go out later |
| the same notification already reached that webhook, number or browser | skips it (`already_sent`) |
| a delivery that was already deferred 5 times within 3 days | skips it or fails it |

On-demand routes (`route('sms', …)`, see [on demand](../notifications/#someone-without-an-account-on-demand)) are never deferred: quiet hours don't govern them, and over a rate limit they fail. That's because a deferred delivery is reloaded in the worker through the notifiable type's loader (`resolveNotifiablesUsing`), and an on-demand route has none.

On framework 0.5.8 a queued notification job has one try, so a failure there is final, and recorded as `notification.failed`.

**Why sending twice is avoided:** a keyed hash of each route a notification reached is kept for 7 days. The Twilio driver never retries after the request went out (a timeout, a dropped connection, a 5xx), and web push sends a `Topic` from the notification id, so the push service replaces a duplicate.

## Security

- **Outgoing requests are guarded.** Every request goes through the framework's `safeFetch` with the package's own DNS check. Private and link-local addresses are refused after the name is looked up, and the address that was checked is the one connected to. Proxy variables (`HTTPS_PROXY`) are ignored. Redirects are never followed, and responses are capped at 64 KiB.
- **Routes must be https to an allowed host.** Ports other than 443, and a bare `*` in a channel's `hosts`, are refused outside `local` and `testing`. A wildcard is `*.` plus at least two labels (`*.example.com`).
- **Reaching your own network is a choice.** `http.allow` takes CIDR ranges no wider than /8 (IPv6 /32) or exact host names, never one that touches the metadata or link-local ranges. It never applies to push services or Twilio.
- **Secrets live in `.env` only.** `.env.example` holds the names, never values.
- **Logs stay clean.** They never hold message text, webhook paths, push endpoints or full phone numbers (`+15*****4567`).
- **Webhook URLs are secrets**: anyone with one can post to that channel. If teams store their own, keep them sealed on your model with the framework's `EncrypterToken` (see [Encryption](../encryption/)) and return the opened URL from `routeNotificationForSlack()`.
- **A push subscription belongs to the user who saved it.** The same browser saved by another user moves to that user. Someone who learns another user's endpoint and keys could move that browser to themselves (the browser then gets their pushes, not the other user's), so call `/push-subscriptions/forget` on sign-out. Beyond `maxSubscriptions`, the oldest is dropped.
- **Push icons and badges may come from another https host** (a CDN). The browser fetches them, so that host sees the reader's IP address.
- **Rate limits** apply per channel and team, and per phone number across every team. The counts live in the app's default cache store: use a shared one (database or Redis) when you run more than one process, or each process counts alone (production boot warns when the store is memory). After `key:rotate` the counts start again.
- **Test doubles stay in tests.** `NcFetcherToken` (a stand-in for outgoing requests) is honoured only in `local` and `testing`; the app refuses to boot with it bound anywhere else.
- **Tenancy is enforced.** With tenancy on, every table is per team (row-level security on PostgreSQL), and the app refuses to boot if the tables were installed without the tenant column.
- Concurrent writes of the same preference settle on a unique index. This is tested on SQLite and PostgreSQL; MySQL 8.4 isn't in the package's CI yet *(unverified there)*.

## Common mistakes

### A governed notification is never sent outside a team

The channel reports the delivery as skipped with the reason `no_tenant`, and the log has a warning.

**Why:** choices belong to a team. A governed type sent outside any team is skipped rather than sent against choices that can't be read.

**Fix:** send it inside the team's context (for example from a request or job that runs for that team), or don't list the type under `preferences.types` if it should always go out.

### In tests, quiet hours drop my notification instead of delaying it

The delivery is skipped with the reason `quiet_hours`, even though `quietHours` is `'defer'`.

**Why:** a queue connection that runs jobs at once (`sync`, the testing default) can't keep a delayed job, so there the delivery is skipped, as with `'skip'`.

**Fix:** pick a time outside the user's quiet hours in the test, list the type in `urgentTypes` if it really is urgent, or run the test on a queue connection that keeps delayed jobs.

### Users switched a type off, but the mail still arrives

**Why:** `preferences.builtIns` doesn't govern the framework's own `mail`, `database` and `broadcast` channels yet. This package's channels check preferences; the built-in ones don't on their own.

**Fix:** call `respectsPreferences()` from `shouldSend()`:

```ts title="app/notifications/invoice-paid.notification.ts (excerpt)"
override shouldSend(notifiable: Notifiable, channel: string) {
  return respectsPreferences(notifiable, channel, this)
}
```

### A notification sent again doesn't arrive the second time

The delivery is skipped with the reason `already_sent`.

**Why:** a redelivery of a notification that already reached that webhook, number or browser is skipped for 7 days, so a retry can't post twice.

**Fix:** send a new notification (a new `notify()` call gets a new id) rather than re-running the old one.

### Texts stop for the rest of the day

**Why:** `sms.dailyMax` (1,000 for the app) or `sms.perTenantDailyMax` (200 per team) was reached for this UTC day. These caps are a backstop against abuse, so a text over them fails for good.

**Fix:** raise the cap that fits your real volume, or set it to `null`:

```ts title="config/notification-channels.ts (excerpt)"
sms: {
  allowedCountries: ['+1', '+44'],
  perTenantDailyMax: 500,
},
```

## Links

- npm: [https://www.npmjs.com/package/@strutvane/notification-channels](https://www.npmjs.com/package/@strutvane/notification-channels)
- Repository: [https://github.com/vishwajit-vm/strutvane-notification-channels](https://github.com/vishwajit-vm/strutvane-notification-channels)
- Changelog: [https://github.com/vishwajit-vm/strutvane-notification-channels/blob/main/CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-notification-channels/blob/main/CHANGELOG.md)

## Next steps

- [Notifications](../notifications/): writing notifications, the mail and database channels, and the bell.
- [Queues](../queues/): where deferred deliveries wait.
- [Multi-tenancy](../tenancy/): how preferences stay inside each team.
- [@strutvane/notification-channels](../packages/notification-channels/): the package page.

## What changed, version by version

Newest first. Each entry says what you notice when you upgrade; the [changelog of every package](../changelog/) has the core packages too.

### 0.1.3 (2027-01-01)

- Works with framework 0.7 as well. Nothing else changed.

### 0.1.2 (2027-01-01)

- Works with framework 0.6 as well. Nothing else changed.

### 0.1.1 (2026-12-31)

- **Teams apps** get the team column again.
- `node strut notification-channels:vapid` and `notification-channels:test` work now (they answered "Unknown command").

### 0.1.0 (2026-12-29)

- First release: Slack, Teams, SMS and web push, the preference centre and quiet hours.

The full notes are in the package's [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-notification-channels/blob/main/CHANGELOG.md).
