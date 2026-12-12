# widgets

the shared widgets of the MOQ1 design system: fourteen small tiles (heart rate, steps ring, sleep,
workout, history, goal, streak, alerts, team, check-in, device status, packet log, score rings,
metric card). plain typescript that builds dom, no framework. the page that shows them all, with screenshots, is
[docs/design/README.md](../../../docs/design/README.md).

## api

```ts
import { WIDGETS, widgetsFor, widgetTitle, icon, createHeartRate } from "@moq1/widgets";
```

- `WIDGETS`: all fourteen definitions (`id`, `icon`, `needs`, `audience`, `create`), in a fixed order.
- `widgetsFor(caps)`: the widgets whose `needs` are all available; `caps` is a list of capability
  ids or the sdk's capability map.
- one `create<Name>(props, { lang })` per widget, with its `<Name>Props` type. it returns a handle:
  `el`, `update(partial)`, `setLang(lang)`, `destroy()`.
- `widgetTitle(id, lang)` and `icon(name, { size, label })`.

hosts import it as source through a vite alias (`@moq1/widgets` to `src/index.ts`) and load
`src/widgets.css` after the design tokens (`design/generated/tokens.css`, and
`design/generated/fonts/fonts.css` for the fonts).

## rules

- display only: the host passes data in props and calls `update`. a widget never talks to a device
  and never builds protocol bytes.
- styling only through `--moq-*` tokens, classes prefixed `moq-w-`, every widget works in the
  three themes (`data-theme` on any ancestor). a test rejects colour literals and unknown tokens.
- every visible word is in `strings/{en,pt-BR,es,fr}.json`, same keys in each, all lowercase. a test
  compares the four files; `tools/style_check.py` checks the prose. numbers and dates go through
  `Intl` with the widget's language.
- text that came from a device or a user (names, packet text, history titles, alerts) is set with
  `textContent`, never `innerHTML`. only the generated icon strings use `innerHTML`.
- accessible: each tile has a name, the ring and the goal bar are `role="progressbar"`, actions are
  real buttons, motion stops under `prefers-reduced-motion`.
- wellness only: no diagnosis, no blood pressure, no glucose.

## run

```sh
npx -y npm@10 ci --prefix apps/shared/widgets            # node 22, npm 10 (as in ci)
npm --prefix apps/shared/widgets run typecheck
npm --prefix apps/shared/widgets test                    # unit tests (vitest, happy-dom)
npm --prefix apps/shared/widgets run gallery             # every widget per theme, http://127.0.0.1:5175/?lang=pt-BR
npx --prefix apps/shared/widgets playwright install chromium   # once
npm --prefix apps/shared/widgets run e2e                 # structure, languages and pixels
```

pixel baselines live in `e2e/__screenshots__/<platform>/`. only the `darwin` ones are committed; on
a platform without baselines (ci runs on linux) the pixel tests skip and the structural checks
still run. `npm run baselines` writes the baselines of your platform. `npm run shots` rewrites the
documentation screenshots in `docs/design/widgets/`.
