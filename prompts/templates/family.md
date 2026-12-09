# template: family check-in

## when to use

you opened the `family` template in the studio (see [docs/templates/family.md](../../docs/templates/family.md))
and want your agent to build it as a real app on the twin: is the band worn, a daily activity
summary for an invited family member, and battery and not-worn alerts.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "family" template as a real app for the device <band-qc-01 or ring-qc-01>, in its
own folder apps/<app-name>/ with a short README (how to run it against the twin, what is
simulated, which fields are below `verified`).

the template:
- brand: take it from apps/templates/family/brand.json (name, colours, theme, corners, font).
  my own brand name is <my brand name, or keep the template's>.
- modules: steps, alerts, checkin, device. read apps/templates/family/template.json.
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. do not write protocol bytes by hand.

rules:
- this is not a medical alarm. do not detect falls or emergencies, do not use words that suggest
  safety monitoring, and say in the app that it is not an alarm.
- the daily summary goes only to the family member who was invited, and only after the person
  wearing the band agrees. that person can stop it at any time.
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use and tell me which are below `verified`. the worn
  and battery fields matter most here.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command,
  inject_fault (a dropped link and a low battery) and get_packet_log.
- wellness only. no diagnosis, no medical claims.
- before the app stores or sends any health data, ask me where my users are and run the compliance
  checklist (`moq1 compliance <region> --json`). if nobody can answer, use the strictest defaults
  and record that assumption in the README.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device.
- build the four modules in `apps/<app-name>/` with the template's brand.
- add the invitation and consent steps before any summary is sent.
- trigger a low battery and a dropped link on the twin to see the alerts.
- write a README that lists simulated parts and fields below `verified`.

red flags: fall detection, emergency wording, a summary sent without an invitation.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and use the panel at http://localhost:4242 to
   lower the battery and take the band off; the alerts should appear.
2. with the MCP connection: `inject_fault` with `disconnect`, `get_state`, then `get_packet_log`.
3. try to see a summary without an invitation: it must not be possible.
4. search the app folder for hex literals and UUIDs. there should be none.
5. read the README: every field below `verified` must be named.
