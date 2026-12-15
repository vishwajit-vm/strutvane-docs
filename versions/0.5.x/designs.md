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

With Docker, type the command on your computer as usual: it runs inside the app container, like every `node strut` command. See [Docker](../docker/).

## Upgrading a design

A design moves together with `@strutvane/ui`: Crisp and Vivid 0.5 need `@strutvane/ui` 0.5. When you upgrade, move them all together:

```bash
npm install @strutvane/framework@^0.5.0 @strutvane/auth@^0.5.0 @strutvane/ui@^0.5.0 @strutvane/design-crisp@^0.5.0
node strut migrate
```

A 0.4 design with ui 0.5 fails `npm install`, because the versions it accepts don't match. See [Upgrade Guide](../upgrade/).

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

Crisp and Vivid both pass it. Community designs are named `strutvane-design-<name>`; first-party ones `@strutvane/design-<name>`.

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

### `npm install` fails after upgrading the UI

**Why:** the design is still on the previous line (for example design 0.4 with ui 0.5), and its accepted `@strutvane/ui` versions don't match.
**Fix:** move the design to the same line:

```bash
npm install @strutvane/design-crisp@^0.5.0
```

### My dark-mode colour also changed light mode

**Why:** you put the dark value under `:root`, which applies to both themes.

**Fix:** put dark-only values under `.dark`:

```css title="resources/ui/theme.css"
.dark {
  --brand-hue: 270;
}
```

## Next steps

- [Frontend](../frontend/): how the React UI is organised.
- [Auto CRUD & UI](../crud/): the screens a design styles.
- [Charts](../charts/): charts take their palette from the design's tokens.
- [Installation](../installation/): every installer question, including the design.
