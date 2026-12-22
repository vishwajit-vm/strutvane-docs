/**
 * Writing a file that must not exist yet, as one step.
 *
 * Why: the build adds redirect pages, the 404 page, `versions.json` and `.nojekyll` next to the
 * real pages, and must never overwrite a real page (fail closed). Checking with `existsSync` and
 * then writing is two steps, so the path can appear in between and get overwritten anyway (CodeQL
 * `js/file-system-race`, strutvane-docs#27). Opening with the `wx` flag (create, fail if it
 * exists) makes the check and the write one operation in the operating system.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DocsBuildError, isErrorCode } from './errors.ts'

/**
 * Writes `content` to `file`, creating its folder, and refuses to overwrite anything already at
 * that path (a file or a folder).
 *
 * @throws {DocsBuildError} when something already lives at `file`; it is left untouched.
 *
 * @example
 * ```ts
 * writeNew(join(distDir, 'docs/latest/index.html'), redirectHtml('/docs/0.5.x/'))
 * ```
 */
export function writeNew(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true })
  try {
    writeFileSync(file, content, { flag: 'wx' })
  } catch (error) {
    if (isErrorCode(error, 'EEXIST')) {
      throw new DocsBuildError(`Refusing to overwrite ${file} with a redirect.`, 'A real page already lives at that URL. Rename the page, or drop the redirect in scripts/lib/redirects.ts.')
    }
    throw error
  }
}
