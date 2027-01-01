// Tests for scripts/sync-from-hub.mjs. Run: node --test scripts/*.test.mjs (CI runs it).
//
// Each test builds two throwaway git repos in a temp folder: a "hub" holding a minimal docs
// snapshot, and a "docs" repo holding a copy of the real sync script plus every repo-owned file.
// The script then runs as a real command against them, the way `npm run sync` runs it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { after, before, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isRepoOwned, REPO_OWNED, REPO_OWNED_DIRS } from './sync-from-hub.mjs'

const SCRIPT = fileURLToPath(new URL('./sync-from-hub.mjs', import.meta.url))
const SPIKE = 'spikes/15-versioned-docs-site'

/** A git identity for the throwaway repos only, so the tests never depend on the machine's. */
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Sync Test',
  GIT_AUTHOR_EMAIL: 'sync-test@example.invalid',
  GIT_COMMITTER_NAME: 'Sync Test',
  GIT_COMMITTER_EMAIL: 'sync-test@example.invalid',
}

/**
 * Git for the throwaway repos. `core.protectNTFS=false` lets the fixture hub hold names Git for
 * Windows refuses (`NEXT.md.`), which a hub committed on Linux could still contain.
 * @param {string} cwd @param {string[]} args @param {string} [input] @param {NodeJS.ProcessEnv} [env]
 */
function git(cwd, args, input, env = GIT_ENV) {
  return execFileSync('git', ['-C', cwd, '-c', 'core.autocrlf=false', '-c', 'core.protectNTFS=false', '-c', 'commit.gpgsign=false', ...args], {
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
    .toString()
    .trim()
}

/** The smallest hub docs snapshot the sync's adjustments accept. */
const HUB_FILES = {
  '.gitignore': 'node_modules/\ndist/\n',
  'README.md': '# The hub design notes\n',
  'package.json': `${JSON.stringify({ name: 'versioned-docs-site', scripts: { build: 'node scripts/build.ts' } }, null, 2)}\n`,
  'package-lock.json': `${JSON.stringify({ name: 'versioned-docs-site', lockfileVersion: 3, packages: { '': { name: 'versioned-docs-site' } } }, null, 2)}\n`,
  'docs.sources.ts': 'export const edit = (branch: string) => `${docsRepositoryUrl}/edit/${branch}/content/`\n',
  'test/site.test.ts': "const link = 'https://github.com/vishwajit-vm/strutvane-docs/edit/0.5.x/content/installation.mdx'\n",
  'versions/0.5.x/index.mdx': '# Welcome\n',
  'versions.json': `${JSON.stringify({ current: '0.5', lines: [] })}\n`,
}

/**
 * Commits `files` (paths inside the docs folder) to the hub as a new root commit, straight into
 * the object store: no working tree, so any name works, even one Windows can't create on disk.
 * @param {string} hub @param {Record<string, string>} files
 */
function hubCommit(hub, files) {
  // A private index, built in a few batched git calls (each call is slow on a busy Windows box).
  const env = { ...GIT_ENV, GIT_INDEX_FILE: join(hub, '.git', 'fixture-index') }
  rmSync(env.GIT_INDEX_FILE, { force: true })
  const entries = Object.entries(files)
  const blobs = mkdtempSync(join(dirname(hub), 'blobs-'))
  try {
    const paths = entries.map(([, content], index) => {
      const path = join(blobs, String(index))
      writeFileSync(path, content)
      return path
    })
    const shas = git(hub, ['hash-object', '-w', '--no-filters', '--stdin-paths'], `${paths.join('\n')}\n`, env).split('\n')
    const info = entries.map(([path], index) => `100644 ${shas[index]}\t${SPIKE}/${path}\n`).join('')
    git(hub, ['update-index', '--add', '--index-info'], info, env)
  } finally {
    rmSync(blobs, { recursive: true, force: true })
  }
  const tree = git(hub, ['write-tree'], undefined, env)
  return git(hub, ['commit-tree', tree, '-m', 'docs snapshot'], undefined, env)
}

/** Every file under `folder`, as relative path → bytes (the `.git` folder left out). @param {string} folder */
function readTree(folder) {
  /** @type {Map<string, Buffer>} */
  const files = new Map()
  const walk = (/** @type {string} */ dir) => {
    // The entry type comes from the listing itself: no separate stat before the read.
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.name === '.git') continue
      if (entry.isDirectory()) walk(path)
      else files.set(relative(folder, path).split('\\').join('/'), readFileSync(path))
    }
  }
  walk(folder)
  return files
}

/** @param {string} docs @param {string[]} args */
function runSync(docs, args) {
  const result = spawnSync(process.execPath, [join(docs, 'scripts', 'sync-from-hub.mjs'), ...args], { cwd: docs, encoding: 'utf8', env: GIT_ENV })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

/** The repo memory files strutvane-docs#25 is about, named here too so dropping one from the list fails. */
const MEMORY = ['NEXT.md', 'RELEASE-READINESS.md', 'CLAUDE.md']
/** Every file a sync must keep: the list, the #25 files, and a file in each owned folder. */
const MUST_KEEP = [...new Set([...MEMORY, ...REPO_OWNED, '.claude/ECOSYSTEM.md', '.github/workflows/ci.yml'])]
/** The repo-owned files the fixture holds, each with its own content so a swap would show. */
const OWNED_FIXTURE = MUST_KEEP.filter((path) => path !== 'scripts/sync-from-hub.mjs')

describe('sync-from-hub keeps the files this repo owns', () => {
  /** @type {string} */ let temp
  /** @type {string} */ let hub
  /** @type {string} */ let docs
  /** @type {string} */ let ref

  /** The docs repo every test starts from; each test works on its own copy. */
  /** @type {string} */ let template

  // Built once: the hub (tests that need another snapshot add their own commit to it) and the
  // docs repo, copied per test, which is far cheaper than rebuilding it with git.
  before(() => {
    temp = mkdtempSync(join(tmpdir(), 'strutvane-docs-sync-'))
    hub = join(temp, 'hub')
    mkdirSync(hub)
    git(hub, ['init', '-q'])
    ref = hubCommit(hub, HUB_FILES)

    const docs = join(temp, 'template')
    template = docs
    mkdirSync(docs)
    git(docs, ['init', '-q'])
    // The script runs git without our -c flags: keep the machine's autocrlf from rewriting bytes.
    git(docs, ['config', 'core.autocrlf', 'false'])
    const write = (/** @type {string} */ path, /** @type {string} */ content) => {
      mkdirSync(dirname(join(docs, path)), { recursive: true })
      writeFileSync(join(docs, path), content)
    }
    for (const path of OWNED_FIXTURE) write(path, `# owned by the docs repo: ${path}\r\n# keep these exact bytes\n`)
    // Ours must hold every rule of the hub's .gitignore, plus its own.
    write('.gitignore', 'node_modules/\ndist/\n.env\n')
    mkdirSync(join(docs, 'scripts'), { recursive: true })
    copyFileSync(SCRIPT, join(docs, 'scripts', 'sync-from-hub.mjs'))
    write('hub-snapshot.json', '{ "commit": "older" }\n')
    write('versions/0.4.x/removed-in-hub.mdx', '# A page the hub deleted\n')
    git(docs, ['add', '-A'])
    git(docs, ['commit', '-q', '-m', 'fixture'])
  })
  after(() => {
    rmSync(temp, { recursive: true, force: true })
  })

  beforeEach(() => {
    docs = join(mkdtempSync(join(temp, 'run-')), 'docs')
    cpSync(template, docs, { recursive: true })
  })

  test('the list names the repo memory files of strutvane-docs#25', () => {
    for (const path of MEMORY) assert.ok(REPO_OWNED.includes(path), path)
  })

  test('a sync leaves every repo-owned file byte-identical, and still imports and prunes the rest', () => {
    const original = readTree(docs)
    const result = runSync(docs, ['--hub', hub, '--ref', ref])
    assert.equal(result.status, 0, result.stderr)

    for (const path of MUST_KEEP) {
      const kept = original.get(path)
      assert.ok(kept !== undefined, `the fixture has ${path}`)
      assert.deepEqual(readFileSync(join(docs, path)), kept, `${path} changed`)
    }
    // The ordinary import still works around them.
    assert.equal(existsSync(join(docs, 'versions/0.4.x/removed-in-hub.mdx')), false)
    // The folder the deleted page leaves empty goes too; its parent, still holding 0.5.x, stays.
    assert.equal(existsSync(join(docs, 'versions/0.4.x')), false)
    assert.equal(readFileSync(join(docs, 'DESIGN.md'), 'utf8'), HUB_FILES['README.md'])
    assert.equal(readFileSync(join(docs, 'versions/0.5.x/index.mdx'), 'utf8'), HUB_FILES['versions/0.5.x/index.mdx'])
    assert.equal(JSON.parse(readFileSync(join(docs, 'hub-snapshot.json'), 'utf8')).commit, ref)
    assert.match(result.stdout, /removed 1 stale file\(s\)/)
    assert.match(result.stdout, /Kept \(owned by this repo, never written or deleted\): .*NEXT\.md/)
    // No owned file shows up as modified or deleted.
    const changed = git(docs, ['status', '--porcelain', '--', ...MUST_KEEP])
    assert.equal(changed, '')
  })

  test('a folder that still holds a file after a page is removed is kept, with that file', () => {
    writeFileSync(join(docs, 'versions/0.4.x/notes.txt'), 'untracked, not ours to delete\n')
    const result = runSync(docs, ['--hub', hub, '--ref', ref, '--allow-dirty'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(existsSync(join(docs, 'versions/0.4.x/removed-in-hub.mdx')), false)
    assert.equal(readFileSync(join(docs, 'versions/0.4.x/notes.txt'), 'utf8'), 'untracked, not ours to delete\n')
  })

  test('a dry run reports every repo-owned file as kept and writes nothing', () => {
    const original = readTree(docs)
    const result = runSync(docs, ['--hub', hub, '--ref', ref, '--dry-run'])
    assert.equal(result.status, 0, result.stderr)

    assert.deepEqual(readTree(docs), original)
    assert.equal(git(docs, ['status', '--porcelain']), '')
    assert.match(result.stdout, /^Dry run: nothing was written\./)
    assert.match(result.stdout, /^ {2}remove versions\/0\.4\.x\/removed-in-hub\.mdx$/m)

    const keptLine = result.stdout.split('\n').find((line) => line.startsWith('Kept (owned by this repo'))
    assert.ok(keptLine !== undefined, result.stdout)
    const kept = keptLine.slice(keptLine.indexOf(': ') + 2).split(', ')
    for (const path of MUST_KEEP) assert.ok(kept.includes(path), `${path} is not reported as kept`)
    // The snapshot record is rewritten by a sync, so it is not "kept"; pages are never kept.
    assert.equal(kept.includes('hub-snapshot.json'), false)
    assert.equal(kept.includes('versions/0.4.x/removed-in-hub.mdx'), false)
  })

  test('a dry run works on a dirty tree, because it writes nothing', () => {
    writeFileSync(join(docs, 'NEXT.md'), 'work in progress\n')
    const result = runSync(docs, ['--hub', hub, '--ref', ref, '--dry-run'])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(join(docs, 'NEXT.md'), 'utf8'), 'work in progress\n')
  })

  // Every owned path, a file in each owned folder, the snapshot record, and spellings that are the
  // same file on Windows or macOS (case, trailing dot or space). Not `.gitignore` (checked, never
  // copied) nor `README.md` (the hub's own README, imported as DESIGN.md).
  const shipped = [
    ...MUST_KEEP.filter((path) => path !== '.gitignore' && path !== 'README.md' && !REPO_OWNED_DIRS.some((dir) => path.startsWith(dir))),
    ...REPO_OWNED_DIRS.map((dir) => `${dir}from-the-hub.md`),
    'hub-snapshot.json',
    'next.md',
    'Claude.MD',
    'NEXT.md.',
    'RELEASE-READINESS.md ',
    '.GitHub/workflows/deploy.yml',
  ]
  for (const path of shipped) {
    test(`refuses, writing nothing, when the hub ships ${JSON.stringify(path)}`, () => {
      const original = readTree(docs)
      const bad = hubCommit(hub, { ...HUB_FILES, [path]: 'from the hub\n' })
      const result = runSync(docs, ['--hub', hub, '--ref', bad])
      assert.equal(result.status, 1, result.stdout)
      assert.ok(result.stderr.includes(`${SPIKE}/${path}`), result.stderr)
      assert.match(result.stderr, /this repo owns .*\n.*Remove or rename that file in the hub/)
      assert.deepEqual(readTree(docs), original)
      assert.equal(git(docs, ['status', '--porcelain']), '')
    })
  }

  test('a dry run refuses the same way', () => {
    const bad = hubCommit(hub, { ...HUB_FILES, 'NEXT.md': 'from the hub\n' })
    const result = runSync(docs, ['--hub', hub, '--ref', bad, '--dry-run'])
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /this repo owns NEXT\.md/)
  })

  test("the hub's .gitignore is checked, never copied", () => {
    const result = runSync(docs, ['--hub', hub, '--ref', hubCommit(hub, { ...HUB_FILES, '.gitignore': 'node_modules/\ndist/\n.astro/\n' })])
    assert.equal(result.status, 1)
    assert.match(result.stderr, /\.gitignore is missing the hub's rule\(s\): \.astro\//)
  })
})

describe('isRepoOwned', () => {
  test('matches the listed paths and everything in the owned folders', () => {
    for (const path of REPO_OWNED) assert.equal(isRepoOwned(path), true, path)
    assert.equal(isRepoOwned('.claude/agents/x.md'), true)
    assert.equal(isRepoOwned('.github/workflows/ci.yml'), true)
  })

  test('compares names the way Windows and macOS do (case, trailing dots and spaces)', () => {
    for (const path of ['next.md', 'NEXT.MD', 'NEXT.md.', 'NEXT.md ', '.GITHUB/dependabot.yml', '.claude./x.md']) assert.equal(isRepoOwned(path), true, path)
  })

  test('does not claim pages or look-alike folders', () => {
    for (const path of ['versions/0.5.x/NEXT.md', 'docs/CLAUDE.md', '.githubx/a.yml', '.github', 'DESIGN.md', 'hub-snapshot.json']) assert.equal(isRepoOwned(path), false, path)
  })
})
