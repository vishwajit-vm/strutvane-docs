# NEXT.md: branch `fix/fs-race-27` (strutvane-docs)

Updated 2026-12-23. Fixes strutvane-docs#27: the three open CodeQL `js/file-system-race` alerts (a file is checked, then used, so it may change in between).

## Done

- `scripts/v1-redirects.mjs` (repo-owned): each redirect page is created with the `wx` flag (create, fail if anything exists there) and `EEXIST` becomes the old "Refusing to overwrite … a real page lives there" error. The separate `existsSync` check before the write is gone. The work is in an exported `writeV1Redirects({ dist, base })` and the script only runs when executed (same guard as `vercel-build.mjs`), so the tests can import it.
- `scripts/v1-redirects.test.mjs` (new, repo-owned, added to `REPO_OWNED`): every old URL gets a redirect to its 0.1.x page; a real page or a folder at an old URL is refused and left byte-identical; a destination that wasn't built stops the run and is named; a second run fails closed instead of rewriting.
- From the hub (`spikes/15-versioned-docs-site`, hub branch `fix/docs-fs-race`), imported with `npm run sync`:
  - `scripts/lib/write-new.ts` (new): the build's `writeNew`, moved out of `scripts/build.ts` and made one step with `wx`;
  - `scripts/lib/package-pages.ts`: the page is read with one call that reports ENOENT, and the old `.md` stub is deleted the same way (check mode still only looks);
  - `scripts/lib/errors.ts`: `isErrorCode`;
  - tests: `test/write-new.test.ts` (new) and a throwaway-folder suite in `test/package-pages.test.ts`.

## Next

- Coordinator: review, gate, merge the hub PR first (so `hub-snapshot.json` names a commit on hub `main`), then this one. CodeQL re-scans on GitHub; the PR's CodeQL check shows whether the three alerts are closed.

## How to verify

`npm ci && npm run verify`, then `node --test "scripts/*.test.mjs"`.
