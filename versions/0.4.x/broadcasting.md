---
title: "Broadcasting"
description: "Push changes to open browser tabs as they happen: live-updating tables, notifications that appear without a reload, who's-online lists. How @strutvane/realtime is planned to work, with public, private and presence channels authorised by your policies."
---

Normally a page shows what the server said when it loaded, and nothing changes until you reload. **Broadcasting** lets the server **push** a message to every open tab that's listening: "post 42 was published", "Grace is now editing this invoice", "you have a new notification". Tables refresh themselves, the bell lights up, and two people editing the same record see each other.

Messages travel over a **WebSocket**: a connection the browser keeps open to the server, so the server can send at any time. A **channel** is a named stream of messages ("posts", "posts.42"); a page **subscribes** to the channels it cares about.

:::tip[In short]
Broadcasting will come with the `@strutvane/realtime` package, which isn't built yet.
The plan: channel access decided by your policies (the same rules as the API), team-scoped channel names, and live admin tables with no code from you.
:::

:::caution[Coming after 1.0]
Broadcasting is **planned, not built**: `@strutvane/realtime` is on the roadmap after 1.0 ("money, realtime and collaboration"). Until the package is published, the installer doesn't offer "Live updates".

What's decided: a WebSocket server you run yourself, a small browser client, private and presence channels authorised by policies, model broadcasting, `config/broadcasting.ts`, `routes/channels.ts`, a dev process that `npm run dev` starts, team-scoped channel names, payloads filtered by your read rules, and a `Broadcaster` service other packages (charts, notifications) use when it's installed.

**Proposed API (a sketch: every name may change).** The code on this page shows the intended shape.
:::

## What exists in 0.4

The framework already has the meeting point for live notifications: a notification's `broadcast` channel (`toBroadcast()`) hands its message to whatever is bound to `NotificationBroadcasterToken`, on the private channel `notifications.<type>.<id>`. Nothing is bound out of the box, so a realtime add-on can plug in later without changing your notification classes. See [Notifications](../notifications/).

Until then, leave `broadcast` out of `via()`. Without a broadcaster, the channel fails closed: it reports an error (`notification_broadcaster_not_configured`) naming what to install, instead of quietly dropping the message.

```ts title="app/notifications/invoice-paid.notification.ts"
// the rest of the notification class is unchanged
via() {
  return ['database']   // add 'broadcast' once a realtime add-on is installed
}
```

**What you'll see** today: the notification lands in the bell's list.

## The smallest example (preview)

1. Add the package:

   ```bash
   node strut add realtime
   ```

   **What you'd see** (a sketch):

   ```text
     ✔ Installed @strutvane/realtime
     ✔ Wrote config/broadcasting.ts and routes/channels.ts
     ✔ Registered the "realtime" dev process (npm run dev starts it)
   ```

2. Open the **Posts** screen in two browser windows, signed in as two different users of the same team.
3. Publish a post in one window.

**What you'd see:** the other window's table updates within a moment, without a reload, showing only the posts that user may see.

That's model broadcasting, switched on for every generated resource. The rest of this page is for your own screens and events.

## Channels: public, private and presence (preview)

| Kind | Who may listen | Example | Use it for |
|---|---|---|---|
| **Public** | anyone, signed in or not | `status` | a public status banner |
| **Private** | signed-in users your rule allows | `posts.42` | updates about one record |
| **Presence** | like private, and everyone sees who else is listening | `posts.42.editing` | "Grace is also editing this post" |

Private and presence channels are **authorised**: when a tab subscribes, the server asks your rule whether this user may listen. A refused subscription is refused quietly; the tab learns nothing about the channel.

### Authorising channels

```ts title="routes/channels.ts"
import { allows } from '@strutvane/framework'
import { defineChannels } from '@strutvane/realtime'
import { Post } from '../app/models/post.ts'
import { PostPolicy } from '../app/policies/post.policy.ts'

const policy = new PostPolicy()

export default defineChannels((channel) => {
  // Only users who may view the post hear about it. The same policy as GET /api/posts/{post}.
  channel.private('posts.{post}', { post: Post }, (user, post) => allows(policy, 'view', user, post))

  // Presence: return what others may see about this user (never more than their name).
  channel.presence('posts.{post}.editing', { post: Post }, async (user, post) =>
    user !== null && (await allows(policy, 'update', user, post)) ? { id: user.id, name: user.name } : false,
  )
})
```

`{post}` would be bound like a route parameter, so the rule receives the post, or the subscription fails as "not found" when the user may not see it.

**Team-scoped by construction:** channel names would be prefixed with the current team behind the scenes. A user of team A subscribing to `posts.42` subscribes to team A's `posts.42`; there's no way to name another team's channel.

## Broadcasting your own events (preview)

Make an event broadcastable by saying which channels it goes to:

```ts title="app/events/post-published.event.ts"
import { defineBroadcast } from '@strutvane/realtime'
import type { Post } from '../models/post.ts'

export const PostPublished = defineBroadcast('post.published', (post: Post) => ({
  on: [`posts.${post.id}`, 'posts'],
  payload: { id: post.id, title: post.title, slug: post.slug },
}))
```

Send it from your code:

```ts title="app/http/controllers/post.controller.ts"
import { broadcast } from '@strutvane/realtime'
import { PostPublished } from '../../events/post-published.event.ts'

await broadcast(PostPublished(post), { afterCommit: true })
```

**What you'd see:** every tab subscribed to `posts.42` or `posts` receives `{ id: 42, title: 'Hello world', slug: 'hello-world' }`.

- **`afterCommit: true`** waits until the database transaction has committed, so listeners never fetch a post that doesn't exist yet.
- **Payloads are filtered** through the model's serializer and read rules: hidden and secret columns are never sent, even if you pass the whole model.
- Broadcasting goes through the [queue](../queues/), so a slow WebSocket server never slows down the request.

### Model broadcasting

Every generated resource would broadcast `created`, `updated`, `deleted` and `restored` for its records, on a channel per record and one per list. The admin tables listen to the list channel and refetch the rows the user may see (they don't trust the pushed data to decide visibility).

## Listening in the browser (preview)

The package's client would connect to the app's WebSocket server, signed in with the session cookie:

```ts title="resources/ui/lib/live.ts"
import { realtime } from '@strutvane/realtime/client'

const live = realtime()

// A private channel
const unsubscribe = live.private('posts.42').listen('post.published', (post) => {
  showToast(`"${post.title}" is live`)
})

// A presence channel
live.presence('posts.42.editing')
  .here((people) => showEditors(people))
  .joining((person) => addEditor(person))
  .leaving((person) => removeEditor(person))

// Later, when the page goes away
unsubscribe()
```

## Running the server (preview)

- **Development:** `npm run dev` would start the WebSocket server as one more process. In Docker mode it runs in the `app` container like everything else.
- **Production:** run it as its own long-running process (or container) next to the web server. With more than one WebSocket server, they share messages through Redis (see [Redis](../redis/)).
- Behind a proxy, allow WebSocket upgrades on the realtime path, and keep the connection timeout above the client's ping interval.

## When the connection drops (planned behaviour)

| Situation | What users see |
|---|---|
| Wi-Fi drops, laptop sleeps | the client reconnects by itself and re-subscribes; tables refetch once to catch up on what they missed |
| The WebSocket server is down | the app works normally; pages stop updating live, and a quiet "Live updates paused" notice appears |
| A subscription is refused | nothing is shown; the channel stays silent |
| The session expires | subscriptions to private channels end; the usual session-expired notice appears |

Live updates are a convenience on top of the normal API, never the only way to see data.

## Common mistakes

### `node strut add realtime` can't find the package

**Why:** `@strutvane/realtime` isn't published yet; it's planned for after 1.0.

**Fix:** for now, refresh data when the user returns to the page, or poll gently with your own code:

```ts title="resources/ui/lib/poll.ts"
export function every(seconds: number, refresh: () => void): () => void {
  const id = setInterval(refresh, seconds * 1000)
  return () => clearInterval(id)
}
```

### My notification fails with "notification_broadcaster_not_configured"

**Why:** the notification lists `broadcast` in `via()`, and in 0.4 nothing is bound to `NotificationBroadcasterToken`, so the channel has nowhere to send. It fails closed on purpose, so a message is never lost without a word.

**Fix:** remove `broadcast` from `via()` and keep `database`, so the bell still shows it:

```ts
via() {
  return ['database']
}
```

### I'm worried another team's updates could appear

**Why:** with the planned design this can't happen through channel names (they're team-scoped); only a custom server-side broadcast that deliberately sends another team's data could.

**Fix:** broadcast inside the team's context; requests and queued jobs carry it for you.

## Next steps

- [Events](../events/): the event system broadcasting builds on.
- [Notifications](../notifications/): the bell and the `broadcast` channel.
- [Redis](../redis/): sharing messages between several servers.
- [@strutvane/realtime](../packages/realtime/): the package page.
