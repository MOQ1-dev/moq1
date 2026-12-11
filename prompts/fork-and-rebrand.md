# fork and rebrand the white-label app

## when to use

you want a wellness web app under your own name and colours that works with a MOQ1 device, and
you do not want to write bluetooth code. rebranding is one file, `brand.json`.

## the prompt

```text
read AGENTS.md first and follow it, then docs/white-label/fork-and-build.md. answer me in the
language i write to you in; keep code, commands and file names as they are.

goal: rebrand the white-label app in apps/whitelabel-web/ for my product.
- name: <product name>
- tagline: <short line, or empty>
- colours: <primary and accent, e.g. #1a73e8 and #ffb300>
- features to offer: <choose from live, workouts, sleep, history, integrations>
- logo: <path to a file i will add under apps/whitelabel-web/public/, or none>

do it by editing apps/whitelabel-web/public/brand.json (and adding the logo file). do not change
application code for a rebrand. keep to the rules in brand.schema.json.

rules:
- brand.json is public: never put a secret, token or password in it.
- never invent protocol bytes; the app uses the generated SDK and asks for commands by name.
- check the `confidence` of what the app shows (open "about this connection" in the app) and
  tell me which fields are below `verified`.
- test against the twin: `uv run moq1 twin band-qc-01`, then
  `npm --prefix apps/whitelabel-web run dev` and open http://localhost:5173.
- every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.
- do not name a factory, band maker or band model in anything public; use the device id.

finish by running the checks in docs/white-label/fork-and-build.md ("checks before you push")
and report what passed.
```

## what the agent will do

- install the app (`npm --prefix apps/whitelabel-web install`) and start the twin and the app.
- edit `brand.json`, add the logo, reload and look at the result.
- if a field is wrong the app ignores the file and shows a banner naming the field; the agent
  should fix the field, not hide the banner.
- run typecheck, unit tests, build and end-to-end tests.

## how to check it worked against the twin

1. `uv run moq1 twin band-qc-01` (panel at http://localhost:4242), then
   `npm --prefix apps/whitelabel-web run dev` and open http://localhost:5173. you should see your
   name, tagline and colours, and no error banner.
2. press the simulated band button in the app, then change heart rate in the twin panel. the live
   module (if you enabled it) should follow.
3. open "about this connection": modules the device cannot support are hidden with a reason.
4. cross-check the data path without the app: `uv run moq1 device send battery --sim --json`.
5. with MCP: `get_state`, `send_command` and `get_packet_log` show the app's traffic;
   `inject_fault` with `disconnect` should show a recovery in the app, not a crash.
6. check `brand.json` once more as a stranger would: no secrets, no private URLs.
