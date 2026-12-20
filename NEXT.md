# NEXT.md: branch `docs/0.5.7` (strutvane-docs)

Updated 2026-12-20.

## Done

- Pages written in the hub (`spikes/15-versioned-docs-site`, hub branch `docs/site-0.5.7`) and synced here with `node scripts/sync-from-hub.mjs --hub ../hub-docs-057 --ref docs/site-0.5.7`. (The sync removes this file; re-create it after each sync.)
- 0.5.x pages updated for framework 0.5.5, 0.5.6 and 0.5.7, auth 0.5.3 and 0.5.4 and create-strutvane 0.5.3 and 0.5.4. On npm `latest` on 2026-12-20: framework 0.5.7 (gitHead 6e21c65), auth 0.5.4 (gitHead bf16657), create-strutvane 0.5.4. Re-synced from hub 2126538 after 0.5.7 / auth 0.5.4 went live (staged note removed, version lines updated).
- Pages: tenancy, orm-tenancy, seeding, migrations, database, authorization, authentication, api-tokens, audit, installation, docker, docker-several-projects, docker-cleanup, errors, routing, deployment, configuration, security, cli-reference, crud, releases, upgrade.

## Not verified by a live run

- Outputs were taken from the source strings of fw-057 (6e21c65), auth-054 and inst-flags, not from a running app. Ids, dates and paths in examples are illustrative.

## Next

- Coordinator: review, merge the hub PR first, then this PR.

## How to verify

`npm ci && npm run verify` (build of every version, link check, type check, tests).
