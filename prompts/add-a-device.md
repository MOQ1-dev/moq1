# add a new device from a maker's sdk

## when to use

you have a new device (a ring, glasses, another band) and its maker's SDK or documents, and you
want the protocol written down as a spec the twin, the docs and the SDK can all be generated
from.

you need the maker's material on your own machine, outside this repository. it is never
committed.

## the prompt

```text
read AGENTS.md first and follow it, then platforms/README.md and an existing device spec for
shape (devices/band/band-qc-01/device.yaml). answer me in the language i write to you in; keep
code, commands and file names as they are.

goal: add the device <device id, e.g. ring-xx-01> in category <band|ring|glasses> to this
repo. the maker's material is at <absolute path OUTSIDE this repository>.

rules for the maker's material:
- treat it as read-only. read it only to learn facts: command names, ids, packet layouts,
  checksums, UUIDs, field meanings. report them in your own words.
- never copy, quote or paste the maker's text beyond short identifiers (command names, UUIDs,
  field names). never copy any of its files into this repo. never commit PDFs, .framework, .aar,
  .bin, .zip or .xcuserstate, or anything from the maker's folder. never use git commit
  --no-verify; the vendor guard (python tools/vendor_guard.py --all) must pass.
- do not name the factory, band maker, SDK vendor or product model in any committed file. use
  the device id and `maker: maker-a`.

rules for the spec:
- write devices/<category>/<id>/device.yaml. if the device speaks a protocol family that
  already exists in platforms/, `extends` that platform and add or override only what differs.
  otherwise propose a new platform file and tell me.
- never invent bytes. if a value is not in the material, record it as a gap with
  `confidence: unknown`. do not guess.
- every field gets a `confidence` and a `source`. use `vendor-doc` for what the maker's material
  states, `community` for open-source projects (cite them), `unknown` for gaps. nothing is
  `verified` until a real unit proves it (that is a separate step, see
  prompts/verify-a-real-device.md).
- every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.
- add SOURCES.md and hardware.md for the device, in your own words, with unknowns marked.

then run: `uv run moq1 validate`, `uv run moq1 docs`, `uv run moq1 sdk`,
`uv run ruff check .`, `uv run pytest -q`, and start the twin for it:
`uv run moq1 twin <id>`. report what is unknown at the end.
```

## what the agent will do

- read the maker's material read-only and list the facts it needs, in its own words.
- write `device.yaml` (extending a platform when possible), `SOURCES.md` and `hardware.md`.
- validate the spec and regenerate the docs and SDK (these are generated, never edited by hand).
- run the twin for the new device and exercise its commands.

if the material is large, a read-only helper agent (one that cannot write files) can extract
facts first, so the agent that writes files never opens the maker's folder.

## how to check it worked against the twin

1. `uv run moq1 validate` is clean; `uv run moq1 docs --check` and `uv run moq1 sdk --check`
   report nothing stale.
2. `uvx --from . moq1 twin <id>`, panel at http://localhost:4242. the panel shows the new device.
3. `uv run moq1 device send <command> --device <id> --sim --json` for a few commands: the answer
   decodes, and `unknown_fields` lists the spec fields marked `unknown`.
4. MCP (`uvx --from . moq1 mcp <id> --target twin`): `list_commands` shows every command with its
   confidence; `send_command`, `inject_fault` and `get_packet_log` behave as for the first band.
5. `python tools/vendor_guard.py --all` passes, and `git status` shows none of the maker's files.
6. search the new files for the maker, factory and model names. there should be none.
