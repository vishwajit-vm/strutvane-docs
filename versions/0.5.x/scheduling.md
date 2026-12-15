---
title: "Task Scheduling"
description: "Run commands, programs, functions and queued jobs on a timetable declared in your code, with one cron entry, no overlapping runs, one server only, time zones and hooks."
---

Every app has chores: prune old queue batches every night, send a report on weekday mornings, clean up temporary files every fifteen minutes. The **scheduler** lets you write that timetable **in your code**, next to everything else, instead of in a server's cron file that nobody remembers.

Here's the idea. The server runs **one** command every minute, `node strut schedule:run`. That command checks your timetable and starts whatever is **due** (whose time has come). Each entry in the timetable is a **scheduled task**: a `node strut` command, any program, a small function, or a queued job.

:::tip[In short]
Write your timetable in `routes/console.ts` with `defineSchedule()`, register it in `bootstrap/app.ts` with `.withSchedule(schedule)`, and let the server run `node strut schedule:run` once a minute. Add `onOneServer()` when several servers share the work.
:::

A few things worth knowing up front:
- You register the file in `bootstrap/app.ts` with `.withSchedule(schedule)`; the skeleton doesn't create it for you.
- `call()` tasks need a name: it's their identity for locks and `schedule:test`.
- Commands and programs start **without a shell**: arguments are an array, never interpreted, so a value can't turn into a second command.
- Locks live in their own `schedule_locks` table (`node strut schedule:table`), not in the cache.

## The smallest example

**Step 1: write the timetable.** The skeleton has no `routes/console.ts`, so create it. This prunes finished queue batches every night:

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule.command('queue:prune-batches').daily()
})
```

**Step 2: register it** in `bootstrap/app.ts`. A file that isn't registered is never read:

```ts title="bootstrap/app.ts (excerpt)"
import schedule from '../routes/console.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withConfig(config)
  .withProviders(providers)
  .withRouting({ web, api, apiPrefix: '/api', health: '/up' })
  // …the rest of your chain…
  .withSchedule(schedule)
  .create()
```

**Step 3: check it.**

```bash
node strut schedule:list
```

**What you'll see** (something like this):

```text
Cron       Task                            Next run                                     Options
0 0 * * *  node strut queue:prune-batches  2026-12-07 00:00 Europe/Berlin (in 9 hours)
```

**Step 4: run it.** On a server, cron runs `node strut schedule:run` every minute (see [Running the scheduler on a server](#running-the-scheduler-on-a-server)). While you develop, keep this running in a second terminal (`npm run dev` doesn't start it):

```bash
node strut schedule:work
```

At midnight it prints:

```text
✔ node strut queue:prune-batches (0.8s)
```

## What you can schedule

### A `node strut` command

`command(name, args)` starts `node strut <name> …args` as a child process, in your app's folder. Arguments are an array:

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule.command('queue:prune-batches', ['--hours=48']).daily()
  schedule.command('queue:prune-outbox').daily()
  schedule.command('cache:prune-stale').daily()
  schedule.command('notifications:prune', ['--days=30', '--read']).dailyAt('2:30')
})
```

These are the usual housekeeping chores that ship with the framework. Your own commands work the same way: write one with `defineCommand` (see [Console Commands](../strut-console/)), register it with `.withCommands([...])`, and schedule it by its name.

### Any program

`exec(file, args)` runs any executable the same way, with no shell:

```ts title="routes/console.ts"
schedule.exec('pg_dump', ['--file', 'storage/backup.sql']).dailyAt('2:00').timeout(600)
```

On Windows, `exec()` needs a real executable: without a shell, Node refuses `.cmd` and `.bat` files such as `npm`. Run `node` with the script instead.

### A small function

For a few lines that don't deserve a command, schedule a function **with a name**. It runs inside the scheduler's process, as your app, so models and facades work:

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'
import { Post } from '../app/models/post.ts'

export default defineSchedule((schedule) => {
  schedule
    .call('count-drafts', async ({ log }) => {
      const drafts = await Post.query().where('status', 'draft').count()
      log.info('Draft posts waiting', { drafts })
    })
    .hourly()
})
```

The function gets `{ app, signal, log }`: the app, a signal aborted when its `.timeout()` passes, and a logger with the task's name attached.

### A queued job

`job(Job.with(data))` only **pushes** a [queue job](../queues/) at the right time; a worker runs it, with retries and the failed-jobs list:

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'
import { SyncPartnerPrices } from '../app/jobs/sync-partner-prices.ts'

export default defineSchedule((schedule) => {
  schedule.job(SyncPartnerPrices.with({ partnerId: 'acme-wholesale' })).everyFifteenMinutes()
})
```

Prefer this for anything slow or that talks to other services: the scheduler stays quick, and failures get the queue's retries. The task is named after the job (`job sync-partner-prices`); pass a second argument to name it yourself. With `QUEUE_CONNECTION=sync` the job runs at once, inside the scheduler.

## How often: frequencies

| Method | Runs |
|---|---|
| `everyMinute()`, `everyTwoMinutes()` … `everyFiveMinutes()`, `everyTenMinutes()`, `everyFifteenMinutes()`, `everyThirtyMinutes()` | every n minutes |
| `hourly()`, `hourlyAt(17)` | every hour at minute 0 (or 17) |
| `everyTwoHours()`, `everyThreeHours()`, `everyFourHours()`, `everySixHours()`, `everyOddHour()` | every n hours |
| `daily()`, `dailyAt('13:00')`, `twiceDaily(1, 13)` | once or twice a day |
| `weekly()`, `weeklyOn(1, '8:00')` | Sundays at midnight; or a day (0 = Sunday) at a time |
| `monthly()`, `monthlyOn(4, '15:00')`, `twiceMonthly(1, 16)`, `lastDayOfMonth('17:00')` | monthly |
| `quarterly()`, `quarterlyOn(1, '0:00')`, `yearly()`, `yearlyOn(6, 1, '0:00')` | quarterly, yearly |
| `cron('0 3 * * 1')` | any **cron expression** |

A **cron expression** is five fields: minute, hour, day of month, month, day of week. `0 3 * * 1` reads "minute 0, hour 3, any day, any month, Monday": every Monday at 03:00. Names (`mon`, `jan`), `7` for Sunday and aliases such as `@daily` and `@hourly` work. Seconds and Quartz syntax are refused with a hint; the smallest step is one minute.

### Narrowing it down

The day and time helpers combine, so you can say exactly what you mean:

```ts title="routes/console.ts"
schedule.command('reports:send').weekdays().at('8:00')                   // 0 8 * * 1-5
schedule.command('reports:weekend').weekends().at('10:00')
schedule.command('backup:offsite').days([1, 3, 5]).at('1:00')             // Mon, Wed, Fri
schedule.command('partners:sync').everyFiveMinutes().between('7:00', '22:00')
schedule.command('index:rebuild').hourly().unlessBetween('9:00', '17:00')
```

`mondays()` … `sundays()` pick one day. `between()` and `unlessBetween()` read the task's own clock, and a window like `'22:00'`–`'2:00'` wraps midnight.

### Time zones

A task reads its times in `.timezone()`, else `app.schedule_timezone`, else `app.timezone` (from `APP_TIMEZONE`, which the installer asks for), else UTC:

```ts title="routes/console.ts"
schedule.command('reports:send').weekdays().at('8:00').timezone('Asia/Kolkata')
```

**Daylight saving time** is handled for you. A fixed-time task runs **once** on a switch night: a time skipped when clocks go forward runs at the first minute after the jump, and a time repeated when clocks go back runs only the first time. Tasks with a wildcard hour (`everyFifteenMinutes()`, `hourly()`) follow real time.

## When a task runs at all

```ts title="routes/console.ts"
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule.command('reports:send-to-partner').daily().environments('production')
  schedule.command('digest:send').daily().when(() => new Date().getDate() !== 25)
  schedule.command('feeds:import').hourly().skip(async (app) => app.config('app.debug') === true)
  schedule.command('health:report').everyFiveMinutes().evenInMaintenanceMode()
})
```

| Option | Meaning |
|---|---|
| `environments('production', 'staging')` | only when `APP_ENV` is one of these (your laptop never mails a partner by accident) |
| `when(condition)` / `skip(condition)` | run only if true / skip if true; checked each time the task is due; a boolean or a (possibly async) function of the app |
| `evenInMaintenanceMode()` | also run while the app is `down`; by default due tasks are skipped then ([Maintenance Mode](../maintenance-mode/)) |

A condition that throws counts as a failed run (`schedule_task_failed`).

## Never twice at the same time: `withoutOverlapping`

If a task can take longer than its interval (a 15-minute sync that sometimes takes 20), the next run could start while the last one is still going. `withoutOverlapping()` skips the new run until the old one has finished:

```ts title="routes/console.ts"
schedule.command('partners:sync').everyFifteenMinutes().withoutOverlapping(30)
```

**What you'll see** when a run is skipped:

```text
Skipped node strut partners:sync: the previous run is still going
```

The lock expires after the minutes you pass (default 1,440, a day), so a crashed run never blocks the task forever. Pick a lifetime a bit longer than a normal run.

## Only on one server: `onOneServer`

With three servers each running `schedule:run`, a daily task would run **three times**. `onOneServer()` lets only one server per minute run it:

```ts title="routes/console.ts"
schedule.command('digest:send').weeklyOn(1, '8:00').onOneServer()
```

**What you'll see:** the digest goes out once. The other servers print `Skipped node strut digest:send: another server ran it`.

### The lock table

Both options keep their locks in the `schedule_locks` table. Create it once:

```bash
node strut schedule:table
node strut migrate
```

Taking a lock is atomic on SQLite, PostgreSQL, MySQL and MariaDB, so all servers must use the **same database**. A task that asked for a lock and can't get one fails (`schedule_locks_unavailable`) instead of running unlocked. Lock expiry uses each server's clock, so keep servers in sync with NTP. Packages can keep locks elsewhere (Redis, for example) by binding `ScheduleLockStoreToken` from `@strutvane/framework/schedule`.

## Long tasks: `runInBackground` and `timeout`

Due tasks run **one after another** by default. `runInBackground()` starts a task and moves on to the next due task at once. `timeout(seconds)` stops a run that takes too long:

```ts title="routes/console.ts"
schedule.exec('pg_dump', ['--file', 'storage/backup.sql']).dailyAt('2:00').runInBackground().timeout(600)
```

On timeout, a child process **and everything it started** get SIGTERM, then SIGKILL (on Windows, `taskkill /T /F` ends the tree). A `call()` or `job()` task sees its `signal` aborted. Either way the run counts as failed with `schedule_task_timeout`.

## Hooks: before, after, success and failure

Run code around a task, for example to raise the alarm when the weekly digest fails:

```ts title="routes/console.ts"
import { Log } from '@strutvane/framework/facades'
import { defineSchedule } from '@strutvane/framework/schedule'

export default defineSchedule((schedule) => {
  schedule
    .command('digest:send')
    .weeklyOn(1, '8:00')
    .before(() => Log.info('Weekly digest starting'))
    .after(({ outcome }) => Log.info('Weekly digest done', { status: outcome?.status }))
    .onSuccess(({ outcome }) => Log.info('Weekly digest sent', { ms: outcome?.durationMs }))
    .onFailure(({ task, outcome }) => Log.critical('Weekly digest FAILED', { task: task.label, error: outcome?.message }))
})
```

Hooks run in this order: `before`, the task, `after`, then `onSuccess` or `onFailure`. Each gets `{ task, outcome }` (no `outcome` in `before`). The outcome has `status`, `durationMs`, `exitCode`, a `code` and `message` on failure, and the last few KB of a child's output in `output`. A hook that throws is logged; the task's result stands. Route `critical` to Slack in `config/logging.ts` and someone hears about it at once ([Logging](../logging/)).

## Output and logs

Each run logs `Scheduled task started`, `Scheduled task finished` (with the duration and exit code) or `Scheduled task failed`, and skips, through your app's logger. A child's output is free text that log redaction can't see (it may quote a token), so by default only its size is logged (`outputBytes`).

```ts title="routes/console.ts"
schedule.command('feeds:import').hourly().logOutput()                           // last 4 KB into the logs
schedule.command('reports:build').daily().sendOutputTo('storage/logs/reports.log')    // replaced each run
schedule.command('reports:audit').daily().appendOutputTo('storage/logs/audit.log')    // appended
```

Output files must stay inside your app (`schedule_output_outside_app` otherwise). Add `.name('reports.daily')` to give a task a stable name, and `.description('Daily sales report')` to change the label `schedule:list` and the logs show.

## Running the scheduler

| Command | What it does |
|---|---|
| `node strut schedule:run` | runs the tasks due this minute and exits; exit code 1 if one failed. Cron calls it every minute |
| `node strut schedule:work` | runs the scheduler every minute in the foreground (development, containers) |
| `node strut schedule:list [--timezone=Asia/Kolkata]` | every task with its next run |
| `node strut schedule:test [--name=reports.daily]` | runs one task now; asks which one when you leave out `--name` |
| `node strut schedule:table` | writes the `schedule_locks` migration |
| `node strut schedule:clear-locks` | deletes every scheduler lock (after a crash) |

`schedule:test` ignores the frequency, conditions, environments and maintenance mode; `withoutOverlapping()` still applies. `--name` matches a task's `.name()`, its id, its label or its target, so `--name=queue:prune-batches` works.

`schedule:work` runs each minute on its own, so a long task never delays the next minute. On the first Ctrl+C or SIGTERM nothing new starts, running tasks finish, and it exits with 0; a second signal stops at once.

`schedule:clear-locks` is only for when no `schedule:run` or `schedule:work` is running. Unless `APP_ENV` is `local`, `test`, `testing` or `development`, it needs `--force --i-understand`.

### Running the scheduler on a server

On a server, cron (or your platform's equivalent) runs `schedule:run` **every minute**. That's the only cron entry your app needs.

**Linux and macOS** (`crontab -e` as the user that owns the app):

```text
* * * * * cd /var/www/my-app && node strut schedule:run >> /dev/null 2>&1
```

The output can go nowhere because every run is logged through your app's logger in `storage/logs/`.

**Windows (Task Scheduler):** create a task that repeats every minute, with:

```text
Program:    node
Arguments:  strut schedule:run
Start in:   C:\apps\my-app
```

**Containers (Kubernetes, ECS, Fly…):** run **one** extra container from the same image with the command `node strut schedule:work`, next to your web and worker containers. Run exactly one replica, or add `onOneServer()` to every task, so tasks don't run once per copy.

**A PaaS:** use its cron feature to run `node strut schedule:run` every minute, or a worker process running `node strut schedule:work`.

### Tasks from packages

A package adds its own tasks from its provider, and they join yours:

```ts title="src/provider.ts (in a package)"
app.addSchedule((schedule) => schedule.command('billing:sync').hourly().onOneServer())
```

## With Docker or without Docker

- **With Docker,** `node strut schedule:work` (or `schedule:list`, `schedule:test`) typed on your computer is forwarded into the `app` container. You don't install cron on your computer.
- **Without Docker,** `node strut schedule:work` runs on your machine; for a server, use cron (Linux, macOS) or Task Scheduler (Windows) as above.
- **Windows, macOS and Linux** behave the same, except `exec()` on Windows (see [Any program](#any-program)) and how a timed-out process tree is stopped.

:::caution[Not yet available]
- Sub-minute tasks (`everySecond()`, `everyTenSeconds()`).
- Pinging a URL before or after a task, mailing a task's output, and a command that interrupts running tasks.
- A "missed schedule" screen and health check. ([@strutvane/queue-dashboard](../packages/queue-dashboard/) shows the schedule next to your queues.)
:::

## Common mistakes

### My task never runs

**Why:** either nothing calls `schedule:run`, or `routes/console.ts` isn't registered. In the second case every `schedule:*` command warns:

```text
warning: routes/console.ts exists but bootstrap/app.ts registers no schedule: import it and add .withSchedule(schedule).
```

**Fix:** register the file, add the cron line (or run `schedule:work`), then check:

```bash
node strut schedule:list
```

### A task with `withoutOverlapping()` or `onOneServer()` always fails

```text
warning: Failed node strut partners:sync: The task's lock couldn't be taken: no such table: schedule_locks [schedule_locks_unavailable]
```

**Why:** the lock table doesn't exist yet.
**Fix:** create it:

```bash
node strut schedule:table
node strut migrate
```

### My task runs three times

**Why:** three servers (or container replicas) each run the scheduler, and the task isn't limited to one.
**Fix:** add `onOneServer()`, and make sure every server uses the same database:

```ts title="routes/console.ts (excerpt)"
schedule.command('digest:send').weeklyOn(1, '8:00').onOneServer()
```

### `schedule.call()` throws "needs a name"

```text
A scheduled call needs a name made of letters, digits and . _ : @ / - (got "…").
```

**Why:** the name is the task's identity for locks and `schedule:test`.
**Fix:** pass it first:

```ts title="routes/console.ts (excerpt)"
schedule.call('count-drafts', async ({ log }) => {
  log.info('Counting drafts')
}).hourly()
```

### Two tasks have the same identity

```text
schedule_duplicate_task
```

**Why:** you declared the same command at the same times twice.
**Fix:** remove one, or tell them apart with `.name('…')`:

```ts title="routes/console.ts (excerpt)"
schedule.command('reports:send').dailyAt('6:00').name('reports-morning')
```

### The task ran an hour early (or late)

**Why:** the task's time zone isn't what you expected.
**Fix:** set it on the task and check with `schedule:list`:

```ts title="routes/console.ts (excerpt)"
schedule.command('reports:daily').dailyAt('6:00').timezone('Europe/Berlin')
```

### A task is skipped "the previous run is still going" for hours

**Why:** a run crashed while holding its overlap lock, which lives a day by default.
**Fix:** give the lock a shorter lifetime that's still longer than a normal run, or clear it once nothing is running:

```bash
node strut schedule:clear-locks
```

### A scheduled function can't read tenant tables

```text
tenant_required
```

**Why:** a `call()` task runs with no team, so with tenancy on, the tenant scope refuses tenant tables. That's on purpose: it keeps one team's data from leaking into another's.
**Fix:** loop over the teams and wrap each one's work in `runWithTenant()`, or schedule a [queued job](../queues/) per team:

```ts title="routes/console.ts (excerpt)"
import { runWithTenant } from '@strutvane/framework/database'

schedule.call('nightly-cleanup', async () => {
  for (const tenantId of await activeTeamIds()) {   // activeTeamIds and cleanUpDrafts are your own functions
    await runWithTenant(tenantId, () => cleanUpDrafts())
  }
}).daily()
```

## Next steps

- [Queues](../queues/): run the slow part of a scheduled task in the background.
- [Console Commands](../strut-console/): write your own `node strut` commands to schedule.
- [Deployment](../deployment/): where the scheduler and workers run in production.
- [Logging](../logging/): where task runs and failures are written.
