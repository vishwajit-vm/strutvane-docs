---
title: "Cleaning Up Docker Data"
description: "Stop a project's containers, delete its local database, or remove everything Docker keeps for one project, without touching your other projects."
---

Docker keeps each project's containers, its database volume and its installed packages until you remove them, even after you delete the project folder. This page shows how to clean up **one** project without touching the others.

:::tip[In short]
`node strut services:down` stops this project's containers and keeps its data.
`node strut services:destroy` removes everything Docker holds for this project, after asking. Run it from the project folder, before you delete the folder.
:::

## The smallest example

In Docker mode, from the project folder:

```bash
node strut services:down             # stop and remove this project's containers; the database is kept
node strut services:down --volumes  # also delete this project's local database (it can't be undone)
```

**What you'll see:** the containers stop. With `--volumes`, a terminal first asks you to type the project name; in a script, add `--force` instead (without it the command stops with `services:down --volumes deletes your local database and its data. Add --force to confirm.`). Run `npm run setup` to start again with an empty database.

## Removing everything for one project: `services:destroy`

`services:destroy` comes with the `strut.js` of create-strutvane 0.5.3 and later. It removes exactly this project's containers, volumes and network, and nothing else:

```bash
node strut services:destroy
```

**What you'll see** (something like this): a list headed `This removes everything Docker holds for shop-3fa91c (this project, …):`, then a question. After you confirm, `Removed shop-3fa91c's Docker data:` with what went, and how to start again: `npm run setup`.

- **What it keeps:** volumes the compose file marks as external or names itself, and volumes of another project. (`services:down --volumes` keeps the same ones.)
- **Asking:** it always asks first. `--yes` answers for a script. When the Docker name wasn't made for this folder (an older project, or one moved here), you must type the name in a terminal, and `--yes` isn't enough.
- **When there's nothing:** `Docker holds nothing for shop-3fa91c: nothing to remove.`

Delete the folder **after** `services:destroy`: the command needs the project's `.env` to know its Docker name.

## Data left behind by a deleted folder

If you already deleted a folder, its volumes are still in Docker under its old name. Docker Desktop's **Volumes** tab lists them, or:

```bash
docker volume ls
```

Look for names that start with the old project's Docker name (`shop-3fa91c_db-data`), check that no project you still use has that name in its `.env`, and remove them with `docker volume rm <name>`. A new project never deletes such data by itself; see [Several Projects on One Computer](../docker-several-projects/#leftover-data-under-a-new-projects-name).

## Common mistakes

### "Nothing was deleted. The Docker name … needs the name typed in a terminal"

**Why:** the Docker name wasn't made for this folder, so another folder may use the same data. Deleting it needs a person to type the name; `--yes` and `--force` aren't enough.

**Fix:** run it in a terminal and type the name, or first give this project its own name, keeping its data: `node strut services:rename`.

### `services:destroy` isn't a command in my project

**Why:** the project was created with create-strutvane 0.5.2 or earlier, whose `strut.js` doesn't have it.

**Fix:** use `node strut services:down --volumes`, which removes the containers and the database volume.

## Next steps

- [Several Projects on One Computer](../docker-several-projects/): Docker names, ports and moved folders.
- [Docker](../docker/): how Docker mode works, day to day.
