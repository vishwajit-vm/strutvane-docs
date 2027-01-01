---
title: Strut Console
description: How `node strut` works (listing, help, typo hints, exit codes, Docker forwarding), and how to write, register and test your own commands with typed arguments and flags.
---

`node strut` is your app's command line. You use it to create files (`make:migration`), change the database (`migrate`), look inside the app (`route:list`, `about`) and run your own commands. This page explains how it works and how to add commands of your own. Every built-in command is listed in the [CLI Reference](../cli-reference/).

:::tip[In short]
Type `node strut list` to see every command, and `node strut help <command>` for one of them.
Your own commands are plain objects made with `defineCommand()`, registered with `.withCommands([...])` in `bootstrap/app.ts`. `node strut make:command` writes one for you.
:::

## The smallest example

From your project folder:

```bash
node strut list
```

**What you'll see** (shortened, something like this):

```text
Usage: node strut <command> [arguments] [flags]

  about            Show the app name, environment, database, routes and providers
  dev              Start the app for development, API and UI on one port
  make:controller  Create a controller in app/http/controllers
  make:migration   Create a migration (and the model, for create_*_table)
  migrate          Run the migrations
  route:list       List every registered route
  …

Run `node strut help <command>` for details.
```

`node strut` with no command does the same as `node strut list`, and `node strut help` is another name for it.

## How `node strut` works

`strut.js` is a small file in your project's root folder. It's a plain `.js` file run by `node`, so it works the same in **PowerShell, cmd, bash and zsh**: there's no `.cmd` or `.ps1` wrapper, no PowerShell execution-policy prompt, and no `--` needed before flags. `npx strutvane <command>` does the same.

What happens when you type a command:

1. `strut.js` handles a few commands itself (`setup`, and in Docker mode `services:*`, `shell` and `db:shell`).
2. In Docker mode, everything else is forwarded into the `app` container.
3. Otherwise it runs the `strutvane` program of your installed `@strutvane/framework`, with your arguments passed on exactly as typed.
4. The framework finds the command (its own, your app's and your packages'), checks the arguments and flags, and **boots** your app when the command needs it, so `config()`, `route()` and models work.
5. It exits with the command's exit code.

## Getting help

```bash
node strut help make:controller
node strut make:controller --help     # the same
```

**What you'll see** (something like this):

```text
Create a controller in app/http/controllers

Usage: node strut make:controller <name> [flags]

Arguments:
  name               The controller class name, e.g. CustomerController (required)

Flags:
  --resource         A CRUD controller for a model, extending ResourceController
  --model <Model>    The model it serves (default: from the name); implies --resource

Examples:
  node strut make:controller CustomerController --resource
  node strut make:controller Billing --model=Invoice
  node strut make:controller ReportController
```

Flags with a value are written `--model=Invoice` or `--model Invoice`. Every command also understands the shared flags, such as `--json`, `--dry-run`, `--force` and `--quiet`. Since framework 0.6.1, `--dry-run` reaches only commands that can really preview (they declare `supportsDryRun: true`); every other command refuses it with `dry_run_unsupported` (exit code 2) before it runs, so a preview can never change anything.

## Typos and mistakes

Strutvane never answers a typo with a stack trace. Every mistake prints **what happened** (`✖`) and **how to fix it** (`→`):

```bash
node strut rout:list
```

```text
  ✖ Unknown command "rout:list".
  → Run `node strut help` to see every command.
```

## Exit codes

Scripts and CI can rely on these; a code never changes meaning once released:

| Code | Means |
|---|---|
| `0` | Success |
| `1` | Something failed (an unexpected error, a failed migration or seeder, a failed child process) |
| `2` | Invalid usage: an unknown command or flag, a bad or missing argument |
| `3` | Validation failed: config, `.env`, a doctor check, missing tables, a model used in a way the message names (`invalid_model_options`) |
| `4` | Conflict: a file exists and is yours |
| `5` | The database refused or couldn't be reached: `database_unreachable`, `database_login_failed`, `database_permission_denied` |
| `6` | Something is pending (for example migrations not run yet) |
| `7` | A package doesn't match this framework version |
| `130` | Stopped with <kbd>Ctrl</kbd>+<kbd>C</kbd> |

```bash
node strut route:list || echo "the app doesn't boot"
```

## Machine-readable output: `--json`

Commands print JSON for scripts and AI agents when you add `--json`:

```bash
node strut route:list --json
node strut about --json
node strut models --json
```

**What you'll see:** one JSON object with the command's data, in the same envelope for every command, so a script can read any of them the same way.

`about` never prints secrets: no keys, no passwords, no full database URLs, so it's safe to paste into a bug report.

## With Docker or without

| | With Docker | Without Docker |
|---|---|---|
| `node strut migrate` | Forwarded into the `app` container for you | Runs on your computer |
| `node strut shell` | A shell inside the app container (bash, or sh) | A shell here |
| `node strut npm install x` | npm **inside** the container (also `npx` and `node`) | npm here |
| `node strut services:up` / `services:down` | Starts or stops the containers | Not needed |
| Arguments | Passed through exactly, with no shell (`a&b`, `$(…)`, `%PATH%` arrive as typed) | The same |
| Exit codes | Passed back from the container | — |

The forwarder in `strut.js` needs Node on your computer; nothing else does. See [Docker](../docker/).

## Writing your own command

A command is an object made with `defineCommand()`. Arguments and flags are **data**, so `help`, checking and the types all come from one place.

The quickest start is to let Strutvane write the file:

```bash
node strut make:command SendReports
```

**What you'll see:** a new file in `app/console/commands/`, with a `defineCommand({ … })` ready to fill in and a comment saying how to register it.

### Small: a command with no input

```ts title="app/console/commands/inspire.command.ts"
import { defineCommand } from '@strutvane/framework/console'

export const inspireCommand = defineCommand({
  name: 'inspire',
  description: 'Print a quote',
  run({ out }) {
    out.line('Simplicity is the soul of efficiency.')
    return undefined
  },
})
```

Register it in `bootstrap/app.ts`:

```ts title="bootstrap/app.ts"
// the rest of the file is unchanged
import { inspireCommand } from '../app/console/commands/inspire.command.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  // …the rest of your chain…
  .withCommands([inspireCommand])
  .create()
```

```bash
node strut inspire
```

**What you'll see:**

```text
Simplicity is the soul of efficiency.
```

### Typical: arguments, flags and your models

```ts title="app/console/commands/posts-publish.command.ts"
import { CliError, defineCommand } from '@strutvane/framework/console'
import { Post } from '../../models/post.ts'

export const publishPostCommand = defineCommand({
  name: 'posts:publish',
  description: 'Publish a post by its slug',
  args: {
    slug: { required: true, description: 'The post to publish (its slug)' },
  },
  flags: {
    preview: { type: 'boolean', description: 'Show what would change, change nothing' },
    note: { type: 'string', description: 'A note for the log' },
  },
  examples: ['node strut posts:publish hello-world', 'node strut posts:publish hello-world --preview'],
  async run({ args, flags, out }) {
    const post = await Post.query().where('slug', args.slug).first()
    if (!post) throw new CliError('post_not_found', { params: { slug: args.slug } })
    if (flags.preview) {
      out.info(`Would publish "${post.title}".`)
      return { data: { slug: args.slug, changed: false } }
    }
    post.fill({ status: 'published' })
    await post.save()
    out.success(`Published "${post.title}"${flags.note === undefined ? '' : ` (${flags.note})`}.`)
    return { data: { slug: args.slug, changed: true } }
  },
})
```

Inside `run`:

| You get | Type |
|---|---|
| `args.slug` | `string` (a required argument) |
| `flags.preview` | `boolean` (a boolean flag) |
| `flags.note` | `string \| undefined` (a string flag) |
| `out.line()`, `out.info()`, `out.success()`, `out.warn()`, `out.table()` | Friendly output |
| `prompt` | Ask questions (see [Prompts](../prompts/)) |

The types come from the declaration, so `flags.nope` doesn't compile. Return `{ data }` for `--json`, or nothing. To fail, **throw** a `CliError` with a stable code: the runner prints it the same way as every built-in error and sets the exit code (`1` by default, or pass `exitCode`).

```bash
node strut posts:publish hello-world --note "launch day"
```

**What you'll see:**

```text
  ✔ Published "Hello World" (launch day).
```

Your commands run without a tenant (an operator's tool belongs to no team). With tenancy on, choose the tenant yourself for model queries; see [Tenancy](../tenancy/).

### Advanced: a command from a package

A package adds its commands from its service provider:

```ts title="node_modules/@acme/billing/src/billing.provider.ts"
import { ServiceProvider, type Application } from '@strutvane/framework'
import { billingSyncCommand } from './billing-sync.command.ts'

export class BillingServiceProvider extends ServiceProvider {
  override register(app: Application): void {
    app.addCommand(billingSyncCommand)
  }
}
```

**What you'll see:** `billing:sync` in `node strut list` once the provider is in `bootstrap/providers.ts`. See [Service Providers](../providers/).

## Testing a command

Run the real command from your test, exactly as you would in a terminal, and check its output and exit code:

```ts title="tests/console/inspire.test.ts"
import { spawnSync } from 'node:child_process'
import { expect, test } from 'vitest'

test('inspire prints a quote', () => {
  const result = spawnSync(process.execPath, ['strut', 'inspire'], {
    encoding: 'utf8',
    env: { ...process.env, APP_ENV: 'testing' },
  })
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('Simplicity is the soul of efficiency.')
})
```

**What you'll see** with `npm test`: the test passes. See [Console Tests](../console-tests/) for more.

## Not yet available

:::caution[Not yet available]
These are planned and not built in 0.6:

- `node strut lint` and `node strut format`, to run the Biome config every app ships with;
- `node strut publish <package>`, to copy a package's files into your app so you can change them;
- `make:*` commands that ask their questions when run with no arguments;
- **isolated commands** (only one copy runs at a time, guarded by a lock), and help for handling **signals** (<kbd>Ctrl</kbd>+<kbd>C</kbd>, a container stop) in your own long-running commands.

For overlapping scheduled runs, the scheduler already has `withoutOverlapping()`; see [Task Scheduling](../scheduling/).
:::

## Common mistakes

### "Cannot find module '…\strut'"

```text
Error: Cannot find module 'C:\Users\you\strut'
```

**Why:** `strut.js` is in your project folder, and you ran `node strut` from somewhere else.

**Fix:** go to the project folder first:

```bash
cd my-app
node strut list
```

### My command isn't in `node strut list`

**Why:** it isn't registered.

**Fix:** add it in `bootstrap/app.ts` (or `app.addCommand()` in a provider's `register()`):

```ts
.withCommands([inspireCommand])
```

### "Unknown command" for a command that exists

```text
  ✖ Unknown command "posts:publsh".
  → Run `node strut help` to see every command.
```

**Why:** a typo in the name, or the command was registered under another name. The exit code is `2`, so a CI step fails clearly.

**Fix:** check the spelling in `node strut list`.

### "Dependencies are not installed yet"

```text
Dependencies are not installed yet. Run: npm run setup
```

**Why:** `strut.js` couldn't find `@strutvane/framework` in `node_modules`.

**Fix:** install and finish setup:

```bash
npm run setup
```

### `sv` or `strut` "is not recognized as a command"

**Why:** there's no global `strut` command; it's always `node strut` (or `npx strutvane`).

**Fix:** type it with `node`:

```bash
node strut list
```

### PowerShell swallows my quotes

**Why:** PowerShell and bash quote differently, and some characters (`&`, `|`, `$`) mean something to the shell before Node sees them.

**Fix:** wrap such arguments in single quotes, in PowerShell and bash alike. `node strut` passes them on unchanged, also into Docker:

```powershell
node strut posts:publish hello-world --note 'a&b'
```

## Next steps

- [CLI Reference](../cli-reference/): every built-in command.
- [Prompts](../prompts/): asking questions in your commands.
- [Service Providers](../providers/): commands from packages.
- [Task Scheduling](../scheduling/): running commands on a schedule.
