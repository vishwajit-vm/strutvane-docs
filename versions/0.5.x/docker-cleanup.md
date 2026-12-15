---
title: "Cleaning Up Docker Data"
description: "Stop a project's containers, delete its local database, and free the disk space Docker keeps: what works today, and the full guide coming in create-strutvane 0.5.3."
---

Docker keeps each project's containers, its database volume and its installed packages until you remove them, even after you delete the project folder. This page will explain how to clean up one project without touching the others.

What works today, in Docker mode, from the project folder:

```bash
node strut services:down             # stop and remove this project's containers; the database is kept
node strut services:down --volumes  # also delete this project's local database (it can't be undone)
```

**What you'll see:** the containers stop. With `--volumes`, a terminal first asks you to type the project name; in a script, add `--force` instead (without it the command stops with `services:down --volumes deletes your local database and its data. Add --force to confirm.`). Run `npm run setup` to start again with an empty database.

:::caution[Coming in create-strutvane 0.5.3]
A one-step clean-up for one project (its containers, volumes and network together), and the guide for data left behind by deleted folders, arrive with create-strutvane 0.5.3, which is being built now. This page describes only what 0.5.2 does.
:::

:::note[Being written]
This page is being written. The commands above are accurate for create-strutvane 0.5.2; the full guide comes with 0.5.3. Until then, see [Docker](../docker/).
:::
