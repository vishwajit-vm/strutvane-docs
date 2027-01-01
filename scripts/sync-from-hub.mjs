#!/usr/bin/env node
/**
 * `npm run sync`: re-imports the docs site from the hub repository (the source of truth).
 *
 * The docs are written in the hub, in `spikes/15-versioned-docs-site/`. This repo is what
 * GitHub Pages builds. This script copies the hub's COMMITTED snapshot of that folder into
 * this repo, so a docs update is one command, then `npm ci`, `npm run verify`, commit, push.
 *
 * ```bash
 * npm run sync                                   # hub at ../.. (the local workspace layout), ref HEAD
 * node scripts/sync-from-hub.mjs --hub ../strutvane --ref origin/main
 * node scripts/sync-from-hub.mjs --allow-dirty   # don't insist on a clean working tree here
 * node scripts/sync-from-hub.mjs --dry-run       # print what would change, and what is kept; write nothing
 * ```
 *
 * Why read from git instead of copying the folder: several writers edit the hub's working tree
 * at once. Reading blobs from a commit (`git ls-tree` + `git cat-file`) publishes only what was
 * committed, never someone's half-written page, and never touches the hub's working tree or index.
 *
 * What it does, in order (it stops, before writing anything, on the first problem):
 * 1. Reads every file of the spike folder at `--ref` from the hub.
 * 2. Deletes every tracked file here that the snapshot no longer has (pages removed in the hub
 *    disappear from the site), except the files this repo owns ({@link REPO_OWNED}), which it
 *    leaves byte-identical and lists as kept.
 * 3. Writes the snapshot. The hub's `README.md` becomes `DESIGN.md` (this repo has its own README).
 * 4. Applies this repo's few, checked adjustments ({@link adjust}): package name and scripts,
 *    and "Edit this page" links pointing at the hub (where pages are really edited).
 * 5. Records the imported hub commit in `hub-snapshot.json`.
 * With `--dry-run` it stops after the checks and prints what steps 2–5 would do.
 *
 * Failure scenarios, all fail closed: the hub isn't a git repo or the ref doesn't exist; the
 * folder is missing or empty at that ref; the snapshot holds a symlink, submodule or a path
 * escaping this repo; the snapshot ships a file at a path this repo owns (see {@link REPO_OWNED});
 * this repo has uncommitted changes (they would be mixed into the import);
 * an adjustment's anchor text is gone from the hub's files (the hub changed: update {@link adjust});
 * the hub's `.gitignore` has a rule this repo's `.gitignore` lacks.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The docs site's folder inside the hub repository. */
const SPIKE_PATH = 'spikes/15-versioned-docs-site'

/** Where the hub lives on GitHub; "Edit this page" links open the page there. */
const HUB_URL = 'https://github.com/vishwajit-vm/strutvane'

/**
 * Files this repo owns: the ONE list of what the import keeps. It never writes, overwrites or
 * deletes them, so each stays byte-identical across a sync, and a dry run lists them as kept.
 *
 * Why a fixed list: everything else here is a copy of the hub, so a file the hub doesn't have is
 * stale and gets deleted. That rule once deleted this repo's `NEXT.md` on every sync
 * (strutvane-docs#25). Files that are written HERE, by people or sessions working in this repo,
 * or synced from strutvane-tooling, have to be named so the import leaves them alone.
 *
 * The hub must never ship a file at one of these paths: the import stops with an error instead of
 * skipping it, because a silent skip would hide that the hub and this repo now disagree about who
 * owns the file. The one exception is `.gitignore` ({@link HUB_GITIGNORE}).
 */
export const REPO_OWNED = Object.freeze([
  // Repo memory, written by sessions working in this repo (hub HANDOFF.md §4 step 6a): the branch's
  // progress, the R1–R9 release gates and the project memory for Claude Code.
  'NEXT.md',
  'RELEASE-READINESS.md',
  'CLAUDE.md',
  // This repo's own front page, licence and trademark policy (decision #136).
  'README.md',
  'LICENSE',
  'TRADEMARKS.md',
  // Ours also keeps secrets and Docker files out (ADR-0006); the import checks that it still
  // contains every rule of the hub's `.gitignore`.
  '.gitignore',
  // Synced from strutvane-tooling (its manifest, profile `site`).
  '.gitattributes',
  '.editorconfig',
  // The import itself and the v1 redirects (old v1 URLs → their 0.1.x pages), each with its tests.
  'scripts/sync-from-hub.mjs',
  'scripts/sync-from-hub.test.mjs',
  'scripts/v1-redirects.mjs',
  'scripts/v1-redirects.test.mjs',
  // The Vercel deploy (README "Deploy on Vercel"): config, build wrapper and its test.
  'vercel.json',
  'scripts/vercel-build.mjs',
  'scripts/vercel-build.test.mjs',
  // The password-protected private docs at /internal/ (Vercel only): the middleware, its logic and
  // its test. The private pages themselves live in a private repo, never here.
  'middleware.js',
  'scripts/private-docs.mjs',
  'scripts/private-docs.test.mjs',
])

/**
 * Folders this repo owns, under the same rules as {@link REPO_OWNED}: `.claude/` and
 * `.github/dependabot.yml` are synced from strutvane-tooling; the workflows are this repo's deploy.
 */
export const REPO_OWNED_DIRS = Object.freeze(['.claude/', '.github/'])

/**
 * The one hub file at a repo-owned path that is allowed: the hub's `.gitignore` is read, checked
 * against ours ({@link checkGitignore}) and then dropped from the snapshot, never copied.
 */
const HUB_GITIGNORE = '.gitignore'

/**
 * The record of the imported hub commit. Not in {@link REPO_OWNED}, because every sync rewrites
 * it; but, like a repo-owned file, the hub must never ship it and the import never deletes it.
 */
const SNAPSHOT_RECORD = 'hub-snapshot.json'

/** Snapshot files that land under another name here. */
const RENAMED = new Map([['README.md', 'DESIGN.md']])

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

class SyncError extends Error {
  /** @param {string} message @param {string} hint */
  constructor(message, hint) {
    super(message)
    this.hint = hint
  }
}

/**
 * The form of a path that the file systems we run on treat as the same file: case-insensitive
 * (Windows, macOS) and, on Windows, with trailing dots and spaces dropped from each name. Why: a
 * hub file named `next.md` or `NEXT.md.` would land on top of `NEXT.md` there.
 * @param {string} path
 */
function sameFileKey(path) {
  return path
    .split('/')
    .map((name) => name.replace(/[. ]+$/, '').toLowerCase())
    .join('/')
}

const OWNED_KEYS = new Set(REPO_OWNED.map(sameFileKey))
const OWNED_DIR_KEYS = REPO_OWNED_DIRS.map((dir) => `${sameFileKey(dir.replace(/\/$/, ''))}/`)

/**
 * Whether this repo owns `path` ({@link REPO_OWNED}, {@link REPO_OWNED_DIRS}), compared the way
 * the file system compares names ({@link sameFileKey}).
 * @param {string} path
 */
export function isRepoOwned(path) {
  const key = sameFileKey(path)
  return OWNED_KEYS.has(key) || OWNED_DIR_KEYS.some((dir) => key.startsWith(dir))
}

/**
 * Runs git without a shell, so refs and paths are never interpreted by one.
 * @param {string} cwd @param {readonly string[]} args @param {Buffer} [input]
 */
function git(cwd, args, input) {
  return execFileSync('git', ['-C', cwd, ...args], {
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  })
}

/** @param {string[]} argv */
function parseArgs(argv) {
  const options = { hub: resolve(root, '..', '..'), ref: 'HEAD', allowDirty: false, dryRun: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('-')) throw new SyncError(`${arg} needs a value.`, 'Example: --ref origin/main')
      i += 1
      return next
    }
    if (arg === '--hub') options.hub = resolve(value())
    else if (arg === '--ref') options.ref = value()
    else if (arg === '--allow-dirty') options.allowDirty = true
    else if (arg === '--dry-run') options.dryRun = true
    else throw new SyncError(`Unknown option: ${arg}`, 'Options: --hub <path>, --ref <git ref>, --allow-dirty, --dry-run')
  }
  if (options.ref.startsWith('-')) throw new SyncError(`Refusing the ref "${options.ref}".`, 'Use a branch, tag or commit, like HEAD or origin/main.')
  return options
}

/**
 * Reads every file of the spike folder at `ref`, as raw bytes keyed by path inside the folder.
 * @param {string} hub @param {string} ref
 * @returns {{ commit: string, committedAt: string, files: Map<string, Buffer> }}
 */
function readSnapshot(hub, ref) {
  let commit
  try {
    commit = git(hub, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).toString().trim()
  } catch {
    throw new SyncError(`"${ref}" is not a commit in ${hub}.`, 'Pass the hub folder with --hub and an existing ref with --ref.')
  }
  // The last commit that changed the docs folder: stable while nothing in the docs changes.
  const [lastChange = '', committedAt = ''] = git(hub, ['log', '-1', '--format=%H%n%cI', commit, '--', SPIKE_PATH]).toString().trim().split('\n')
  if (lastChange === '') throw new SyncError(`${SPIKE_PATH} does not exist at ${ref} in ${hub}.`, 'Check --hub and --ref.')

  const listing = git(hub, ['ls-tree', '-r', '-z', '--full-tree', commit, '--', SPIKE_PATH]).toString('utf8')
  /** @type {Array<{ path: string, sha: string }>} */
  const entries = []
  for (const record of listing.split('\0')) {
    if (record === '') continue
    const match = /^(\d{6}) (\w+) ([0-9a-f]+)\t(.+)$/s.exec(record)
    if (match === null) throw new SyncError(`Unexpected git ls-tree output: ${record}`, 'Report this; the script needs updating.')
    const [, mode, type, sha, fullPath] = match
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) {
      throw new SyncError(`${fullPath} is a ${type} (mode ${mode}); only regular files can be imported.`, 'Replace it with a regular file in the hub.')
    }
    entries.push({ path: fullPath.slice(SPIKE_PATH.length + 1), sha })
  }
  if (entries.length === 0) throw new SyncError(`${SPIKE_PATH} is empty at ${ref}.`, 'Check --ref.')

  // One `git cat-file --batch` call for every blob: output is "<sha> blob <size>\n<bytes>\n".
  const output = git(hub, ['cat-file', '--batch'], Buffer.from(entries.map((entry) => `${entry.sha}\n`).join('')))
  const files = new Map()
  let offset = 0
  for (const entry of entries) {
    const headerEnd = output.indexOf(0x0a, offset)
    const header = output.subarray(offset, headerEnd).toString('utf8').split(' ')
    if (header[0] !== entry.sha || header[1] !== 'blob') throw new SyncError(`git cat-file returned "${header.join(' ')}" for ${entry.path}.`, 'Retry; if it persists, report it.')
    const size = Number(header[2])
    files.set(entry.path, output.subarray(headerEnd + 1, headerEnd + 1 + size))
    offset = headerEnd + 1 + size + 1
  }
  return { commit: lastChange, committedAt, files }
}

/**
 * Where a snapshot file lands here. Fails when that path is one this repo owns or the snapshot
 * record: the hub must not ship those, and skipping them silently would hide the conflict.
 * @param {string} path
 */
function targetOf(path) {
  const target = RENAMED.get(path) ?? path
  if (isAbsolute(target) || normalize(target).split(sep).includes('..')) {
    throw new SyncError(`The snapshot has an unsafe path: ${path}`, 'Rename the file in the hub.')
  }
  if (isRepoOwned(target) || sameFileKey(target) === sameFileKey(SNAPSHOT_RECORD)) {
    const where = target === path ? target : `${path} (imported as ${target})`
    throw new SyncError(
      `The hub ships ${SPIKE_PATH}/${where}, but this repo owns ${target}; importing it would overwrite this repo's copy.`,
      `Remove or rename that file in the hub (it belongs here, not there). If this repo should stop owning it, take it off REPO_OWNED in scripts/sync-from-hub.mjs first.`,
    )
  }
  return target
}

/**
 * Replaces `from` with `to` in a text, failing when `from` is not there exactly once.
 * @param {string} text @param {string} from @param {string} to @param {string} file
 */
function replaceOnce(text, from, to, file) {
  const count = text.split(from).length - 1
  if (count !== 1) {
    throw new SyncError(
      `${file}: expected the text ${JSON.stringify(from)} once, found it ${count} time(s).`,
      'The hub changed this file. Update the matching adjustment in scripts/sync-from-hub.mjs.',
    )
  }
  return text.replace(from, () => to)
}

/**
 * This repo's adjustments to the snapshot, each checked so a hub change can't silently undo it.
 *
 * - `package.json` and `package-lock.json`: this repo's name, description and licence; `build`
 *   also writes the v1 redirects (old v1 URLs → their 0.1.x pages); `sync` runs this script.
 * - "Edit this page": the hub design reads each line from a `0.N.x` branch's `content/` folder
 *   here. Until a line is frozen onto such a branch, its pages are edited in the hub, so the
 *   link opens the page in the hub. The built-site test that pins the link is updated to match.
 * @param {Map<string, Buffer>} files
 */
function adjust(files) {
  const text = (/** @type {string} */ path) => {
    const content = files.get(path)
    if (content === undefined) throw new SyncError(`The snapshot has no ${path}.`, 'Update the adjustments in scripts/sync-from-hub.mjs.')
    return content.toString('utf8')
  }
  const name = 'strutvane-docs'

  const pkg = JSON.parse(text('package.json'))
  if (typeof pkg.scripts?.build !== 'string') throw new SyncError('package.json has no "build" script.', 'Update scripts/sync-from-hub.mjs.')
  pkg.name = name
  pkg.description = 'The Strutvane documentation site: versioned docs (one Starlight build per version), deployed to GitHub Pages.'
  pkg.license = 'MIT AND CC-BY-4.0'
  pkg.scripts.build = `${pkg.scripts.build} && node scripts/v1-redirects.mjs`
  pkg.scripts.sync = 'node scripts/sync-from-hub.mjs'
  files.set('package.json', Buffer.from(`${JSON.stringify(pkg, null, 2)}\n`))

  const lock = JSON.parse(text('package-lock.json'))
  lock.name = name
  if (lock.packages?.[''] !== undefined) {
    lock.packages[''].name = name
    lock.packages[''].license = pkg.license
  }
  files.set('package-lock.json', Buffer.from(`${JSON.stringify(lock, null, 2)}\n`))

  const hubEdit = `${HUB_URL}/edit/main/${SPIKE_PATH}/versions/`
  // The test checks the current line's edit link, so follow versions.json instead of naming a line.
  const currentBranch = `${JSON.parse(text('versions.json')).current}.x`
  files.set(
    'docs.sources.ts',
    Buffer.from(replaceOnce(text('docs.sources.ts'), '`${docsRepositoryUrl}/edit/${branch}/content/`', `\`${hubEdit}\${branch}/\``, 'docs.sources.ts')),
  )
  files.set(
    'test/site.test.ts',
    Buffer.from(
      replaceOnce(
        text('test/site.test.ts'),
        `'https://github.com/vishwajit-vm/strutvane-docs/edit/${currentBranch}/content/installation.mdx'`,
        `'${hubEdit}${currentBranch}/installation.mdx'`,
        'test/site.test.ts',
      ),
    ),
  )
}

/**
 * Our `.gitignore` must keep ignoring everything the hub's does (build output, caches) and keep
 * un-ignoring what it un-ignores (the package pages).
 * @param {Buffer | undefined} hubIgnore
 */
function checkGitignore(hubIgnore) {
  if (hubIgnore === undefined) return
  const ours = new Set(readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/).map((line) => line.trim()))
  const missing = hubIgnore
    .toString('utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#') && !ours.has(line))
  if (missing.length > 0) {
    throw new SyncError(`.gitignore is missing the hub's rule(s): ${missing.join(', ')}`, 'Add them to .gitignore here, then run the sync again.')
  }
}

/**
 * Removes a folder left empty by a deleted page, then its empty parents, up to the repo root.
 * Why: a stale empty `src/content/docs/` would still look like content to Astro tools.
 *
 * It just tries `rmdir`, which only ever removes an EMPTY folder, and stops at the first one that
 * isn't empty or is already gone. Checking first (exists? empty?) and then removing would race
 * with anything writing there in between.
 * @param {string} folder
 */
function pruneEmptyFolders(folder) {
  let current = folder
  while (current !== root && !relative(root, current).startsWith('..')) {
    try {
      rmdirSync(current)
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      // ENOTEMPTY (EEXIST on some systems): something still lives there. ENOENT: already gone.
      if (code === 'ENOTEMPTY' || code === 'EEXIST' || code === 'ENOENT') return
      throw error
    }
    current = dirname(current)
  }
}

/**
 * The repo-owned files present here (tracked, or on disk though untracked), sorted: what a sync
 * keeps untouched.
 * @param {readonly string[]} tracked
 */
function keptFiles(tracked) {
  const kept = new Set(tracked.filter((path) => isRepoOwned(path)))
  for (const path of REPO_OWNED) if (existsSync(join(root, path))) kept.add(path)
  return [...kept].sort()
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (resolve(options.hub) === root) throw new SyncError('--hub points at this repo.', 'Point it at the hub (the strutvane repository).')

  // A dry run writes nothing, so uncommitted changes can't be mixed into anything.
  if (!options.allowDirty && !options.dryRun) {
    const status = git(root, ['status', '--porcelain']).toString().trim()
    if (status !== '') throw new SyncError('This repo has uncommitted changes; they would be mixed into the import.', 'Commit or stash them, or pass --allow-dirty.')
  }

  const snapshot = readSnapshot(options.hub, options.ref)
  checkGitignore(snapshot.files.get(HUB_GITIGNORE))
  snapshot.files.delete(HUB_GITIGNORE)
  adjust(snapshot.files)

  /** @type {Map<string, Buffer>} */
  const writes = new Map()
  for (const [path, content] of snapshot.files) writes.set(targetOf(path), content)

  const tracked = git(root, ['ls-files', '-z']).toString('utf8').split('\0').filter((path) => path !== '')
  const kept = keptFiles(tracked)
  const stale = tracked.filter((path) => !isRepoOwned(path) && path !== SNAPSHOT_RECORD && !writes.has(path))
  const from = `${SPIKE_PATH} at ${snapshot.commit.slice(0, 12)} (${snapshot.committedAt})`

  if (options.dryRun) {
    console.log(`Dry run: nothing was written. A sync would import ${writes.size} files from ${from} and remove ${stale.length} stale file(s)${stale.length > 0 ? ':' : '.'}`)
    for (const path of stale) console.log(`  remove ${path}`)
    console.log(`Kept (owned by this repo, never written or deleted): ${kept.join(', ')}`)
    return
  }

  // Everything is validated; only now touch the files.
  for (const path of stale) {
    rmSync(join(root, path), { force: true })
    pruneEmptyFolders(dirname(join(root, path)))
  }
  for (const [path, content] of writes) {
    const file = join(root, path)
    if (relative(root, file).startsWith('..')) throw new SyncError(`Refusing to write outside the repo: ${path}`, 'Rename the file in the hub.')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const record = {
    hub: HUB_URL,
    path: SPIKE_PATH,
    commit: snapshot.commit,
    committedAt: snapshot.committedAt,
    note: 'The last hub commit that changed the docs folder, imported by scripts/sync-from-hub.mjs. Do not edit by hand.',
  }
  writeFileSync(join(root, SNAPSHOT_RECORD), `${JSON.stringify(record, null, 2)}\n`)

  console.log(`✔ Imported ${writes.size} files from ${from}; removed ${stale.length} stale file(s).`)
  console.log(`  Kept (owned by this repo, never written or deleted): ${kept.join(', ')}`)
  console.log('  Next: npm ci && npm run verify, then review `git status`, commit (git commit -s) and push main.')
  if (existsSync(join(root, 'dist'))) console.log('  (dist/ holds an older build; npm run verify rebuilds it.)')
}

// Runs only as a command; the tests import the lists above without starting a sync.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    if (error instanceof SyncError) {
      process.stderr.write(`✘ ${error.message}\n  ${error.hint}\n`)
      process.exitCode = 1
    } else {
      throw error
    }
  }
}
