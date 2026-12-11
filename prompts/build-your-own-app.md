# build your own app for a device

## when to use

you have an idea (a heart-rate display, a sleep summary, a step counter) and want your agent to
build it from scratch against the twin, in a folder of its own.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: build <describe your app in one or two sentences> for the device <device id, e.g.
band-qc-01>. put it in its own folder apps/<app-name>/ with a short README that says how to run
it against the twin, what is simulated and which fields are below `verified`.

rules:
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml (read protocol.txt and commands/*.md). do not write bytes
  by hand: for typescript use the SDK in sdk/ts/ (see sdk/README.md); for python load the spec
  with moq1.spec.load_device and encode/decode with moq1.core.Codec.
- check the `confidence` of every field you use. tell me which are below `verified` and what
  that means for my app.
- test against the twin, not against assumptions: start it with
  `uvx --from . moq1 twin band-qc-01` and use the MCP server
  (`uvx --from . moq1 mcp band-qc-01 --target twin`, see docs/agents/mcp.md) to call get_state,
  send_command, inject_fault (at least a dropped link and a low battery) and get_packet_log.
- every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.
- if a command or field i need is not in the spec, stop and report it as a gap. do not guess.

when you finish, tell me in plain words what works, what is only simulated and what is unknown.
```

## what the agent will do

- read `AGENTS.md`, the device's `protocol.txt` and the command pages for what your app needs.
- pick the generated SDK (web or typescript) or the python core (anything else), and build the
  app in `apps/<app-name>/`.
- start the twin, run the app against it and exercise failure cases such as a dropped link.
- write a README that lists simulated parts and fields below `verified`.

red flags: hex literals or UUIDs typed into your app code, a claim that something is "verified",
or a medical measure (blood pressure, blood sugar) switched on by default.

## how to check it worked against the twin

1. start the twin: `uvx --from . moq1 twin band-qc-01`. open the panel at http://localhost:4242
   and change heart rate or battery; your app should follow.
2. cross-check one command without your app:
   `uv run moq1 device send battery --sim --json`. the value should match what your app shows.
3. with your agent's MCP connection: `get_state` (link and values), `send_command` (the same
   command your app sends), `inject_fault` with `disconnect`, then `get_packet_log` to see what
   your app actually sent and how it recovered.
4. search your app folder for hex literals and UUIDs. there should be none.
5. read the README the agent wrote: every field below `verified` must be named.
