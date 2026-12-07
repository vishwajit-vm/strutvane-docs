---
title: "Browser Tests"
description: "Test your app the way people use it, in a real browser with Playwright: set it up, sign in, click through the generated screens, keep it on the test database, run headless in CI, and fix the usual failures."
---

A **browser test** opens your app in a real browser (Chromium, Firefox or WebKit), clicks buttons, fills in forms and checks what appears on screen. It tests everything at once: the React UI, the API, the database and signing in. Browser tests are slower than [HTTP tests](../http-tests/) (seconds instead of milliseconds), so keep a handful for the journeys that must never break: signing in, creating a post, checking out.

Strutvane apps use **Playwright** for this, a free, open-source browser-testing tool. It runs **headless** (without a visible window) by default, which is what CI needs, and it can open a visible browser when you want to watch.

:::tip[In short]
Add Playwright with `npm install --save-dev @playwright/test`, point its `webServer` at `npm run dev`, and run `npx playwright test`.
Start the app with `APP_ENV=testing` for these tests, so they only ever touch the test database.
:::

:::caution[Not yet available]
`@strutvane/browser-testing`, with ready-made helpers for the generated screens (the list, the form, the sidebar) and for signing in, isn't released yet. The installer's "Vitest + Playwright" answer arrives with it. Until then, set up plain Playwright by hand as below: nothing on this page needs code from Strutvane.
:::

## The smallest example

1. Add Playwright to your app and download a browser (once per computer):

   ```bash
   npm install --save-dev @playwright/test
   npx playwright install chromium
   ```

2. Tell Playwright where your app runs, and how to start it:

   ```ts title="playwright.config.ts"
   import { defineConfig } from '@playwright/test'

   export default defineConfig({
     testDir: 'tests/browser',
     use: { baseURL: 'http://localhost:3000' },
     webServer: {
       command: 'npm run dev',
       url: 'http://localhost:3000/up',
       reuseExistingServer: true,
       env: { APP_ENV: 'testing' },
     },
   })
   ```

3. Write a test:

   ```ts title="tests/browser/home.spec.ts"
   import { expect, test } from '@playwright/test'

   test('the sign-in page loads', async ({ page }) => {
     await page.goto('/login')
     await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
   })
   ```

4. Add a script, and run it:

   ```json title="package.json (excerpt)"
   { "scripts": { "test:e2e": "playwright test" } }
   ```

   ```bash
   npm run test:e2e
   ```

**What you'll see** (something like this):

```text
Running 1 test using 1 worker
  ✓  1 tests/browser/home.spec.ts:3:1 › the sign-in page loads (812ms)

  1 passed (3.1s)
```

`webServer` starts `npm run dev` when your app isn't already running, waits until `/up` answers, and stops it at the end. With `reuseExistingServer: true`, an app you already started is used as it is.

Browser test files end in `.spec.ts`, so `npm test` (Vitest, which looks for `.test.ts`) never picks them up by mistake.

## A typical test: sign in and create a post

```ts title="tests/browser/posts.spec.ts"
import { expect, test } from '@playwright/test'

test('an editor creates a post from the admin screens', async ({ page }) => {
  // Sign in
  await page.goto('/login')
  await page.getByLabel('Email').fill('e2e@example.test')
  await page.getByLabel('Password').fill(process.env['E2E_PASSWORD'] ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Open Posts from the sidebar and create one
  await page.getByRole('link', { name: 'Posts' }).click()
  await page.getByRole('link', { name: /new/i }).click()
  await page.getByLabel('Title').fill(`Written by a robot ${Date.now()}`)
  await page.getByRole('button', { name: /save|create/i }).click()

  // It's there
  await expect(page.getByText('Written by a robot')).toBeVisible()
})
```

**What you'll see:** `✓ … an editor creates a post from the admin screens (2.4s)`.

The exact labels and button names depend on your design and your language, so check them once with `npx playwright codegen` (below). Finding elements **by role and label** (`getByRole`, `getByLabel`) instead of CSS classes keeps tests working when the design changes, and checks that the screens are accessible at the same time.

## Test data and the test database

Browser tests talk to a **running app**, so they change real rows. Keep them on the test database, and keep them predictable:

1. Start the app with `APP_ENV=testing` (the `env` line in `webServer` above). The app then uses `DB_TEST_DATABASE` instead of your local database.
2. Before a run, reset the test database and seed it:

   ```bash
   APP_ENV=testing node strut migrate:fresh --seed
   ```

   Under `APP_ENV=testing`, `migrate:fresh` only ever works on the test database, and refuses when the test database isn't set apart from your local one.

3. Sign in as a **test user** your seeders create (with a password from an environment variable), not as the installer's first admin, whose one-time password must be changed at the first sign-in.
4. Give each test its own data (a unique title, such as `Written by a robot ${Date.now()}`), so tests don't trip over each other.

Never run browser tests against your development or production data: they create and delete records.

## Watching, debugging and recording

| Command | What it does |
|---|---|
| `npx playwright test --headed` | opens a visible browser window |
| `npx playwright test --ui` | Playwright's UI mode: pick tests and watch them step by step |
| `npx playwright test --debug` | pauses at each step with an inspector |
| `npx playwright show-report` | opens the HTML report of the last run, with screenshots of failures |
| `npx playwright codegen http://localhost:3000` | records your clicks and writes the test code for you |

Keep a trace of failures, so a CI failure comes with a replay:

```ts title="playwright.config.ts (excerpt)"
use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
```

## More browsers and phones

```ts title="playwright.config.ts"
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  use: { baseURL: 'http://localhost:3000' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'phone', use: { ...devices['iPhone 13'] } },
  ],
  webServer: { command: 'npm run dev', url: 'http://localhost:3000/up', reuseExistingServer: true, env: { APP_ENV: 'testing' } },
})
```

Install the extra browsers once: `npx playwright install firefox webkit`. The admin screens become a drawer menu on phones, which a phone project is a good way to check.

## In CI

Add a job that installs the browser with its system libraries and runs headless:

```yaml title=".github/workflows/e2e.yml"
name: Browser tests
on: [push]
jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - run: npm ci
      - run: npx playwright install --with-deps chromium
      - run: node strut migrate:fresh --seed
        env: { APP_ENV: testing }
      - run: npm run test:e2e
        env: { E2E_PASSWORD: '${{ secrets.E2E_PASSWORD }}' }
```

In a real project, pin each action to a commit SHA rather than a tag, so an action can't change under you.

## Platform and Docker differences

- **Windows, macOS, Linux:** Playwright runs on all three. On Linux, `npx playwright install --with-deps` also installs the system libraries the browsers need (it may ask for `sudo`).
- **With Docker:** run Playwright **on your computer**, not in the `app` container. The container has no browsers, and the app is reachable from your computer at `http://localhost:3000`. Start the app first, and keep `reuseExistingServer: true`.
- **Setting `APP_ENV` for one command on Windows (PowerShell):** `$env:APP_ENV='testing'; node strut migrate:fresh --seed`.

## Common mistakes

### "Executable doesn't exist" when the tests start

```text
Error: browserType.launch: Executable doesn't exist at …/ms-playwright/chromium-…
```

**Why:** the browsers are downloaded separately from the npm package, once per computer (and again after a Playwright upgrade).

**Fix:**

```bash
npx playwright install chromium
```

### "connect ECONNREFUSED 127.0.0.1:3000"

**Why:** the app isn't running and `webServer` isn't set up, or it runs on another port (`APP_PORT` in `.env`).

**Fix:** add `webServer` to the config, and use the port from `APP_URL` in `.env`:

```ts
use: { baseURL: 'http://localhost:3000' },
```

### A test passes locally and times out in CI

**Why:** a fixed wait (`page.waitForTimeout(1000)`) that's long enough on your laptop and too short on a busy CI machine.

**Fix:** wait for what you expect to see; Playwright retries until it appears:

```ts
await expect(page.getByText('Saved')).toBeVisible()
```

### The test signs in but lands on "Change your password"

**Why:** it signed in as the installer's first admin, whose one-time password must be changed at the first sign-in.

**Fix:** seed a dedicated test user for browser tests and sign in as that user:

```ts
await page.getByLabel('Email').fill('e2e@example.test')
```

### Tests change my development data

**Why:** the running app uses your local database.

**Fix:** start it with `APP_ENV=testing`, so it uses `DB_TEST_DATABASE`:

```ts
webServer: { command: 'npm run dev', url: 'http://localhost:3000/up', reuseExistingServer: true, env: { APP_ENV: 'testing' } },
```

## Next steps

- [Testing](../testing/): which kind of test to write for what.
- [HTTP Tests](../http-tests/): fast tests for everything the browser test doesn't need to cover.
- [Browser testing package](../packages/browser-testing/): helpers for the generated screens, later.
- [Deployment](../deployment/): the `/up` health route `webServer` waits for.
