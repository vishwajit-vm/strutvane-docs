# CLAUDE.md: Strutvane Docs (public documentation site)

Project memory for Claude Code. Keep it short and current.

## Ecosystem memory (shared by every Strutvane repo)

The file below is synced from strutvane-tooling and is identical in every repo. It covers how the whole ecosystem fits together: repo map, decisions, connection rules, standards, workflow and current status. Read it before changing anything.

@.claude/ECOSYSTEM.md

## What this repo is

The versioned documentation site for **Strutvane** (Starlight, one Astro build per version, merged into one site), live on Vercel at `https://strutvane-docs.vercel.app/` (primary link everywhere) and mirrored on GitHub Pages at `https://vishwajit-vm.github.io/strutvane-docs/` (`/docs/0.5.x/…` current and the only supported line, `/docs/0.4.x/…` to `/docs/0.1.x/…` end of life; before 1.0 only the newest line gets fixes, per the hub SECURITY.md). The repo is `vishwajit-vm/strutvane-docs`. Locally it lives at `packages/docs/` inside the hub folder.

**This repo is a deploy mirror.** The site is written in the hub at `spikes/15-versioned-docs-site/` and imported with `npm run sync` (`scripts/sync-from-hub.mjs`, committed snapshot only). Never edit pages, site code or dependencies here: the next sync overwrites them. Repo-owned files (the sync never writes or deletes them; the one list is `REPO_OWNED` in `scripts/sync-from-hub.mjs`, and the sync stops if the hub ever ships one): `NEXT.md`, `RELEASE-READINESS.md`, `CLAUDE.md`, `README.md`, `LICENSE`, `TRADEMARKS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.claude/`, `.github/`, `scripts/sync-from-hub.mjs` (+ its test), `scripts/v1-redirects.mjs` (+ its test), `vercel.json`, `scripts/vercel-build.mjs` (+ its test), `middleware.js`, `scripts/private-docs.mjs` (+ its test). Adding a repo-owned file means adding it to that list.

**Second host: Vercel** (README "Deploy on Vercel"). Same build at base `/`: `vercel.json` runs `scripts/vercel-build.mjs`, which sets `DOCS_BASE=/` and `DOCS_SITE` from Vercel's variables. `main` = Production, every other branch = its own Preview URL.

**Private docs (Vercel only):** `/internal/architecture/` serves the HLD/LLD viewer from the PRIVATE repo `vishwajit-vm/strutvane-architecture`, behind a themed sign-in page and a 12-hour signed session cookie (`middleware.js` → `scripts/private-docs.mjs`). It needs two Vercel environment variables, never committed: `INTERNAL_DOCS_PASSWORD` (16+ characters) and `ARCH_DOCS_TOKEN` (fine-grained GitHub token, read-only Contents on that repo only). Without them `/internal/` answers 503. Nothing private is ever built into `dist/`, and GitHub Pages has no `/internal/`.

## Branches

- `main`: the versioned site; every version builds from `versions/<branch>/` (why: README "Branches"). Push = deploy.
- `0.1.x`: the original v1 site, frozen with its history. Not deployed. Old v1 URLs redirect to `/docs/0.1.x/` (`scripts/v1-redirects.mjs`).

## Commands (npm)

- `npm run sync`: import the hub's committed docs snapshot (`--ref`, `--hub`, `--allow-dirty`, `--dry-run` to see what would change and what is kept)
- `node --test "scripts/*.test.mjs"`: tests of the repo-owned scripts (CI runs them; `npm run verify` doesn't, because `package.json` comes from the hub)
- `npm ci`, then `npm run verify`: build every version + link check + type check + tests. Must pass; it is the deploy gate.
- `npm run dev`, `npm run preview`

## Gotchas

- The built-site tests pin the base `/strutvane-docs/` and the Pages origin; a custom domain needs a hub change first.
- In Git Bash, `DOCS_BASE=/` gets rewritten into a Windows path. Use PowerShell, or set `MSYS_NO_PATHCONV=1`.
- Sync adjustments are anchored on exact text in the hub's files; if the hub changes them, sync stops and names the adjustment to update.

## Where things are

- `DESIGN.md`: how the site works (the hub's design notes); `docs/WRITING-GUIDE.md`: how pages are written
- `versions.json`: support table; `docs.sources.ts`: where each version's pages come from
- `versions/<branch>/`: pages + `navigation.json`; `src/data/packages.json`: package catalogue
- `.github/workflows/deploy.yml`: verify + deploy to Pages; `ci.yml`: the same gate on PRs
