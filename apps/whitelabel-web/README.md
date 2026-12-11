# white-label web app

the app an enterprise copies, rebrands (one `brand.json`) and integrates. typescript and vite, no UI
framework, web bluetooth for a real band and the device twin for a simulated one. **one app works with
every device in this repo**: it contains no protocol code, and adding a device spec plus
`uv run moq1 sdk` makes the new device work with no change here.

everything the twin serves is simulated. only a few commands are verified on a real band and ring so far, so the
app shows the confidence of values that depend on community or unknown spec fields.

## run it against the twin

```sh
uv run moq1 twin band-qc-01          # terminal 1: the simulated band on 127.0.0.1:4242
npm --prefix apps/whitelabel-web install
npm --prefix apps/whitelabel-web run dev   # terminal 2: http://localhost:5173
```

the app opens in **simulated** mode and, within a few seconds, shows the device id, firmware and
battery. another twin address: `MOQ1_TWIN_URL=ws://127.0.0.1:4343 npm --prefix apps/whitelabel-web run dev`.

the twin only accepts connections from its own page, so the browser talks to the app's own server at
`/twin/*` and the vite dev or preview server forwards to the twin with the right `Origin` header
(`vite.config.ts`). nothing about the twin's security changes.

## connect a real device

the app always starts on the twin. press **connect real device** in the top bar to try a real band or
ring over web bluetooth.

- **where it shows.** only where the browser has web bluetooth and the page is a secure context: chrome
  or edge on a desktop, chrome on android, on `https://` or `http://localhost`. anywhere else the
  button is not shown and one muted line says why (no web bluetooth in this browser, or the page is not
  https or localhost). inside the playground (`?embed=1`) the control stays hidden: the embedding page
  owns the source.
- **the notice first.** the button opens a notice, not the browser chooser. it names what the app reads
  (battery, firmware and hardware version, and what the enabled modules need: live heart rate and
  steps, workouts, sleep, history), says the app sets the device's clock, says nothing leaves the
  browser tab, says how to stop (back to the twin; forget the device in chrome's site settings), that
  this is wellness only, and that only a few commands are verified on hardware so far. "continue to the
  chooser" is the click that opens the browser's own device list (web bluetooth needs that click);
  "cancel" or the esc key stays on the twin.
- **the chooser.** if the brand's `device` is set, the chooser lists only that kind (one filter: the
  kind's 16-bit service plus the platform's manufacturer data), so a ring brand never lists a band.
  with no `device`, the chooser keeps the filters of every platform. the rule comes from hardware day
  (one band and two rings). where the browser has `getDevices`, the notice also offers "reconnect to
  moq1 ring 1" for a unit this site was allowed before, with no chooser. if nothing is found, a hint says
  a mac that used the unit before may hold it as a mouse: turn bluetooth off and on, or pick it in the
  system bluetooth list, then try again.
- **version texts.** the firmware and hardware texts hold a model code, so the app shows only "version
  x.y.z" when it finds one, or "read from the device". the full text is never in the page.
- **the device.** the app asks for devices of every platform in the SDK registry, reads the device name
  and hardware revision, and picks the device spec with the registry's identify rules. if no rule
  matches and the platform has one device, it uses that one; if several, it asks you to pick; if none,
  it works with platform-level commands only ("unknown device on platform `<id>`").
- **while on a real device** the bar shows "real device" with the device's friendly name from the
  stand name map (`stand/names.json`, such as "moq1 ring 1": match it to the sticker; the advertised
  name the browser reports is never shown), a note says the values are to be checked on the real device, and **back to the twin**
  is one tap.
- **fallback.** if the chooser is closed (a quiet note), the link fails, or a dropped link does not come
  back after about five tries, the app returns to the twin by itself and a banner says so, with a
  button to try the real device again.
- **nothing leaves the browser.** the readings stay in the page unless the app's own privacy settings
  (sharing, webhook) already allow otherwise. there is no telemetry.
- **mostly not verified on hardware yet.** only a few commands have been checked on a real band and ring (live heart rate has not): a value may
  be read wrong, and the twin stays the reference.

to try it on an android phone with your own build, forward the port over usb (steps in
[docs/agents/studio.md](../../docs/agents/studio.md)); the tests use a mocked `navigator.bluetooth`
with the twin behind it (`e2e/real-device.spec.ts`), so no radio is touched in CI.

states the top bar and banners show: connecting, connected, reconnecting (with the attempt count),
disconnected, permission denied, no band chosen, band not worn, low battery (15 percent or less).

## branding

`public/brand.json` is loaded when the page opens, so editing it needs no rebuild of the code:

```json
{
  "name": "Wellness Demo",
  "tagline": "Your band, your brand.",
  "logo": "logo.svg",
  "colors": { "primary": "#0f766e", "accent": "#f59e0b", "background": "#f6f7f9", "surface": "#ffffff",
              "text": "#17202a", "muted": "#5b6672", "danger": "#b42318", "warning": "#b54708" },
  "features": ["live", "workouts", "sleep", "history", "integrations"]
}
```

the app is styled with the shared design tokens (`--moq-*` variables from
[design/](../../design/README.md); the stylesheet imports the tokens and the same-origin inter and
jetbrains mono fonts). a brand file overrides a small set of them at run time, and everything else
comes from the theme:

| key | sets | values |
|---|---|---|
| `colors.primary` | `--moq-color-brand` | a hex colour, a colour name, or `rgb()`/`hsl()` |
| `colors.accent` | `--moq-color-accent` | the same |
| `colors.background`, `surface`, `text`, `muted`, `danger`, `warning` | `--moq-color-bg`, `-surface`, `-text`, `-text-muted`, `-danger`, `-warning` | the same; older keys, new brands should leave them to the theme |
| `corners` | `--moq-radius-sm`, `-md`, `-lg` | `sharp` (2, 4, 6 px), `rounded` (the theme's own, default), `round` (10, 18, 26 px) |
| `font` | `--moq-font-family-sans` | `inter` (default), `system` (the device's own font stack) or `mono` (jetbrains mono, `--moq-font-family-mono`) |
| `background` | `data-bg` on the page | `plain` (default, the theme's own), `tinted` (a little of the brand colour) or `gradient` |
| `theme` | `data-theme` on the page | `clear` (default), `night`, `friendly` |
| `lang` | the default language (see "languages") | `en`, `pt`, `es`, `fr`; optional, `?lang=` still wins |
| `device` | the choice preselected in "which device is this?" after chrome's chooser | a device id, e.g. `band-qc-01` or `ring-qc-01`; optional |
| `medicalMeasures` | whether the measurements screen lists the medical-tagged measures and the sensitive menstruation setting | `true` or `false`; optional, default `false` (hidden). `moq1 app new` does not write it yet |

an unknown value in any of these makes the file invalid (see below). the older `--color-*` names
and `--radius` still exist in `src/style.css` as aliases of the `--moq-color-*` roles and
`--moq-radius-md`, for forks that use them.
`features` lists the modules the brand offers; a module also needs the connected device to support
what it uses, otherwise it is hidden and the reason is listed under "about this connection".

the file is checked against [brand.schema.json](brand.schema.json) when it loads. if it is not valid
the defaults are used and a banner names the wrong field; the app never crashes on a bad file.
`brand.json` is public (the browser downloads it): never put secrets or tokens in it. the full field
list, including `integrations.webhook`, is in the
[fork guide](../../docs/white-label/fork-and-build.md).

**try another brand without copying files:** `http://localhost:5173/?brand=gym-chain` (also
`sleep-programme`, `corporate-wellness`). the id must be lower-case letters, digits and dashes and
must be a folder in [integrations/](../../integrations/README.md) that holds a `brand.json`;
anything else is ignored with a banner. a small vite plugin (`vite.brands-plugin.ts`) serves those
folders under `/brands/` in dev and copies them into `dist/brands/` in the build. with no `?brand=`
the app uses `public/brand.json`.

## languages

the interface comes in english (`en`), brazilian portuguese (`pt`), spanish (`es`) and french (`fr`),
chosen the same way as the front door ([site/site.js](../../site/site.js)):

1. `?lang=` in the address (`?lang=fr`), else
2. the brand's `lang` (`moq1 app new` writes it from the config's first country; a code the app
   has no strings for is ignored), else
3. the first two letters of each entry of `navigator.languages`, in order, else
4. english.

an embedding page that switches the language (`moq1:lang`, below) while the brand is still
loading wins over this order.

a compact button in the top bar (`data-testid="lang-switch"`, works from the keyboard) cycles
EN, PT-BR, ES, FR (embedded with `?embed=1`, as in the playground, there is no button: the
embedding page's language switch drives the app through the `moq1:lang` message). the change is made in place: the shell is drawn again and the open module
re-labels itself (`FeatureModule.relabel()`, which draws its words again from what it already
knows). nothing is unmounted and nothing is sent to the band: the link, the session, a running
workout, an SpO2 or HRV measurement in progress (with its timer) and the sleep log already read all
stay as they are. a module without `relabel` is unmounted and mounted again. the choice is remembered by
writing `?lang=` into the address with `history.replaceState`; there is no cookie and no local
storage for it. the page's `lang` attribute follows (`pt-BR` for `pt`), and dates and numbers use that
locale through `Intl`.

**english wins.** english is the source of truth. when the interface is not in english the footer
says, in that language, that it was translated from english and that english wins if they differ.

**what is translated, what is not.** everything the person reads: top bar, banners, modules, empty
states, labels, aria-labels, status and error texts. technical data stays as it is: hex, command and
field names, UUIDs, the confidence tags (`verified`, `vendor-doc`, `community`, `unknown`), device and
platform ids, exported CSV and JSON and webhook payloads. **the link log (about this connection)
stays in english as technical data.** error text that comes from the browser or from the schema
checker is shown as it came; errors the app words itself (session closed, link lost, the band is not
connected, no answer from the twin, ...) carry a message key and are translated when drawn. text from
`brand.json` (name, tagline) is not translated either.

**add a language.** the texts live in [../shared/strings/](../shared/strings/README.md) (one JSON
file per language, shared with the future android and ios apps). copy `en.json` to `<locale>.json`,
set `_meta`, translate the values; the app finds the file by itself and adds it to the switcher, no
code change. `npm test` checks that every language has every key, with the same `{placeholders}`, and
that no UI code holds a literal sentence. `Key` is derived from `en.json`, so `t("typo")` does not
compile. use `t("key", { name })` in code; when a text must be stored and shown later, keep a
`msg("key", params)` and translate it when it is drawn. the front door (`site/`) and the playground
keep their own language lists: a language added here shows in the app only.

**embedding page.** a page that embeds the app can switch its language without a reload by posting a
message from the same origin:

```js
iframe.contentWindow.postMessage({ type: "moq1:lang", lang: "fr" }, location.origin);
```

only messages whose `event.origin` equals the app's own origin, with `type` `moq1:lang` and `lang`
one of `en`, `pt`, `es`, `fr`, are accepted; anything else is ignored.

## measurements screen

a closed panel, "measurements" (`data-testid="measurements"`), sits above "about this connection". it
is not on the live screen and is not part of the stand demo: nothing is read from the device until the
person opens it.

- **the rows.** one per measure from the sdk's `measuresFor(device)`: name, a one-line description,
  an on/off switch, an interval select (only where the spec has an interval field; the choices are the
  measure's `intervalChoices`), a battery note, a `verified` / `unverified` chip and, for estimates,
  the tag "estimate, not medical". a measure with no settings in the spec shows "documented by the
  maker, not yet in our spec" and no switch. steps and sleep (logs with nothing to switch) are not
  listed.
- **filtering.** a measure whose support flag in the decoded `set_time` answer is false is hidden (no
  flag, or no answer yet: shown). medical-tagged measures and the sensitive menstruation setting are
  hidden unless the brand sets `medicalMeasures: true`. menstruation data is never sent anywhere; the
  app only toggles the device setting. the logic is in `src/measurements.ts`, the panel in
  `src/measurements-ui.ts`.
- **the notice.** while an estimate-tagged measure is listed, a notice at the top says the numbers
  are estimates from a consumer wearable's light sensor, not a medical device, and that builders who
  show them answer for their claims.
- **reading and writing.** opening the panel reads each setting (action read). a switch or an interval
  change writes (action write, with the fields the last read carried sent back unchanged) and then
  reads the setting back; the row shows what the device said. on a real device writes stay off until
  "try on a real device (not checked yet)" is switched on (off by default, with the line "writing to a
  real device is not checked yet"); reads are always allowed. every setting here is `community` or
  `unknown` in the spec, so every row says `unverified`.
- **tests.** `test/measurements.test.ts` (filtering, requests, strings) and
  `e2e/measurements.spec.ts` (turn SpO2 off against the twin and see the read-back).

## integrations

the integrations tab shows the webhook (host only, last delivery, outbox size, "retry now") and
downloads the saved history as CSV or JSON. when a workout ends, or sleep nights that are new or
changed are read, the app sends one JSON payload (`moq1.session.v1`) by POST to the brand's webhook; a failed
delivery waits in an outbox of 20 and is retried with backoff. nothing is sent or queued until the
user has turned sharing on (see privacy below). the payload, the delivery rules and the
local test receiver (`python3 integrations/receiver/receive.py`) are described in
[integrations/README.md](../../integrations/README.md).

## privacy

data stays on the device by default: no analytics, no telemetry and no third-party request at run
time. the only thing that can leave is the brand's webhook, and only after the user turns it on.
the guide for builders is [docs/white-label/privacy.md](../../docs/white-label/privacy.md).

- **defaults.** sharing is off. the first time the app opens (and not embedded in the playground,
  `embed=1`) a card above the tabs (`data-testid="privacy-first-run"`) shows the notice for the
  user's region, a region select, a sharing box that is unchecked (only when the brand has a
  webhook; it names the host) and a continue button. without a webhook it says the app shares
  nothing. the band connects underneath: nothing leaves the device.
- **consent record.** kept in `localStorage` under `privacy.v1`: the date, the notice version
  (`NOTICE_VERSION` in `src/privacy/consent.ts`), the region, the choice for the `webhook` scope and a
  short append-only log of acknowledged, granted, withdrawn and region-changed events. it can be
  withdrawn at any time; withdrawing drops the queued deliveries and nothing more is sent. when
  `NOTICE_VERSION` moves on, everyone is asked again and sharing counts as off until then. if the
  browser cannot save the record, it lives in memory and sharing stays off. a change made in another
  tab is taken over before the next send. `WebhookClient` takes a `gate`: with no gate, or a gate
  that says no, `send` neither queues nor sends and `flush` does nothing.
- **region.** `region` in `brand.json` (`eu`, `uk`, `br`, `cn`, `ca`, `au`, `us`, `us-wa`, `us-ca`,
  `us-other`, `unknown`) is the default; the user's choice overrides it. missing or invalid means
  `unknown`, the strictest defaults. the notice and the defaults (days to answer a request, minimum
  age, notice languages) come from [apps/shared/privacy/regions.json](../shared/privacy/README.md),
  made from [docs/compliance/checklist.yaml](../../docs/compliance/checklist.yaml); the sentence about
  the law is translated per region (`privacy.region.<id>.notice`). it is a summary, not legal advice.
- **export and delete.** the panel "privacy and your data" (`data-testid="privacy"`, next to the
  about panels) always works: the notice and region, the consent status, the sharing switch, export
  (`privacy-export-json`: everything in one file `<brand-slug>-data-YYYY-MM-DD.json`, schema
  `moq1.user-data.v1`; `privacy-export-workouts-csv`, `privacy-export-sleep-csv`) and delete
  (`privacy-delete`, then a question in the page with `privacy-delete-confirm`). delete removes every
  key the app writes (the one list is `APP_STORAGE_KEYS` in `src/privacy/data.ts`), empties the
  memory and shows the first-run card again. exporting to a file on the user's own device is not
  sharing and needs no consent.
- **privacy policy.** the company that ships the app is responsible for its users' data: fill in
  [PRIVACY_POLICY_TEMPLATE.md](PRIVACY_POLICY_TEMPLATE.md), publish it and set `privacyPolicy` in
  `brand.json` (a relative path or an `https` URL) to it. the default is the template page
  [public/privacy-policy.html](public/privacy-policy.html). the about screen links it
  (`data-testid="about-privacy-policy"`); the app never fetches it. about also says wellness, not
  medical, and that MOQ1 receives nothing.
- **no remote logo.** `logo` is a relative path only; a remote image would be a third-party request.
- **origin check.** `npm run build` and `npm run build:site` end with
  `node scripts/check-origins.mjs <built folder>`: every text file of the build is scanned for
  `http://`, `https://`, `ws://` and `wss://` URLs, and the build fails on any origin other than
  localhost and 127.0.0.1 (the local twin and receiver). the device spec's citations of community
  projects are removed from the bundle; XML and SVG namespaces and JSON schema ids are names that
  are never fetched, and each allowed entry says why.
- **languages.** every string, the consent card and the notices included, is in
  [apps/shared/strings/](../shared/strings/README.md) in EN, PT-BR, ES and FR; a company adds a
  language by adding one file there.

## in-browser twin and hosted app

the simulated band needs no server any more: [`@moq1/twin`](../../twin/ts/README.md) is the same twin
in typescript, and the app can run it in the page. which twin the **simulated** source talks to is
decided by `src/transport/twin-source.ts`:

| source | when | what |
|---|---|---|
| websocket (default) | no `?twin=` and a normal build | the python twin over the dev server's `/twin` proxy (local development, the existing e2e). |
| `browser` | `?twin=browser`, or a build made with `VITE_TWIN=browser` (the hosted build) | the app makes its own twin host. `@moq1/twin` is a lazy chunk (`import("@moq1/twin")`), so the other sources never download it. the device is `?device=` if it is in the SDK registry, else the first band of the registry. the host uses seed 1, the device's recordings (found at build time with `import.meta.glob` of `devices/*/*/recordings/*.jsonl`) and plays `resting` in a loop, like `moq1 demo`. one host per page, shared by every transport that asks for it. |
| `parent` | `?twin=parent` | the page around the app owns the twin: the app uses `window.parent.moq1Playground.host`. if that is missing or not readable, the app shows a translated failure and does not fall back to another source. |

`InBrowserTransport` (`src/transport/inbrowser.ts`) is the transport for the last two. it is still
kind `sim`. it only needs the small `TwinHostLike` interface, so a host made in another window
realm works: every byte array that crosses (notifications, writes, reads) is copied into this
realm, because a typed array from the parent fails `instanceof` here. it forwards notifications of
subscribed characteristics only, reports a link drop as `reconnecting` (with an attempt count) and
the return as `connected` with the subscriptions still in place, rejects reads and writes while the
link is down, and on `disconnect()` removes every listener it added. it never starts or stops a host
it did not make. the app always shows a "simulated band" banner in these modes.

### hosted build

```sh
npm --prefix apps/whitelabel-web run build:site   # typecheck, then vite build --mode site
```

`--mode site` loads `.env.site` (`VITE_TWIN=browser`), uses base `/app/` and writes to `site/app/`
(emptied first; it is pure build output and gitignored). the front door's `site/` folder serves it at
`https://moq1.dev/app/`. the brand files are emitted under `site/app/brands/`. nothing at run time
leaves the origin and nothing asks for `/twin`. web bluetooth stays available there (chrome on
desktop) for a real band. `npm run build` is unchanged.

the **brand picker** (a compact select next to the language switcher; default brand plus the example
brands) is shown whenever the twin is not the websocket one, that is in the hosted app and when
embedded. the ids come from the build (`virtual:moq1-brands`, made by `vite.brands-plugin.ts` from the
folders of `integrations/`), the label is translated, and choosing one writes `?brand=` and reloads
because the brand is applied at start-up; other parameters stay.

### embed mode (the playground contract)

`/app/?twin=parent&device=<id>&lang=<code>&embed=1` in a same-origin iframe. the embedding page:

1. creates **one** shared `TwinHost`, calls `host.start()`, and sets
   `window.moq1Playground = { host, deviceId }` **before** it loads the iframe;
2. switches the app's language with `postMessage({ type: "moq1:lang", lang }, location.origin)` (see
   languages);
3. switches device by creating a new host and reloading the iframe.

with `embed=1` the app hides the simulated / real band toggle (the embedding page owns the source and
the device) and keeps the language switcher and the brand picker. on `pagehide` it disconnects its
transport, so the parent's host keeps no listeners from a dead page. the test page for this contract
is `e2e-site/fixtures/embed.html`; it is served only by the test server.

### content-security-policy

`site/_headers` has a rule for `/app/*` that detaches what `/*` set and sets: `default-src 'self';
script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none';
form-action 'none'; frame-ancestors 'self'` plus `X-Frame-Options: SAMEORIGIN`. no external origin,
no `unsafe-eval`, no `unsafe-inline`. because of that the app sets inline styles through the style
object (`el.style.cssText`), never through the `style` attribute (`src/dom.ts`). `tests/test_site.py`
keeps the rules honest: only `/app/*` may be framed, and only by its own origin.

**consequence:** a brand webhook that points to another origin cannot be delivered from the hosted
app (`connect-src 'self'`). the delivery fails, the outbox keeps the payload, and it is sent when the
same brand runs somewhere without that limit (local dev, your own host). local `npm run dev` is not
affected.

### checks for this part

```sh
npm --prefix apps/whitelabel-web run build:site
npm --prefix apps/whitelabel-web run e2e:site   # builds the app and the test page, serves site/ with its headers
```

`e2e:site` (config `playwright.site.config.ts`, specs in `e2e-site/`) runs against
`apps/playground/scripts/serve-site.mjs`, a static server that applies `site/_headers`, so the CSP is
real. it checks that `/app/` connects to the in-browser twin and shows a live heart rate, that the
language switch and brand picker work, that the simulated banner shows, that no request leaves the
origin and no CSP violation is logged, and the embed contract against the test page (`--fixtures`
serves `e2e-site/dist` behind `site/`; nothing is added to `site/`).

## architecture

1. `src/transport/`: one `Transport` interface (write, read, subscribe, notify, link, state,
   identity). `SimTransport` talks to the python twin over websocket, `InBrowserTransport` to a twin in
   the page (or the parent page), `WebBluetoothTransport` to a real band.
   the websocket and web bluetooth transports reconnect with exponential backoff and re-subscribe.
2. `src/session.ts`: the only owner of the SDK codec and the transport. it decodes every packet,
   assembles multi-packet and big-data answers, matches answers to requests by command name, sends one
   request at a time, and tracks low battery and not-worn.
3. `src/device.ts`: picks the device spec (twin's device, identify rules, sole device, or a picker)
   and reads what it can do from the SDK's capability map.
4. `src/modules/<id>/index.ts`: feature modules `{ id, title, requires, mount, unmount }`; gating in
   `src/modules/gating.ts` is "brand lists it AND every required capability is available".
5. `src/app.ts` is the shell (top bar, banners, tabs, about panel); `src/brand.ts` loads and validates
   `brand.json` (with `src/schema.ts`, a small checker for `brand.schema.json`). `src/webhook.ts`,
   `src/outbox.ts`, `src/records.ts` and `src/export.ts` are the integrations.
6. `@moq1/widgets` is the shared widget package (`apps/shared/widgets/src`, same alias and paths): the
   live module's heart-rate number and the sleep module's stage chart are its tiles, in the app's
   language (`src/widgets.ts` maps the language code).
7. `@moq1/sdk` is `sdk/ts/src`, resolved by a vite alias and `tsconfig` paths. `src/names.ts` lists the
   command, packet-kind and field names the app uses; no bytes, UUIDs or device ids are in `src/`
   (a test greps for them).

## checks

```sh
npm --prefix apps/whitelabel-web run typecheck
npm --prefix apps/whitelabel-web test                 # unit tests (fake WebSocket, SDK-built packets)
npm --prefix apps/whitelabel-web run build
npm --prefix apps/whitelabel-web run test:fake-device # a made-up device works with no app change
npm --prefix apps/whitelabel-web exec -- playwright install chromium   # once (CI: npx playwright install --with-deps chromium, run inside apps/whitelabel-web)
npm --prefix apps/whitelabel-web run e2e              # starts the twin and the dev server itself
```

`e2e` drives a full workout in chromium against the real twin (not a mock): connect, start a workout,
change the heart rate through the twin's `/control` socket, drop the link, see the app reconnect, stop,
read the summary and find it in history. a second spec (`e2e/brand.spec.ts`) opens `?brand=gym-chain`,
checks the name and the feature set, plays the webhook server with `page.route` to assert the
`workout.finished` body, and checks that a failing webhook waits in the outbox and is delivered on
"retry now". a third spec (`e2e/i18n.spec.ts`) loads `?lang=fr`, cycles the language switcher,
checks the banners, the in-place switch of a running workout, the same-origin message and a 360 px
layout. playwright starts `moq1 twin band-qc-01` and `vite` (and reuses
them when already running outside CI). on a machine that cannot download chromium, `PW_CHANNEL=chrome`
uses the installed chrome.

`test:fake-device` copies `platforms/` and `devices/` to a temp folder, adds a made-up ring, generates
the SDK data for it with `moq1 sdk`, and runs `test/fake-device.test.ts` against that data through
`MOQ1_SDK_GENERATED`. a small vite plugin (`vite.sdk-plugin.ts`) redirects the SDK's relative imports
of its generated folder to that folder; it does nothing when the variable is not set.
