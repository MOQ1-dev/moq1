# verify a real device

**this needs a real unit and a mac with bluetooth.** without hardware, nothing here can be
proven: the twin only repeats what the spec already says. if you have no unit, use
`--sim` to rehearse the steps, and leave confidence alone.

## when to use

you have a real band, charged and within a metre or two of your mac, and want to find out which
spec fields hold on real hardware, and upgrade their `confidence` from the evidence.

## the prompt

```text
read AGENTS.md first and follow it, then docs/real-device.md. answer me in the language i write
to you in; keep code, commands and file names as they are.

goal: check the spec of <device id, e.g. band-qc-01> against my real unit, using my mac's own
bluetooth, and report what holds.

rules:
- first run `uv run moq1 device verify --help` (or the command with --json). if it answers
  "not implemented yet", stop and report that to me; do not improvise a verifier.
- first rehearse everything with --sim (the twin, no radio). only then use the real band, and
  only when i confirm the band is charged and not connected to a phone app.
- use named commands from the spec only. do not send raw hex, and do not send destructive
  commands (for example reboot) without asking me first.
- never invent bytes. confidence changes only from captured evidence: `moq1 device verify`
  writes its report under devices/<category>/<id>/verification/ and upgrades confidence in
  device.yaml from what it saw on the real unit. never raise a confidence by hand or from
  memory. if the report disagrees with the spec, say so and keep the disagreement visible.
- run `moq1 device verify <id> --dry-run` first: it writes the report without changing
  device.yaml. show me the report, and run it without --dry-run only after i agree.
- if macos asks for bluetooth permission for my terminal, tell me to allow it (system settings,
  privacy & security, bluetooth) and then re-run.
- captures (captures/, gitignored) contain personal data: never commit or share them. commit
  only the verification report and the spec change, with sources in your own words.
- wellness only. do not name the factory, band maker or band model in any committed file.

- the report's "open questions" section holds the probe answers. they never change device.yaml
  by themselves; if i agree, edit the spec to match and cite the report as the source.

finish with: which fields were confirmed, which failed, which stayed unknown, and what each
open question answered.
```

## what the agent will do

- rehearse with `uv run moq1 device scan --sim`, `connect --sim`, `verify band-qc-01 --sim
  --dry-run`.
- with your go-ahead: `uv run moq1 device scan` (find the band), `connect` (firmware, hardware,
  battery), then `verify <id> --dry-run`, then `verify <id>`.
- read the report in `devices/<category>/<id>/verification/` and summarise it.
- re-run `uv run moq1 validate` and `uv run moq1 docs` after confidence changes (generated docs
  update from the spec).

## how to check it worked

1. the report exists under `devices/<category>/<id>/verification/` and lists each command tried
   with the real answer.
2. every confidence change in `device.yaml` (`git diff`) has a matching line in the report and a
   `verification` source. `uv run moq1 validate` enforces that `verified` cites one.
3. replay a command on the twin and on the real band and compare:
   `uv run moq1 device send battery --sim --json` and `uv run moq1 device send battery --json`.
4. anything the real band answered differently should now show as a conflict, not a silent edit.
5. `git status` shows no files from `captures/`.
6. run `uv run pytest -q`; update expectations only where the spec change is backed by the report.

if scans find nothing, see the troubleshooting section of
[docs/real-device.md](../docs/real-device.md): close any phone app connected to the band and
check the bluetooth permission.
