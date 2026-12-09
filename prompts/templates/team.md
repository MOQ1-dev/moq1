# template: team challenge

## when to use

you opened the `team` template in the studio (see [docs/templates/team.md](../../docs/templates/team.md))
and want your agent to build it as a real app on the twin: an opt-in steps leaderboard for a
company or a club.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "team" template as a real app for the device <band-qc-01 or ring-qc-01>, in its own
folder apps/<app-name>/ with a short README (how to run it against the twin, what is simulated,
which fields are below `verified`).

the template:
- brand: take it from apps/templates/team/brand.json (name, colours, theme, corners, font).
  my own brand name is <my brand name, or keep the template's>.
- modules: steps, goals, streak, team. read apps/templates/team/template.json.
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. the leaderboard widget is in the shared widgets. do not write protocol bytes by hand.

rules:
- the board is opt-in: nobody is on it unless they join, and anyone can leave and have their steps
  removed. no one is added by default.
- the board shows steps and nothing else: no heart rate, no sleep, no location.
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use and tell me which are below `verified`.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command,
  inject_fault (a dropped link and a low battery) and get_packet_log.
- wellness only. no diagnosis, no medical claims. any colleagues in a demo are made up and must
  say so.
- before the app stores or sends any health data, ask me where my users are and run the compliance
  checklist (`moq1 compliance <region> --json`). if nobody can answer, use the strictest defaults
  and record that assumption in the README.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device.
- build the four modules in `apps/<app-name>/` with the template's brand.
- make joining and leaving explicit, with nobody on the board before they join.
- write a README that lists simulated parts and fields below `verified`.

red flags: people on the board who did not join, extra data next to the steps, pressure to join.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and play `workout` from the panel at
   http://localhost:4242; steps should grow.
2. open the app: you must not be on the board until you join, and you must disappear when you leave.
3. with the MCP connection: `get_state`, `inject_fault` with `disconnect`, then `get_packet_log`.
4. search the app folder for hex literals and UUIDs. there should be none.
5. read the README: every field below `verified` must be named.
