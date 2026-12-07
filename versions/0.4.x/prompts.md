---
title: Prompts
description: Ask questions in your own `node strut` commands (text, a choice from a list, yes or no), behave sensibly in CI and with no terminal, and see what's planned next (search, spinners, progress bars, tables and a test fake).
---

**Prompts** are the friendly questions a command asks in the terminal: "What's the post title?", a list you move through with the arrow keys, "Are you sure? (y/N)". They turn a command with ten flags into a short conversation. Strutvane's own commands and the installer already work this way, and your own commands get the same helper.

:::tip[In short]
Every command gets `prompt` next to `out`: `await prompt.text('What is the title?')`, `prompt.select(…)` and `prompt.confirm(…)`. Give each question a default or a flag too, so the command also works in CI, where nobody can answer.
:::

:::caution[What exists, and when]
- **In 0.4:** `prompt.text()`, `prompt.select()` (one choice) and `prompt.confirm()` on every command's context, and the no-terminal rules (`--no-interactive`, `--yes`, `--json`).
- **Not yet available:** `password()`, `multiselect()`, `search()`, a spinner, a progress bar, `table()`, and a fake that answers prompts in tests. The [preview below](#coming-later-more-kinds-of-prompt) shows the plan; names may change.
:::

## The smallest example

```ts title="app/console/commands/posts-create.command.ts"
import { defineCommand } from '@strutvane/framework/console'
import { Post } from '../../models/post.ts'

export const postsCreateCommand = defineCommand({
  name: 'posts:create',
  description: 'Create a draft post',
  examples: ['node strut posts:create'],
  async run({ out, prompt }) {
    const title = await prompt.text('What is the title?', { placeholder: 'Hello World' })
    const post = await Post.forceCreate({ title, status: 'draft', author_id: 1 })
    out.success(`Created "${post.title}" (${post.slug}).`)
    return { data: { id: post.id } }
  },
})
```

Register it in `bootstrap/app.ts` with `.withCommands([postsCreateCommand])` (see [Strut Console](../strut-console/)), then run it:

```bash
node strut posts:create
```

**What you'll see** (something like this):

```text
◆ What is the title?
│ Launch day
└
  ✔ Created "Launch day" (launch-day).
```

## Every kind of prompt

| Prompt | Asks for | Returns |
|---|---|---|
| `prompt.text(message, options?)` | A line of text | `string` |
| `prompt.select(message, choices, options?)` | One choice from a list | the chosen `value` |
| `prompt.confirm(message, options?)` | Yes or no | `boolean` |

### Text, with a default and validation

Use a default when most people will give the same answer, and `validate` to catch a bad answer before your code sees it:

```ts title="app/console/commands/teams-create.command.ts (excerpt)"
const name = await prompt.text('Team name?', {
  default: 'Acme',
  validate: (value) => (value.trim().length < 2 ? 'Use at least 2 characters.' : undefined),
})
```

A wrong answer shows your message under the field and asks again, so the person can fix it without starting over.

### Select one from a list

```ts title="app/console/commands/posts-create.command.ts (excerpt)"
const status = await prompt.select(
  'Which status?',
  [
    { value: 'draft', label: 'Draft' },
    { value: 'published', label: 'Published', hint: 'visible to everyone' },
  ],
  { default: 'draft' },
)
// → 'draft'
```

Each choice has a `value` (what you get back), an optional `label` (what's shown) and an optional `hint` (a short grey note).

### Confirm a dangerous step

```ts title="app/console/commands/drafts-prune.command.ts (excerpt)"
if (!(await prompt.confirm('Delete 120 old drafts?', { default: false }))) {
  out.info('Nothing deleted.')
  return { data: { deleted: 0 } }
}
```

Give destructive questions a default of **No**, so pressing Enter by habit is safe.

## In CI, scripts and with no terminal

A prompt needs a person at a terminal. When there isn't one, prompts never hang waiting:

| Situation | What a prompt does |
|---|---|
| A real terminal | Asks |
| No terminal (a pipe, a cron job), `--no-interactive` or `--json` | Takes its default; a question with **no** default stops the command with `input_required` (exit code 2) |
| `--yes` | Like no terminal, and `confirm()` answers yes |

So a CI job either succeeds the same way every time, or fails at once with a message saying what to pass.

The rule Strutvane's own commands follow: **every question also has a flag**, so the same command works in a conversation and in a script. Design yours the same way: read the flag first, and only ask when it's missing.

```ts title="app/console/commands/posts-create.command.ts"
import { defineCommand } from '@strutvane/framework/console'
import { Post } from '../../models/post.ts'

export const postsCreateCommand = defineCommand({
  name: 'posts:create',
  description: 'Create a draft post',
  flags: {
    title: { type: 'string', description: 'The post title (asked when missing)' },
  },
  examples: ['node strut posts:create', 'node strut posts:create --title "Launch day"'],
  async run({ out, prompt, flags }) {
    const title = flags.title ?? (await prompt.text('What is the title?'))
    const post = await Post.forceCreate({ title, status: 'draft', author_id: 1 })
    out.success(`Created "${post.title}" (${post.slug}).`)
    return { data: { id: post.id } }
  },
})
```

**Secrets are never flags.** A password typed on a command line ends up in shell history and process lists. Read secrets from an environment variable in scripts (the installer uses `STRUT_ADMIN_PASSWORD` and `STRUT_DB_PASSWORD`). A hidden `password()` prompt is planned.

## Windows, macOS, Linux and Docker

- Prompts work in Windows Terminal, PowerShell, cmd, macOS Terminal and Linux terminals. Arrow keys, Space and Enter behave the same everywhere.
- **With Docker**, `node strut posts:create` is forwarded into the container with your terminal attached, so prompts still work.
- Pressing Ctrl+C at a prompt stops the command cleanly (exit code 130).

## Coming later: more kinds of prompt

:::caution[Not yet available]
A preview of the plan. None of these exist in 0.4, and names may change.
:::

| Prompt | Asks for | Returns |
|---|---|---|
| `password()` | Hidden text | `string` |
| `multiselect()` | Several choices | an array of values |
| `search()` | One choice from a long list you filter by typing | the chosen value |
| `spin()` | Nothing: shows a spinner while work runs | the work's result |
| `progress()` | Nothing: shows a progress bar over a list | the results |
| `table()` | Nothing: prints rows as a table | — |

A fake that answers prompts in order is planned for tests too, so a test never waits for a keyboard. Until then, test your commands with flags (every question has one) and `--no-interactive`.

## Common mistakes

### My command stops with `input_required` in CI

```text
What is the title? needs an answer, but prompting is disabled.
Pass it on the command line, or use --yes to accept defaults.
```

**Why:** there's no terminal, and the question has no default (a title, a name).
**Fix:** pass the answer as a flag, and give the question a flag in your command:

```bash
node strut posts:create --title "Launch day"
```

### `--yes` deleted things I didn't expect

**Why:** `--yes` answers every `confirm()` with yes, including dangerous ones.
**Fix:** use `--no-interactive` in scripts instead. Then a confirm takes its default, which for dangerous steps is **No**:

```bash
node strut drafts:prune --no-interactive
```

### I put a password in a flag

**Why:** flags are saved in shell history and visible in process lists.
**Fix:** read secrets from the environment instead:

```ts title="app/console/commands/import-users.command.ts (excerpt)"
const apiKey = process.env['IMPORT_API_KEY']
if (apiKey === undefined) throw new Error('Set IMPORT_API_KEY before running this command.')
```

## Next steps

- [Strut Console](../strut-console/): writing and registering commands.
- [Installation](../installation/): the installer, the biggest user of prompts.
- [Testing](../testing/): running your command tests.
