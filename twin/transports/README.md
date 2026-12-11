# twin/transports

how an app reaches the twin. a `Transport` only moves bytes; the `TwinHost` owns the engine,
fault injection and recordings, so a new transport needs no change in `moq1.core`.

everything the twin serves is **simulated**. only a few commands are verified on a real band and ring so far.

## classes

- `Transport` (`base.py`): abstract, `name`, `async start(host)`, `async stop()`.
- `TwinHost` (`base.py`): runs the `Twin`, a `FaultyLink` and an optional `RecordingPlayer` on a
  real-time tick loop (asyncio, 50 ms). transports call `write`, `read`, `add_notify_listener`,
  `add_link_listener`; the panel and later the MCP server call `set_field`, `fault`, `play` and
  subscribe to published events.
- `WebSocketTransport` (`websocket.py`): one server, default `127.0.0.1:4242`.
- `BumbleNetsimTransport` (`bumble_netsim.py`): the twin as a BLE peripheral inside the android
  emulator, see "android emulator (bumble and netsim)" below.

## run it

```sh
uv run moq1 twin band-qc-01            # panel at http://127.0.0.1:4242/
uv run moq1 twin band-qc-01 --json     # {"panel": ..., "ble": ..., "device": ...}
```

options: `--host`, `--port` (0 picks a free port), `--seed` (history generator).

## paths

| path | what |
|---|---|
| `GET /` | the control panel (one static HTML file, no network needed). |
| `/ble` (websocket) | GATT over websocket: the exact BLE bytes. |
| `/control` (websocket) | panel and tool control: state, log and fault events. |

## `/ble`

JSON text frames. the `char` value is the characteristic UUID from the spec.

client to twin:

```json
{"op": "write", "char": "<uuid>", "hex": "03 00 00 ..."}
{"op": "read", "char": "<uuid>"}
{"op": "subscribe", "char": "<uuid>"}
```

twin to client:

```json
{"op": "notify", "char": "<uuid>", "hex": "03 40 00 ..."}
{"op": "read", "char": "<uuid>", "hex": "56 31 2E 30 2E 30"}
{"op": "link", "up": true, "reason": ""}
{"op": "subscribed", "char": "<uuid>"}
{"op": "error", "message": "..."}
```

- notifications are sent only for subscribed characteristics, as on a real device.
- the `hex` fields are exactly the bytes a real central would write or receive. whitespace in
  incoming hex is ignored.
- a **binary frame** from the client is a write to the main command (UART) write characteristic.
  from the first binary frame on, that connection gets the UART notifications as **binary frames
  only** (no JSON `notify` for that characteristic, no subscribe step). notifications of other
  characteristics (for example the big-data one) still arrive as JSON `notify` frames if the
  client subscribed to them. mixing binary writes and JSON `subscribe` on the UART characteristic
  is not supported: pick one style per connection.
- bad input never closes the socket: a malformed message (not JSON, not an object, `NaN` or
  `Infinity`, unknown op, bad hex, a write the engine refuses) gets `{"op":"error",...}` and the
  connection carries on.
- on connect the twin sends `{"op":"link", ...}` with the current link state.
- when the link drops (a `disconnect` fault, a reboot command, or a charging edge case) the twin
  sends `{"op":"link","up":false,"reason":...}` and then closes the socket with code 1001 and the
  reason. the twin reconnects by itself; open a new `/ble` socket to continue.
- big-data answers (variable length) arrive as several notifications of at most `mtu - 3` bytes
  (default MTU 23, so 20 bytes). the client appends them until the length in the header is
  reached (`moq1.core.reassemble` does this).

## `/control`

server to client, JSON text frames:

```json
{"type": "state", "device": "band-qc-01", "simulated": true, "link_up": true,
 "heart_rate": 72, "hrv": 45, "spo2": 97, "steps": 0, "calories": 0, "distance": 0,
 "battery": 85, "charging": false, "worn": true, "sleep_stage": null, "live": ["heart_rate"],
 "faults": ["packet_loss"], "locked": ["battery"], "recording": null, "recordings": ["resting"],
 "firmware": "...", "hardware": "..."}
{"type": "log", "record": {"ts": "...", "direction": "in|out|read|fault", "char_uuid": "...",
 "hex": "...", "command": "battery", "kind": "request", "summary": "battery request ",
 "unknown_fields": ["reboot"], "note": null}}
{"type": "fault", "name": "disconnect", "on": true, "params": {}}
{"type": "event", "kind": "find_device|blink|link_dropped|link_up", "detail": {}}
{"type": "error", "message": "..."}
{"type": "recording_notes", "notes": {"injected-note": "free text from the recording header"}}
```

`recording_notes` maps a recording name to its optional header `note`. it is sent once on connect,
only when some recording has a note. the values are free text from a file, so treat them as
untrusted data (the MCP server wraps them). clients may ignore message types they do not know.

on connect the server sends one `state` and the last 100 `log` records. `unknown_fields` lists the
spec items with `confidence: unknown` that the packet relied on.

client to server:

```json
{"type": "set", "field": "heart_rate", "value": 120}
{"type": "fault", "name": "low_battery", "on": true}
{"type": "fault", "name": "packet_loss", "on": true, "params": {"p": 0.3}}
{"type": "recording", "name": "workout"}
{"type": "recording", "name": "sleep-night", "speed": 60, "loop": true}
{"type": "recording", "name": null}
```

- `set` fields: `heart_rate`, `hrv`, `spo2`, `battery`, `steps`, `calories`, `distance`,
  `charging`, `worn`. a field held by an active fault (`locked`) is refused until the fault is
  cleared.
- `fault` names: `disconnect`, `low_battery`, `not_worn`, `charging`, `packet_loss`, `latency`,
  `mtu` (needs `params.mtu`, from the smallest MTU that carries one 16-byte packet, 19, up to 517).
  parameters are validated: numbers must be finite and non-negative, probabilities 0 to 1, and
  unknown parameter names are refused. `on: false` clears it. `disconnect` with `on: true` drops the link
  once; with `params.rate_per_min` it sets a random rate instead.
- `recording`: plays one of the synthetic recordings; `null` stops playback. `speed` multiplies
  recorded time.
- anything invalid answers `{"type":"error","message":...}` and changes nothing.

## android emulator (bumble and netsim)

the twin can show up as a real BLE peripheral inside the android emulator, so an app running there
scans, connects, subscribes and writes exactly as it would with a band. setup of the emulator:
[docs/android-emulator.md](../../docs/android-emulator.md).

```sh
uv run --extra android moq1 twin band-qc-01 --android
uvx --from ".[android]" moq1 twin ring-qc-01 --android --json
```

- needs the optional `android` extra (google bumble with its grpc dependencies) and an android
  emulator that is already running with netsim. without the extra the command exits with code 2
  and the install hint; without a reachable netsim it exits with code 3 and says to start the
  emulator. the module itself imports without bumble.
- `--netsim SPEC` is a bumble transport spec (default `android-netsim`). the twin adds
  `name=<device id>` so netsim lists the chip by device id, unless the spec already has a name.
- it advertises like a real unit, with everything taken from the spec's `advertising` section:
  the flags, the 16-bit service of the device's category (band or ring) and manufacturer data
  (the company id, the listed prefix, 4 bytes derived from the device id and the last two bytes
  of the address). the 128-bit uart service is not advertised: it would not fit next to them in
  31 bytes, and real units do not advertise it either (it is there once connected). the scan
  response carries the local name `<device id> (simulated)`, cut to fit 31 bytes. the address is a
  random static address derived from the device id: stable across runs, and different for the
  band and the ring, so both can run at once.
- the GATT server has every service and characteristic of the merged spec. write characteristics
  accept write and write without response and go to `host.write`; notify characteristics are
  pushed to subscribed centrals only; read characteristics are answered by `host.read` (an ATT
  error while the simulated link is down). the host already chunks at the default MTU, which
  fits whatever the central negotiates.
- when the simulated link drops (a `disconnect` fault, a reboot command) the connected central is
  disconnected. advertising restarts by itself, so the app can reconnect. the websocket panel and
  the MCP server keep controlling the same twin.
- everything is simulated. only a few commands are verified on a real band and ring so far.

## writing another transport

subclass `Transport`, call `host.add_notify_listener` for outgoing packets, `host.write` for
incoming writes, `host.read` for GATT reads and `host.add_link_listener` to drop your connection
when the link drops. chunking at the MTU and fault injection already happen in the host.
