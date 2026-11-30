// Tests for scripts/vercel-build.mjs. Run: node --test scripts/*.test.mjs (CI runs it).
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { vercelLocation } from './vercel-build.mjs'

describe('vercelLocation', () => {
  test('production deploys use the production domain at the root', () => {
    assert.deepEqual(vercelLocation({ VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'strutvane-docs.vercel.app', VERCEL_URL: 'x-123.vercel.app' }), {
      DOCS_SITE: 'https://strutvane-docs.vercel.app',
      DOCS_BASE: '/',
    })
  })

  test('preview deploys use the branch URL, then the deploy URL, never the production domain', () => {
    const preview = { VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'prod.vercel.app', VERCEL_URL: 'x-123.vercel.app' }
    assert.equal(vercelLocation({ ...preview, VERCEL_BRANCH_URL: 'docs-git-design-x.vercel.app' }).DOCS_SITE, 'https://docs-git-design-x.vercel.app')
    assert.equal(vercelLocation(preview).DOCS_SITE, 'https://x-123.vercel.app')
  })

  test('DOCS_SITE and DOCS_BASE set on the project always win (custom domain, sub-path)', () => {
    assert.deepEqual(vercelLocation({ VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'p.vercel.app', DOCS_SITE: 'https://docs.example.com', DOCS_BASE: '/guide' }), {
      DOCS_SITE: 'https://docs.example.com',
      DOCS_BASE: '/guide',
    })
  })

  test('blank values count as unset, and a scheme is never doubled', () => {
    assert.deepEqual(vercelLocation({ DOCS_SITE: '  ', DOCS_BASE: '', VERCEL_URL: 'https://x.vercel.app' }), { DOCS_SITE: 'https://x.vercel.app', DOCS_BASE: '/' })
    assert.equal(vercelLocation({ VERCEL_URL: 'http://x.vercel.app' }).DOCS_SITE, 'https://x.vercel.app')
  })

  test('outside Vercel with nothing set, it fails and says how to fix it', () => {
    assert.throws(() => vercelLocation({}), /Not a Vercel build.*\n.*Set DOCS_SITE/)
  })
})
