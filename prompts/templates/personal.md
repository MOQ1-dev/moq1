# template: personal wellness

## when to use

you opened the `personal` template in the studio (see [docs/templates/personal.md](../../docs/templates/personal.md))
and want your agent to build it as a real app on the twin: heart rate, steps, sleep, a daily goal
and a streak for one person.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "personal" template as a real app for the device <band-qc-01 or ring-qc-01>, in its
own folder apps/<app-name>/ with a short README (how to run it against the twin, what is
simulated, which fields are below `verified`).

the template:
- brand: take it from apps/templates/personal/brand.json (name, colours, theme, corners, font).
  my own brand name is <my brand name, or keep the template's>.
- modules: hr, steps, sleep, goals, streak. read apps/templates/personal/template.json.
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. do not write protocol bytes by hand.

rules:
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use and tell me which are below `verified`.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command,
  inject_fault (a dropped link and a low battery) and get_packet_log.
- wellness only: heart rate, HRV, SpO2, steps, sleep, temperature, battery. no diagnosis, no medical
  claims.
- before the app stores or sends any health data, ask me where my users are and run the compliance
  checklist (`moq1 compliance <region> --json`). if nobody can answer, use the strictest defaults
  and record that assumption in the README.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device.
- build the five modules in `apps/<app-name>/` with the template's brand.
- run it against the twin and try a dropped link and a low battery.
- write a README that lists simulated parts and fields below `verified`.

red flags: hex literals or UUIDs in the app code, a claim that something is "verified", health
advice in the text.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and change the heart rate in the panel at
   http://localhost:4242; the app should follow.
2. cross-check one value without your app: `uv run moq1 device send battery --sim --json`.
3. with the MCP connection: `get_state`, `send_command`, `inject_fault` with `disconnect`, then
   `get_packet_log` to see what the app sent and how it recovered.
4. search the app folder for hex literals and UUIDs. there should be none.
5. read the README: every field below `verified` must be named.
