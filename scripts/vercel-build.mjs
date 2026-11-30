#!/usr/bin/env node
/**
 * The build command Vercel runs (`vercel.json` → `buildCommand`).
 *
 * Why a wrapper: the same site is published in two places. GitHub Pages serves it under
 * `/strutvane-docs/` (the deploy workflow sets `DOCS_SITE` / `DOCS_BASE` from the Pages
 * settings); Vercel serves it at the root of its own domain. The site already reads both
 * variables (`scripts/lib/build-settings.ts`), so all this script does is pick the right values
 * on Vercel and then run the normal `npm run build`. GitHub Pages is untouched.
 *
 * Values, unless DOCS_SITE / DOCS_BASE are already set (they always win, so a custom domain
 * is a project env var and no code change):
 *  - DOCS_BASE: `/`
 *  - DOCS_SITE: the production domain for production deploys (`VERCEL_PROJECT_PRODUCTION_URL`),
 *    otherwise the branch's stable preview URL (`VERCEL_BRANCH_URL`), else this deploy's URL
 *    (`VERCEL_URL`). Canonical links and the sitemap then point at the URL being served.
 *
 * Only the build runs here, not the full `npm run verify`: the built-site tests pin the Pages
 * base path, and every push and PR already runs `verify` (plus a root-base build) in GitHub CI.
 *
 * This file is owned by this repo (listed in scripts/sync-from-hub.mjs), so a hub sync keeps it.
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/**
 * Works out the publish location for a Vercel build from Vercel's system environment variables.
 * Pure (no I/O), so it is tested directly in scripts/vercel-build.test.mjs.
 *
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {{ DOCS_SITE: string, DOCS_BASE: string }}
 * @example
 * vercelLocation({ VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'strutvane-docs.vercel.app' })
 * // { DOCS_SITE: 'https://strutvane-docs.vercel.app', DOCS_BASE: '/' }
 */
export function vercelLocation(env) {
  const base = nonEmpty(env.DOCS_BASE) ?? '/'
  const explicit = nonEmpty(env.DOCS_SITE)
  if (explicit !== undefined) return { DOCS_SITE: explicit, DOCS_BASE: base }
  const host =
    (env.VERCEL_ENV === 'production' ? nonEmpty(env.VERCEL_PROJECT_PRODUCTION_URL) : undefined) ??
    nonEmpty(env.VERCEL_BRANCH_URL) ??
    nonEmpty(env.VERCEL_URL)
  if (host === undefined) {
    throw new Error(
      'Not a Vercel build: none of VERCEL_PROJECT_PRODUCTION_URL, VERCEL_BRANCH_URL or VERCEL_URL is set.\n' +
        'Set DOCS_SITE (for example DOCS_SITE=https://example.com) to run this outside Vercel.',
    )
  }
  return { DOCS_SITE: host.startsWith('https://') ? host : `https://${host.replace(/^https?:\/\//, '')}`, DOCS_BASE: base }
}

/** @param {string | undefined} value */
function nonEmpty(value) {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

function main() {
  const location = vercelLocation(process.env)
  console.log(`Vercel build: site ${location.DOCS_SITE}, base ${location.DOCS_BASE}`)
  // One fixed command string through the shell (npm is npm.cmd on Windows, which needs one).
  // Nothing in it comes from input, so there is nothing to escape.
  const result = spawnSync('npm run build', {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...location, ASTRO_TELEMETRY_DISABLED: '1' },
  })
  if (result.error !== undefined) throw result.error
  process.exitCode = result.status ?? 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
