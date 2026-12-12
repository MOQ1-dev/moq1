# playground

the page at `/playground/` of the site: zero install. on a wide screen (1200 px and up) three
columns that fit the window with no page scroll (the columns scroll inside): the device look (a 3D
or 2D view), the device controls (live values, sliders, faults, recordings and a decoded packet
log), and **app config**, the studio with its preview. that preview is the one app on the page:
there is no second, hosted app in a phone frame. it is fed by the page's twin, which runs in the
browser (`twin/ts`, package `@moq1/twin`), so a slider, a fault, a recording, a device switch or
the real band mode shows in the preview at once. from 900 to 1199 px wide there are two panes side
by side; below 900 px there are two tabs, device and app config, and the hidden one stays loaded.
below 1200 px every touch target is at least 44 px.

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
the page itself needs no other build. `site/app/` matters only to the tests that mount the
white-label app (see "tests").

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
  after the twin). its preview is the one app on the page, fed by the page's twin. `src/applink.ts`
  wraps the page's `TwinHost` in a `Link` and runs the same SDK client the real band mode uses
  (`RealBandClient` and the SDK codec), so the preview asks the twin, over the spec's bytes, for
  heart rate, steps, battery and link state. sleep and history it still reads straight from the
  twin. the packet log's `in` rows are the preview's requests, and a line above the log says so:
  they are the same requests its app sends a real band. that is the proof that the app speaks the
  spec's bytes.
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
    page. under the app bar and the date line it opens with a **today** header, always first (it is
    not a studio module, so the module list, the schema and the link are unchanged): three score
    rings, recovery, effort and rest (0-100, or a dash with the reason in words when the data does
    not allow it), each with a tier pill (calibrating, building, solid) and an "estimate, not
    medical" line that also says the data is simulated. the numbers come from `dailyScores` of the
    SDK over the days of the twin's state (`src/studio/today.ts` mirrors the rules of
    `twin/analytics/from_history.py` for night HRV, resting HR, sleep and the day's HR log, and
    should switch to an SDK helper once one exists; the formulas are never copied here;
    `src/studio/today-view.ts` draws them). a narrow app shows one score per row. the heart rate,
    steps, goals and sleep cards carry a 7-day sparkline (steps, resting heart rate as an estimate,
    minutes asleep), drawn in small inline svg; the live heart-rate card is unchanged. the cards
    under the header keep the studio's module order. at the bottom the platform frames (web app, android phone, iphone, all labelled "preview"
    in a strip of their own under the app, so the badge never covers a row) and a country picker
    that sets the preview's language, number and date formats and distance unit. the picker picks
    one country, which becomes the first of a list and keeps the others (a file or a link can hold
    several: `cc=br.pt`); the first sets the preview, the footer says "also: ..." for the rest, and
    "any country" clears the list. the list goes into the config; the app's privacy rules (the
    strictest defaults, or the checklist of `docs/compliance/` for those countries) are applied
    silently. there is no legal link under the preview: the page has one legal link, in the footer
    (see below).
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
    then the config in a fenced block. for android it points the agent at `docs/agents/android.md`
    and asks it to say what only the human can do; for ios it adds a sentence: the ios app is
    planned, build the web app now. it is shown in a read-only box as well, for when the clipboard
    is refused.
  - **the CLI command** `uvx --from . moq1 app new --from moq1.app.json --platform web`, with a
    copy button. it says `--platform android` for an android config; for ios a note says the ios
    app is planned and the line builds the web app, and the file keeps the chosen platform.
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
- **[R] real device** (shown only where the browser has web bluetooth on a secure page: desktop chrome
  and edge) opens a panel next to the twin, its own chunk (`src/realband.ts`, `src/realband/`). the
  words say "real band" or "real ring" once you have picked a device, and "real device" while either
  fits. it first says what the page reads and that nothing leaves the browser, then the connect button
  opens the browser's device chooser with ONE filter for the picked kind (that kind's 16-bit service
  and the platform's manufacturer data; no name prefixes), or, ticked, every nearby device with the
  spec's services declared. the unit is read through the SDK codec (`realband/client.ts`):
  clock, battery, firmware and hardware, today's steps, calories and distance (read once, day 0 of
  `steps_history`; calories are unknown confidence), live heart rate with its keep-alive, the device
  reports. the page shows only "firmware read from the device · version x.y.z": the full text holds a
  model code and never reaches the page. the values show in the panel and, by default, the studio
  preview follows them (heart rate, steps, battery, link; sleep and history stay the twin's).
  if the unit is in the stand name map, or its advertisement says ring or band, the panel and the [D]
  menu switch to that spec and say so in one line. a browser with `getDevices` offers "reconnect to
  moq1 band 1" (no chooser). when nothing is found, a hint says a mac that used the unit before may
  hold it as a mouse: turn bluetooth off and on, or pick it in the system bluetooth list. disconnect,
  the [x], [R] again or another device lets the unit go; a dropped link is tried again three times.
  the tests put the twin
  behind a mocked `navigator.bluetooth` (`test/twin-bluetooth.ts`, `e2e/realband.spec.ts`); CI never
  touches a radio. guide and hardware-day checklist: [docs/real-band-browser.md](../../docs/real-band-browser.md).
- **[M] measurements** (a button in the top bar and the [M] key; closed on load, so the demo path never
  sees it) opens a panel above the device, its own chunk (`src/measures.ts`, `src/measures/`). for the
  picked device it lists the measures of the SDK catalogue (`measuresFor`): name, the spec's one line,
  a verified or unverified chip, the tag "estimate, not medical" where the value is an estimate, the
  battery cost, and, where the spec has the bytes (heart rate with an interval, spo2, stress, hrv), a
  switch that writes the setting to the page's twin and reads it back, so the row shows what the twin
  answered. a measure with no settings bytes says "documented by the maker, not yet in our spec". a
  measure the twin's `set_time` support flags say it lacks is not drawn. medical-grade and sensitive
  measures sit in a collapsed section with their tags and no switch. the estimate disclaimer shows
  whenever an estimate row does, in the four languages. while the real device panel is connected the
  panel reads the unit's settings and writes nothing ("writing to a real device is not checked yet").
  a link line points to [docs/measures.md](https://github.com/MOQ1-dev/moq1/blob/main/docs/measures.md).
- **[C] controls** (button and key; closed on load) opens the device controls panel, its own chunk
  (`src/controls.ts`, `src/controls/`): single, double and long-press touches (`host.touch()`, which
  sends the spec's `device_report` / `button_event`; a double is two singles 250 ms apart), a worn
  switch, and "find my device" and "blink" sent by the preview's SDK client (`appLink.send`). a
  "what the app saw" list shows what reached the preview. the drawing shakes on a vibration and
  ripples on a touch (`dp-pulse-*`, with a still fallback under reduced motion). all marked simulated.
- **"what this device can do"** (a link under the device card) opens the capability list, its own
  chunk (`src/matrix.ts`, `src/matrix/`): every capability of the SDK's `CAPABILITIES` for the
  picked device, grouped checked on a real device (`verified`), to be checked, and not on this
  device, with "estimate, not medical" and the disclaimer on estimates (`MEASURE_OF` in
  `matrix/list.ts` maps a capability to its measure).
- **[G] game** (button and key; closed on load) opens the tap game, its own chunk (`src/game.ts`,
  `src/game/`): 30 s at 100 BPM, perfect within 90 ms (3 points), good within 180 ms (1), combos, the
  best score in memory only. the tap button presses on the twin, and only the twin's (or a real
  unit's, through [R]) `button_event` report scores. `?gameSeconds=` (3 to 120) shortens a round
  for tests.
- the today header has **replay the week**: the scores of each of the twin's last seven days, one
  per 1.2 s (`scoresUpTo` in `src/studio/today.ts`); pressed again, it stops.
- the footer is one short legal line with the page's one legal link, "privacy and disclaimer"
  (pt-BR "privacidade e aviso legal", es "privacidad y aviso legal", fr "confidentialité et
  avertissement"), going to `/legal/?lang=<lang>`, the site's disclaimer and privacy page. that
  page exists only on the built site (`site/legal/`, served by `scripts/serve-site.mjs`), not
  under `npm run dev`. after it, two plain links: "playground guide"
  ([docs/playground.md](../../docs/playground.md)) and "the manual".

## contract with the twin

1. the page creates one `TwinHost` with `createTwinHost(deviceId, { seed: 1, recordings })`,
   starts it and plays the device's `resting` recording in a loop (what `moq1 demo` does).
2. it sets `window.moq1Playground = { host, deviceId }`.
3. `src/applink.ts` wraps that host in a `Link` for the studio's preview, which runs the SDK
   client over it (as the real band mode does).
4. a device switch stops the old host, creates the new one, updates `window.moq1Playground` and
   points the preview at the new twin.

the page does not host `/app/` any more. the tests that check what the white-label app sends mount
it in a test-only frame at `/app/?twin=parent&device=<id>&lang=<code>&embed=1`, which reads
`window.moq1Playground`. `site/_headers` lets only the same origin frame `/app/*`
(`frame-ancestors 'self'`); the playground itself can never be framed.

## layout

| path | what |
|---|---|
| `src/main.ts` | the page: header, language, picker, columns and tabs, session lifecycle. |
| `src/applink.ts` | wraps the page's twin in a `Link` and runs the SDK client for the studio's preview. |
| `src/panel.ts` | the left half: view, values, controls, faults, recordings, packet log. |
| `src/session.ts` | the shared twin (loaded on demand: twin, SDK data and recordings). |
| `src/i18n.ts`, `src/lang.ts` | the four languages (english is the source, the rest are typed against it). |
| `src/confidence.ts`, `src/logrows.ts` | command confidence from the spec; log rows and the capped buffer. |
| `src/views/` | `createDeviceView`: the 3D and 2D drawings (`views.css` for their look). |
| `src/studio.ts`, `src/studio/` | the studio (its own chunk): the UI, `state.ts` (the fragment), `templates.ts` (loads `apps/templates/` at build time), `cards.ts` (the template cards), `today.ts` (the today header's inputs and the sparkline series, no dom) and `today-view.ts` (their drawing), `countries.ts`, `i18n.ts` (its four languages), `studio.css`. |
| `src/studio/build.ts` and what it imports | the start building panel (a chunk of its own, loaded when it first opens): `build-i18n.ts` (its four languages), `config.ts` (`moq1.app.json`, its check, the agent prompt in four languages, the CLI line), `saved.ts` (layouts saved in the browser). |
| `src/realband.ts`, `src/realband/` | the real band mode (its own chunk): the panel, `link.ts` (web bluetooth, bytes only), `client.ts` (the SDK codec, values), `scan.ts` (scan options from the spec), `i18n.ts` (its four languages), `realband.css`. |
| `src/measures.ts`, `src/measures/` | the measurements panel (its own chunk): the panel, `list.ts` (listing, support-flag filter, requests; pure), `i18n.ts` (its four languages), `types.ts` (how it reaches the device), `measures.css`. |
| `src/panels.ts` | the contract of the lazy side panels (controls, game, capability list). |
| `src/controls.ts`, `src/controls/` | the device controls panel (its own chunk). |
| `src/matrix.ts`, `src/matrix/` | the capability list (its own chunk); `list.ts` is pure. |
| `src/game.ts`, `src/game/` | the tap game (its own chunk); `rhythm.ts` is the pure scoring. |
| `scripts/serve-site.mjs`, `scripts/check-size.mjs` | static server with the site's headers; the size budget. |
| `e2e/` | playwright smoke tests. |

size budget (gzip, checked by `build`): page shell 30 KB, twin chunk 120 KB, recordings 60 KB,
three.js chunk 250 KB (loaded only in 3D), status tile plus the shared widget code 30 KB, studio
40 KB (loaded at page start, after the twin), start building panel 20 KB (loaded the first time it
opens), real band 20 KB (loaded only when switched on; the SDK it shares
with the twin sits in a `registry-*` chunk counted with the twin), measurements 15 KB (loaded the
first time [M] opens it), controls 15 KB, capability list 15 KB and game 20 KB (each loaded the
first time it opens; SDK tables they share are named `sdk-*` by `vite.config.ts` and counted with
the twin), any model file 1 MB (there is
none today). no CDN:
everything is bundled.

## tests

```sh
npm --prefix apps/playground test        # unit: languages, strings, confidence, log rows, views
npm --prefix apps/playground run e2e     # playwright against site/ (needs both builds above)
npx --prefix apps/playground playwright install chromium   # once
```

`e2e` does not build: it serves `site/playground/` and `site/app/` as they were last built. after
pulling or changing the studio, the playground or the white-label app, run both builds above again
first (`build:site` for the app, then the playground's `build`), or the tests run against the old
page (CI always builds first).

the e2e tests start `serve-site.mjs` themselves, launch chromium with software webgl
(`--use-angle=swiftshader`), and cover: the split view, the pulsing LED against the twin's heart
rate, locked controls, recordings, the packet log, band and ring, 3D and 2D, the language switch,
the narrow tabs, and no CSP violation or request to another origin. `e2e/layout.spec.ts` checks
that nothing scrolls sideways at five sizes (1440x900, 1280x720, 1024x768, 768x1024, 390x844),
that the key controls are in view on a desktop screen, and that touch targets are at least 44 px
below 1200 px. the tests marked `[app]` (the wiring rows that check what the app sends to the
device) need the white-label app in `site/app/`: they mount it at `/app/?twin=parent` in a
test-only frame and check the app connecting to the shared twin, a fault (not worn, disconnect)
showing in it, the language reaching it, the ring, and `/app/` loading on its own. the demo-path
tests read the studio's preview. `e2e/studio.spec.ts`
covers the studio: it is there at load with no fragment and no hosted app, [S] and the narrow
tab, a link and a `hashchange`, every feature and style switch,
the arrows (buttons, keyboard, focus, the status line, the preview and the fragment following the
order), the twin reaching the preview, the platform frames and the badge strip, the country
picker, the footer's legal link, the URL round trip, the four languages, keyboard use, reduced
motion, and no CSP violation. `e2e/templates.spec.ts`
loads each of the eight templates by link and from the picker, checks its sample plays on the twin
and its key cards react, then checks them again on the ring; plus the four languages, the minors
note of the school template (on its card in the picker), the export download and no request to
another origin.
`e2e/today.spec.ts` covers the today header and the sparklines (rings, tier pills and the estimate
line, first under the date line, kept first when the arrows reorder the cards, four languages, three
themes, three frames, the twin changing it); `test/studio-today.test.ts` pins its three numbers for
the seeded twin to the python reference. `shots/today-studio.spec.ts` writes review screenshots of each frame for the
maintainers (not part of the public tree).
`e2e/measures.spec.ts` and `e2e/measures-real.spec.ts` cover the measurements panel: closed on load,
[M], the rows, a switch written to the twin and read back (stress off on the ring), the interval, the
support-flag filter, the collapsed medical section, the disclaimer, the docs link, four languages, and,
with a unit behind a mocked `navigator.bluetooth`, reads only.
`e2e/realband.spec.ts` covers the real band mode with the page's own twin behind a mocked
`navigator.bluetooth`: hidden without web bluetooth, the permission text before any request, the
spec's scan filter, values through the codec (a slider and a fault reach the panel), the studio
following and letting go, a dropped link coming back, refusals, the device switch, four languages
and no other origin. `e2e/build.spec.ts` covers the start building panel: the download checked against the schema, opening
valid and invalid files, the other-device switch, the share link, saved layouts (reload, the limit of
20, a browser that refuses storage), the agent prompt, the CLI line, the country list, the four
languages and the keyboard.
`e2e/controls.spec.ts`, `e2e/matrix.spec.ts` and `e2e/game.spec.ts` cover the side panels: closed on
load, the keys and buttons, a touch reaching the preview and the packet log, the worn switch, the
vibration, the capability groups and tags, a full short round of the game, a phone-sized game, and
four languages; `e2e/today.spec.ts` covers the week replay. `shots/playground-guide.spec.ts` writes
the screenshots of [docs/playground.md](../../docs/playground.md) into `docs/playground/`:

```sh
npx --prefix apps/playground playwright test --config apps/playground/playwright.shots.config.ts playground-guide
```
