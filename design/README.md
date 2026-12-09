# design

one design system for every MOQ1 app: the white-label web app and the playground studio today,
android (jetpack compose) and ios (swiftui) later. it is made of design tokens: named values for
colour, type, spacing, corners, elevation and motion.

```
design/tokens/*.tokens.json   the source (W3C design tokens format, "DTCG")
design/build.mjs              style dictionary build: tokens -> CSS variables, plus fonts and icons
design/generated/             generated and committed; never edit by hand
docs/design/tokens.md         generated table of every token
```

## build and check

```sh
npm ci --prefix design
npm --prefix design run build    # writes design/generated/ and docs/design/tokens.md
npm --prefix design run check    # fails when a committed output is stale (CI runs this)
uv run pytest tests/test_design_tokens.py   # token shape, same roles in every theme, contrast
```

## themes

| theme | what it is | how to use it |
|---|---|---|
| `clear` | light, the base and the default | nothing to do (`:root`), or `data-theme="clear"` |
| `night` | dark | `data-theme="night"` on any element |
| `friendly` | warm light, rounder corners | `data-theme="friendly"` on any element |

a theme applies to the element that carries `data-theme` and everything inside it, so the studio
can show a preview in one theme inside a page in another. every theme has the same colour roles
(`tests/test_design_tokens.py` checks it, and checks WCAG contrast of text on its backgrounds).

## using the tokens on the web

```css
@import "../../design/generated/fonts/fonts.css";   /* Inter and JetBrains Mono, same origin */
@import "../../design/generated/tokens.css";        /* --moq-* variables */

.card {
  background: var(--moq-color-surface);
  border-radius: var(--moq-radius-md);
  padding: var(--moq-space-4);
  box-shadow: var(--moq-elevation-1);
  font-family: var(--moq-font-family-sans);
}
```

icons: `design/generated/icons.ts` exports `ICONS` (inline SVG strings of the phosphor icons the
UI uses, regular weight, `fill="currentColor"`). add a name to `ICONS` in `build.mjs` and rebuild.
nothing loads from another host: the fonts are woff2 files next to `fonts.css`, the icons are
strings in the bundle, so the site's same-origin content security policy stays as it is.

## what a brand can change (brand.json)

a white-label brand changes a small, fixed set. everything else comes from the theme, so every
brand stays readable in light and dark.

| brand.json | token it sets | values |
|---|---|---|
| `colors.primary` | `--moq-color-brand` | a CSS colour |
| `colors.accent` | `--moq-color-accent` | a CSS colour |
| `logo` | (the logo image) | a relative path next to `brand.json` |
| `corners` | `--moq-radius-sm`, `-md`, `-lg` | `sharp`, `rounded` (the theme's own), `round` |
| `font` | `--moq-font-family-sans` | `inter` (default) or `system` |
| `theme` | the theme | `clear` (default), `night`, `friendly` |

the older `colors.background`, `surface`, `text`, `muted`, `danger` and `warning` keys are kept
and set the matching `--moq-color-*` role; new brands should leave them to the theme.

## adding a platform (compose, swiftui)

`build.mjs` lists the output platforms in `PLATFORMS`. css is the one built today. to add jetpack
compose or swiftui: turn the platform on, give style dictionary a platform entry with a
`transformGroup` (`compose` or `ios-swift`) and a destination under `design/generated/<platform>/`,
and add one block per theme the way `buildTokens()` does for css. `--check` then covers the new
files with no other change.

## licences

- tokens, build script and generated CSS: Apache-2.0, like the rest of the code.
- inter and jetbrains mono: SIL open font license 1.1 (`generated/fonts/LICENSE-*.txt`), from the
  `@fontsource-variable` packages; only the latin and latin-ext subsets ship.
- phosphor icons: MIT (`generated/LICENSE-phosphor.txt`), from `@phosphor-icons/core`.
- the MOQ1 mark is not part of the design system and not open-licensed; see `brand/README.md`.
