<div align="center">

# Strutvane Docs

**The versioned documentation site for [Strutvane](https://github.com/vishwajit-vm/strutvane).**

[![Live on Vercel](https://img.shields.io/badge/live-strutvane--docs.vercel.app-000?logo=vercel)](https://strutvane-docs.vercel.app/)
[![Deploy docs](https://github.com/vishwajit-vm/strutvane-docs/actions/workflows/deploy.yml/badge.svg)](https://github.com/vishwajit-vm/strutvane-docs/actions/workflows/deploy.yml)
[![Built with Starlight](https://img.shields.io/badge/built%20with-Starlight-ff5d01)](https://starlight.astro.build)
[![Code: MIT](https://img.shields.io/badge/code-MIT-green.svg)](LICENSE)
[![Content: CC BY 4.0](https://img.shields.io/badge/content-CC%20BY%204.0-lightgrey.svg)](LICENSE)

</div>

**Live site:** https://strutvane-docs.vercel.app/ (redirects to the current version, `/docs/0.8.x/introduction/`)

**Mirror on GitHub Pages:** https://vishwajit-vm.github.io/strutvane-docs/ (the same build under `/strutvane-docs/`; the URL table below uses the Pages paths, and on Vercel the `/strutvane-docs` prefix is simply absent)

This repository is what Vercel and GitHub Pages build. The docs are **written in the hub** ([`spikes/15-versioned-docs-site`](https://github.com/vishwajit-vm/strutvane/tree/main/spikes/15-versioned-docs-site) in `vishwajit-vm/strutvane`) and imported here with one command. How the site works, and why, is in [DESIGN.md](DESIGN.md) (the hub's design notes, imported with the site). How pages are written is in [docs/WRITING-GUIDE.md](docs/WRITING-GUIDE.md).

## URLs

| URL | What it is |
|---|---|
| `/strutvane-docs/` and `/strutvane-docs/docs/` | Redirect to the current version's Introduction |
| `/strutvane-docs/docs/0.8.x/{page}/` | Strutvane 0.8 (current) |
| `/strutvane-docs/docs/0.7.x/{page}/` | Strutvane 0.7 (end of life since 0.8.0, 2027-01-01: before 1.0 only the newest line gets fixes) |
| `/strutvane-docs/docs/0.6.x/{page}/` | Strutvane 0.6 (end of life since 0.7.0, 2027-01-01) |
| `/strutvane-docs/docs/0.5.x/{page}/` | Strutvane 0.5 (end of life since 0.6.0, 2027-01-01) |
| `/strutvane-docs/docs/0.4.x/{page}/` | Strutvane 0.4 (end of life since 0.5.0, 2026-12-13) |
| `/strutvane-docs/docs/0.3.x/{page}/` | Strutvane 0.3 (end of life since 0.4.0, 2026-12-06) |
| `/strutvane-docs/docs/0.2.x/{page}/` | Strutvane 0.2 (end of life: it shipped only pre-releases) |
| `/strutvane-docs/docs/0.1.x/{page}/` | Strutvane 0.1 (end of life, with an "old version" banner) |
| `/strutvane-docs/docs/latest/{page}/`, `/strutvane-docs/docs/{page}/` | Redirect to the same page in the current version |
| `/strutvane-docs/docs/0.8.x/{page}.md`, `…/llms.txt`, `…/llms-full.txt` | Markdown exports for "Copy as Markdown" and AI tools |
| `/strutvane-docs/versions.json` | The support table (which lines exist, which is current) |
| Old v1 URLs such as `/strutvane-docs/getting-started/quick-start/` | Redirect to the matching 0.1.x page, or to the 0.1.x home when 0.1.x didn't keep that page ([`scripts/v1-redirects.mjs`](scripts/v1-redirects.mjs)) |

Every page has a version switcher at the top of the menu: it opens the same page in the other version, or that version's home when the page doesn't exist there.

## Branches, and why both versions build from `main`

| Branch | What it holds |
|---|---|
| `main` | The versioned site: site code, `versions.json`, and every version's pages in `versions/<branch>/` (`versions/0.8.x`, `versions/0.7.x`, `versions/0.6.x`, `versions/0.5.x`, `versions/0.4.x`, `versions/0.3.x`, `versions/0.2.x`, `versions/0.1.x`). Pushing to `main` deploys. |
| `0.1.x` | The original v1 site (the old unversioned Starlight site), frozen with its full history. Not deployed: its pages were imported into `versions/0.1.x` in the new format. |

The design ([DESIGN.md](DESIGN.md), "How versions map to code branches") gives each docs line a branch and reads a **released** line's pages straight from that branch (`'0.2.x': { git: { ref: 'origin/0.2.x', path: 'content' } }` in `docs.sources.ts`). Each version is still built separately, under its own `/docs/<branch>/` path with its own search index, and the builds are merged into one site. Today **both versions build from `main`'s `versions/` folders** (the snapshot's `docs.sources.ts`, unchanged), because:

- **0.3 was added the same way** (2026-12-06): `versions/0.3.x` started as a copy of `versions/0.2.x`, `versions.json` made 0.3 current (released 2026-12-05) and 0.2 end of life, and `docs.sources.ts` reads all three lines from `main`. No per-line branch was cut yet.
- **0.4 too** (2026-12-07): `versions/0.4.x` started as a copy of `versions/0.3.x`, every page was re-checked against the 0.4.0 packages and rewritten in friendlier words, `versions.json` made 0.4 current (released 2026-12-06) and gave 0.3 security fixes until 2027-06-06. That window was withdrawn on 2027-01-01: before 1.0 only the newest line gets fixes (hub SECURITY.md), so 0.3 and 0.4 are now end of life (DESIGN.md, "Support policy corrected").
- **The `0.1.x` branch holds the v1 site in its old format** (`src/content/docs/`, its own sidebar config), not the `content/` + `navigation.json` layout the build reads. Its pages were converted into `versions/0.1.x` instead, so the archive stays exactly as it was published.
- **The pages are written in the hub.** A branch per line here would mean a second place to edit. One import from the hub keeps one source of truth.

When 0.2.0 ships, follow "Releasing a new docs version" in [DESIGN.md](DESIGN.md): freeze the line onto a `0.2.x` branch with its pages in `content/`, and point `docs.sources.ts` at `origin/0.2.x`. The workflows already check out every branch (`fetch-depth: 0`).

## Update the docs (one command)

Pages are edited in the hub, committed there, then imported here:

```bash
# in the local workspace (this repo at packages/docs/ inside the hub folder)
npm run sync            # import the hub's COMMITTED snapshot (git HEAD) of the docs folder
npm ci
npm run verify          # build every version, check every link, type-check, run the tests
git add -A
git commit -s -m "docs: sync from hub <short sha>"
git push origin main    # deploys
```

[`scripts/sync-from-hub.mjs`](scripts/sync-from-hub.mjs) options: `--hub <path>` (default `../..`), `--ref <git ref>` (default `HEAD`; for example `origin/main` to publish only what is pushed), `--allow-dirty`, `--dry-run` (print what would be removed and which files are kept; write nothing). It reads files from a commit with `git ls-tree` and `git cat-file`, so writers' uncommitted work in the hub is never published, and the hub's working tree is never touched. It:

- deletes files the hub removed and writes the rest (the hub's `README.md` becomes `DESIGN.md`);
- never writes or deletes the files this repo owns (`REPO_OWNED` in the script, the one list): its memory `NEXT.md`, `RELEASE-READINESS.md` and `CLAUDE.md`, `README.md`, `LICENSE`, `TRADEMARKS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.claude/`, `.github/`, the Vercel files and its own scripts and tests, and lists them as kept;
- applies four checked adjustments: the package name and licence in `package.json` and `package-lock.json`, `build` also running `scripts/v1-redirects.mjs`, and "Edit this page" links opening the page in the hub (where it's really edited) instead of a `0.2.x` branch here that doesn't exist yet, with the built-site test that pins that link updated to match;
- records the imported hub commit in `hub-snapshot.json`.

It stops before writing anything if the hub ref or folder is missing, a file isn't a regular file, the hub ships a file at a path this repo owns (compared the way Windows and macOS compare names), this repo has uncommitted changes, an adjustment's anchor text has changed in the hub, or our `.gitignore` lacks one of the hub's rules.

**Don't edit pages, site code or dependencies here:** the next sync overwrites them. Change them in the hub. (Dependabot PRs for npm packages belong in the hub too.)

## Run it locally

You need **Node.js 24+** and npm.

```bash
npm ci
npm run dev                      # live preview of the current version: http://localhost:4321/strutvane-docs/docs/0.8.x/introduction/
npm run dev -- --version 0.1.x   # another version
npm run build                    # every version → dist/, plus redirects (search, redirects and switching need this)
npm run preview                  # serve dist/ like GitHub Pages: http://localhost:4321/strutvane-docs/
npm run verify                   # build + link check + type check + tests: the deploy gate
```

## Deploy

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs on every push to `main` (and by hand: Actions → Deploy docs → Run workflow). It runs `npm ci` and `npm run verify`, so **any broken link, failing test or type error stops the deploy**, then uploads `dist/` and deploys it with `actions/deploy-pages`. Actions are pinned by commit SHA, and only the deploy job gets `pages: write` and `id-token: write`. [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs the same gate on pull requests.

To redeploy without a change: `gh workflow run deploy.yml --repo vishwajit-vm/strutvane-docs --ref main`.

**Custom domain later:** the workflow passes the Pages URL and base path to the build (`DOCS_SITE`, `DOCS_BASE`). The built-site tests pin `/strutvane-docs/`, so they will fail (and block the deploy) until they're updated in the hub for the new domain.

### Deploy on Vercel (second host)

The same site also deploys on Vercel, at the root of its own domain (`/docs/0.4.x/…` instead of `/strutvane-docs/docs/0.4.x/…`). GitHub Pages is unchanged.

| File | What it does |
|---|---|
| [`vercel.json`](vercel.json) | No framework preset; `npm ci`; build `node scripts/vercel-build.mjs`; output `dist`; trailing slashes like the site's URLs; the frozen `0.1.x` branch never deploys; long cache for hashed `_astro/` files |
| [`scripts/vercel-build.mjs`](scripts/vercel-build.mjs) | Sets `DOCS_BASE=/` and `DOCS_SITE` from Vercel's system variables (production domain for Production, the branch URL for Previews), then runs `npm run build` |

- **Production = `main`, Preview = every other branch.** Each pushed branch gets its own Preview URL (`<project>-git-<branch>-<team>.vercel.app`), so a design branch can be compared side by side with `main`. Vercel marks Preview URLs `noindex` itself.
- **Vercel only builds.** The full gate (`npm run verify`) runs in GitHub CI on every PR and push, and CI's `vercel-build` job builds the site the way Vercel does (base `/`) and checks every link, so a Vercel-only break shows up on the PR first.
- **Custom domain:** add it in Vercel (Settings → Domains) and set `DOCS_SITE=https://<domain>` as a Production environment variable; no code change.
- Try the Vercel build locally (PowerShell): `$env:DOCS_SITE='https://example.com'; node scripts/vercel-build.mjs; $env:DOCS_BASE='/'; npm run check:links`.
- `vercel.json` and the wrapper are repo-owned (`REPO_OWNED` in `scripts/sync-from-hub.mjs`), so a hub sync keeps them.


## Private docs (password-protected, Vercel only)

`https://strutvane-docs.vercel.app/internal/architecture/` shows the architecture docs (HLD and LLD for every package) to people who have the password. The pages live in a **private** repository, `vishwajit-vm/strutvane-architecture`, and are fetched at request time by `middleware.js` (logic and reasons in [`scripts/private-docs.mjs`](scripts/private-docs.mjs)), so nothing private is in this public repo, in the build output or on GitHub Pages.

One-time setup in Vercel (Project → Settings → Environment Variables, Production and Preview):

| Name | Value |
|---|---|
| `INTERNAL_DOCS_PASSWORD` | the password to share (at least 16 characters); people type it on the sign-in page and stay signed in for 12 hours |
| `ARCH_DOCS_TOKEN` | a GitHub fine-grained token with **read-only Contents** access to `vishwajit-vm/strutvane-architecture` only |

Then redeploy. Without both values `/internal/` answers 503 (closed), never the page. To change who has access, change the password and redeploy: that also signs everyone out. `/internal/logout` signs you out.

## Author

Strutvane is created and maintained by **Vishwajit Mall** — [@vishwajitvm](https://github.com/vishwajitvm) · vishwajitmall50@gmail.com

Trademarks: see [TRADEMARKS.md](TRADEMARKS.md).

## License

- **Code** (site code, scripts, components): [MIT](LICENSE) © Vishwajit Mall
- **Documentation content** (`versions/**`): [CC BY 4.0](LICENSE) © Vishwajit Mall. Share and adapt it with credit.
