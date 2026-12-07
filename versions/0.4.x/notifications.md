---
title: "Notifications"
description: "Tell people when something happens, over mail and an in-app inbox at once: write one notification class, choose channels per person, store notifications for a bell, queue them, notify someone without an account, and test it all."
---

A **notification** is a short message to a person about something that happened: "Your post was published", "Grace invited you to Acme", "Your export is ready". Unlike a [mail](../mail/), a notification doesn't care *how* it arrives. You write it once, and it goes out over one or more **channels**: an email, a row in the `notifications` table that an in-app **bell** reads, or a live push through a realtime add-on.

:::tip[In short]
Write one class per notification with a stable `static type`, list its channels in `via()`, and send it with `notify(user, new PostPublished({ … }))`. Mail goes through your mailer, and the `database` channel fills the in-app inbox.
:::

Every notification class has a stable `static type` name, and its inputs live in `data` as plain JSON. That's what the table stores and what the queue carries, so nothing in a queue row is ever code.

## The smallest example

1. Create a folder `app/notifications/` and write the notification:

   ```ts title="app/notifications/post-published.notification.ts"
   import { MailNotification, Notification } from '@strutvane/framework'

   /** Tells an author that their post is live. */
   export class PostPublished extends Notification<{ title: string; slug: string }> {
     // Stable name: stored in the notifications table and carried by the queue.
     static override readonly type = 'post-published'

     override via(): readonly string[] {
       return ['mail']
     }

     override toMail(): MailNotification {
       return new MailNotification()
         .subject(`"${this.data.title}" is live`)
         .line(`Good news: your post "${this.data.title}" is now published.`)
         .action('View your post', `https://blog.example.com/posts/${this.data.slug}`)
     }
   }
   ```

2. Send it:

   ```ts title="app/http/controllers/post.controller.ts (excerpt)"
   import { notify } from '@strutvane/framework'
   import { PostPublished } from '../../notifications/post-published.notification.ts'

   const result = await notify(author, new PostPublished({ title: post.title, slug: post.slug }))
   ```

**What you'll see:** a mail goes to `author.email` through your default mailer (the log without Docker, Mailpit with Docker). Its text body:

```text
Hello!

Good news: your post "Hello world" is now published.

View your post: https://blog.example.com/posts/hello-world

Regards,
My App
```

The HTML version has the same lines and a button. `result` says what happened, per person and channel:

```ts
// → { deferred: false, reports: [{ id: '9b2f…', notifiable: 'users:7', channels: [{ channel: 'mail', status: 'sent' }] }] }
```

## Writing a notification

### The type name

`static type` is required. It's made of lowercase letters, digits and `. _ : -` (up to 128 characters), such as `'post-published'`. Why not the class name? It's stored in the database and read by the queue worker, and a minifier can rename classes. Forget it, and the first send says so:

```text
Give PostPublished a stable type name: static override readonly type = 'invoice-paid'.
```

### The data

The constructor takes the notification's **data**, available as `this.data`. Describe it with a `type` literal (`{ title: string; slug: string }`), not an `interface`. The data is checked when you create the notification:

- **plain JSON only:** strings, finite numbers, booleans, `null`, arrays and plain objects. A `Date`, a class instance (such as a model) or a function is refused with a hint;
- **no secrets:** keys that look secret (`password`, `token`, `apiKey`, `secret`…) are refused, because the data is stored, queued and shown in the bell;
- **small:** at most 16 KiB of JSON.

So pass ids and short text, and load anything bigger where it's used.

### Without a class: `defineNotification`

The same notification, written as an object. The result *is* a notification class, with a `with(data)` shortcut:

```ts title="app/notifications/post-published.notification.ts"
import { defineNotification, MailNotification } from '@strutvane/framework'

export const PostPublished = defineNotification<{ title: string; slug: string }>({
  type: 'post-published',
  via: () => ['mail', 'database'],
  toMail: (_notifiable, data) =>
    new MailNotification()
      .subject(`"${data.title}" is live`)
      .action('View your post', `https://blog.example.com/posts/${data.slug}`),
  toDatabase: (_notifiable, data) => ({ title: data.title, url: `/posts/${data.slug}` }),
})
```

```ts title="app/http/controllers/post.controller.ts (excerpt)"
await notify(author, PostPublished.with({ title: post.title, slug: post.slug }))
```

The object can also hold `shouldSend`, `queue`, `rateLimit`, `afterCommit` and `messages` (for add-on channels, keyed by channel name).

## Sending notifications

| Call | What it does |
|---|---|
| `notify(user, n)` | send to one person or a list; queued classes are queued |
| `notifyNow(user, n, channels?)` | send at once, even for a queued class; `channels` replaces `via()` |
| `Notification.send(users, n)` | the facade form of `notify()` |
| `Notification.sendNow(users, n, channels?)` | the facade form of `notifyNow()` |
| `Notification.route('mail', address).notify(n)` | someone without an account |

`notify` and `notifyNow` come from `@strutvane/framework`. The `Notification` facade comes from `@strutvane/framework/facades`; its name clashes with the base class, so rename one when a file needs both:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
import { Notification as Notifications } from '@strutvane/framework/facades'

await Notifications.send([alice, bob], new PostPublished({ title: post.title, slug: post.slug }))
```

Each person gets their own notification id (a random UUID, also the database row id), their own `via()` answer and their own report.

### `user.notify()`

If you'd like to write `author.notify(…)`, add a one-line method to your model:

```ts title="app/models/user.ts"
import { type AnyNotification, notify } from '@strutvane/framework'
import { Model } from '@strutvane/framework/database'

export class User extends Model('users', {
  fillable: ['name', 'email'],
  hidden: ['password', 'remember_token'],
}) {
  notify(notification: AnyNotification) {
    return notify(this, notification)
  }
}
```

### Who can be notified

A **notifiable** is anything that receives notifications. The framework asks it three questions:

1. **Who is it?** An ORM model needs nothing: its key is its table and id (`users:7`). Any other object needs `notificationKey()` returning `{ type, id }`, or you build one with `notifiable({ type: 'users', id: row.id, routes: { mail: row.email } })`. A key is never guessed, so a team and a user with the same id can't share an inbox.
2. **Where does a channel reach it?** `routeNotificationFor(channel)`, else a `routeNotificationForMail()`-style method, else the default: for mail, the object's `email` and `name`.
3. **In which language?** `preferredLocale()`, if it has one (see [Languages](#languages)).

```ts title="app/models/user.ts (excerpt)"
routeNotificationForMail() {
  return { address: this.billing_email, name: this.name }
}
```

### Someone without an account: on demand

To notify an address with no user behind it, for example the person who filled in a contact form:

```ts title="app/http/controllers/contact.controller.ts (excerpt)"
import { Notification as Notifications } from '@strutvane/framework/facades'

await Notifications.route('mail', { address: 'grace@example.com', name: 'Grace' }).notify(
  new ContactReceived({ topic: 'pricing' }),
)
```

Only channels with a route are used. The `database` and `broadcast` channels need a key, so they're skipped (`on_demand`). Chain `.route()` for more channels and `.locale('hi')` for the language.

## Channels

| Channel | What it does | Needs |
|---|---|---|
| `mail` | sends `toMail()` through your [mailer](../mail/) | a mail route (the `email` of the notifiable) |
| `database` | stores `toDatabase()` in the `notifications` table | `node strut notifications:table`, then `node strut migrate` |
| `broadcast` | hands `toBroadcast()` to a realtime add-on | an add-on that binds `NotificationBroadcasterToken`; none ships in 0.4 |

Every channel in `via()` needs its `to<Channel>()` method.

### The mail channel

`toMail()` returns a `MailNotification` (built for you) or any [`Mailable`](../mail/#writing-a-mail-mailables) (your own design).

| Method | What it sets |
|---|---|
| `subject(text)` | the subject (default: the type name, humanised: `Post published`) |
| `greeting(text)` | the first line (default "Hello!", or "Whoops!" after `error()`) |
| `line(text)` / `lines([…])` | paragraphs: above the button before `action()`, below it after |
| `action(text, url)` | one button; the URL must be absolute `https:` (`http:` only in `local` and `testing`) |
| `salutation(text)` | the closing (default "Regards," and your `APP_NAME`) |
| `success()` / `error()` / `level(…)` | the button colour; `error()` also changes the greeting |
| `mailer(name)`, `from()`, `replyTo()`, `cc()`, `bcc()` | where and how it's sent |
| `attach(Attachment.fromPath(…))`, `header(name, value)` | attachments and extra headers |

Every value is HTML-escaped, and every mail rule applies: header injection is refused, TLS rules hold, limits are checked. The default greeting, salutation and "copy this link" text come from the message catalog (`notifications.mail.*`), in the notification's language. A notifiable without an email is skipped (`no_route`), not an error.

### The database channel

Create the table once:

```bash
node strut notifications:table
node strut migrate
```

**What you'll see:**

```text
✔ Created database/migrations/2026_12_06_102201_create_notifications_table.ts.
Run node strut migrate to create the table.
```

With tenancy on, it also says every notification belongs to a tenant, and the migration adds row-level security on PostgreSQL. Each row holds the id, `type`, the notifiable (`notifiable_type`, `notifiable_id`), your `toDatabase()` data as JSON, `read_at` and `created_at`.

```ts title="app/notifications/post-published.notification.ts (excerpt)"
override via(): readonly string[] {
  return ['mail', 'database']
}

override toDatabase(): NotificationData {
  return { title: this.data.title, message: 'Your post was published.', url: `/posts/${this.data.slug}` }
}
```

(`NotificationData` is a type from `@strutvane/framework`.) The stored data follows the same rules as `data`. One more rule protects the bell: **link keys** (`url`, `link`, `href`, `action`, `redirect`, `src`, their plurals, and names ending in them such as `actionUrl` or `invoice_link`) must hold an absolute `https:` URL or an app path such as `/posts/hello-world`. A `javascript:` or `data:` link is refused with `invalid_action_url`, so a value a user typed can't run in a reader's browser.

### The broadcast channel

`toBroadcast()` returns `{ data, event? }`. The channel publishes it on the private channel `notifications.<type>.<id>` (`notifications.users.7`) through whatever binds `NotificationBroadcasterToken`. No realtime add-on ships with 0.4 yet, so `broadcast` in `via()` fails with `notification_broadcaster_not_configured`. See [Broadcasting](../broadcasting/).

### Choosing channels per person

`via()` receives the notifiable, so it can follow preferences. `shouldSend()` can skip one channel right before delivery:

```ts title="app/notifications/post-published.notification.ts (excerpt)"
override via(user: Notifiable): readonly string[] {
  const channels = ['database'] // always in the inbox
  if ((user as { notify_by_email?: boolean }).notify_by_email === true) channels.push('mail')
  return channels
}

override shouldSend(_user: Notifiable, channel: string): boolean {
  return channel !== 'mail' || this.data.title !== ''
}
```

`notify_by_email` is a column you add to `users` yourself. A skipped channel reports `skipped` with the reason `should_send`.

## The bell's API

The **bell** is the inbox icon of an app: an unread count and a list. Strutvane gives you its HTTP API. Add it to `routes/api.ts`:

```ts title="routes/api.ts"
import { defineRoutes, notificationRoutes, Route } from '@strutvane/framework'
import { HealthController } from '../app/http/controllers/health.controller.ts'

export default defineRoutes([
  Route.get('/health', HealthController).name('api.health'),
  notificationRoutes(),
])
```

The API lives under `/api`, so the routes are:

| Route | Answers |
|---|---|
| `GET /api/notifications?status=all\|unread\|read&limit=20&cursor=…` | `{ data: [notification], meta: { nextCursor } }`, newest first |
| `GET /api/notifications/count` | `{ data: { unread, capped } }` |
| `POST /api/notifications/read-all` | `{ data: { updated } }` |
| `POST /api/notifications/{id}/read` and `/unread` | `{ data: notification }` |
| `DELETE /api/notifications/{id}` | `204` |

**What you'll see** for `GET /api/notifications?status=unread`:

```json
{
  "data": [
    {
      "id": "9b2f7c1e-4c1d-4f5e-9a51-0c8d2f6b1a33",
      "type": "post-published",
      "data": { "title": "Hello world", "message": "Your post was published.", "url": "/posts/hello-world" },
      "readAt": null,
      "createdAt": "2026-12-06T10:22:01.123Z"
    }
  ],
  "meta": { "nextCursor": null }
}
```

How it's protected:

- Every route needs a signed-in user (401 for guests) and touches **only that user's** notifications, in the request's tenant. Another user's id, a missing id and a malformed id all answer the same 404, so nobody can probe for ids.
- The routes carry their own `auth`, `csrf` and `throttle:api` middleware, so they stay protected wherever you mount them.
- With tenancy on, a request without a tenant gets 403. Responses are `Cache-Control: no-store`.
- The unread count stops at 1,000 and then says `"capped": true`.

`notificationRoutes({ prefix: 'me/notifications', name: 'me.notifications.' })` changes the path and route names. Render `data` values as **text**, never as HTML; only the link keys may become an `href`.

:::caution[No bell component yet]
`@strutvane/ui` 0.4 has no bell or notifications page yet. Build yours on the routes above (React renders values as text by default), or read the table in your own code through `app.make(NotificationManagerToken).store`.
:::

## Queueing notifications

Sending over several channels takes time, and your visitor shouldn't have to wait for it. Mark the class as queued, and `notify()` answers at once:

```ts title="app/notifications/post-published.notification.ts (excerpt)"
export class PostPublished extends Notification<{ title: string; slug: string }> {
  static override readonly type = 'post-published'
  static override readonly queue = { queue: 'notifications' }
  // the rest of the class is unchanged
}
```

`queue` takes `connection`, `queue` and `delaySeconds`. `notify()` then pushes **one job per person and channel** (`strutvane.notification.send`) onto the app's [queue](../queues/), so a mail outage never holds back the inbox row. No extra binding is needed: the app connects notifications to its queue at boot.

A worker is another process, so tell the app, once, which classes it may rebuild and how to load a person by id. In a provider:

```ts title="app/providers/app.provider.ts"
import { type Application, NotificationManagerToken, ServiceProvider } from '@strutvane/framework'
import { User } from '../models/user.ts'
import { PostPublished } from '../notifications/post-published.notification.ts'

export class AppServiceProvider extends ServiceProvider {
  override boot(app: Application): void {
    const notifications = app.make(NotificationManagerToken)
    // Only registered types are ever rebuilt from a queue row.
    notifications.register(PostPublished)
    // How a worker finds a "users" notifiable by id.
    notifications.resolveNotifiablesUsing('users', (id) => User.find(id))
  }
}
```

Then run a worker that reads that queue:

```bash
node strut queue:work --queue=notifications,default
```

**What you'll see:** `notify()` reports each channel as `queued`, and the worker logs `notification sent` per channel. An app made with `npm create strutvane` uses `QUEUE_CONNECTION=database` and already has the queue tables, so queued notifications wait until a worker runs. With `QUEUE_CONNECTION=sync` the job runs right away in the same process, with no worker (see [Running workers](../queues/#running-workers)).

Good to know:

- Each delivery job is tried **once**. A failure goes to the failed jobs; `node strut queue:retry <id>` runs it again with the same notification id, so the database channel never writes a row twice.
- A person deleted before the worker runs is skipped (`notifiable_missing`).
- The worker restores the tenant and the language of the `notify()` call.
- `notifyNow()` and `Notification.sendNow()` never queue.

## Only after the commit: `afterCommit`

Imagine you create a post in a [transaction](../orm-transactions/) and notify its author. If the transaction rolls back, the author is told about a post that doesn't exist. `afterCommit` holds the notification until the commit, and drops it on rollback:

```ts title="app/services/publish-post.ts (excerpt)"
import { notify } from '@strutvane/framework'
import { transaction } from '@strutvane/framework/database'

await transaction(async () => {
  const post = await Post.create({ title: 'Hello world', slug: 'hello-world', author_id: author.id })
  await notify(author, new PostPublished({ title: post.title, slug: post.slug }).afterCommit())
})
```

**What you'll see:** inside the transaction, `notify()` returns `{ deferred: true, reports: [] }`; the mail goes out after the commit. Turn it on per class with `static override readonly afterCommit = true`, or for every notification with `after_commit: true` in `config/notifications.ts`. The deferred send runs as the tenant and in the language of the `notify()` call.

## Rate limits

Stop one person from getting the same kind of notification too often:

```ts title="app/notifications/post-published.notification.ts (excerpt)"
static override readonly rateLimit = { max: 3, perSeconds: 3600 }
```

The fourth one within an hour is not sent: every channel reports `rate_limited`, one line is logged, and nothing is thrown. Counts live in the app's rate-limit store, in memory per process unless a provider binds a shared `RateLimitStoreToken`.

## Languages

The language of a notification is, in order: `.locale('hi')` on the notification, the notifiable's `preferredLocale()`, then the current request's locale. The default mail texts (greeting, salutation, button fallback) come from the catalog keys `notifications.mail.*`, and `toMail(notifiable, ctx)` gets `ctx.t(key, params)` to format your own catalog messages in that language. See [Localization](../localization/).

## Configuration: `config/notifications.ts`

The file is optional; without it every default applies. To change one, create it and list it in `config/index.ts`:

```ts title="config/notifications.ts"
import { defineConfig, type NotificationsConfig } from '@strutvane/framework'

export default defineConfig(
  () =>
    ({
      table: 'notifications',
      after_commit: false,
      database: { max_bytes: 16_384 },
      prune: { days: 90 },
      bell: { user_type: 'users', per_page: 20, max_per_page: 100, count_cap: 1000 },
    }) satisfies NotificationsConfig,
)
```

| Key | Default | Meaning |
|---|---|---|
| `table` | `notifications` | the database channel's table |
| `after_commit` | `false` | wait for the transaction for every notification |
| `database.max_bytes` | 16,384 | the largest stored data |
| `prune.days` | 90 | what `notifications:prune` deletes |
| `bell.user_type` | `users` | the notifiable type of signed-in users that aren't models |
| `bell.per_page` / `max_per_page` | 20 / 100 | the bell list's page sizes |
| `bell.count_cap` | 1,000 | where the unread count stops |

The file is checked at boot; a typo stops the app with `invalid_notifications_config` naming the key.

## When a channel fails

Channels are delivered **independently**: one failing channel never stops the others, or the next person. When anything failed, `notify()` throws `notification_delivery_failed` *after* everything was tried. The error's `reports` say exactly what happened:

```ts title="app/services/publish-post.ts (excerpt)"
import { isNotificationError, notify } from '@strutvane/framework'

try {
  await notify(author, new PostPublished({ title: post.title, slug: post.slug }))
} catch (error) {
  if (!isNotificationError(error)) throw error
  // error.reports → [{ id, notifiable: 'users:7', channels: [{ channel: 'database', status: 'sent' }, { channel: 'mail', status: 'failed', reason: 'mail_transport_failed' }] }]
}
```

| A channel reports | Because |
|---|---|
| `sent` | it was delivered |
| `skipped` (`no_route`, `on_demand`, `should_send`) | no address, an on-demand notifiable, or `shouldSend()` said no |
| `rate_limited` | the class's `rateLimit` was reached |
| `queued` | a job was pushed |
| `failed` (an error code) | the channel threw |

Every delivery is logged with the type, channel, id, notifiable key and status, never the data or an address. The app's event bus also gets `notification.sent` and `notification.failed` (payload: `type`, `channel`, `id`, `notifiable`, plus `code` on failure), so a listener can count or alert. A failing listener never turns a sent notification into a failed one. See [Events](../events/).

## Tenancy

With tenancy on, each stored notification belongs to the tenant it was sent in, PostgreSQL enforces that with row-level security, and the bell shows only the current tenant's rows. Queued and deferred sends keep the tenant of the `notify()` call. Your `toDatabase()` data is visible to the person notified, so don't copy another tenant's data into it. See [Tenancy](../tenancy/).

## Pruning old notifications

```bash
node strut notifications:prune             # older than prune.days (90)
node strut notifications:prune --days=30 --read   # only read ones older than 30 days
```

**What you'll see:**

```text
✔ Deleted 42 notifications older than 30 days (read ones only).
```

With tenancy on it prunes every tenant; on PostgreSQL run it with the owner role, because row-level security limits the app's role. Run it daily from the [scheduler](../scheduling/): `schedule.command('notifications:prune', ['--read']).daily()`.

## Testing notifications

`fake()` records notifications instead of delivering them. It still checks what a real send checks (the type name, the notifiable's key, the channel names), so a test can't pass with a notification that would fail in production:

```ts title="tests/feature/publish-post.test.ts (excerpt)"
import { NotificationManagerToken } from '@strutvane/framework'
import { it } from 'vitest'
import { PostPublished } from '../../app/notifications/post-published.notification.ts'
import app from '../../bootstrap/app.ts'

// app.boot() and the test database are set up as in tests/feature/health.test.ts.
it('notifies the author when a post is published', async () => {
  const fake = app.make(NotificationManagerToken).fake()

  // Publish the post through your route or service here.

  fake.assertSentTo(alice, PostPublished, (n, channels) => n.data.slug === 'hello-world' && channels.includes('database'))
  fake.assertNotSentTo(bob, PostPublished)
  fake.assertSentTimes(PostPublished, 1)
})
```

Inside a request or `await app.run(async () => …)`, `Notification.fake()` from the facade does the same. Each `fake()` call starts a fresh recorder. The other assertions are `assertSentOnDemand`, `assertCount`, `assertNothingSent` and `assertNothingSentTo`; `fake.sent(PostPublished, alice)` lists the recorded ones. See [Mocking](../mocking/).

## Channels from packages

A package adds a channel (Slack, SMS, web push) in its provider's `register()`:

```ts title="src/provider.ts (in a package, excerpt)"
app.make(NotificationChannelRegistryToken).extend('slack', (context) => new SlackChannel(context))
```

A notification then lists `'slack'` in `via()` and has a `toSlack()` method, which the channel reads with `channelMessage(notification, 'slack', notifiable, ctx)`. See [Notification channels](../packages/notification-channels/).

:::caution[Not yet available]
These are not in Strutvane 0.4 yet:

- `node strut make:notification` (write the class by hand, as above);
- a bell or notifications page in `@strutvane/ui`;
- a realtime broadcaster for the `broadcast` channel;
- SMS, Slack, Teams, web push and other channels (they come from packages);
- a notification preference centre.
:::

## Common mistakes

### "has no toDatabase()"

```text
post-published is sent through "database" but has no toDatabase() (or it returned nothing). Add the method, or drop "database" from via().
```

**Why:** every channel in `via()` needs its `to<Channel>()` method.
**Fix:** add the method, or remove the channel from `via()`:

```ts title="app/notifications/post-published.notification.ts (excerpt)"
override toDatabase(): NotificationData {
  return { title: this.data.title, url: `/posts/${this.data.slug}` }
}
```

### The database channel fails right after I added it

**Why:** the `notifications` table doesn't exist yet, so the channel reports `failed` with a database error.
**Fix:**

```bash
node strut notifications:table
node strut migrate
```

### "not plain JSON data" when I create the notification

```text
data.post is a Post, not plain JSON data. Pass the record id or plain fields, never a model or class instance.
```

**Why:** you passed a model, a `Date` or another object as data. (For a `Date`, the hint says to pass `date.toISOString()`.)
**Fix:** pass ids and text, and a date as an ISO string:

```ts title="app/http/controllers/post.controller.ts (excerpt)"
await notify(author, new PostPublished({ title: post.title, slug: post.slug }))
```

### "must not carry secrets"

```text
Notification data must not carry secrets (it is stored, queued and shown in the bell): pass an id and load the secret where it is used.
```

**Why:** a key such as `token` or `password` is in `data` or `toDatabase()`.
**Fix:** rename the key if it isn't a secret, or pass an id and load the secret where it's used:

```ts title="app/http/controllers/invite.controller.ts (excerpt)"
// instead of { token: invite.token }
await notify(invitee, new InviteSent({ inviteId: invite.id }))
```

### A queued notification fails with "no loader is registered"

```text
post-published is queued for a "users" notifiable, but no loader is registered: call manager.resolveNotifiablesUsing('users', (id) => …) in a provider.
```

**Why:** the worker must be able to load the person by id.
**Fix:** register both in a provider (see [Queueing notifications](#queueing-notifications)):

```ts title="app/providers/app.provider.ts (excerpt)"
notifications.register(PostPublished)
notifications.resolveNotifiablesUsing('users', (id) => User.find(id))
```

### The worker says no provider registered the type

```text
A queued notification has the type "post-published", which no provider registered. Call app.make(NotificationManagerToken).register(YourNotification) in a provider.
```

**Why:** the worker process never registered the class, so it refuses to rebuild it.
**Fix:** call `notifications.register(PostPublished)` in a provider's `boot()`, then run the failed job again:

```bash
node strut queue:retry <id>
```

### `invalid_action_url`

```text
invalid_action_url
```

**Why:** a link key in `toDatabase()` holds a relative path without a leading `/`, an `http:` URL in production, or a `javascript:` link; or a mail `action()` URL isn't absolute `https:`.
**Fix:** use an app path in stored data, and an absolute `https://` URL in `action()`:

```ts title="app/notifications/post-published.notification.ts (excerpt)"
return { title: this.data.title, url: `/posts/${this.data.slug}` }
```

### Everyone got the notification twice

**Why:** the code that sends it ran twice (a retried request, two listeners).
**Fix:** send from one place, from a [unique job](../queues/#unique-jobs-never-twice-in-the-queue), or add a rate limit as a guard:

```ts title="app/notifications/post-published.notification.ts (excerpt)"
static override readonly rateLimit = { max: 1, perSeconds: 60 }
```

## Next steps

- [Mail](../mail/): mailers, templates and `mail:test`.
- [Queues](../queues/): workers for queued notifications.
- [Events](../events/): send a notification from a listener, or react to `notification.failed`.
- [Notification channels](../packages/notification-channels/): SMS, Slack, Teams and push.
