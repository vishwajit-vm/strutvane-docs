/**
 * Element ids for dropdowns that can appear more than once on a page (the theme picker renders in
 * the top bar and again in the phone menu). Counting per page render keeps every id unique on
 * the page and the built HTML identical from build to build (random ids would churn every file).
 */
const counters = new WeakMap<object, number>()

/** The next id for this page render: `docs-dd-1`, `docs-dd-2`, … Pass `Astro.locals`. */
export function nextDropdownId(page: object): string {
  const next = (counters.get(page) ?? 0) + 1
  counters.set(page, next)
  return `docs-dd-${next}`
}
