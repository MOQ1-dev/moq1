# integrate a device into your existing app

## when to use

you already have an app (web, mobile or backend) and want it to read from a MOQ1 device or its
twin, without rewriting your app and without copying protocol bytes into it.

the longer guide is [docs/integrate/README.md](../docs/integrate/README.md) and its
agent-ready prompt is [docs/integrate/agent-prompt.md](../docs/integrate/agent-prompt.md). this
page is the short version to paste.

## the prompt

```text
read AGENTS.md first and follow it, then docs/integrate/README.md. answer me in the language i
write to you in; keep code, commands and file names as they are.

goal: connect my existing app, which lives at <path or repo of my app, and its stack>, to the
device <device id, e.g. band-qc-01>, so that it can <read heart rate live / show last night's
sleep / ...>. make the smallest change to my app that works: one adapter module, not a rewrite.

rules:
- never invent protocol bytes. command ids, packet layouts, checksums and UUIDs come only from
  devices/<category>/<id>/device.yaml. do not write them in my app. for typescript use the
  generated SDK in sdk/ts/ (sdk/README.md). for python use moq1.spec.load_device and
  moq1.core.Codec. for another language, talk to the twin's GATT-over-websocket endpoint
  ws://127.0.0.1:4242/ble (twin/transports/README.md) and decode with the spec.
- check the `confidence` of every field the app reads and tell me which are below `verified`.
- test against the twin: `uvx --from . moq1 twin band-qc-01`, and drive it with the MCP server
  (`uvx --from . moq1 mcp band-qc-01 --target twin`).
- every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.
- keep my app's own conventions, tests and style. do not add telemetry or send data anywhere.

finish with a short note: what i changed in my app, what works against the twin, what is only
simulated, and what is unknown.
```

## what the agent will do

- read the integration guide and the spec for the commands your app needs.
- add one adapter in your app, using the SDK or the spec loader, and wire it to your existing
  screens or services.
- test it against the twin, including a dropped link.
- leave your app's existing tests passing and add tests for the adapter.

## how to check it worked against the twin

1. `uvx --from . moq1 twin band-qc-01`, panel at http://localhost:4242. change heart rate or
   battery there and watch your app.
2. `uv run moq1 device send <command> --sim --json` gives the reference answer; your app should
   show the same values.
3. MCP: `get_state`, `send_command` (the command your adapter uses), `inject_fault` with
   `disconnect`, then `get_packet_log` to see exactly what your adapter wrote and received.
4. search your app for hex literals and UUIDs added by the agent. there should be none.
5. run your app's own test suite; it must still pass.
