# NEXT.md: branch `docs/0.5-line` (strutvane-docs)

Updated 2026-12-19.

## Done

- Pages written in the hub (`spikes/15-versioned-docs-site`, hub branch `docs/0.5-line`, head fff6c4b) and synced here with `node scripts/sync-from-hub.mjs --hub ../hub-docs05 --ref docs/0.5-line`.
- Checked against what is on npm on 2026-12-19: framework 0.5.4, auth 0.5.2, create-strutvane 0.5.2, ui and designs 0.5.0, charts 0.1.2, dashboards 0.2.0.
- Acceptance 2026-12-15 doc defects: B-17 (token curl flow, no CLI command), B-24 (0.5.x line is current), B-25 (teams section), B-26 (seeders in a teams app, `db:seed --tenant`), B-27 (installation details), plus B-23 (teammate setup workaround) and B-01/B-02/B-19 limits documented.
- `charts.md` and `dashboards.md`: every example run in a real 0.5.4 app (`packages/_work/_docs05-app/docs05app`, SQLite, teams on): outputs pasted from that run.
- `migrations.md`: column-type reference checked against framework `src/schema/blueprint.ts` and `src/schema/ddl/ddl.ts` on main (bigInteger on MySQL is signed `BIGINT`; MariaDB notes); wrong-method errors reproduced.

## Found while verifying (product defects, not docs)

- charts 0.1.2: the installer's starting metric `users.new` is switched off at boot in a 0.5 app (`users` is an internal table). Docs say so.
- auth 0.5.2: inside a team, role wildcards (`owner: ['*']`) don't grant `dashboards.<name>`, `<table>.viewAny` (charts) or `<model>.viewAny` (dashboards); exact names are needed. Docs say so.

## Next

- Coordinator: gate 3x (`npm ci`, `npm run verify`), review, merge the hub branch first (hub PR), then this PR.
- When framework/auth/installer fix B-01, B-02, B-16, B-19, B-20, B-23: remove the matching cautions.

## How to verify

`npm ci && npm run verify` (build of every version, link check, type check, tests).
