---
title: Designs
description: Pick the look of your admin UI when you create the app (Crisp or Vivid), restyle it with your own brand colour, font, corners and density, and switch to another design later with one command.
---

Your app's screens (lists, forms, detail pages, the sidebar) come from `@strutvane/ui`. How they **look** comes from a separate **design package**. You pick one when you create the app, adjust it in one small file you own, and can swap it for another design later without touching a single screen.

:::tip[In short]
Pick Crisp (the default) or Vivid when you create the app.
Put your brand colour, font, corners and density in `resources/ui/theme.css`; that file is yours and survives every switch and upgrade.
Switch later with `node strut design:use vivid`.
:::

## What a design is

A Strutvane admin is split into two parts:

| Part | Package | What it holds |
|---|---|---|
| **Behaviour** | `@strutvane/ui` | The CRUD screens, tables, forms, filters, the sidebar, the command palette, keyboard shortcuts and accessibility. No colours or layout chrome of its own. |
| **Look** | a **design package**, such as `@strutvane/design-crisp` | **Tokens** (named values for colour, type, spacing, radius and density, in light and dark), fonts, the **shell** (sidebar, top bar and the sign-in layout), component skins, the chart palette and empty-state illustrations. |

A **token** is a named setting, written as a CSS variable such as `--radius`, that every component reads instead of a hard-coded value. Change the token and every button, card and input follows.

Why the split: the screens never mention a colour, so a design can change everything you see without changing what any screen does. That's also why switching designs later is one command.

## The two designs

Each design is named with one short word describing its feel, so you choose by look:

| Design | Package | Feel | Good for |
|---|---|---|---|
| **Crisp** (default) | `@strutvane/design-crisp` | Clean and minimal: quiet neutrals, one confident accent, hairlines instead of shadows, dense readable tables | Back office, ERP, finance, B2B SaaS admin |
| **Vivid** | `@strutvane/design-vivid` | Colourful: soft-shadow cards, gradient charts, roomier spacing | Analytics, customer-facing dashboards, product consoles |

Both have a light and a dark mode, and both are at 0.5.0, matching `@strutvane/ui` 0.5. Since 0.5, both also style what ui 0.5 adds: the admin pages that add-ons register (timeline tables and dashboards with stat, chart and table cards) and the list of a record's many-to-many links with its "add a link" picker.

## Choosing a design when you create the app

The smallest example: create an app and press <kbd>Enter</kbd> on the design question.

```bash
npm create strutvane@latest my-app
```

**What you'll see** (the design is asked for full apps only):

```text
? Which design should your app use?
❯ Crisp   Clean, minimal and business-first (recommended)
  Vivid   Colourful, modern dashboards
```

The final "Ready" box includes a line like this, so you know where to go next:

```text
   Restyle:     resources/ui/theme.css, or switch: node strut design:use vivid
```

### Choosing without questions

Every question has a flag. `--design` takes `crisp` or `vivid`; `--yes` (and CI, or no terminal) picks **Crisp**:

```bash
npm create strutvane@latest my-app -- --design vivid --yes
```

Remember the `--` before the installer's options: without it, npm keeps the flags for itself. See [Installation](../installation/).

### API-only apps have no design

The design question is asked only when you build a **full app** (API plus admin UI). An API-only project has no screens to style, so `--design` with `--stack api` is refused:

```text
These choices do not work together:
  - an API-only project has no UI to style: drop --design, or use --stack full
```

## What the installer writes

Three places, each with one job.

**`config/ui.ts`** says which design styles the UI, plus the other UI answers:

```ts title="config/ui.ts"
// The look of the React UI. The screens come from @strutvane/ui (behaviour only); the design
// package @strutvane/design-crisp gives them their colours, fonts, layout shell and component styles.
//
// Switch design later with one command (it swaps the package and updates this file):
//   node strut design:use <crisp|vivid>
//
// Your own brand colour, font or corner radius? Do not edit the design package: put overrides in
// resources/ui/theme.css. That file is yours, so it stays when you switch or upgrade the design.
export default {
  design: 'crisp',
  /** light, dark or system (each user can still switch in the app). */
  appearance: 'system',
  /** UI languages; add more any time. */
  languages: ['en'],
}
```

**`resources/ui/main.tsx`** imports the design package and hands it to `<StrutvaneApp>`.

**`resources/ui/theme.css`** is your own override file. Every line in it starts commented out, so a new app looks exactly like the design you picked. The installer also adds the design package to `dependencies` in `package.json`.

Why a separate file for your overrides: switching design rewrites one line in `config/ui.ts` and the import in `main.tsx`, so a brand colour you set in `theme.css` survives every switch and every design upgrade.

## Restyling with `theme.css`

`theme.css` loads **after** the design, so whatever you set there wins. Uncomment a line and change its value.

You restyle through four **public override tokens**, the same in every design:

| Token | What it changes | Crisp's default |
|---|---|---|
| `--brand-hue` | The brand colour (buttons, links, focus rings, selection, the active menu item, the first chart colours) | `272` (cobalt) |
| `--font-sans` | The font of the whole UI | Inter Variable, then system fonts |
| `--radius` | How round the corners of cards, inputs and buttons are | `6px` |
| `--density` | How much room controls, rows and spacing take: a number, `1` is normal | `1` |

Each design maps these four onto its own internal tokens. Set the public token, never a design's internal one, and your override works in every design.

### Your brand colour

The brand colour is a **hue**: a position on the colour wheel from 0 to 360 (250 is blue, 150 green, 25 red). The design derives every shade from it and keeps text readable (WCAG AA contrast) for any hue; the designs' tests check all 24 hues in 15° steps.

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 150;
}
```

**What you'll see:** buttons, links and the active sidebar item turn green, in light and dark mode. With `npm run dev` running, the change appears without a reload.

### Font, corners and density

A typical override sets the brand, a font, rounder corners and a slightly more compact layout together:

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 25;
  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
  --radius: 0.75rem;
  --density: 0.9;
}
```

**What you'll see:** red accents, Inter everywhere, softer corners on cards, inputs and buttons, and slightly shorter rows and controls. A web font must be loaded first, in `resources/ui/index.html`, or be installed on the computer.

### Different values in dark mode

The dark theme is switched on with a `dark` class on the page, so dark-only overrides go under `.dark`:

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 250;
}

.dark {
  --brand-hue: 270;
}
```

**What you'll see:** blue accents in light mode and violet in dark mode.

## Light, dark or the system setting

The installer's "Default appearance?" question sets the starting mode: **follow the system** (default), light or dark. It's saved in `config/ui.ts` as `appearance`. Each user can still switch in the app.

```bash
npm create strutvane@latest my-app -- --appearance dark --yes
```

From `@strutvane/ui` 0.5.2, the whole browser page follows the mode too: the scrollbar and the area you see when you scroll past the edge turn dark in dark mode. You don't have to do anything. If the admin sits inside a page of your own, see [My page background changed](#my-page-background-changed-after-the-ui-update).

## Switching to another design

```bash
node strut design:use vivid
```

**What it does:**

1. installs `@strutvane/design-vivid` with npm (unless it's already there);
2. changes `design: 'crisp'` to `design: 'vivid'` in `config/ui.ts`;
3. changes the design import in `resources/ui/main.tsx`;
4. updates the recorded design in `strutvane.json`;
5. removes the old design package.

Your screens don't change, because they only use `@strutvane/ui` components, and your `theme.css` stays as it is. Add `--dry-run` to see what would change without writing or installing anything. If a file has a shape the command doesn't recognise, it leaves the file alone and prints the line to change.

**Which designs it knows.** Since framework 0.6.1, `design:use` finds designs in the package catalogue instead of a fixed list, so `crisp`, `vivid` and `strata` all work, and a new design needs no framework release. A design is a package `@strutvane/design-<name>` that says so in its `package.json` (see [For design authors](#for-design-authors-declare-the-package-as-a-design)). Before anything is installed or written, `design:use` refuses a name the registry doesn't know (`unknown_design`), a package that doesn't declare itself a design (`design_not_declared`) or declares another name (`design_id_mismatch`), and a registry it can't ask (`design_catalogue_unavailable`). A design that is already installed is checked from its own files, so switching back to it works offline.

Imports of the design's own files move too: `import '@strutvane/design-crisp/fonts.css'` becomes `'@strutvane/design-strata/fonts.css'`. If the new design has no such file, `design:use` stops before changing anything (`design_subpath_missing`, naming the file and line) and removes the package it installed.

:::note[Which design works with which ui]
Vivid 0.6.0 moved to the ui 0.6 line and styles the board and calendar screens: it needs `@strutvane/ui` `^0.6.0` (an app still on ui 0.5 keeps Vivid 0.5.x, and npm picks it for you). Crisp 0.5.2 and Strata 0.5.3 accept both ui 0.5 and 0.6. All three work on framework 0.5, 0.6, 0.7 and 0.8. Their `strutvane.compat` still stops at 0.7 (checked on 2027-01-02), so on framework 0.8 `node strut doctor` warns about them, and `node strut add` or `remove` with a design's package name is refused; `design:use` works. See [Upgrading a design](#upgrading-a-design).
:::

With Docker, type the command on your computer as usual: it runs inside the app container, like every `node strut` command. See [Docker](../docker/).

## Strata, a third design

**Strata** (`@strutvane/design-strata`) is a third first-party design. Its feel is bold, clear and clean: a warm cream background, paper "sheets" with 2 px ink outlines and hard offset shadows, pill-shaped controls, Bricolage Grotesque headings with Inter for text, one orange accent and six pastel colours for categories. It has a light and a dark theme, and it passes the same [design contract](#the-design-contract) as Crisp and Vivid.

:::note
`@strutvane/design-strata` 0.5.3 is on npm. It needs `@strutvane/ui` `^0.5.2 || ^0.6.0` and React 19.2. Crisp stays the default, and the installer's `--design` knows only `crisp` and `vivid`. Since framework 0.6.1, `node strut design:use strata` switches an existing app to Strata; on an older framework, switch by hand (below).
:::

### Switching an app to Strata

On framework 0.6.1 or later, one command does it:

```bash
node strut design:use strata
```

On an older framework, a few small steps do the same by hand. First install it, next to a recent enough ui:

```bash
npm install @strutvane/design-strata @strutvane/ui@^0.5.2
```

Then point the two files that name the design at it. In `resources/ui/main.tsx`, change the import and the export it picks:

```tsx title="resources/ui/main.tsx (excerpt)"
import * as designs from '@strutvane/design-strata'

const design = designs['strata']
```

And in `config/ui.ts`, set `design: 'strata'`, so the file still says which design the app uses:

```ts title="config/ui.ts (excerpt)"
export default {
  design: 'strata',
  appearance: 'system',
  languages: ['en'],
}
```

If your app's `strutvane.json` records `"design": "crisp"`, change that to `"strata"` too, so the record matches.

**What you'll see:** after a restart of `node strut dev`, the admin draws in Strata. Your screens and your `theme.css` don't change. You can then remove the old design with `npm uninstall @strutvane/design-crisp`.

### Strata's defaults for the four tokens

Strata reads the same four public override tokens as every design, so the `theme.css` you already have keeps working:

| Token | Strata's default | What it changes in Strata |
|---|---|---|
| `--brand-hue` | `38` (orange) | The whole accent family: primary buttons, links, the brand mark, highlights and the first chart colour |
| `--font-sans` | Inter Variable, then system fonts | Body text only: headings stay in Bricolage Grotesque |
| `--radius` | `22px` | Corners of cards and controls; pills stay round |
| `--density` | `1` | Control height, row height and spacing |

Every hue keeps readable (WCAG AA) contrast; Strata's tests check all 24 hues in 15° steps. The primary button rests on a slightly deeper orange than its hover colour, because the brightest orange is too light against the card at some hues.

### Strata's options

`createStrata()` builds the same design with three options. Use it in `main.tsx` instead of the ready-made `strata` export:

```tsx title="resources/ui/main.tsx (excerpt)"
import { createStrata } from '@strutvane/design-strata'

const design = createStrata({ flourish: 'blocks', tilt: false })
```

| Option | Default | What it does |
|---|---|---|
| `icons` | none | Extra [Tabler](https://tabler.io/icons) icons by name, added to the roughly 100 built in |
| `flourish` | `'none'` | `'blocks'` shows six lettered blocks beside the sign-in card on screens at least 1024 px wide. They're decorative and loaded after the form; never on data screens |
| `tilt` | `true` | Home-page link cards lean slightly toward a mouse or pen. Never on touch screens, under reduced motion, or on tables and forms |

Why it refuses bad options instead of ignoring them: a typo would otherwise quietly draw something you didn't ask for. Every problem is listed in one error:

```text
Strata options are invalid:
- unknown option "flourishes": use icons, flourish, tilt
```

Strata's fonts can be served from your own site with `import '@strutvane/design-strata/fonts.css'`. Under a strict Content Security Policy without a nonce, import `@strutvane/design-strata/strata.css` as a file instead of letting the design inject its styles.

### Strata links

- npm: [@strutvane/design-strata](https://www.npmjs.com/package/@strutvane/design-strata)
- Repository: [vishwajit-vm/strutvane-design-strata](https://github.com/vishwajit-vm/strutvane-design-strata)
- Changelog: [CHANGELOG.md](https://github.com/vishwajit-vm/strutvane-design-strata/blob/main/CHANGELOG.md)
- Package page: [@strutvane/design-strata](../packages/design-strata/)

## Upgrading a design

A design moves together with `@strutvane/ui`. Crisp 0.5.2 and Strata 0.5.3 accept ui 0.5 and 0.6; Vivid 0.6.0 accepts ui 0.6. When you upgrade, move them all together:

```bash
npm install @strutvane/framework@^0.8.0 @strutvane/auth@^0.5.11 @strutvane/ui@^0.6.3 @strutvane/design-crisp@^0.5.2
node strut migrate
```

**What you'll see** (on 2027-01-02): npm installs framework 0.8.0, auth 0.5.11, ui 0.6.3 and Crisp 0.5.2, and `migrate` says there is nothing to migrate.

A design that doesn't accept the new ui fails `npm install`, because the versions it accepts don't match. See [Upgrade Guide](../upgrade/).

**On framework 0.8.** Each design also lists the framework lines it was tested with, in its `strutvane.compat`. The three releases above list 0.5, 0.6 and 0.7, not 0.8 yet. That doesn't stop them working: npm installs them (they depend on ui, not on the framework), the admin keeps its look, and `design:use` switches between them, because it doesn't check that list. Two commands do check it:

- `node strut doctor` prints a warning for each design, something like this:

  ```text
  @strutvane/design-crisp@0.5.2 supports @strutvane/framework ^0.5.0 || ^0.6.0 || ^0.7.0, but 0.8.0 is installed
  ```

- `node strut add @strutvane/design-crisp` and `node strut remove @strutvane/design-crisp` stop with `incompatible_package` (exit code 7).

Use `node strut design:use <name>` to add or switch a design, and `npm uninstall` to take one out. The warning goes away once a design release lists 0.8.

## Taking full control

:::caution[Not yet available]
There's no command yet that copies a design's source into your app so you can change everything. For now, restyle with the four tokens in `theme.css`, and build pages of your own in `resources/ui/` for anything the tokens can't reach.
:::

## The design contract

Every design is built with `defineDesign()` from `@strutvane/ui/design` and must pass its test kit, `designConformance()` from `@strutvane/ui/testing`:

- every **slot** (a named place a design fills, such as the sidebar or the sign-in layout) is provided;
- every public override token (`--brand-hue`, `--font-sans`, `--radius`, `--density`) is honoured;
- every token pair meets **WCAG AA** contrast (the accessibility standard for readable text) in both themes, at every brand hue;
- there are no hard-coded colours;
- **axe** (an automatic accessibility checker) finds 0 violations on the reference screens;
- there's no sideways scrolling on a 375-pixel-wide phone screen.

Crisp, Vivid and Strata all pass it. Community designs are named `strutvane-design-<name>`; first-party ones `@strutvane/design-<name>`.

### For design authors: declare the package as a design

Since framework 0.6.1, `node strut design:use` installs only packages that say they're a design, in their `package.json`. The `id` must be the name people type after `design:use`:

```json title="package.json (of your design package)"
{
  "name": "@strutvane/design-acme",
  "strutvane": { "kind": "design", "id": "acme" }
}
```

**Why:** `design:use` runs npm for you, so it only installs what the catalogue really declares as a design. Without the block it stops with `design_not_declared`, and with another `id` with `design_id_mismatch`, before anything is installed or written.

ui 0.6 also adds `data-sv-part` hooks for its new board and calendar screens, with a neutral layout, so a design can style them; they're listed in the design contract below.

The full contract, with every slot, token and hook, is [`docs/design-contract.md`](https://github.com/vishwajit-vm/strutvane-ui/blob/main/docs/design-contract.md) in the ui repository.

## For design authors: new hooks in ui 0.5.2

:::note[Since ui 0.5.2]
`@strutvane/ui` 0.5.2 was released on 2026-12-28; update with `npm install @strutvane/ui@^0.5.2`. Every hook below is backwards compatible, and your design keeps compiling. Two changes show in every design, Crisp and Vivid 0.5.0 included, without any work from you: the page background follows the theme, and enum values use the design's existing `Badge`. The other hooks change nothing on screen until a design styles them.
:::

A design can't change the markup that ui renders; it styles what's there. So when a design needs a handle on something, ui adds a **hook**: an attribute, a wrapper element or an optional slot. These came from the review of a new design and help every design. In the examples, `acme` is your design's `name`, so `[data-sv-design="acme"]` scopes each rule to it.

### The page follows the theme

The stylesheet ui generates now sets `color-scheme` and the `bg` token as the page background on `<html>`, and `<DesignProvider>` keeps `data-sv-theme` on `<html>` in step with the theme on screen. So the page scrollbar and the overscroll area match the theme without a rule of yours outside the root.

```css
/* What ui writes for you, with your design's dark `bg` colour filled in: */
:where(:root[data-sv-theme="dark"]) { color-scheme: dark; background-color: #0b0d12; }
```

The rule has zero specificity, so an app's own `html { background: … }` always wins. Only the outermost `<DesignProvider>` touches `<html>`; a nested one (such as a preview of another design) never does.

**For apps that embed the admin** in a page of their own: wrap the app in a `<DesignProvider>` with `documentTheme={false}`, and ui leaves `<html>` and its background alone (the `:root` rule isn't written at all). `<StrutvaneApp>` then uses that provider, so move `design` from the app to the provider:

```tsx title="resources/ui/main.tsx (excerpt)"
import { DesignProvider } from '@strutvane/ui/design'

<DesignProvider design={design} documentTheme={false}>
  <StrutvaneApp apiUrl={apiUrl} appName="My App" routes={routes} />
</DesignProvider>
```

If you serve the CSS as a file instead, use `designStylesheet(design, { documentTheme: false })`.

### List columns know their type: `data-sv-type` and `data-sv-align`

Every list header (`th`) and cell (`td`) carries `data-sv-type`, the field's type (`integer`, `decimal`, `money`, `date`, `enum`, …). Numeric columns (`integer`, `bigInteger`, `float`, `decimal`, `money`, `percent`) also carry `data-sv-align="end"`. Right-align those and use tabular figures, so digits line up like in a spreadsheet:

```css
[data-sv-design="acme"] [data-sv-align="end"] { text-align: end; font-variant-numeric: tabular-nums; }
[data-sv-design="acme"] td[data-sv-type="date"] { color: var(--sv-fg-muted); }
```

Why ui decides what counts as numeric: every design must agree, or one design would right-align money and another wouldn't. On a record's page, each field (`[data-sv-part="details"] > div`) carries `data-sv-type` too. For a table on a page of your own, `columnHints(type)` from `@strutvane/ui/core` returns the same attributes: `<td {...columnHints('money')}>`.

### Enum values are badges

An `enum` value (such as a status) now renders through your `Badge` skin with tone `neutral`, in lists and on record pages, so a status column reads as a set of labels. Your `Badge` already handles it; to style enum badges differently from other badges, target the column:

```css
[data-sv-design="acme"] td[data-sv-type="enum"] .acme-badge { font-weight: 500; }
```

An empty value shows the usual empty marker, never an empty badge.

### Long values: the `cell-value` span

Each list cell's content sits in `<span data-sv-part="cell-value">`. Cells don't wrap, so a very long value makes a very wide column. To cut it off with an ellipsis, style the span (a `max-width` on a `td` is ignored in table layout):

```css
[data-sv-design="acme"] [data-sv-part="cell-value"] {
  display: block; max-width: 24rem; overflow: hidden; text-overflow: ellipsis;
}
```

The full value stays in the page: screen readers read all of it, the record page shows all of it, and when the pointer rests on a cut-off value, ui sets its `title` to the full text.

### Tooltips: the optional `Tooltip` slot

`skins.Tooltip` lets your design theme tooltips (the Back button uses one now, instead of a native `title`). It's optional: without it, ui uses the plain bubble, with neutral token-coloured fallback CSS that every generated stylesheet includes. Your slot renders only the bubble, and only while `open`:

```tsx title="src/components.tsx (excerpt)"
export function Tooltip({ open, tooltipProps, children }: TooltipProps) {
  return open ? <span className="acme-tooltip" {...tooltipProps}>{children}</span> : null
}
```

ui places it inside `[data-sv-part="tooltip-anchor"]`, so make that `position: relative` and position the bubble against it. ui handles the rest: it opens on keyboard focus and after a short hover, stays open while the pointer is over the control or the bubble, and closes on Escape, blur or pointer leave. The bubble is `aria-hidden`, because the control's name already says the same text. If your bubble fades in, respect `prefers-reduced-motion`.

### A sticky table header

The list's scroll box carries `data-sv-viewport="table"` and its `<thead>` carries `data-sv-part="table-head"`. Because the box scrolls sideways for wide tables, a sticky header sticks to the box, not to the page. So bound the box's height and make the header sticky inside it:

```css
@media (min-width: 48rem) {
  [data-sv-design="acme"] [data-sv-viewport="table"] { max-height: calc(100dvh - 16rem); overflow: auto; }
  [data-sv-design="acme"] [data-sv-part="table-head"] th {
    position: sticky; top: 0; z-index: 1; background: var(--sv-surface-subtle);
  }
}
```

Bound the height only where there's room: on a phone, a scroll box inside the page makes the page hard to scroll. The plain design does exactly this.

**Long lists:** above 100 rows, the list draws only the rows you can see (a virtualizer). It scrolls the box only when your design bounds the box's height as above; otherwise the box grows with the rows and the page scrolls instead. Both work.

### The drawer close button: `closeNav`

On narrow screens, the sidebar is a drawer. The `Shell` slot now also gets `closeNav`: a ready-made close button, labelled "Close" (its accessible name is "Close menu"), given only while the drawer is open. It returns focus to the menu button. Place it inside the drawer, before the sidebar, and hide it where the sidebar isn't a drawer:

```tsx title="src/components.tsx (excerpt)"
<div className="acme-nav">
  {props.closeNav ?? null}
  {props.sidebar}
</div>
```

```css
[data-sv-design="acme"] [data-sv-part="drawer-close"] { min-width: 44px; min-height: 44px; }
```

Keep it at least 44 × 44 px, so it's easy to tap.

### Selects: `<selectedcontent>`

In browsers that support customizable selects, every single-choice `Select` gets `<button data-sv-part="select-button"><selectedcontent></selectedcontent></button>` as its first child, so your design can style the closed select. For example, end a long choice with an ellipsis:

```css
[data-sv-design="acme"] [data-sv-part="select-button"] { min-width: 0; }
[data-sv-design="acme"] selectedcontent { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
```

In other browsers, nothing is added. It's never added during server rendering or hydration, so the markup always matches.

### A fix in the token check

`customPropertiesFor`, which the conformance kit uses to read your tokens for the contrast check, now really skips at-rules (`@media`, `@supports`, `@layer`, nested ones, and statement at-rules such as `@import …;`) and rules nested inside other rules. It also honours CSS escapes and unclosed strings. So a token you set only for print or for narrow screens no longer leaks into the contrast check:

```ts
customPropertiesFor('.a{--x:1} @media print{.a{--x:2}}', (s) => s === '.a')
// Map { '--x' => '1' }  (before 0.5.2, the print value could win)
```

## Common mistakes

### My change to the design package disappeared

**Why:** you edited a file under `node_modules/@strutvane/design-crisp/`. That folder belongs to npm: `npm install`, an upgrade or `design:use` replaces it.

**Fix:** put the override in your own file instead:

```css title="resources/ui/theme.css"
:root {
  --brand-hue: 150;
}
```

### My override in `theme.css` does nothing

**Why:** usually one of two things. The line is still commented out (`/* --brand-hue: 250; */`), or you set a token that isn't one of the four public override tokens, such as one of a design's internal tokens.

**Fix:** remove the `/*` and `*/` around the line, and use `--brand-hue`, `--font-sans`, `--radius` or `--density`. See [Restyling with `theme.css`](#restyling-with-themecss).

### `--density: compact` does nothing

**Why:** the designs read `--density` as a number.
**Fix:** use a number, where `1` is normal:

```css title="resources/ui/theme.css"
:root {
  --density: 0.9;
}
```

### The installer refuses `--design`

```text
These choices do not work together:
  - an API-only project has no UI to style: drop --design, or use --stack full
```

**Why:** you asked for an API-only project, which has no screens.

**Fix:** drop `--design`, or build a full app:

```bash
npm create strutvane@latest my-app -- --stack full --design vivid --yes
```

### `node strut design:use strata` says there's no such design

Something like this:

```text
There is no design called "strata".
Choose one of: crisp, vivid.
```

**Why:** the app's framework is older than 0.6.1, where `design:use` still knew only the two designs the installer offers.

**Fix:** update the framework (`npm install @strutvane/framework@^0.6.1`) and run the command again, or switch by hand as shown in [Switching an app to Strata](#switching-an-app-to-strata).

### `npm install` fails after upgrading the UI

**Why:** the design is still on the previous line (for example design 0.4 with ui 0.5), and its accepted `@strutvane/ui` versions don't match.
**Fix:** move the design to the same line:

```bash
npm install @strutvane/design-crisp@^0.5.2
```

On Vivid, move it with ui: `npm install @strutvane/ui@^0.6.1 @strutvane/design-vivid@^0.6.0`.

### My dark-mode colour also changed light mode

**Why:** you put the dark value under `:root`, which applies to both themes.

**Fix:** put dark-only values under `.dark`:

```css title="resources/ui/theme.css"
.dark {
  --brand-hue: 270;
}
```

### My page background changed after the UI update

*Applies from `@strutvane/ui` 0.5.2 (released 2026-12-28).*

**Why:** from 0.5.2, the admin sets the page's background and `color-scheme` to match its theme, so the scrollbar and the overscroll area follow dark mode. That's what you want when the admin is the whole page, but not when it sits inside a page of your own.

**Fix:** either set your own `html { background: … }` (it always wins, because ui's rule has zero specificity), or tell the admin to leave the page alone:

```tsx title="resources/ui/main.tsx (excerpt)"
<DesignProvider design={design} documentTheme={false}>
  <StrutvaneApp apiUrl={apiUrl} appName="My App" routes={routes} />
</DesignProvider>
```

See [The page follows the theme](#the-page-follows-the-theme) for the import.

## Next steps

- [Frontend](../frontend/): how the React UI is organised.
- [Auto CRUD & UI](../crud/): the screens a design styles.
- [Charts](../charts/): charts take their palette from the design's tokens.
- [Installation](../installation/): every installer question, including the design.
