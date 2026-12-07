---
title: "Console Tests"
description: "Test node strut commands, including your own: run a command inside a test with runCli, answer its questions with a scripted prompter, check what it printed and its exit code, and run the real node strut process for the paths that matter most."
---

Your app has commands: the built-in ones such as `node strut migrate`, and your own, such as `node strut posts:archive-drafts`. A **console test** runs a command, answers its questions for it, and checks what it printed and its **exit code** (the number a command ends with: `0` for success, anything else for a problem). Write one for every command your team or your scheduler relies on.

There are two ways to run a command in a test: **in the same process** with `runCli()`, which is fast and captures the output in memory, or as a **real process**, exactly as a person types it.

:::tip[In short]
`await runCli({ argv: ['posts:archive-drafts', '--dry'], cwd, builtins: BUILTIN_COMMANDS, streams })` runs a command line in-process and returns its exit code, without ever ending your test.
Keep the logic in a small function you can test directly, and the command thin.
:::

## Exit codes

Every `node strut` command ends with one of these codes, so a test (or a script) can tell what happened:

| Code | Means |
|---|---|
| `0` | success |
| `1` | an unexpected failure |
| `2` | a usage mistake: an unknown command or flag, a missing or bad argument |
| `3` | a validation problem (config, `.env`, failed checks) |
| `4` | a conflict (a file exists and is yours) |
| `5` | a database problem |
| `6` | something is pending (for example migrations that haven't run) |
| `7` | an incompatible package version |
| `130` | interrupted with Ctrl+C |

They're exported as `EXIT` from `@strutvane/framework/console` (`EXIT.USAGE` is `2`).

## A command of your own

`node strut make:command` writes a command file for you:

```bash
node strut make:command ArchiveDrafts --command=posts:archive-drafts
```

**What you'll see** (something like this):

```text
✔ Created app/console/commands/archive-drafts.command.ts
```

Fill it in, and keep the real work in a function of its own, so you can test it without the console:

```ts title="app/console/commands/archive-drafts.command.ts"
import { defineCommand, EXIT } from '@strutvane/framework/console'
import { archiveDrafts } from '../../services/archive-drafts.ts'

/** `node strut posts:archive-drafts`: archive drafts nobody touched for a while. */
export const archiveDraftsCommand = defineCommand({
  name: 'posts:archive-drafts',
  description: 'Archive drafts not touched for a number of days',
  flags: {
    days: { type: 'string', default: '90', description: 'Age in days' },
    dry: { type: 'boolean', description: 'Only count, change nothing' },
  },
  examples: ['node strut posts:archive-drafts --days=30'],
  async run({ flags, out }) {
    const days = Number(flags.days)
    if (!Number.isInteger(days) || days < 1) {
      out.warn(`--days must be a whole number of days, got "${flags.days}".`)
      return { exitCode: EXIT.VALIDATION }
    }
    const count = await archiveDrafts(days, flags.dry === true)
    out.success(flags.dry === true ? `${count} drafts would be archived.` : `Archived ${count} drafts.`)
    return { data: { count } }
  },
})
```

Register it in `bootstrap/app.ts` with `.withCommands([archiveDraftsCommand])`, and `node strut help posts:archive-drafts` shows its flags.

## The smallest example: `runCli()` in a test

`runCli()` runs one command line and returns its exit code. It never ends the process and never writes to your terminal: you hand it two functions that collect what it prints.

```ts title="tests/feature/archive-drafts.test.ts"
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { BUILTIN_COMMANDS, runCli } from '@strutvane/framework/console'
import app from '../../bootstrap/app.ts'
import { archiveDraftsCommand } from '../../app/console/commands/archive-drafts.command.ts'
import { migrateTestDatabase } from '../support/test-database.ts'

beforeAll(async () => {
  process.env['APP_ENV'] = 'testing'
  process.env['APP_KEY'] = `base64:${randomBytes(32).toString('base64')}`
  await migrateTestDatabase()
  await app.boot()
})

afterAll(async () => {
  await app.shutdown()
})

/** Runs one command line in-process and keeps what it printed. */
async function strut(...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const exitCode = await app.run(() =>
    runCli({
      argv,
      cwd: process.cwd(),
      builtins: BUILTIN_COMMANDS,
      streams: { stdout: (text) => out.push(text), stderr: (text) => err.push(text) },
      appCommands: async () => [archiveDraftsCommand],
    }),
  )
  return { exitCode, out: out.join(''), err: err.join('') }
}

it('counts in a dry run', async () => {
  const result = await strut('posts:archive-drafts', '--dry')
  expect(result.exitCode).toBe(0)
  expect(result.out).toContain('would be archived')
})

it('refuses a bad --days', async () => {
  const result = await strut('posts:archive-drafts', '--days=soon')
  expect(result.exitCode).toBe(3)
  expect(result.err).toContain('--days must be a whole number of days, got "soon".')
})
```

**What you'll see:**

```text
 ✓ tests/feature/archive-drafts.test.ts (2 tests) 35ms
```

`app.run(…)` makes the booted app the current one, so the command's models use the test database.

### Reading the result as JSON

Every command accepts `--json`. It then prints exactly one JSON document instead of text, which is easier to check than wording:

```ts
const result = await strut('posts:archive-drafts', '--dry', '--json')
const envelope = JSON.parse(result.out) as { ok: boolean; exitCode: number; data: { count: number } }
expect(envelope.ok).toBe(true)
expect(envelope.data.count).toBe(0)
```

**What you'll see:** a passing test. The document has `schemaVersion`, `ok`, `command`, `exitCode`, `data`, `warnings`, and an `error` with a `code` when something went wrong.

## Usage mistakes exit with 2

The console explains typos and missing arguments, and ends with exit code `2`:

```ts
it('refuses an unknown flag', async () => {
  const result = await strut('posts:archive-drafts', '--dyr')
  expect(result.exitCode).toBe(2)
})
```

**What you'll see:** a passing test, and in the captured error output a message that names the flag and a hint: "Run `node strut help posts:archive-drafts` to see its flags."

## Questions: a scripted prompter

A command can ask questions through `ctx.prompt` (`text()`, `select()` and `confirm()`). In a test there's no keyboard, so pass a **prompter** that answers from a script:

```ts title="app/console/commands/team-invite.command.ts"
import { defineCommand } from '@strutvane/framework/console'

export const teamInviteCommand = defineCommand({
  name: 'team:invite',
  description: 'Invite someone to a team',
  async run({ prompt, out }) {
    const email = await prompt.text('Email address?')
    const role = await prompt.select('Role?', [{ value: 'admin' }, { value: 'member' }])
    if (!(await prompt.confirm(`Invite ${email} as ${role}?`))) return { exitCode: 1 }
    out.success(`Invitation sent to ${email}.`)
    return { data: { email, role } }
  },
})
```

```ts title="tests/feature/team-invite.test.ts (excerpt)"
import type { Prompter } from '@strutvane/framework/console'

/** Answers each question from the list, in order, and fails on an unexpected one. */
function scripted(answers: Record<string, string | boolean>): Prompter {
  const answer = (message: string): string | boolean => {
    const value = answers[message]
    if (value === undefined) throw new Error(`Unexpected question: ${message}`)
    return value
  }
  return {
    interactive: true,
    confirm: async (message) => answer(message) === true,
    text: async (message) => String(answer(message)),
    select: async (message) => String(answer(message)),
  }
}

it('invites after confirmation', async () => {
  const out: string[] = []
  const exitCode = await app.run(() =>
    runCli({
      argv: ['team:invite'],
      cwd: process.cwd(),
      builtins: BUILTIN_COMMANDS,
      streams: { stdout: (text) => out.push(text), stderr: () => undefined },
      appCommands: async () => [teamInviteCommand],
      prompter: scripted({
        'Email address?': 'grace@example.com',
        'Role?': 'member',
        'Invite grace@example.com as member?': true,
      }),
    }),
  )
  expect(exitCode).toBe(0)
  expect(out.join('')).toContain('Invitation sent to grace@example.com.')
})
```

**What you'll see:** a passing test. A question the script doesn't know fails the test at once, instead of waiting for a keyboard.

### Without a terminal

In CI and scripts there's nobody to answer. Without a terminal (or with `--no-interactive`), a question that has no default stops the command with `input_required` and exit code `2`, and `--yes` accepts every default. Test that path too, by leaving `prompter` out of `runCli()`.

:::caution[Not yet available]
A fluent test helper that runs a command and checks its questions, output and exit code in one chain is designed but not built yet. The small `strut()` function above does the same job for now.
:::

## Testing a real process

Sometimes you want to be sure a command works exactly the way a person starts it: through `node strut`, in a separate process, with the real `.env` handling. Do it for a few critical paths:

```ts title="tests/feature/strut-process.test.ts"
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

it('node strut route:list works as a real process', () => {
  const result = spawnSync(process.execPath, ['strut.js', 'route:list', '--json'], {
    encoding: 'utf8',
    env: { ...process.env, APP_ENV: 'testing' },
  })
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: true })
})
```

These take about a second each (a cold start of `node strut`), so keep them few.

## Platform and Docker differences

- **In-process tests** (`runCli()`) behave the same on Windows, macOS and Linux: no shell, no quoting.
- **Real-process tests** use `process.execPath` (the running Node) and a list of arguments, never a shell string, so PowerShell, cmd and bash all behave the same. Node 24.3 or newer is needed.
- **Docker mode:** run `npm test` inside the `app` container, so commands reach the test database there.

## Common mistakes

### The command can't find its models

```text
OrmUsageError: No database connection is set yet. …
```

**Why:** `runCli()` ran outside the app, so the command's models had no connection.

**Fix:** boot the app first and run the command inside it:

```ts
await app.boot()
await app.run(() => runCli({ argv, cwd: process.cwd(), builtins: BUILTIN_COMMANDS, streams }))
```

### My command isn't found (exit code 2)

**Why:** it isn't registered, so the console doesn't know the name.

**Fix:** pass it in `appCommands` in the test, and register it in `bootstrap/app.ts` for real use:

```ts
.withCommands([archiveDraftsCommand])
```

### The test checks text that changes

**Why:** wording and colours can change between versions; a check on a whole sentence breaks for no good reason.

**Fix:** check the exit code and the `--json` document instead:

```ts
const envelope = JSON.parse((await strut('posts:archive-drafts', '--dry', '--json')).out)
```

### My command works in the terminal but fails in the test

**Why:** the test runs with `APP_ENV=testing` and the test database, so the data the command expects isn't there.

**Fix:** create the data the command needs in the test first (see [Database Testing](../database-testing/)).

## Next steps

- [CLI Reference](../cli-reference/): every built-in command.
- [Testing](../testing/): the kinds of tests and how to run them.
- [Mocking](../mocking/): the clock and faked services.
- [Database Testing](../database-testing/): checking what a command changed.
