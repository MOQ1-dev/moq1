# template: school PE class

## when to use

you opened the `school` template in the studio (see [docs/templates/school.md](../../docs/templates/school.md))
and want your agent to build it as a real app on the twin: activity minutes and anonymous class
totals for a PE teacher. the pupils are minors.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "school" template as a real app for the device <band-qc-01 or ring-qc-01>, in its
own folder apps/<app-name>/ with a short README (how to run it against the twin, what is
simulated, which fields are below `verified`).

the template:
- brand: take it from apps/templates/school/brand.json (name, colours, theme, corners, font).
  my own brand name is <my brand name, or keep the template's>.
- modules: steps, minutes, class. read apps/templates/school/template.json (note `minors: true`).
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. do not write protocol bytes by hand.

rules for minors (these come first):
- the users are children. parental consent comes before any child wears a band or any data is
  stored.
- no names and no per-child data: the class view shows totals and an average only, never a list of
  children and never a ranking.
- use the strictest privacy defaults whatever the country. run the compliance checklist
  (`moq1 compliance <region> --json`) for the school's region before the app stores or sends
  anything, and record the result and any assumption in the README.
- never weaken consent, encryption or deletion.

general rules:
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use and tell me which are below `verified`.
- active minutes are an estimate from step activity; say so in the app.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command,
  inject_fault (a dropped link and a low battery) and get_packet_log.
- wellness only: no diagnosis, no medical claims. any other pupils in a demo are made up and must
  say so.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device.
- build the three modules in `apps/<app-name>/` with the template's brand.
- put the consent step and the totals-only rule into the app before any storage.
- write a README that lists simulated parts, assumptions and fields below `verified`.

red flags: a list of pupils, names or a leaderboard, storage before consent, defaults that are not
the strictest.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and play the `workout` recording from the
   panel at http://localhost:4242; the minutes should grow.
2. look for names or per-child rows anywhere in the app: there should be none.
3. with the MCP connection: `get_state`, `send_command`, `inject_fault` with `disconnect`, then
   `get_packet_log`.
4. search the app folder for hex literals and UUIDs. there should be none.
5. read the README: the compliance result and every field below `verified` must be named.
