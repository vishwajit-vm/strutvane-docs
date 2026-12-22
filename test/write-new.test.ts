/**
 * `writeNew` writes a build file in one step and never overwrites what is already there.
 *
 * Fails when: it overwrites an existing page or folder (the build would replace a real page with a
 * redirect), doesn't create missing folders, or hides an unexpected error behind the friendly one.
 * Why it matters: the check and the write used to be two calls (`existsSync`, then
 * `writeFileSync`), a race CodeQL reports as `js/file-system-race` (strutvane-docs#27).
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { DocsBuildError, isErrorCode } from '../scripts/lib/errors.ts'
import { writeNew } from '../scripts/lib/write-new.ts'

const dir = mkdtempSync(join(tmpdir(), 'docs-write-new-'))
after(() => rmSync(dir, { recursive: true, force: true }))

describe('writeNew', () => {
  it('writes a new file, creating its folders', () => {
    const file = join(dir, 'a', 'b', 'index.html')
    writeNew(file, '<p>redirect</p>')
    assert.equal(readFileSync(file, 'utf8'), '<p>redirect</p>')
  })

  it('refuses to overwrite an existing file, and leaves it byte-identical', () => {
    const file = join(dir, 'real', 'index.html')
    mkdirSync(join(dir, 'real'))
    writeFileSync(file, '<p>real page</p>')
    assert.throws(
      () => writeNew(file, '<p>redirect</p>'),
      (error: unknown) => error instanceof DocsBuildError && error.message.includes(file) && error.hint.includes('Rename the page'),
    )
    assert.equal(readFileSync(file, 'utf8'), '<p>real page</p>')
  })

  it('refuses a path where a folder already lives', () => {
    const folder = join(dir, 'folder')
    mkdirSync(folder)
    assert.throws(() => writeNew(folder, 'x'), DocsBuildError)
  })

  it('passes any other failure through unchanged (not as the friendly overwrite error)', () => {
    // The parent "folder" is a file, so the folder can't be created: a real error, not EEXIST-as-page.
    const file = join(dir, 'plain.txt')
    writeFileSync(file, 'x')
    assert.throws(
      () => writeNew(join(file, 'child.html'), 'y'),
      (error: unknown) => !(error instanceof DocsBuildError) && error instanceof Error,
    )
  })
})

describe('isErrorCode', () => {
  it('matches a Node.js system error by its code, and nothing else', () => {
    const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' })
    assert.equal(isErrorCode(enoent, 'ENOENT'), true)
    assert.equal(isErrorCode(enoent, 'EEXIST'), false)
    assert.equal(isErrorCode(new Error('plain'), 'ENOENT'), false)
    assert.equal(isErrorCode({ code: 'ENOENT' }, 'ENOENT'), false)
    assert.equal(isErrorCode('ENOENT', 'ENOENT'), false)
  })
})
