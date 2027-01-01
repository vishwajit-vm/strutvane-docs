/**
 * Checks on the BUILT site (`dist/`): version switcher, banners, redirects, search index,
 * Markdown exports and the support table, across every version.
 *
 * Run `npm run build` first (`npm run verify` does build → links → tests in one go).
 * These read the real HTML, so they prove what readers actually get.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { versions } from '../docs.sources.ts'
import { resolveContentDir } from '../scripts/lib/content-source.ts'
import { listContentPages } from '../scripts/lib/navigation.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const skip = existsSync(dist) ? false : 'dist/ not found: run `npm run build` first (or `npm run verify`)'
const base = '/strutvane-docs/'

function html(path: string): string {
  return readFileSync(join(dist, path, 'index.html'), 'utf8')
}

/** The version switcher's options on a page: [label, url, selected]. */
function switcher(page: string): Array<[string, string, boolean]> {
  const select = /<select id="docs-version-select"[^>]*>([\s\S]*?)<\/select>/.exec(html(page))?.[1] ?? ''
  return [...select.matchAll(/<option value="([^"]+)"([^>]*)>\s*([^<]+?)\s*<\/option>/g)].map((m) => [m[3] ?? '', m[1] ?? '', /\sselected/.test(m[2] ?? '')])
}

describe('built site', { skip }, () => {
  it('builds every page of every version', () => {
    for (const version of versions) {
      for (const slug of listContentPages(resolveContentDir(version, { root }))) {
        assert.ok(existsSync(join(dist, 'docs', version.id, slug, 'index.html')), `${version.id}/${slug} was not built`)
        assert.ok(existsSync(join(dist, 'docs', version.id, `${slug}.md`)), `${version.id}/${slug}.md (Markdown export) is missing`)
      }
    }
  })

  it('the switcher keeps you on the same page, or falls back to the version’s home', () => {
    assert.deepEqual(switcher('docs/0.8.x/migrations'), [
      ['0.8 (current)', `${base}docs/0.8.x/migrations/`, true],
      ['0.7 (end of life)', `${base}docs/0.7.x/migrations/`, false],
      ['0.6 (end of life)', `${base}docs/0.6.x/migrations/`, false],
      ['0.5 (end of life)', `${base}docs/0.5.x/migrations/`, false],
      ['0.4 (end of life)', `${base}docs/0.4.x/migrations/`, false],
      ['0.3 (end of life)', `${base}docs/0.3.x/migrations/`, false],
      ['0.2 (end of life)', `${base}docs/0.2.x/migrations/`, false],
      ['0.1 (end of life)', `${base}docs/0.1.x/migrations/`, false],
    ])
    assert.deepEqual(switcher('docs/0.8.x/first-crud')[7], ['0.1 (end of life)', `${base}docs/0.1.x/introduction/`, false])
    assert.deepEqual(switcher('docs/0.1.x/models-and-fields')[0], ['0.8 (current)', `${base}docs/0.8.x/introduction/`, false])
    // Before 1.0 only the newest line gets fixes, so the line before it is end of life and says so.
    assert.deepEqual(switcher('docs/0.7.x/migrations')[1], ['0.7 (end of life)', `${base}docs/0.7.x/migrations/`, true])
    assert.match(html('docs/0.8.x/migrations'), /data-docs-version-switcher/)
  })

  it('end-of-life pages carry the old-docs banner, linking to the current page', () => {
    const page = html('docs/0.1.x/migrations')
    assert.match(page, /data-docs-version-banner="eol"/)
    assert.match(page, /which has reached end of life/)
    assert.ok(page.includes(`href="${base}docs/0.8.x/migrations/"`))
    assert.match(page, new RegExp(`<link rel="canonical" href="https://vishwajit-vm\\.github\\.io${base}docs/0\\.8\\.x/migrations/"`))
    // 0.2 shipped only pre-releases and is end of life since 0.3.0: its pages carry the same banner.
    assert.match(html('docs/0.2.x/migrations'), /data-docs-version-banner="eol"/)
    // Released lines older than the current one are end of life too (no backports before 1.0).
    for (const id of ['0.7.x', '0.6.x', '0.5.x', '0.4.x', '0.3.x']) {
      assert.match(html(`docs/${id}/migrations`), /data-docs-version-banner="eol"/)
      assert.ok(!html(`docs/${id}/migrations`).includes('data-docs-version-banner="security"'))
    }
    assert.ok(!page.includes('/edit/'), 'frozen versions must not offer "Edit this page"')
  })

  it('current pages have no old-docs banner, and edit links point at their branch', () => {
    const page = html('docs/0.8.x/installation')
    assert.ok(!page.includes('data-docs-version-banner="eol"'))
    // 0.8 is released (versions.json has its date), so no pre-release banner either.
    assert.ok(!page.includes('data-docs-version-banner="prerelease"'))
    assert.ok(page.includes('https://github.com/vishwajit-vm/strutvane/edit/main/spikes/15-versioned-docs-site/versions/0.8.x/installation.mdx'))
  })

  it('/docs/latest/…, /docs/<page>/ and / redirect to the current version', () => {
    assert.ok(html('docs/latest/installation').includes(`location.replace("${base}docs/0.8.x/installation/"`))
    assert.ok(html('docs/installation').includes(`location.replace("${base}docs/0.8.x/installation/"`))
    assert.ok(html('').includes(`location.replace("${base}docs/0.8.x/introduction/"`))
    assert.ok(html('docs/0.1.x').includes(`location.replace("${base}docs/0.1.x/introduction/"`))
    assert.match(readFileSync(join(dist, '404.html'), 'utf8'), /docs\/latest\//)
  })

  it('every version credits the author and points at the trademark policy in the footer', () => {
    for (const page of ['docs/0.5.x/migrations', 'docs/0.1.x/migrations']) {
      const credit = /<p[^>]*data-docs-credit[^>]*>([\s\S]*?)<\/p>/.exec(html(page))?.[1] ?? ''
      assert.match(credit, /Vishwajit Mall/, page)
      assert.match(credit, /vishwajitmall50@gmail\.com/, page)
      assert.match(credit, /TRADEMARKS\.md/, page)
    }
  })

  it('each version has its own search index covering all its pages', () => {
    for (const version of versions) {
      const pages = listContentPages(resolveContentDir(version, { root })).length
      const entry = JSON.parse(readFileSync(join(dist, 'docs', version.id, 'pagefind', 'pagefind-entry.json'), 'utf8')) as { languages: Record<string, { page_count: number }> }
      const indexed = Object.values(entry.languages).reduce((sum, language) => sum + language.page_count, 0)
      assert.equal(indexed, pages, `${version.id}: Pagefind indexed ${indexed} pages, expected ${pages}`)
      assert.ok(readdirSync(join(dist, 'docs', version.id, 'pagefind')).some((file) => file.endsWith('.pf_meta')))
    }
  })

  it('every version renders today’s support table from versions.json', () => {
    for (const id of ['0.8.x', '0.7.x', '0.8.x', '0.5.x', '0.4.x', '0.3.x', '0.2.x', '0.1.x']) {
      const page = html(`docs/${id}/releases`)
      assert.match(page, /data-support-line="0\.8"/)
      assert.match(page, /data-support-line="0\.7"/)
      assert.match(page, /data-support-line="0\.6"/)
      assert.match(page, /data-support-line="0\.5"/)
      assert.match(page, /data-support-line="0\.4"/)
      assert.match(page, /data-support-line="0\.3"/)
      assert.match(page, /data-support-line="0\.2"/)
      assert.match(page, /data-support-line="0\.1"/)
      assert.match(page, /End of life/)
    }
    assert.match(readFileSync(join(dist, 'docs', '0.1.x', 'releases.md'), 'utf8'), /\| \*\*0\.1\*\* \(you are reading these docs\) \|/)
    assert.deepEqual(JSON.parse(readFileSync(join(dist, 'versions.json'), 'utf8')).current, '0.8')
  })

  it('no built page, Markdown export or llms file names Laravel', () => {
    // The docs explain Strutvane on its own terms (docs/WRITING-GUIDE.md §1); this also covers
    // text that comes from site settings and components, not only the pages.
    const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(html|md|txt)$/.test(file))
    assert.ok(files.length > 0)
    for (const file of files) {
      assert.doesNotMatch(readFileSync(join(dist, file), 'utf8'), /laravel/i, `dist/${file} names Laravel`)
    }
  })

  it('publishes llms.txt and llms-full.txt per version, and a Copy as Markdown button', () => {
    const llms = readFileSync(join(dist, 'docs', '0.8.x', 'llms.txt'), 'utf8')
    assert.match(llms, /^# Strutvane 0\.8 documentation/)
    assert.ok(llms.includes('## Prologue') && llms.includes('docs/0.8.x/installation.md'))
    const full = readFileSync(join(dist, 'docs', '0.8.x', 'llms-full.txt'), 'utf8')
    assert.ok(full.includes('# Installation') && !full.includes("import { Tabs"))
    assert.match(html('docs/0.8.x/installation'), new RegExp(`data-copy-markdown="${base}docs/0\\.8\\.x/installation\\.md"`))
    assert.ok(existsSync(join(dist, '.nojekyll')))
  })

  it('the theme picker is a themed listbox, not a native select, in the top bar and the phone menu', () => {
    const page = html('docs/0.8.x/introduction')
    const pickers = [...page.matchAll(/<div class="docs-theme-select" data-theme-select>([\s\S]*?)<\/ul>/g)].map((m) => m[1] ?? '')
    assert.equal(pickers.length, 2, 'one picker in the top bar, one in the phone menu')
    const ids = new Set<string>()
    for (const picker of pickers) {
      assert.match(picker, /aria-haspopup="listbox"/)
      assert.match(picker, /aria-expanded="false"/)
      const controls = /aria-controls="([^"]+)"/.exec(picker)?.[1] ?? ''
      assert.match(picker, new RegExp(`<ul class="docs-dd__menu" id="${controls}" role="listbox"`))
      ids.add(controls)
      const options = [...picker.matchAll(/role="option"[^>]*data-value="([^"]+)"/g)].map((m) => m[1])
      assert.deepEqual(options, ['dark', 'light', 'auto'])
    }
    assert.equal(ids.size, 2, 'each picker controls its own list (unique ids)')
    // Starlight's native picker is gone; its theme script (no flash on load) is still there.
    assert.doesNotMatch(page, /<starlight-theme-select/)
    assert.match(page, /localStorage\.getItem\('starlight-theme'\)/)
  })

  it('the version switcher uses the shared dropdown look and behaviour', () => {
    const page = html('docs/0.8.x/introduction')
    assert.match(page, /class="docs-dd docs-vs[^"]*" data-dd data-docs-version-menu/)
    assert.match(page, /class="docs-dd__menu" id="docs-version-select-menu" role="list" data-dd-menu/)
  })

  it('the catalogue filters are themed listboxes over hidden native selects', () => {
    const page = html('docs/0.8.x/packages/catalogue')
    for (const filter of ['status', 'group']) {
      assert.match(page, new RegExp(`<select hidden tabindex="-1" aria-hidden="true" data-filter="${filter}"`))
    }
    assert.match(page, /aria-label="Filter by status: Every status"/)
    assert.equal([...page.matchAll(/role="listbox" aria-label="Filter by (status|group)"/g)].length, 2)
  })
})
