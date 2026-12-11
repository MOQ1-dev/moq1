# add a feature to the white-label app

## when to use

the white-label app has live, workouts, sleep, history and integrations, and you want one more
screen (for example a daily step goal or a resting heart-rate trend). a feature is a module: one
folder and one line.

## the prompt

```text
read AGENTS.md first and follow it, then docs/white-label/fork-and-build.md (section "add a
feature module") and apps/whitelabel-web/README.md. answer me in the language i write to you in;
keep code, commands and file names as they are.

goal: add a feature module called <module id, lower case> to apps/whitelabel-web/ that
<describe what it shows or does>.

rules:
- follow the module pattern: apps/whitelabel-web/src/modules/<id>/index.ts exporting a
  FeatureModule ({ id, title, requires, mount, unmount }). copy modules/history/index.ts, the
  smallest real one. register it in src/modules/index.ts and add its id to `features` in
  public/brand.json.
- `requires` must list the device capabilities it needs, so the app hides the module on a device
  without them.
- never write command ids, packet layouts, UUIDs or device ids in src/. ask the session for
  commands by name. if a command or field i need is not in the spec
  (devices/<category>/<id>/device.yaml), stop and report a gap; do not guess.
- check the `confidence` of every field the module reads and say which are below `verified`.
- add tests for the module (unit tests, and an end-to-end case against the twin if it has UI).
- every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.

test against the twin: `uv run moq1 twin band-qc-01`, then
`npm --prefix apps/whitelabel-web run dev`. finish with the checks in "checks before you push"
and report the results.
```

## what the agent will do

- read the module types (`src/modules/types.ts`) and the `history` module.
- create the module folder, register it and enable it in `brand.json`.
- write tests, run the app against the twin and run the full check list.
- stop and report a gap if the spec has no command for what you asked.

## how to check it worked against the twin

1. `uv run moq1 twin band-qc-01`, then `npm --prefix apps/whitelabel-web run dev` and open
   http://localhost:5173. your module should appear as a tab.
2. drive the data it depends on from the twin panel at http://localhost:4242, or with MCP
   `set_value` (twin only), and see the module react.
3. MCP `get_packet_log` shows which commands the module sent, by name, and nothing else.
   `inject_fault` with `disconnect` or `low_battery` should leave the module in a clear state.
4. cross-check a command it uses: `uv run moq1 device send <command> --sim --json`.
5. `npm --prefix apps/whitelabel-web test` and `uv run pytest -q` pass; a repository test fails
   if hex literals, UUIDs or device ids appear in `src/`.
