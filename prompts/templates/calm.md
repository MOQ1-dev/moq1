# template: meditation and breathing

## when to use

you opened the `calm` template in the studio (see [docs/templates/calm.md](../../docs/templates/calm.md))
and want your agent to build it as a real app on the twin: guided breathing sessions with a live
heart rate.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "calm" template as a real app for the device <band-qc-01 or ring-qc-01>, in its own
folder apps/<app-name>/ with a short README (how to run it against the twin, what is simulated,
which fields are below `verified`).

the template:
- brand: take it from apps/templates/calm/brand.json (name, colours, theme, corners, font).
  my own brand name is <my brand name, or keep the template's>.
- modules: hr, breathing. read apps/templates/calm/template.json.
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. do not write protocol bytes by hand. live heart rate needs keep-alive commands while a
  session runs: use what the SDK provides.

rules:
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use and tell me which are below `verified`.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command,
  inject_fault (a dropped link in the middle of a session) and get_packet_log.
- the app shows the heart rate from the start of a session next to the current one. it must not
  claim that breathing lowers it, improves health or relieves anything. wellness only: no
  diagnosis, no medical claims.
- the breathing circle must respect reduced-motion settings.
- before the app stores or sends any health data, ask me where my users are and run the compliance
  checklist (`moq1 compliance <region> --json`). if nobody can answer, use the strictest defaults
  and record that assumption in the README. keep session heart rate on the device unless the user
  chooses to share it.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device.
- build the two modules in `apps/<app-name>/` with the template's brand.
- run a session against the twin and drop the link in the middle of it.
- write a README that lists simulated parts and fields below `verified`.

red flags: hex literals in the app code, wording that promises calm or lower heart rate, a circle
that ignores reduced motion.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and play `resting` at 1x from the panel at
   http://localhost:4242; the heart rate should move gently.
2. cross-check one value without your app: `uv run moq1 device send battery --sim --json`.
3. with the MCP connection: `get_state`, `inject_fault` with `disconnect`, then `get_packet_log` to
   see how the session recovered.
4. search the app folder for hex literals and UUIDs. there should be none.
5. read the README: every field below `verified` must be named.
