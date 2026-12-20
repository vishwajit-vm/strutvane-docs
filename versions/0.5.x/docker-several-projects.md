---
title: "Several Projects on One Computer (Docker)"
description: "Run more than one Strutvane app in Docker mode on the same computer: each project's own Docker name, ports that move when they're taken, moved and copied folders, and giving an older project its own name."
---

You can keep several Strutvane apps on one computer, each with its own containers, ports and database, and run them side by side in Docker mode. Since create-strutvane 0.5.3, every new project gets its own **Docker name**, so two projects never touch each other's data, even when both folders are called `shop`.

:::tip[In short]
Create each project as usual. Its Docker name (`COMPOSE_PROJECT_NAME` in `.env`) is the folder name plus a random code, so projects never share containers or data.
When a port is taken, the project moves to a free one and prints the new address: open the address it prints.
:::

Everything on this page is about projects created with **create-strutvane 0.5.3 or later**. The behaviour lives in the project's own `strut.js`, which the installer writes when it creates the project. A project created with an earlier installer keeps its plain name (see [An older project with a plain name](#an-older-project-with-a-plain-name)).

## The smallest example

Two projects with the same folder name, in two different places:

```bash
cd ~/work
npm create strutvane@latest shop -- --docker --yes
cd ~/experiments
npm create strutvane@latest shop -- --docker --yes
```

**What you'll see** in each project's `.env` (the code is random, so yours differs):

```ini
COMPOSE_PROJECT_NAME=shop-3fa91c
```

```ini
COMPOSE_PROJECT_NAME=shop-8b04d2
```

Each project has its own containers (`shop-3fa91c-app-1`, `shop-8b04d2-app-1`), its own database volume and its own network. The session cookie name (`SESSION_COOKIE` in `.env`) carries the same code, so signing in to one project on `localhost` never signs you out of the other.

## The Docker name

A **Docker name** (Docker calls it the Compose project name) is the prefix of every container, volume and network that belongs to one project. Every `node strut services:*` command uses it, so it only ever touches its own project.

- It's written **once**, when the project is created, and kept in `.env`. Moving the folder keeps it, and with it the project's data.
- It must be lowercase letters, digits and `-`. An invalid name in `.env` is refused, and the message points to `node strut services:rename`.
- A teammate's fresh clone gets its own name when `npm run setup` writes its `.env`.

## Ports that are taken

Each project publishes ports on your computer: the app (`APP_PORT`, 3000), the database (`FORWARD_DB_PORT`) and Mailpit (`FORWARD_MAILPIT_PORT`, 8025). Two projects, or a database installed on your computer, often want the same ones.

At `node strut services:up`, `npm run dev` and `npm start`, the project checks every port it publishes. When another program holds one, it moves to the next free port, saves it in `.env` and says so, something like:

```text
Port 3000 (app) is in use by another program, so this project now uses 3001: saved as APP_PORT=3001, APP_URL=http://localhost:3001 in .env.
```

So check the address it prints after a start. Docker's raw "port is already allocated" error no longer appears.

## Running a project twice

A second `npm run dev` of the **same** project replaces only the dev server: the containers keep running, and the first terminal says it was replaced. When a container stops underneath a running command (`services:down` in another terminal, or Docker Desktop quit), a line says so and names `node strut services:up`.

## Leftover data under a new project's name

Docker keeps volumes until you remove them, even after you delete a folder. When setup finds Docker data under a new project's name, it **never deletes it by default**:

- data that a running container or another folder uses is never offered for removal: the new project takes a new name instead;
- volumes on their own are described as possibly belonging to a moved project;
- containers are never force-removed.

## Moved and copied folders

Setup records which folder the Docker name was made for, in `.strutvane/local/docker-name.json` (git-ignored, and specific to this computer).

| What happened | What the project does |
|---|---|
| You **moved** the folder | Asks once whether it was moved (in a terminal); in a script, say so with `node strut services:up --adopt-moved`. After that it uses its containers and data as before. Deleting data from the new folder still asks you to type the name. |
| You **copied** the folder (`cp -r`) | Refuses before it touches the original's data. Give the copy its own name with `node strut services:rename`. |
| The recorded folder is on a drive or share that isn't connected | Never takes over the data without `--adopt-moved`, because the original may simply be unplugged. |
| The record comes from another computer, or was committed to git | Refused as machine-local, with the fix (`git rm --cached .strutvane/local/docker-name.json`). |
| Containers under the same name were made in **another** folder | Refused, so a project never takes over another one's containers. |

## Removing one project's Docker data: `services:destroy`

```bash
node strut services:destroy
```

It lists exactly this project's containers, volumes and network, then asks before it removes them. Volumes the compose file marks as external, or names itself, and volumes of another project are kept. Unless the Docker name was made for this folder, you type the name to confirm. `--yes` skips the question in scripts. See [Cleaning Up Docker Data](../docker-cleanup/).

## An older project with a plain name

A project created before create-strutvane 0.5.3 keeps the plain name in its `.env` (`COMPOSE_PROJECT_NAME=shop`), so two such projects with the same folder name share containers and data. Give one its own name, keeping its data:

```bash
node strut services:down
node strut services:rename
```

**What you'll see** (something like this): the old and new name (`shop → shop-5c71e0`), the volumes it copies to the new name, then `Done: this project's Docker name is shop-5c71e0. Start it: node strut services:up`. It's refused while the project runs, and it never removes the old volumes for you, because another folder named the old way may still use them. `services:rename` comes with the `strut.js` of create-strutvane 0.5.3 and later.

## Common mistakes

### The app opens on another port than before

**Why:** another program held the port when the project started, so it moved to a free one and saved it in `.env`.

**Fix:** open the address the start printed (or `APP_URL` in `.env`). To get the old port back, stop the other program, set `APP_PORT` (and `APP_URL`) in `.env`, then start again.

### "Note: the Docker name … Give this project its own name"

```text
Note: the Docker name "shop" (COMPOSE_PROJECT_NAME in .env) … Give this project its own name, keeping its data: node strut services:rename
```

**Why:** the project still has a plain Docker name, which another project may share.

**Fix:**

```bash
node strut services:rename
```

### "this folder is a copy of it"

```text
The Docker name "shop-3fa91c" belongs to the project in /home/you/work/shop, which still exists: this folder is a copy of it. Nothing was started, so its data is untouched.
```

**Why:** the Docker name was recorded for another folder that still exists, so this folder is a copy. Using the same name would let it change the original's data.

**Fix:** give the copy its own name with `node strut services:rename`. If you really moved the project and the original folder is on a drive that isn't connected, say so once: `node strut services:up --adopt-moved`.

## Next steps

- [Docker](../docker/): how Docker mode works, day to day.
- [Cleaning Up Docker Data](../docker-cleanup/): remove one project's containers and data.
- [Installation](../installation/): every question and flag.
