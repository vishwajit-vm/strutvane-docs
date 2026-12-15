---
title: "Deprecations"
description: "Everything deprecated in this line, what replaces it and when it will be removed."
---

Before something is removed from Strutvane, it's **deprecated** first: still there and still working, but marked as going away, so you have time to move. In your editor a deprecated name shows struck through, with a note naming its replacement.

In 0.5, the deprecated names are leftovers from the first, model-first version of the framework that new apps never use: the old `route.get()`, `route.post()`, `route.put()`, `route.patch()` and `route.delete()` builders (use `Route.get()` and friends in your routes files instead, see [Routing](../routing/)), and the old model-first migration planning (apps write migrations with `make:migration` instead, see [Migrations](../migrations/)). Renamed and uppercase error codes still work and print a deprecation warning; they're removed in a later release (since 0.5.1 the warning no longer names a version). In the inspector add-on, the list's `next_cursor` is deprecated in favour of `meta.page.nextCursor` (inspector 0.2). The packages retired earlier, each with its replacement, are listed in the [release notes](../releases/), and the rules are on [Versioning & Support](../versioning/).

:::note[Being written]
This page is being written for 0.5. The summary above is accurate; the full list with examples is on its way. Until then, the [release notes](../releases/) and the [upgrade guide](../upgrade/) list what changed in 0.5.
:::
