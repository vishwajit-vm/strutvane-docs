---
title: "Contribution Guide"
description: "Help improve Strutvane: report a bug, fix one, improve these docs, propose a feature, or report a security issue privately, with the right repository, branch, commit format, tests and sign-off for each."
---

Strutvane is MIT-licensed and built in the open. Every kind of help counts: a clear bug report, a one-word docs fix, a failing test, a new feature, a review. This page tells you **where** each kind of change goes and **what** a pull request needs to be merged quickly.

You don't need to be a TypeScript expert to contribute. Fixing a confusing sentence on this site is a real contribution, and it starts from the **Edit this page** link at the bottom of every page.

:::tip[In short]
Open a pull request against `main` of the repository closest to your change, with tests, a changeset and signed-off commits (`git commit -s`).
Run `npm run ci` before you push: it's the same check the pull request runs.
Security problems go to private vulnerability reporting, never to a public issue.
:::

## The smallest contribution: fix a docs typo

1. Scroll to the bottom of the page with the typo and click **Edit this page**.
2. GitHub opens the page's Markdown file on the right branch (for this page, `0.4.x` of `strutvane-docs`). Click the pencil and fix the typo.
3. Click **Propose changes**, then **Create pull request**. GitHub makes a fork and a branch for you.
4. In the commit message, keep the `Signed-off-by:` line (tick "Sign off and propose changes" if GitHub offers it), or add it yourself:

   ```text
   docs: fix a typo in the mail page

   Signed-off-by: Your Name <you@example.com>
   ```

**What you'll see:** a pull request with your change. A maintainer reviews it, the docs site's checks run (links, writing guide, build), and once it's merged the site rebuilds. Thank you!

## Which repository?

| You want to change | Repository | npm package |
|---|---|---|
| the framework: routing, ORM, migrations, CLI, validation, mail, cache, queues… | `strutvane-framework` | `@strutvane/framework` |
| sign-in, tokens, teams, two-factor | `strutvane-auth` | `@strutvane/auth` |
| the admin UI's behaviour | `strutvane-ui` | `@strutvane/ui` |
| a design's look | `strutvane-design-crisp`, `strutvane-design-vivid` | `@strutvane/design-*` |
| the installer | `create-strutvane` | `create-strutvane` |
| the app template | `strutvane-skeleton` | — |
| these docs | `strutvane-docs` | — |
| decisions, RFCs, the roadmap | `strutvane` (the hub) | — |
| an add-on (files, redis, log-viewer…) | `strutvane-<name>` | `@strutvane/<name>` |

All repositories are in the `vishwajit-vm` GitHub organisation.

## Which branch?

| Your change | Target branch |
|---|---|
| Code: a bug fix, a feature or a breaking change | `main` of that repository |
| A security fix | **don't open a pull request**: report it privately (below) |
| A docs fix for one version line | that line's branch in `strutvane-docs`, such as `0.4.x` |

`main` is protected in every repository: changes reach it only through a pull request, after the checks pass. Releases are made from `main` with Changesets, so a fix that's merged ships in the next patch or minor release.

:::note
A branch per release line for the code repositories (so fixes can go to an older line and be merged up) is proposed, not in force yet. Until it is, target `main`.
:::

## Reporting a bug

Open an issue in the repository closest to the problem, with:

1. **What you did:** the smallest steps that show the bug. A fresh app (`npm create strutvane@latest bug-demo -- --yes`) with one migration is ideal.
2. **What you expected,** and **what happened instead**: the exact error, copied as text (the error page's **Copy as Markdown for AI** button works well).
3. **Versions:** the output of `node strut about --json` (it holds versions and paths, never secrets), your OS, and whether you use Docker mode.

A failing test in a pull request is the best bug report of all.

## Fixing a bug or adding a feature

1. **Set up** the repository. You need Node 24.3 or newer and npm 11.19 or newer:

   ```bash
   git clone https://github.com/vishwajit-vm/strutvane-framework.git
   cd strutvane-framework
   npm ci
   npm run ci            # the full quality gate: lint, types, tests with coverage, build
   ```

   It must be green before you change anything, so you know any failure later is yours.

2. **Branch** from `main`:

   ```bash
   git switch main
   git switch -c fix/slug-suffix-on-restore
   ```

3. **Change the code, with tests and docs.** Every behaviour has a test; data logic is tested on real database engines (no mocks for SQL); public types get type-level tests that prove misuse doesn't compile. A user-visible change updates its docs page in `strutvane-docs` in the same effort.

4. **Add a changeset** (it becomes the release note):

   ```bash
   npx changeset
   ```

5. **Run the gate again** and commit with a conventional message, signed off:

   ```bash
   npm run ci
   git commit -s -m "fix(orm): keep the slug suffix when a soft-deleted post is restored"
   ```

6. **Push and open a pull request** against `main`. Describe the problem, the fix, and how you tested it.

**What you'll see:** the pull request runs the same checks on Linux, Windows and macOS, plus a dependency audit and a secrets scan. A maintainer reviews it once they're green.

### Changing several repositories at once

Some changes touch the framework and a package together. Clone the hub and run the workspace script: it clones the sibling repositories next to each other for local development (the link between them is never committed):

```bash
git clone https://github.com/vishwajit-vm/strutvane.git
cd strutvane
node scripts/setup-workspace.mjs
```

Committed code always depends on the **published** `@strutvane/framework`, never on local links; CI refuses `link:`, `file:` and `workspace:` versions.

## What a pull request needs

- [ ] It targets `main` (or the docs line branch).
- [ ] `npm run ci` passes: lint, strict TypeScript, tests with coverage (90% lines, 90% functions, 85% branches, 90% statements), build.
- [ ] New behaviour has tests, including the failure cases; a security fix has a regression test for the whole class of bug.
- [ ] Public exports have a friendly TSDoc block (what, why, an example).
- [ ] No `any`, no non-null assertions (`!`), no decorators, no `console.*` in package code (use the logger).
- [ ] A changeset, for published packages.
- [ ] Commits follow conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`) and are signed off.
- [ ] A `TODO` or `FIXME` names an issue (`TODO(#12)`), or CI fails.
- [ ] Docs are updated, or a docs pull request is linked.

### Signing off (DCO)

The `Signed-off-by:` line certifies that you wrote the change or have the right to submit it under the project's MIT license (the [Developer Certificate of Origin](https://developercertificate.org/)). There's no contributor license agreement.

`git commit -s` adds the line from your Git name and email. Forgot it on the last commit?

```bash
git commit --amend -s --no-edit
git push --force-with-lease
```

For several commits on your branch: `git rebase --signoff main`, then push with `--force-with-lease`.

## Proposing a bigger change: RFCs

A change to a **public API**, a shared contract, the installer protocol, or a **new package** starts with an **RFC** (request for comments): a short document in the hub's `docs/rfcs/` that explains the problem, the proposed design and the alternatives. Architecture, security and process decisions are recorded as **ADRs** (architecture decision records) in `docs/adr/`. Writing code before the RFC is accepted is fine for a quick experiment, but expect the design to change.

## Improving the docs

The docs site has its own rules, in `docs/WRITING-GUIDE.md` of the docs repository, and tests check the parts a machine can check. In short:

- plain, warm words, second person, short sentences; explain every new term the first time;
- an **In short** box, a complete smallest example with **What you'll see**, then small → typical → advanced;
- a **Common mistakes** section with the exact error text and the fix;
- **npm only** in commands, `node strut …` for the CLI;
- Strutvane on its own terms: no comparisons with other frameworks;
- anything not built yet is marked "Not yet available". Never document an API that isn't released.

Check your change locally:

```bash
npm install
npm run dev        # live preview in your browser
npm run verify     # build every version, check every link, run the tests
```

## Reporting a security issue

**Never open a public issue for a security problem.** Use GitHub's **private vulnerability reporting**: the "Report a vulnerability" button on the repository's **Security** tab.

What happens next:

- an acknowledgement within **48 hours**;
- an assessment within **5 business days**;
- a fix for high and critical issues within **14 days** where feasible, made privately and released as a patch;
- coordinated disclosure, with credit to you.

## Platform notes

- **Windows:** contributions from Windows are welcome, and CI runs on Windows, macOS and Linux. The repositories' `.gitattributes` keeps line endings LF.
- **Node and npm:** Node 24.3 or newer, npm 11.19 or newer (each repository's `package.json` checks it).
- **Docker:** Strutvane's own repositories never commit Docker files. Run databases for tests however you like locally.
- **npm only:** don't commit a `pnpm-lock.yaml` or `yarn.lock`. `package-lock.json` is committed, and CI refuses packages that don't come from the npm registry.

## Code of conduct

Everyone in Strutvane spaces follows the Code of Conduct (Contributor Covenant 2.1): be kind, assume good intent, and help newcomers.

## Common mistakes

### The DCO check fails on my pull request

```text
DCO: 1 commit is missing a Signed-off-by line
```

**Why:** a commit doesn't have the `Signed-off-by:` line.
**Fix:** sign off and force-push your branch:

```bash
git commit --amend -s --no-edit
git push --force-with-lease
```

### CI fails on coverage

**Why:** new code isn't covered by tests (the gate needs 90/90/85/90).
**Fix:** add tests for the new branches, especially the failure paths, and run the gate locally:

```bash
npm run ci
```

### `npm ci` says my npm is too old

**Why:** each repository needs npm 11.19 or newer, because older npm versions quietly ignore its safety settings.
**Fix:** update npm, then try again:

```bash
npm install -g npm@latest
npm ci
```

### The docs check says "needs a Common mistakes section"

**Why:** a full docs page must have `## Common mistakes`, a code example with a language and an `:::tip[In short]` box.
**Fix:** add the missing part, following the writing guide.

## Next steps

- [Release Notes](../releases/): the support table and what's in each line.
- [Upgrade Guide](../upgrade/): what changes between lines.
- [Introduction](../introduction/): what Strutvane is.
