# NEXT.md: branch `fix/sync-keeps-repo-files` (strutvane-docs)

Updated 2026-12-20. Fixes strutvane-docs#25 (the sync deleted this file on every run).

## Done

- `scripts/sync-from-hub.mjs`: `REPO_OWNED` is the one list of files the import never writes or deletes. It now names the repo memory (`NEXT.md`, `RELEASE-READINESS.md`, `CLAUDE.md`) and the new test file, and each group says why it is there. `hub-snapshot.json` is handled on its own: the sync rewrites it, but never deletes it and refuses it from the hub.
- If the hub ever ships a file at a repo-owned path (or in `.claude/` / `.github/`), the sync stops with an error that names the file and says how to fix it. Before, it skipped the file without a word. Names are compared the way Windows and macOS compare them (case, trailing dots and spaces), so `next.md` can't land on `NEXT.md`. The hub's `.gitignore` is still checked and never copied; its `README.md` is still imported as `DESIGN.md`.
- `--dry-run`: prints what a sync would remove and lists every repo-owned file as kept; writes nothing (so it works on a dirty tree too). A real sync also prints the kept list.
- The script only runs when executed (same guard as `vercel-build.mjs`), so the tests can import the list.
- `scripts/sync-from-hub.test.mjs` (repo-owned, CI runs `node --test "scripts/*.test.mjs"`): builds a throwaway hub and docs repo and runs the real script. It checks that a sync leaves every repo-owned file byte-identical while still importing and pruning pages, that a dry run reports each one as kept and changes no byte, that every repo-owned path (and case/trailing-dot spellings) shipped by the hub is refused with nothing written, and `isRepoOwned` itself.
- README and CLAUDE.md describe the list, `--dry-run` and the refusal.
- CodeQL `js/file-system-race` (PR #26): the test's tree reader took the entry type from a `stat` before reading; it now uses the directory listing's own types. `pruneEmptyFolders` in the script checked "exists and empty" and then removed the folder; it now just tries `rmdir` (which only removes empty folders) and stops on ENOTEMPTY/EEXIST/ENOENT. New tests: the emptied folder goes, a folder still holding a file stays.

## Next

- Coordinator: review, gate, merge. After the merge, a real `npm run sync -- --dry-run` against the hub should list `NEXT.md` under "Kept".

## How to verify

`npm ci && npm run verify`, then `node --test "scripts/*.test.mjs"`.
