# fork, rebrand and build the white-label app

for a builder, working with their coding agent, who wants a wellness app under their own name that
works with a MOQ1 band. you end with a static website you can host anywhere. you do not write
bluetooth code: the app uses the SDK generated from the device specs.

the app lives in [apps/whitelabel-web/](../../apps/whitelabel-web/README.md). everything below is run
from the repository root.

## 1. fork and run it

1. fork `github.com/MOQ1-dev/moq1` and clone your fork.
2. install: `uv sync` (python 3.11 or newer) and `npm --prefix apps/whitelabel-web install`.
3. start the simulated band: `uv run moq1 twin band-qc-01`.
4. start the app: `npm --prefix apps/whitelabel-web run dev` and open `http://localhost:5173`.

everything you see is simulated. only a few commands are verified on a real band and ring so far, and the app
shows how far to trust each value (open "about this connection"). to read the repo with your agent,
start from [AGENTS.md](../../AGENTS.md); it can drive the twin through the MCP server
([docs/agents/mcp.md](../agents/mcp.md)).

## 2. rebrand with one file

edit `apps/whitelabel-web/public/brand.json`. reload the page; no rebuild of code is needed. the
rules live in [brand.schema.json](../../apps/whitelabel-web/brand.schema.json) and the app checks
the file against them when it loads. if a field is wrong, the app ignores the whole file, uses
defaults and shows a banner naming the field, so you see the mistake at once. it never crashes.

**`brand.json` is public.** the browser downloads it, so anyone can read it. never put a secret, a
token or a password in it.

### field reference

unknown fields are errors (they usually mean a typo).

| field | type | meaning |
|---|---|---|
| `name` | text, 1 to 60 characters, required | product name in the top bar and the page title. |
| `tagline` | text, up to 120 | short line next to the name. may be empty. |
| `logo` | relative path, or empty | an image, relative to the brand file's folder, with no leading `/` and no `..` segment. no `https://` URL: a remote image would be a third-party request (see [privacy](privacy.md)). `data:` and `javascript:` values are refused. |
| `region` | `eu`, `uk`, `br`, `cn`, `ca`, `au`, `us`, `us-wa`, `us-ca`, `us-other` or `unknown` | where your users are: picks the privacy notice and defaults from `apps/shared/privacy/regions.json`. left out or `unknown` means the strictest defaults. the user can change it in the app. |
| `privacyPolicy` | relative path or `https://` URL | your privacy policy, linked from the about screen (never fetched). default: the bundled template page `privacy-policy.html`. |
| `colors` | object | any of `primary`, `accent`, `background`, `surface`, `text`, `muted`, `danger`, `warning`. each is a hex colour, a colour name, or `rgb()`/`hsl()`. `primary` sets the design token `--moq-color-brand`, `accent` sets `--moq-color-accent`, and the others set the matching `--moq-color-*` role (new brands should leave those to the theme). left out means the theme's value. |
| `corners` | `sharp`, `rounded` or `round` | corner radii: `sharp` is small, `rounded` (default) keeps the theme's own, `round` is large. |
| `font` | `inter` or `system` | `inter` (default) is the design system's font; `system` uses the device's own font stack. |
| `theme` | `clear`, `night` or `friendly` | the design theme: light (default), dark, or warm light with rounder corners. see [design/](../../design/README.md). |
| `lang` | `en`, `pt`, `es` or `fr` (optional) | the default language, before the browser's; `?lang=` still wins. `moq1 app new` writes it from the config's first country. |
| `device` | a device id (optional) | preselected when the app asks which device it reached after chrome's chooser. `moq1 app new` writes the config's `device`. |
| `features` | list of module ids | modules the brand offers: `live`, `workouts`, `sleep`, `history`, `integrations`, or one you added. a module also needs the connected device to support what it uses; otherwise it is hidden and the reason is listed under "about this connection". ids must be unique. |
| `medicalMeasures` | `true` or `false` (optional) | show the measures tagged medical (blood pressure, blood sugar, lipids, ecg) and the sensitive menstruation setting in the measurements screen. default `false`: they are hidden. `moq1 app new` does not write it yet. |
| `workout.maxHr` | number, 100 to 250 | maximum heart rate (bpm) the five zones are percentages of. an assumption you set, not medical advice. default 190. |
| `live.keepaliveSec` | number, 1 to 60 | seconds between keep-alive commands during a live measurement. default 10. the spec gives no interval, so this is a choice. |
| `integrations.webhook.url` | `https://` URL (plain `http://` only for `127.0.0.1` or `localhost`, any port) | where to POST. no credentials in it. a plain `http://` URL to any other host is refused. |
| `integrations.webhook.events` | list, at least one | `workout.finished`, `sleep.synced`. |
| `$schema` | text | optional pointer to the schema, for editor hints. |

only wellness data appears in the app: heart rate, HRV, SpO2, steps, sleep, temperature, battery.

## 3. try the three examples

[integrations/](../../integrations/README.md) holds three fictional brands. you do not copy
anything to see them: open

- `http://localhost:5173/?brand=gym-chain`: [gym chain](../../integrations/gym-chain/README.md), with live, workouts, history and a webhook for finished workouts.
- `http://localhost:5173/?brand=sleep-programme`: [sleep programme](../../integrations/sleep-programme/README.md), with sleep, history and a webhook for synced nights.
- `http://localhost:5173/?brand=corporate-wellness`: [corporate wellness](../../integrations/corporate-wellness/README.md), with live, workouts, history and export (no sleep, no webhook).

the id after `?brand=` may only use lower-case letters, digits and dashes, and must be a folder in
`integrations/` with a `brand.json`; anything else is ignored with a banner. for your own brand,
copy one of those folders (for example to `integrations/my-brand/`), edit it, and open
`?brand=my-brand`, or put your settings straight into `public/brand.json` for the default.

### the measurements screen

below the tabs the app has a closed panel called "measurements" (next to "about this connection").
it lists what the connected device can measure by itself and lets you switch each one on or off
(and pick how often, where the spec has an interval). the list comes from the device's own spec
through the sdk's `measuresFor`, and a measure the device says it does not have (the flags in its
`set_time` answer) is left out. each row says what it is, how heavy it is on the battery, whether it
is `verified` or `unverified`, and, for estimates, "estimate, not medical". a measure whose bytes are
not in our spec yet is listed with "documented by the maker, not yet in our spec" and no switch.
blood pressure, blood sugar, lipids, ecg and the menstruation setting stay hidden unless the brand
sets `medicalMeasures` to `true`; the app never sends menstruation data anywhere, it only toggles the
device's own setting.

nothing is read from the device until the panel is opened, so the live screen and the demo are
unchanged. on the twin, a switch writes the setting and then reads it back; what you see is what the
twin says. on a real device the settings are read, but writing is off until the person turns on
"try on a real device (not checked yet)".

a beginner example: turn stress off and on again for a ring in the twin.

```sh
uv run moq1 twin ring-qc-01          # terminal 1
npm --prefix apps/whitelabel-web run dev   # terminal 2, then open http://localhost:5173
```

open "measurements", find the "stress" row (it reads "on"), turn its switch off and watch the row
say "off" once the twin has answered, then turn it on again. a sentence about estimates appears at
the top because stress is an estimate. the dev server forwards to the twin on port 4242 by default.

## 4. add a feature module

a module is one folder and one line.

1. create `apps/whitelabel-web/src/modules/<id>/index.ts` that exports a `FeatureModule`:
   `{ id, title, requires, mount(el, ctx), unmount() }`. copy `modules/history/index.ts`; it is the
   smallest real one.
2. `requires` lists the capabilities the module needs (for example `sleep_history`); the app hides
   the module on a device without them.
3. add the module to `src/modules/index.ts` and add its id to `features` in `brand.json`.
4. `ctx` gives you the session (ask for commands **by name**, never bytes), the live heart-rate hub,
   the workout controller, the history store and the webhook. see `src/modules/types.ts`.

never write command ids, packet layouts or UUIDs in the app: a test fails if hex literals, UUIDs or
device ids appear in `src/`. if a command you need is not in the spec, that is a gap in the device
spec, to be recorded in its `device.yaml` with a `confidence` label.

## 5. add a device

1. write the spec: `devices/<category>/<id>/device.yaml`, extending its platform in
   `platforms/<platform>/platform.yaml`. every field carries a `confidence` and a `source`.
2. check it: `uv run moq1 validate`.
3. regenerate the docs and the SDK: `uv run moq1 docs` and `uv run moq1 sdk`.
4. run the twin for it (`uv run moq1 twin <id>`) and open the app. it identifies the device and
   shows the modules the device supports; nothing in the app changes.

details are in [docs/cli.md](../cli.md) and the SDK's own README ([sdk/README.md](../../sdk/README.md)).

## 6. wire the webhook and the export

**webhook.** add to `brand.json`:

```json
"integrations": {
  "webhook": { "url": "https://example.com/hooks/moq1", "events": ["workout.finished", "sleep.synced"] }
}
```

the app sends one JSON `POST` per event, schema `moq1.session.v1`, with wellness numbers and times
only (no names, no emails, no device addresses). the fields, the delivery rules (10 second timeout,
outbox of 20 with retry and backoff, duplicates possible, use `id`) and the CORS requirement are in
[integrations/README.md](../../integrations/README.md#the-webhook). because the call comes from the
browser, it can be seen by the user: do not rely on the URL being secret. if your server needs a
secret, put a small endpoint of your own in front that holds it.

try it with the local receiver, which prints what arrives and binds to this computer only:

```sh
python3 integrations/receiver/receive.py
```

then finish a workout in `?brand=gym-chain`. the integrations tab shows the receiving host, the last
delivery, the outbox and a "retry now" button. `--fail-first 2` makes the receiver fail twice so you
can watch the retry.

**export.** the integrations tab downloads the saved history as CSV (workouts and sleep as two files)
or JSON. it works with no setup.

**privacy.** the app is private by default and sharing stays off until the user turns it on; you,
as the company shipping it, are responsible for your users' data. set `region` and `privacyPolicy`
in `brand.json` and fill the policy template: see [privacy in the white-label apps](privacy.md).

## 7. build and host

```sh
npm --prefix apps/whitelabel-web run build
```

the result is the folder `apps/whitelabel-web/dist/`: plain static files, including your
`brand.json` and the example brands under `brands/`. put it on any static host. two things to know:

- **web bluetooth needs a secure origin** (`https://` or `http://localhost`) and chrome on desktop or
  android. without it the app still works against the simulated band.
- **the simulated band is a development tool.** the dev and preview servers forward `/twin/*` to the
  twin; a plain static host does not, so the "simulated" button shows "cannot reach the simulated
  band" there. that is expected: a hosted app is for real bands. to host the simulated band too, run
  the twin in the browser instead: see [in-browser twin and hosted
  app](../../apps/whitelabel-web/README.md#in-browser-twin-and-hosted-app) (`build:site`, `?twin=`,
  embed mode and the CSP).

before you publish, delete the example folders you do not want to ship from `integrations/` (only
folders with a `brand.json` are copied to `brands/`), and read your `brand.json` once more as a
stranger would.

## a standalone app under `apps/<name>/`

starting from scratch instead of forking? a small vite app in its own folder needs three things,
all copied from `apps/whitelabel-web/vite.config.ts`:

1. **the SDK by alias:** `resolve.alias` maps `@moq1/sdk` to `../../sdk/ts/src/index.ts`, and
   `server.fs.allow` includes the repo root so vite may serve it. no npm package, no copied files.
2. **the `/twin` proxy:** `server.proxy["/twin"]` forwards to `ws://127.0.0.1:4242` with
   `ws: true` and strips the `/twin` prefix; the app connects to `/twin/ble` on its own origin.
3. **the `Origin` rule:** the twin only accepts its own `Origin`, so the proxy sets that header to
   `http://127.0.0.1:4242` on every websocket upgrade (`proxyReqWs`). without it the twin refuses
   the connection.

vite listens on `localhost`, not `127.0.0.1`, so open `http://localhost:<port>/`.

## checks before you push

```sh
npm --prefix apps/whitelabel-web run typecheck
npm --prefix apps/whitelabel-web test
npm --prefix apps/whitelabel-web run build
npm --prefix apps/whitelabel-web run e2e
uv run pytest -q
```

your agent can run all of them. documentation you write for your own product is yours. if you
contribute back, do not name the factory, the band maker, the SDK vendor or the band model in
public files: use the device id (`band-qc-01`) and `maker: maker-a`.
