---
title: "Several Projects on One Computer (Docker)"
description: "Run more than one Strutvane app in Docker mode on the same computer: what the installer does about names and ports today, and the full guide coming in create-strutvane 0.5.3."
---

You can keep several Strutvane apps on one computer, each with its own containers, ports and database. This page will explain how to run them side by side in Docker mode.

What create-strutvane 0.5.2 already does for you:

- **Ports:** when the app, database or mail ports (3000, 3306 or 5432, 8025) are taken, the installer picks the next free one and writes it into `.env` (`Ports checked (3000 in use, using 3001)`).
- **Old data with the same name:** Docker names a project's volumes after it (`my-app_db-data`), and they outlive a deleted folder. Setup looks for them before the containers first start; with `--yes`, in CI or without a terminal it deletes nothing and gives the new project the next free name (`my-app-2`) in `COMPOSE_PROJECT_NAME`. See [Installation](../installation/#with-docker-or-without-docker).

:::caution[Coming in create-strutvane 0.5.3]
The step-by-step guide (two projects with the same folder name, ports taken after setup, several `npm run dev` at once) arrives with create-strutvane 0.5.3, which is being built now. This page describes only what 0.5.2 does.
:::

:::note[Being written]
This page is being written. The summary above is accurate for create-strutvane 0.5.2; the full guide comes with 0.5.3. Until then, the [Docker](../docker/) page covers one project.
:::
