# playground

the page at `/playground/` of the site: zero install. one screen split in two. on the left the
device twin (a 3D or 2D view, live values, sliders, faults, recordings and a decoded packet log).
on the right one view, **app config**: the studio, with the hosted app in its phone frame next to it
(under it when the pane is narrower). both halves use the same twin, which runs in the browser
(`twin/ts`, package `@moq1/twin`), so a slider or a fault on the left shows in the app and in the
studio's preview at once. below 900 px wide there are two tabs, device and app config; the hidden
half stays loaded.

everything on it is simulated. wellness values only. both views are drawn in code: the band
follows the maker's photos (the heart-rate LEDs in a round window on the pod's back, a status
LED and a button on its side edge, nothing on the strap); the ring is an original stylised shape
with its sensor on the inner surface. sources and rights: [docs/assets.md](../../docs/assets.md).

the views move: [front]/[back] in the corner of the drawing; in 3D drag to rotate (arrow keys
when the drawing has focus), in 2D drag sideways or tap to flip. a hint says so on load and hides
after the first drag or touch (remembered for the tab in `sessionStorage`).

## build and run it locally

```sh
npm --prefix apps/whitelabel-web ci
npm --prefix apps/whitelabel-web run build:site   # the app, into site/app/ (base /app/)
npm --prefix apps/playground ci
npm --prefix apps/playground run build            # the page, into site/playground/, then the size check
npm --prefix apps/playground run serve:site       # http://127.0.0.1:4180/playground/
```

the lock files are made with npm 10: if `npm --version` says 11, `npm ci` fails ("missing from lock
file"), so install with npm 10 fetched by npx instead:

```sh
npx --yes npm@10 ci --prefix apps/whitelabel-web
npx --yes npm@10 ci --prefix apps/playground
```

`serve:site` serves the repo's `site/` with the rules of `site/_headers` applied, so you test under
the real content-security-policy (scripts and styles from the site only, no inline code). for
quick work on the page alone, `npm --prefix apps/playground run dev` (http://localhost:5174/playground/);
the app frame then shows nothing unless `site/app/` is served on the same origin.

`build` removes only the old `index.html` and `assets/` of `site/playground/`.
CI builds it in the `playground` job of `ci.yml`.

## what the page does

- `?device=` picks the device; the picker lists every device spec of the SDK registry (today band
  and ring). `?view=3d|2d` forces a view, otherwise it is chosen from webgl, memory and screen.
- `?lang=` picks EN, PT, ES or FR (then the browser's languages, else english). the [L] key or
  button cycles it and keeps `?lang=` in the address; nothing is stored. non-english pages say
  they are translated from english and that english wins. packet text from the twin (summaries,
  notes), hex, command and field names and confidence tags stay as they are.
- moving a slider or a toggle while a recording plays stops the recording first, because the
  recording would overwrite the value. a control held by an active fault (`snapshot.locked`) is
  disabled and marked.
- the packet log shows the newest 300 packets first. tags: `unknown:<name>` for every name in the
  record's `unknown_fields`, and the command's confidence, the lowest among its fields in the
  spec (order: unknown, community, vendor-doc, verified). rendering is limited to one draw per
  animation frame.
- the device section shows the shared `device-status` widget (`@moq1/widgets`, in the `night`
  theme) with the twin's battery, charging, worn and link; it follows the page language and loads
  as its own chunk, budgeted apart from the page shell in `scripts/check-size.mjs`.
- the app side is one view, **app config**: the studio (its own chunk, loaded at page start right
  after the twin; if it fails to load, the hosted app still works) and, in the same view, the hosted
  app in its phone frame with a one-line caption ("the app on the twin, over the spec's bytes").
  that frame is the proof that the app talks to the twin over the spec's bytes; the studio's
  preview reads the twin's state directly and sends no bytes. in a pane at least 1000 px wide the
  phone sits next to the studio, otherwise under it (the pane is the container, not the window).
  the app side takes three fifths of the width on screens at least 900 px wide. what the builder
  does in the studio never reloads the frame.
  - a left panel with two tabs. **features**: the modules that are on come first, in screen order,
    each with its switch, icon, name and two real buttons, **[↑]** and **[↓]** (labelled in the page's
    language, for example "move steps up"; disabled at the ends); then the modules that are off, in
    a fixed order, without arrows (a module the device cannot feed is greyed out). **the order of the
    list is the order of the screen**: the preview follows at once, switching a module on puts it
    last, the fragment's `m=` and the config's `modules` array keep the order, and the studio's
    message line says where the module went ("steps is now 2 of 5"). after a move, focus stays on the
    same button of the moved row (the other arrow if it just became disabled). **style**: theme
    clear, night or friendly, brand and accent colour, background, font, corners (sharp, slightly
    rounded, very rounded), app name, a logo kept in the browser tab only.
  - in the centre a live preview built from the shared widgets and fed by the twin already in the
    page; at the bottom the platform frames (web app, android phone, iphone, all labelled "preview"
    in a strip of their own under the app, so the badge never covers a row) and a country picker
    that sets the preview's language, number and date formats and distance unit. the picker picks
    one country, which becomes the first of a list and keeps the others (a file or a link can hold
    several: `cc=br.pt`); the first sets the preview, the footer says "also: ..." for the rest, and
    "any country" clears the list. the list goes into the config; the app's privacy rules (the
    strictest defaults, or the checklist of `docs/compliance/` for those countries) are applied
    silently, and one small link, "privacy and disclaimer", opens `/legal/?lang=<lang>#app-privacy`
    in the same tab (it follows the page language).
- "[S] start building" (the button, or the [S] key; on a narrow screen the key selects the app
  config tab first) opens a panel under the top bar (escape closes it) with what to do with the
  layout. the panel is its own chunk, loaded the first time it opens. everything stays in the
  browser: no account, no server, nothing is sent anywhere, and every action reports in the
  studio's message line. the actions:
  - **download** the layout as `moq1.app.json` (format: `schemas/moq1.app.schema.json`; the studio
    writes every key, never the logo), made as a `blob:` link in the page.
  - **open a config file** (`.json`, at most 64 KB). it is checked key by key against the schema
    (`src/studio/config.ts`; a unit test keeps its lists equal to the schema file); an invalid file
    shows the first errors with their path and changes nothing. a config for the other device is
    opened too, and a button reloads the page on that device with the same layout.
  - **copy share link**: the address already holds the layout (the fragment) and the device
    (`?device=`); MOQ1 stores nothing.
  - **save in this browser**: named layouts in `localStorage` (`moq1.studio.layouts.v1`, at most 20,
    the oldest dropped and said so), listed newest first with open and delete. a browser that
    refuses storage (a private window) gets a message and the rest keeps working; they never leave
    the browser.
  - **copy agent prompt**: a prompt for the builder's coding agent, written in the page's language
    (english, portuguese, spanish or french), all lowercase, with nine steps in order: clone the
    repo and work in its root, read `AGENTS.md`, read `docs/agents/studio.md` before building,
    save the config as `moq1.app.json`, validate it, build and run it (`--no-run` if a server cannot
    stay in the foreground; npm 10 through `npx --yes npm@10 ci` when `npm --version` says 11),
    list the preview-only modules and what is simulated, check the confidence of every field,
    run the compliance checklist for the config's countries before health data is stored or sent,
    wellness only. it ends by asking the agent to answer in the language the builder writes in,
    then the config in a fenced block. for android and ios it adds a sentence: phone apps are
    planned, build the web app now. it is shown in a read-only box as well, for when the clipboard
    is refused.
  - **the CLI command** `uvx --from . moq1 app new --from moq1.app.json --platform web`, with a
    copy button. it always says `web`: for android and ios a note says "phone apps are planned;
    this builds the web app", and the file keeps the chosen platform.
- "change template" opens the picker: the starter (a blank layout) and the eight templates of
  `apps/templates/` (personal wellness, gym, school PE class, family check-in, sleep coach, team
  challenge, meditation and breathing, research study kit; see `docs/templates/`). picking one
  sets its modules and look (from its `brand.json`), keeps the app name, platform and country, and plays
  its sample recording on the twin; "play sample" plays it again. the template cards (zones,
  trainer view, class totals, routine, weekly report, breathing, consent, sessions, export, and the
  shared streak, team, check-in and device-status widgets) are in `src/studio/cards.ts`; sample
  people in them are made up and say so.
- every studio choice lives in the URL fragment, so a link reopens the same layout:
  `#studio&t=gym&m=hr.steps.sleep&th=night&brand=ff5500&accent=112233&bg=gradient&font=system&corners=round&name=my%20app&pf=ios&cc=br.pt&tab=style`.
  every key is optional. `t=` picks the template the rest is compared with: values equal to the
  template's are left out, so `#studio&t=gym` is the whole gym layout; a link never starts the
  sample on its own. `brand=-` means the theme's own colour, unknown values fall back to the
  template's, `m=` (empty) means no modules, and the order of `m=` is the screen order (it is
  written when the set or the order differs from the template's; unknown ids and repeats are
  dropped). a plain load adds no fragment: the studio writes it once the builder changes something,
  and a `#studio...` link followed in the same tab (a `hashchange`) is applied. old links keep
  working. nothing goes to a server.
- **[R] real band** (shown only where the browser has web bluetooth on a secure page: desktop chrome
  and edge) opens a panel next to the twin, its own chunk (`src/realband.ts`, `src/realband/`). it
  first says what the page reads and that nothing leaves the browser, then the connect button opens
  the browser's device chooser with the spec's scan filter (or, ticked, every nearby device with
  the spec's services declared). the band is read through the SDK codec (`realband/client.ts`):
  clock, battery, firmware and hardware texts, live heart rate with its keep-alive, the device
  reports. the values show in the panel and, by default, the studio preview follows them (heart
  rate, steps, battery, link; sleep and history stay the twin's). disconnect, the [x], [R] again or
  another device lets the band go; a dropped link is tried again three times. the tests put the twin
  behind a mocked `navigator.bluetooth` (`test/twin-bluetooth.ts`, `e2e/realband.spec.ts`); CI never
  touches a radio. guide and hardware-day checklist: [docs/real-band-browser.md](../../docs/real-band-browser.md).
- the footer is one short legal line linking `/legal/?lang=<lang>`, the site's disclaimer and
  privacy page. that page exists only on the built site (`site/legal/`, served by
  `scripts/serve-site.mjs`), not under `npm run dev`.

## contract with the app

1. the page creates one `TwinHost` with `createTwinHost(deviceId, { seed: 1, recordings })`,
   starts it and plays the device's `resting` recording in a loop (what `moq1 demo` does).
2. it sets `window.moq1Playground = { host, deviceId }` before the frame loads.
3. the frame address is `/app/?twin=parent&device=<id>&lang=<code>&embed=1`.
4. a language change is posted: `frame.contentWindow.postMessage({ type: "moq1:lang", lang }, location.origin)`.
5. a device switch stops the old host, creates the new one, updates `window.moq1Playground` and
   loads the frame again.

`site/_headers` lets only the same origin frame `/app/*` (`frame-ancestors 'self'`); the
playground itself can never be framed.

## layout

| path | what |
|---|---|
| `src/main.ts` | the page: header, language, picker, tabs, the frame, session lifecycle. |
| `src/panel.ts` | the left half: view, values, controls, faults, recordings, packet log. |
| `src/session.ts` | the shared twin (loaded on demand: twin, SDK data and recordings). |
| `src/i18n.ts`, `src/lang.ts` | the four languages (english is the source, the rest are typed against it). |
| `src/confidence.ts`, `src/logrows.ts` | command confidence from the spec; log rows and the capped buffer. |
| `src/views/` | `createDeviceView`: the 3D and 2D drawings (`views.css` for their look). |
| `src/studio.ts`, `src/studio/` | the studio (its own chunk): the UI, `state.ts` (the fragment), `templates.ts` (loads `apps/templates/` at build time), `cards.ts` (the template cards), `countries.ts`, `i18n.ts` (its four languages), `studio.css`. |
| `src/studio/build.ts` and what it imports | the start building panel (a chunk of its own, loaded when it first opens): `build-i18n.ts` (its four languages), `config.ts` (`moq1.app.json`, its check, the agent prompt in four languages, the CLI line), `saved.ts` (layouts saved in the browser). |
| `src/realband.ts`, `src/realband/` | the real band mode (its own chunk): the panel, `link.ts` (web bluetooth, bytes only), `client.ts` (the SDK codec, values), `scan.ts` (scan options from the spec), `i18n.ts` (its four languages), `realband.css`. |
| `scripts/serve-site.mjs`, `scripts/check-size.mjs` | static server with the site's headers; the size budget. |
| `e2e/` | playwright smoke tests. |

size budget (gzip, checked by `build`): page shell 30 KB, twin chunk 120 KB, recordings 60 KB,
three.js chunk 250 KB (loaded only in 3D), status tile plus the shared widget code 30 KB, studio
40 KB (loaded at page start, after the twin), start building panel 20 KB (loaded the first time it
opens), real band 20 KB (loaded only when switched on; the SDK it shares
with the twin sits in a `registry-*` chunk counted with the twin), any model file 1 MB (there is
none today). no CDN:
everything is bundled.

## tests

```sh
npm --prefix apps/playground test        # unit: languages, strings, confidence, log rows, views
npm --prefix apps/playground run e2e     # playwright against site/ (needs both builds above)
npx --prefix apps/playground playwright install chromium   # once
```

the e2e tests start `serve-site.mjs` themselves, launch chromium with software webgl
(`--use-angle=swiftshader`), and cover: the split view, the pulsing LED against the twin's heart
rate, locked controls, recordings, the packet log, band and ring, 3D and 2D, the language switch,
the narrow tabs, and no CSP violation or request to another origin. the tests marked `[app]` also
need the hosted app in `site/app/`: the app connecting to the shared twin, a slider changing the
heart rate in the app, a fault (not worn, disconnect) showing in it, the language reaching the
frame, the ring, tabs keeping the app connected, and `/app/` loading on its own. `e2e/studio.spec.ts`
covers the studio: it is there at load with no fragment, the hosted app beside it and never
reloaded by it, [S] and the narrow tab, a link and a `hashchange`, every feature and style switch,
the arrows (buttons, keyboard, focus, the status line, the preview and the fragment following the
order), the twin reaching the preview, the platform frames and the badge strip, the country
picker, the legal link, the URL round trip, the four languages, keyboard use, reduced motion, and
no CSP violation. `e2e/templates.spec.ts`
loads each of the eight templates by link and from the picker, checks its sample plays on the twin
and its key cards react, then checks them again on the ring; plus the four languages, the minors
note of the school template (on its card in the picker), the export download and no request to
another origin.
`e2e/realband.spec.ts` covers the real band mode with the page's own twin behind a mocked
`navigator.bluetooth`: hidden without web bluetooth, the permission text before any request, the
spec's scan filter, values through the codec (a slider and a fault reach the panel), the studio
following and letting go, a dropped link coming back, refusals, the device switch, four languages
and no other origin. `e2e/build.spec.ts` covers the start building panel: the download checked against the schema, opening
valid and invalid files, the other-device switch, the share link, saved layouts (reload, the limit of
20, a browser that refuses storage), the agent prompt, the CLI line, the country list, the four
languages and the keyboard.
