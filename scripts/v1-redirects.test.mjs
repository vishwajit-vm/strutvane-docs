// Tests for scripts/v1-redirects.mjs. Run: node --test scripts/*.test.mjs (CI runs it).
//
// Fails when: a redirect overwrites a real page (or anything else) at an old v1 URL, a redirect is
// written to a destination that was not built, or a redirect points to the wrong 0.1.x page. The
// "never overwrite" check must be the write itself (`wx`), not an `existsSync` before it
// (CodeQL js/file-system-race, strutvane-docs#27).
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { PLAN, writeV1Redirects } from './v1-redirects.mjs'

const scratch = mkdtempSync(join(tmpdir(), 'docs-v1-redirects-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
const BASE = '/strutvane-docs/'
let n = 0

/** A built site holding every 0.1.x page a redirect points to (all of them, or all but `missing`). */
function builtSite(missing) {
  n += 1
  const dist = join(scratch, `dist-${n}`)
  for (const slug of new Set(PLAN.map(([, to]) => to))) {
    if (slug === missing) continue
    mkdirSync(join(dist, 'docs', '0.1.x', slug), { recursive: true })
    writeFileSync(join(dist, 'docs', '0.1.x', slug, 'index.html'), `<h1>${slug}</h1>`)
  }
  return dist
}

describe('writeV1Redirects', () => {
  test('writes one redirect page per old v1 URL, each to its 0.1.x page under the base', () => {
    const dist = builtSite()
    assert.equal(writeV1Redirects({ dist, base: BASE }), PLAN.length)
    for (const [from, slug] of PLAN) {
      const html = readFileSync(join(dist, from, 'index.html'), 'utf8')
      assert.ok(html.includes(`${BASE}docs/0.1.x/${slug}/`), from)
    }
    // The table itself: moved pages keep their match, dropped pages land on the home.
    assert.deepEqual(Object.fromEntries(PLAN)['getting-started/quick-start/'], 'installation')
    assert.deepEqual(Object.fromEntries(PLAN)['community/faq/'], 'introduction')
  })

  test('refuses to overwrite a real page at an old URL, and leaves it byte-identical', () => {
    const dist = builtSite()
    const [from] = PLAN[0]
    mkdirSync(join(dist, from), { recursive: true })
    writeFileSync(join(dist, from, 'index.html'), '<p>real page</p>')
    assert.throws(() => writeV1Redirects({ dist, base: BASE }), /Refusing to overwrite .* a real page lives there/)
    assert.equal(readFileSync(join(dist, from, 'index.html'), 'utf8'), '<p>real page</p>')
  })

  test('refuses when a folder sits where a redirect page would go', () => {
    const dist = builtSite()
    const [from] = PLAN[PLAN.length - 1]
    mkdirSync(join(dist, from, 'index.html'), { recursive: true })
    assert.throws(() => writeV1Redirects({ dist, base: BASE }), /Refusing to overwrite/)
  })

  test('stops when a destination page was not built, and says which', () => {
    const dist = builtSite('installation')
    assert.throws(() => writeV1Redirects({ dist, base: BASE }), /getting-started\/quick-start\/ → docs\/0\.1\.x\/installation\/: that page was not built/)
  })

  test('a second run over the same site fails closed instead of rewriting the pages', () => {
    const dist = builtSite()
    writeV1Redirects({ dist, base: BASE })
    assert.throws(() => writeV1Redirects({ dist, base: '/other/' }), /Refusing to overwrite/)
    const [from, slug] = PLAN[0]
    assert.ok(readFileSync(join(dist, from, 'index.html'), 'utf8').includes(`${BASE}docs/0.1.x/${slug}/`))
  })
})
