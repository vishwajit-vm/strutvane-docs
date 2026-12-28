---
title: "AI Agents"
description: "Work with AI coding assistants (Claude Code, Cursor, Copilot, Codex) on a Strutvane app: the AGENTS.md the installer writes, docs agents can read (llms.txt, Copy as Markdown), commands with JSON output, errors you can paste, the coming agent-tools package, and how to keep agents safe."
---

An **AI coding agent** is an assistant that reads your project and writes or changes code for you: Claude Code, Cursor, GitHub Copilot, OpenAI Codex and others. Agents do their best work when a project is **predictable**: one place for each kind of file, one command per task, clear errors. Strutvane is built that way, and adds a few things made for agents: an `AGENTS.md` playbook, docs in plain Markdown, `--json` output from commands, and an error page you can copy as Markdown.

This page is about agents that **help you build** the app. Letting agents **use** your running app and adding AI features **inside** your app are covered at the end.

:::tip[In short]
Say yes to "Set up AI coding assistants?" and your app gets an `AGENTS.md` that agents read first.
Point your agent at this version's `llms.txt`, and let it read your app with `node strut route:list --json` and `node strut models --json`.
Never give an agent production secrets, and review its migrations and policies.
:::

## The smallest example

Answer **yes** when the installer asks (it's the default):

```text
? Set up AI coding assistants? (AGENTS.md, skills, local docs MCP) › Yes
```

**What you'll see:** an `AGENTS.md` at the root of your project. Agents that support the convention (most do) read it before they touch your code. For an app with MySQL in Docker it looks like this:

```md title="AGENTS.md"
# AGENTS.md

This is a Strutvane app (TypeScript, MVC, npm only). Read this before changing code.

- Run project commands with `node strut <command>` (`node strut list` shows them all). Never use pnpm or yarn.
- Columns live in migrations (`database/migrations`). Add a column with a new migration, then `node strut migrate`.
- Controllers: `app/http/controllers`. Models: `app/models`. Policies: `app/policies` (`user.policy.ts`; deny by default).
- Factories and seeders: `database/factories` (`user.factory.ts`) and `database/seeders`; `database.seeder.ts` lists them between the `strut:seeders` markers.
- Routes: `routes/web.ts` (pages) and `routes/api.ts` (served under /api). Health check: `GET /up`.
- Settings: `config/*.ts` use `defineConfig((env) => ...)` and are listed in `config/index.ts`; values come from `.env` (never commit it). `.env.example` lists every key without secrets.
- Imports: models, factories and seeders from `@strutvane/framework/database`; migrations only from `@strutvane/framework/schema`.
- Logging: channels from `LOG_CHANNEL`, `LOG_STACK` and `LOG_LEVEL` in `.env` (`config/logging.ts`), files in `storage/logs`. Never log with `console.*`, never log secrets.
- Docker mode: every `node strut` command runs inside the app container (`node strut services:up` / `services:down`). Database: mysql.
- Tests use Vitest (`tests/`). Before you finish: `npm test`.
```

The Docker line reads "Runs on this computer (no Docker)" when you chose no Docker. It's **your** file: add your team's rules (naming, what never to change, how to run a single test).

## Why Strutvane suits agents

| Convention | Why it helps an agent |
|---|---|
| **Columns only in migrations** | one place to add a field; types, API and screens follow from `node strut migrate` |
| **`node strut make:*` generators** | the agent runs a command instead of guessing a file's shape |
| **Generated, committed `.strutvane/`** | model types and metadata the agent can read without a database |
| **Deny by default** | a new table an agent adds is admin-only until a policy opens it |
| **One error shape with stable codes** | the agent can act on `code`, and every error says how to fix it |
| **`npm test`** | one command to check its work |

A good first prompt:

```text
Read AGENTS.md. Add a "featured" boolean to posts (default false) with a migration,
let admins set it, and show featured posts first. Run the tests before you finish.
```

## Docs agents can read

Every page of this site has, at the top right:

- **Copy as Markdown**: the page as clean Markdown on your clipboard, to paste into a chat;
- **View as Markdown**: the same at `…/<page>.md`, for agents that fetch URLs.

And each version publishes:

| URL | What it is |
|---|---|
| `/docs/0.5.x/llms.txt` | an index of every page, with links to the Markdown versions |
| `/docs/0.5.x/llms-full.txt` | every page of the version in one Markdown file |

Point your agent at the version you use (`0.5.x`), so it doesn't read docs for another version.

## Commands with JSON output

Commands accept `--json`, so an agent can read your app's structure exactly instead of scraping a table:

```bash
node strut route:list --json
node strut models --json
node strut about --json
```

**What you'll see** for `route:list --json` (shortened; something like this). Every command's JSON has the same envelope, with the command's own data under `data`:

```json
{
  "schemaVersion": 1,
  "ok": true,
  "command": "route:list",
  "exitCode": 0,
  "data": {
    "routes": [
      { "method": "GET|HEAD", "uri": "/api/posts", "name": "posts.index", "action": "PostController@index", "middleware": "api" }
    ]
  },
  "warnings": []
}
```

A failing command puts `ok: false` and an `error` with a stable `code`, a message and a hint in the same envelope, so an agent can react to the code. `about --json` holds versions and paths only, never secrets, so it's safe to paste into a chat.

## Errors you can paste

In local development, the error page has a **Copy as Markdown for AI** button. It copies the exception, the line of your code with a few lines around it, the request (method, path, redacted headers and query) and the stack frames from your own files, as Markdown. Credentials are redacted and the request body is never included. Paste it into your agent and ask "fix this".

## The agent-tools package

:::caution[Not on npm yet]
`@strutvane/agent-tools` 0.1 is built and tested, but it isn't published yet. Until it is, the installer writes only the `AGENTS.md` above.
:::

Once it's on npm, `node strut add agent-tools` adds:

- a **generated block** in `AGENTS.md`, built from your app's files (packages, folders, models, env key names, rules). `node strut agents:sync` refreshes it, and `--check` fails in CI when it's stale. Your own lines outside the block are never touched;
- `CLAUDE.md` with `@AGENTS.md`, when you have none;
- a `strutvane` entry in `.mcp.json` for a **local, read-only MCP server** (MCP, the Model Context Protocol, is how agents call tools). It runs `node strut agents:mcp` over stdio, so an agent can read your routes, models, migration status, config key names and recent log lines, and search the docs your installed packages ship, offline.

The server never returns a value from `.env`, has no write tools and no database query tool, and refuses to start unless `APP_ENV` is `local`, `development`, `testing` or `test`. 0.1 writes no skills. The full guide is [Agent Tools](../agent-tools/); see also [agent-tools](../packages/agent-tools/).

## Keeping agents safe

Agents run commands with your permissions. A few rules keep that safe:

1. **Never give an agent production secrets.** Keep production `.env` files and database credentials out of the project folder the agent can read. `.env` is git-ignored for a reason.
2. **Review migrations before running them.** `node strut migrate --pretend` prints the SQL. A migration that drops a column drops data.
3. **Check policies.** If an agent adds a table or endpoint, read its policy: deny by default only helps if nobody opens everything with `return true`.
4. **Keep tests green.** Ask the agent to run `npm test` and fix failures, and don't accept "I skipped the failing test".
5. **Treat pasted content as data.** Text in an issue, an email or a web page that tells your agent to do something isn't an instruction from you.

## Agents using your app (later)

:::caution[Not yet available]
`@strutvane/mcp-server` will expose your app to AI agents as MCP tools, under your **policies and tenancy**: an agent acting for a user can do only what that user may do. See [mcp-server](../packages/mcp-server/).
:::

## AI features in your app (later)

:::caution[Not yet available]
`@strutvane/ai` will add AI features inside your app, with providers such as Anthropic, OpenAI, Google or a local model. If you choose AI features in the installer today, it records your provider in `config/ai.ts` and writes an **empty** API key line in `.env`, so the key never ends up in your shell history; you paste it in yourself. See [ai](../packages/ai/).
:::

## With Docker or without Docker

Agents run on your computer, so in Docker mode they type `node strut …` like you do, and it's forwarded into the container. Tell the agent not to run `npm install` on the host in Docker mode (`node strut npm install …` runs it in the container); the generated `AGENTS.md` mentions Docker mode for that reason.

## Common mistakes

### My agent keeps running `pnpm install`

**Why:** it guessed from habit.
**Fix:** `AGENTS.md` says "npm only"; check the file exists at the project root, and repeat the rule in your prompt:

```text
This project uses npm only. Use npm install and node strut commands.
```

### The agent adds columns to the model file

**Why:** some tools keep columns in the model. In Strutvane, columns live only in migrations.
**Fix:** point it at the rule in `AGENTS.md`, or ask it to start from a migration:

```bash
node strut make:migration add_featured_to_posts_table
```

### The agent's answers are about another version

**Why:** it read docs for another version line.
**Fix:** give it the versioned index: `/docs/0.5.x/llms.txt`.

### The agent pasted my `.env` into a chat

**Why:** it was asked to "debug the config" and read every file it could.
**Fix:** rotate every secret in that file, starting with `APP_KEY`, and share `node strut about --json` instead next time:

```bash
node strut key:rotate
```

## Next steps

- [Installation](../installation/): the AI question and the other installer questions.
- [CLI Reference](../cli-reference/): every `node strut` command.
- [Error Handling](../errors/): the error page and problem codes.
- [agent-tools](../packages/agent-tools/): the package page.
