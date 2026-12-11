# integrate MOQ1 hardware into an app you already have

this is for a team that already has an app or a platform (its own login, its own data, its own
users) and wants to add MOQ1 hardware to it, usually with a coding agent doing the work. if you are
starting from nothing, fork the white-label app instead:
[docs/white-label/fork-and-build.md](../white-label/fork-and-build.md).

the goal: your app gets heart rate, sleep, steps and workouts from the band without you changing
how your users sign in or how your data is stored, and without anyone writing protocol bytes by
hand.

## what is real and what is simulated

| | today |
|---|---|
| the protocol spec (`devices/band/band-qc-01/device.yaml`) | written from community sources and vendor documents, with a `confidence` on every field |
| the device twin (`moq1 twin band-qc-01`) | a simulator that speaks the exact same bytes. **everything it returns is simulated.** |
| the typescript SDK (`sdk/ts/`) | real code, generated from the spec, tested against the twin and the python codec |
| the kotlin SDK (`sdk/kotlin/`) | real code (a jvm library), generated from the spec, proven by the same golden vectors as the typescript one; not tested on a real band |
| the swift SDK | **not shipped.** planned (see the guide) |
| a real band | the code path exists (`moq1 device`, web bluetooth), but **only a few commands are verified on a real band and ring so far** (2026-12-11; live heart rate is not) |

because of that last row, most fields are still `vendor-doc` or `community`, and
some fields are `unknown`. build so your app can show where data came from and does not break when
a value changes after real-band verification. tell your users, and your team, which numbers come
from the twin.

## pick your route

| you have | route | guide | what you can do today |
|---|---|---|---|
| a web app (typescript or javascript, a bundler such as vite) | use the typescript SDK in the browser | [web.md](web.md) | twin over websocket now; real band over web bluetooth (chrome) |
| react native | reuse the typescript SDK with a third-party bluetooth library | [react-native-flutter.md](react-native-flutter.md) | protocol layer works; the bluetooth glue is yours |
| flutter | port the protocol from the spec | [react-native-flutter.md](react-native-flutter.md) | port from `device.yaml`, test against the twin |
| a native android app | kotlin SDK (`sdk/kotlin/`) | [android.md](android.md) | protocol layer works; the bluetooth glue is yours |
| a native ios app | swift SDK (planned) | [ios.md](ios.md) | backend route, or port from the spec |
| python, go, rust, .net, java, anything else | port from the spec, or use python directly | [other-languages.md](other-languages.md) | python works now; elsewhere, port and test against the twin |
| a backend only, no app change | receive the white-label app's webhook, or its CSV and JSON export | [backend.md](backend.md) | works now with the white-label web app |

if two rows fit, prefer the one with the least new code in your app. the backend route needs the
least: your app stays as it is and receives data.

## the pieces

- **spec**: [`devices/band/band-qc-01/protocol.txt`](../../devices/band/band-qc-01/protocol.txt) is
  the dense version for agents, `protocol.md` the readable one, `commands/*.md` one page per command.
  the truth is `device.yaml` (merged with `platforms/qc-wireless/platform.yaml`). these docs are
  generated; do not edit them.
- **twin**: `uv run moq1 twin band-qc-01` serves a panel at http://127.0.0.1:4242/ and the byte
  stream at `ws://127.0.0.1:4242/ble`. format: [twin/transports/README.md](../../twin/transports/README.md).
- **MCP server**: `uv run moq1 mcp band-qc-01 --target twin` lets an agent send commands, inject
  faults (dropped link, low battery) and read the packet log:
  [docs/agents/mcp.md](../agents/mcp.md).
- **command line**: every command takes `--json`: [docs/cli.md](../cli.md).
- **data schema**: [wellness-data.schema.json](wellness-data.schema.json) (details below).
- **health platforms**: [health-platforms.md](health-platforms.md) maps the data to apple healthkit
  and android health connect.

## hand the job to an agent

copy the prompt in [agent-prompt.md](agent-prompt.md) into your agent, fill in the two blanks (which
device, which codebase) and let it work. it tells the agent to read this repository's `AGENTS.md`,
to test against the twin, to leave your login and data model alone unless you say otherwise, and to
report what is simulated and what is unknown.

a throwaway app to practise on, with its own login and data model and no MOQ1 code in it, is in
[examples/existing-app-web/](../../examples/existing-app-web/README.md).

## the data schema

[wellness-data.schema.json](wellness-data.schema.json) (JSON schema, draft 2020-12, schema name
`moq1.wellness.v1`) is a neutral shape for what your app keeps: workouts, heart-rate samples, sleep
nights with stages, steps, and optionally SpO2, HRV and temperature. examples:
[samples/](samples/). wellness data only.

every record says:

- `deviceId`: the device spec id, for example `band-qc-01`;
- `source`: `twin` (simulated) or `real`;
- `confidence`: `verified`, `vendor-doc`, `community` or `unknown`, the lowest of the spec entries
  the values rely on;
- times in ISO 8601 UTC, and units in the field names or descriptions (`bpm`, `percent`,
  `celsius`, minutes).

you do not have to adopt this shape. it exists so an integration has one agreed record to map from,
and so a health platform mapping ([health-platforms.md](health-platforms.md)) is written once.

### how it relates to the webhook payload

the white-label app's webhook sends `moq1.session.v1` ([integrations/README.md](../../integrations/README.md)).
the workout and sleep records of the schema use the **same field names**:

| `moq1.session.v1` | `moq1.wellness.v1` |
|---|---|
| `workout` (one object) | one item of `workouts`, plus `deviceId`, `source`, optionally `confidence`, `activityType` |
| `sleep.nights[]` | `sleep[]`, plus `deviceId`, `source`, `confidence` |
| `device.id` (or `null`) | `deviceId` on each record (`unknown` for `null`) |
| a stage `stage` that is a number | `stage: "unspecified"` and `rawStage: <number>` |
| `sentAt` | `generatedAt` |

the webhook has no `source` field: it does not say whether the data came from the twin or a real
band. a receiver has to know that from how it was set up (for example, a separate URL for test
runs). the heart-rate, steps, SpO2, HRV and temperature series are not sent by the webhook; they come
from the SDK, the CLI or the MCP server.

`tests/test_wellness_schema.py` validates the samples and runs both webhook sample payloads through
this mapping, so the two stay consistent.

## rules every integration follows

1. **never invent protocol bytes.** command ids, layouts, checksums and UUIDs come only from the
   spec. use the SDK, the python codec, or a port generated from the spec.
2. **say what is simulated and what is unknown.** show `source` and `confidence` to whoever needs
   to trust the number.
3. **do not change your existing login or data model** to fit the band. add to them.
4. **wellness only**: heart rate, HRV, SpO2, steps, sleep, temperature, battery, find device and
   time sync.
5. **no secrets in the repo or in a brand file**, and no personal data in test fixtures.
