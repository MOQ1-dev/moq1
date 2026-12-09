# template: sleep coach

## when to use

you opened the `sleep` template in the studio (see [docs/templates/sleep.md](../../docs/templates/sleep.md))
and want your agent to build it as a real app on the twin: nights, an evening routine and a weekly
report for a sleep coach and their clients.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "sleep" template as a real app for the device <band-qc-01 or ring-qc-01>, in its
own folder apps/<app-name>/ with a short README (how to run it against the twin, what is
simulated, which fields are below `verified`).

the template:
- brand: take it from apps/templates/sleep/brand.json (name, colours, theme, corners, font).
  my own brand name is <my brand name, or keep the template's>.
- modules: sleep, history, routine, weekly. read apps/templates/sleep/template.json.
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. do not write protocol bytes by hand. sleep and history answers use the big-data
  characteristic: handle the multi-packet answer through the SDK, not by hand.

rules:
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use (sleep stages first) and tell me which are below
  `verified`.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command with
  sleep_history, inject_fault (a dropped link in the middle of a sync) and get_packet_log.
- the weekly report describes sleep; it does not judge it. wellness only: no diagnosis, no medical
  claims, no advice about conditions.
- the client chooses what the coach sees and can stop. before the app stores or sends any health
  data, ask me where my users are and run the compliance checklist
  (`moq1 compliance <region> --json`). if nobody can answer, use the strictest defaults and record
  that assumption in the README.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device, including `sleep_history`.
- build the four modules in `apps/<app-name>/` with the template's brand.
- run it against the twin with the `sleep-night` recording and try a dropped link during a sync.
- write a README that lists simulated parts and fields below `verified`.

red flags: hex literals in the app code, sleep scores presented as health judgements, a sync that
ignores a dropped link.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and play `sleep-night` from the panel at
   http://localhost:4242.
2. cross-check one command without your app: `uv run moq1 device send sleep_history --sim --json`.
3. with the MCP connection: `send_command` with `sleep_history`, `inject_fault` with `disconnect`,
   then `get_packet_log`.
4. search the app folder for hex literals and UUIDs. there should be none.
5. read the README: every field below `verified` must be named.
