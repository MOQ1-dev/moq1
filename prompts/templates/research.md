# template: research study kit

## when to use

you opened the `research` template in the studio (see [docs/templates/research.md](../../docs/templates/research.md))
and want your agent to build it as a real app on the twin: a consent screen, recorded sessions and
an export, for a small wellness study.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build the "research" template as a real app for the device <band-qc-01 or ring-qc-01>, in its
own folder apps/<app-name>/ with a short README (how to run it against the twin, what is
simulated, which fields are below `verified`).

the template:
- brand: take it from apps/templates/research/brand.json (name, colours, theme, corners, font).
  my own brand name is <my study name, or keep the template's>.
- modules: hr, consent, sessions, export. read apps/templates/research/template.json.
- build on apps/whitelabel-web (see docs/white-label/fork-and-build.md) or on the generated SDK in
  sdk/ts/. do not write protocol bytes by hand. sessions are the recordings the twin plays (see
  devices/<category>/<id>/recordings/README.md) or, for a real band, `moq1 device record`.

rules (consent first):
- consent comes before anything else: no session is recorded or shown and no export is made until
  the participant has read the consent text and agreed. they can leave and have their data deleted.
- the export is made in the browser and handed to the user; the app uploads nothing. mark data
  that came from the twin as simulated.
- real-band captures are personal data. they stay in captures/ (gitignored), never in the repo.
- never weaken consent, encryption or deletion.
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml.
- check the `confidence` of every field you use and tell me which are below `verified`; a study
  needs that written down.
- test against the twin: start it with `uvx --from . moq1 twin band-qc-01`, then use the MCP
  server (`uvx --from . moq1 mcp band-qc-01 --target twin`) for get_state, send_command,
  inject_fault (a dropped link) and get_packet_log.
- wellness data only: heart rate, HRV, SpO2, steps, sleep, temperature, battery. no diagnosis, no
  medical claims, no conclusions about a person's health.
- before the app stores or sends any health data, ask me where the participants are and run the
  compliance checklist (`moq1 compliance <region> --json`). tell me that an ethics review may be
  needed at my institution. if nobody can answer, use the strictest defaults and record that
  assumption in the README.
- if a command or field i need is not in the spec, stop and report it as a gap.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the template files and the spec of the device.
- build the four modules in `apps/<app-name>/` with the template's brand, consent first.
- check that sessions and export stay locked until consent, and that nothing is uploaded.
- write a README that lists simulated parts, assumptions and fields below `verified`.

red flags: a session or export before consent, an upload, a field in the export that is not on the
wellness list, any claim about a person's health.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01` and open the app: sessions and export must
   be locked until you agree to the consent text.
2. agree, play a session, then export. open the file: it must hold wellness numbers only and say it
   is simulated.
3. with the MCP connection: `get_state`, `inject_fault` with `disconnect`, then `get_packet_log`.
4. watch the network tab: nothing should be sent anywhere.
5. read the README: the compliance result and every field below `verified` must be named.
