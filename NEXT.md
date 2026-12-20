# NEXT.md: branch `docs/0.5.7` (strutvane-docs)

Updated 2026-12-20.

## Done

- Pages written in the hub (`spikes/15-versioned-docs-site`, hub branch `docs/site-0.5.7`) and synced here with `node scripts/sync-from-hub.mjs --hub ../hub-docs-057 --ref docs/site-0.5.7`. (The sync removes this file; re-create it after each sync.)
- 0.5.x pages updated for framework 0.5.5, 0.5.6 and 0.5.7 (0.5.7 staged), auth 0.5.3 and 0.5.4 (0.5.4 staged) and create-strutvane 0.5.3 and 0.5.4. On npm on 2026-12-20: framework 0.5.6, auth 0.5.3, create-strutvane 0.5.4. Items that need a staged release say "from 0.5.7" / "from auth 0.5.4", and releases.mdx has a note.
- Pages: tenancy, orm-tenancy, seeding, migrations, database, authorization, authentication, api-tokens, audit, installation, docker, docker-several-projects, docker-cleanup, errors, routing, deployment, configuration, security, cli-reference, crud, releases, upgrade.

## Not verified by a live run

- Outputs were taken from the source strings of fw-057 (6e21c65), auth-054 and inst-flags, not from a running app. Ids, dates and paths in examples are illustrative.

## Next

- Coordinator: review, merge the hub PR first, then this PR.
- When framework 0.5.7 and auth 0.5.4 are live: update the releases.mdx note, the npm versions line and upgrade.md.

## How to verify

`npm ci && npm run verify` (build of every version, link check, type check, tests).
