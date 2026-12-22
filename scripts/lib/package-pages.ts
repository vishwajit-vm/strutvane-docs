/**
 * The package pages (`versions/<branch>/packages/<id>.mdx`), written from the package data.
 *
 * Why generated shells: every package needs a page, a menu entry and a status banner that
 * match its data. Writing 60 pages by hand would drift; instead each page is a 7-line shell
 * whose body is `<PackagePage id="…" />`, and `npm run packages:pages` keeps the shells in step
 * with `src/data/packages.json`. A new package needs only a data entry and that command.
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isErrorCode } from './errors.ts'
import type { PackageEntry, PackagesData } from './packages-data.ts'

/**
 * The exact source of one package page.
 *
 * @example
 * ```ts
 * packagePageSource(auth) // '---\ntitle: "@strutvane/auth"\n…<PackagePage id="auth" />\n'
 * ```
 */
export function packagePageSource(entry: PackageEntry): string {
  // JSON strings are valid YAML double-quoted strings, so any summary is safe in the front matter.
  return [
    '---',
    `title: ${JSON.stringify(entry.npm ?? entry.title)}`,
    `description: ${JSON.stringify(entry.summary)}`,
    '---',
    '',
    "import PackagePage from '@docs-components/PackagePage.astro'",
    '',
    `<PackagePage id="${entry.id}" />`,
    '',
  ].join('\n')
}

/** What {@link writePackagePages} did. */
export interface PackagePagesResult {
  readonly written: readonly string[]
  readonly unchanged: readonly string[]
  /** Hand-written `.md` stubs replaced by a generated `.mdx` page. */
  readonly replaced: readonly string[]
}

/**
 * Writes (or checks) every package page of one content folder. Only `packages/<id>.mdx` files of
 * data entries are written, and only a `packages/<id>.md` stub of a data entry is removed; the
 * catalogue page and anything else are never touched.
 *
 * @example
 * ```ts
 * writePackagePages(data, 'versions/0.2.x', { check: true }).written // [] when everything is in step
 * ```
 */
export function writePackagePages(data: PackagesData, contentDir: string, options: { readonly check: boolean }): PackagePagesResult {
  const written: string[] = []
  const unchanged: string[] = []
  const replaced: string[] = []
  for (const entry of data.packages) {
    const target = join(contentDir, 'packages', `${entry.id}.mdx`)
    const stub = join(contentDir, 'packages', `${entry.id}.md`)
    const source = packagePageSource(entry)
    // Each file is touched with ONE call whose failure says whether it was there (ENOENT), never
    // an `existsSync` check followed by a separate read, write or delete: the file could change in
    // between (CodeQL `js/file-system-race`, strutvane-docs#27). The check mode only looks.
    if (options.check ? existsSync(stub) : removeIfPresent(stub)) replaced.push(`packages/${entry.id}.md`)
    if (readIfPresent(target)?.replace(/\r\n/g, '\n') === source) {
      unchanged.push(`packages/${entry.id}.mdx`)
      continue
    }
    written.push(`packages/${entry.id}.mdx`)
    if (!options.check) writeFileSync(target, source)
  }
  return { written, unchanged, replaced }
}

/** Reads a text file, or returns `undefined` when there is none (any other failure is thrown). */
function readIfPresent(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if (isErrorCode(error, 'ENOENT')) return undefined
    throw error
  }
}

/** Deletes a file and says whether it was there (any failure but "not there" is thrown). */
function removeIfPresent(file: string): boolean {
  try {
    unlinkSync(file)
    return true
  } catch (error) {
    if (isErrorCode(error, 'ENOENT')) return false
    throw error
  }
}
