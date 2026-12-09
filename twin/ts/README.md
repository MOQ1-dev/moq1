# @moq1/twin: the device twin in typescript

the same simulated device as the python twin (`twin/core/`, `twin/transports/base.py`), written in
typescript so it can run in a browser or in node with no server. it reads the same merged device
specs (`platforms/` plus `devices/`, delivered by the generated SDK in `sdk/ts/`), answers the same
requests with the same bytes, writes the same packet-log text and drives the same fault, recording
and live-stream behaviour. nothing protocol-shaped is written here: command ids, layouts, checksums
and UUIDs come from the spec through `@moq1/sdk`.

it is a private package with sources only (like `sdk/ts`): `exports` points at `src/index.ts`, and
the SDK is found through a `paths` entry (`tsconfig.json`) and an alias (`vitest.config.ts`) that
both point at `../../sdk/ts/src/index.ts`. a package that uses the twin (an app, for example)
needs the same two entries for `@moq1/sdk`, plus one for `@moq1/twin` pointing at
`twin/ts/src/index.ts`, the way `apps/whitelabel-web/vite.config.ts` does for the SDK.

## parity with the python twin

the guarantee is: given the same spec, seed, start time, recordings and the same sequence of
inputs, the typescript twin produces the same output bytes, the same errors, the same published
events, the same snapshots and the same packet log (every `ts`, `hex`, `summary`, `note` and
`unknown_fields`) as the python twin.

it is proven, not assumed. `tools/twin_vectors.py` drives the real python `TwinHost` through
scripted scenarios under a fake clock and writes what happened to `test/vectors/`.
`test/parity.test.ts` replays only the stored inputs on this twin and compares every step. CI runs
`uv run python tools/twin_vectors.py --check` (the files must be what python produces today) and
then these tests, so neither side can drift. a change to the python twin that changes behaviour
shows up as a vector diff; a change here that differs from python fails the replay with the first
step that differs, its inputs, and what each twin gave.

the devices are discovered from the specs under `devices/`, so a new device spec gets vectors on
the next run, and `test/parity.test.ts` fails if a device of the SDK registry has none.

### regenerate the vectors

```sh
uv run python tools/twin_vectors.py            # write twin/ts/test/vectors/**/*.json
uv run python tools/twin_vectors.py --check    # exit 1 if a file differs, is missing or is extra
npm --prefix twin/ts ci
npm --prefix twin/ts run typecheck
npm --prefix twin/ts test
```

run the first command whenever the python twin, a spec, a recording or the generator changes, and
commit the result. the total is kept near 2 MB.

### vector format

each `<device>/<scenario>.json` is one timeline of one device. the file is plain JSON, written with
one step, one expectation and one log record per line so a change reads as a diff.

| key | meaning |
|---|---|
| `format` | `1`. |
| `device`, `scenario`, `seed` | the device id, a name, and the seed of the device history and of the fault link (`DeviceState.seeded(seed)`, `TwinHost(seed=seed)`). |
| `base` | naive local start time, `YYYY-MM-DDTHH:MM:SS`. the device clock is `base` plus the virtual time `t`. |
| `recordings` | names of the recordings the host knows (`devices/<category>/<id>/recordings/<name>.jsonl`). the test reads the text from the repo. |
| `log_columns` | column names of a `log` row. |
| `hexes` | every distinct packet text of the file once (upper-case bytes separated by single spaces). steps, outputs and log rows point at it by index. |
| `steps` | the inputs: `{t, op, ...}`, in order. |
| `expected` | one entry per step, what python produced. |
| `log` | the packet log at the end (all records; scenarios stay below the 5000-record cap). |

time. `t` is virtual seconds, a multiple of one millisecond and never going backwards. for a step
the replay sets the clock to `t`: the host's monotonic clock reads `t_ms / 1000` and the device's
wall clock reads `base + t_ms`. a host created at `t = 0` therefore has `now() == t`.

operations (`op`):

| `op` | inputs | calls |
|---|---|---|
| `write` | `char`, `h` | `host.write(char, bytes)`; `char` is a spec reference (`uart.write`) or, when the spec has no such characteristic, a raw UUID. |
| `read` | `char` | `host.read(char)`; the bytes come back in `ret`. |
| `pump` | | `host.pump()` |
| `set` | `field`, `value` | `host.set_field` / `setField` |
| `fault` | `name`, `on`, optional `params` | `host.fault` |
| `play` | `name` (or null), optional `speed`, `loop` | `host.play` |
| `control` | `msg` | `host.handle_control` / `handleControl` with the raw message |
| `config` | `key`, `value` | test hook: sets a field of the fault link's config, bypassing the host's checks. it exists to reach the fixed-packet MTU drop, which the host refuses to configure. |

expectation of a step (keys are left out when empty):

* `out`: the notifications delivered to listeners, `[characteristic, hex index]`.
* `ret`: the hex index of the bytes a `read` returned.
* `error`: `"<ErrorName>: <message>"`, with the message as python's `str(e)` (a `KeyError`'s message is
  the repr of its text).
* `ev`: what was published to subscribers, in order, in compact form: `["log", n]` (n log records;
  the records themselves are the rows of `log`, in order), `["state", changes]` (a snapshot: the
  first one whole, later ones only the keys that changed since the previous state event),
  `["fault", name, on, params]`, `["event", kind, detail]`.
* `snapshot`: `host.snapshot()` after the step, stored the same way (first whole, then changes). it
  is present after `set`, `fault`, `play`, `control` and `config` steps and after every tenth
  `pump`.

scenarios (per device): `history-<start>-seed<n>` (every request example of the spec and explicit
history queries at four start times: morning, just after midnight, just before midnight, first of
a month; seeds 0 and 1), `clock` (set_time, rollover, invalid dates), `live` (every measurement the
spec allows: start, pause, continue, stop, the spec's start-action aliases, not worn), `reports`
(battery and activity reports, `set` validation), `fault-*` (latency and jitter, MTU, packet loss,
disconnects, battery, not worn and charging, invalid parameters), `recording-<name>` (each
recording at several speeds, looping and not, to the end and past it), `reads`, `garbage` (bad
checksums, unknown commands, short and glued length-prefixed messages, refused writes, handler
rejections) and `fuzz` (a seeded random mix of all of it).

`random.json` holds outputs of python's `random.Random` for several seeds and `round.json` holds
`round()` results for tricky values; `test/py.test.ts` checks `PyRandom` and `pyRound` against them.

limits of the format. JSON cannot tell `5.0` from `5`, so no vector prints a whole-number float
inside an error message; floats the twin formats itself (`300.0`, `p=0.3`) are formatted by the
code that knows they are floats. times are multiples of a millisecond because the twin's wall time
is kept in milliseconds (python keeps microseconds).

### known blind spots

the comparison is JSON, which cannot tell `1` from `1.0`, so a place where python prints a
whole-number float and this twin prints an int would pass unnoticed; the code that formats floats
says so explicitly, and the vectors avoid whole-number floats inside error text. published log
events are checked against the final log (each `["log", n]` count, and the records of the log
events against the log rows) rather than stored a second time, so a record is verified once, in
the log. `Math.exp` may differ from python's by one bit; it only matters if a random draw lands
within about 1e-16 of the disconnect probability.

## API

```ts
import { createTwinHost } from "@moq1/twin";

const host = createTwinHost("band-qc-01", {
  seed: 0,                         // history and fault randomness; default 0 (like `moq1 twin`)
  recordings: { resting: jsonl },  // name -> JSONL text; default none
  // hostNow: () => naiveMs,       // default: local wall clock of this machine
  // monotonic: () => seconds,     // default: performance.now() / 1000
});
host.addNotifyListener(({ charUuid, data }) => { /* bytes the device sends */ });
host.subscribe((event) => { /* state | log | fault | event */ });
host.start();                      // ticks every 50 ms; host.stop() to end
host.write(host.uartWriteUuid(), bytes);
```

`createTwinHost(deviceId, opts?)` builds the merged spec with the SDK (`deviceSpec(id)`), a seeded
`DeviceState`, a `Twin` and a `TwinHost`. nothing runs until `start()` or `pump()`.

`TwinHost` (`src/host.ts`), the same operations as the python host:

* identity: `deviceId`, `twin`, `link`, `uartWriteUuid()`, `recordings()` (sorted names),
  `snapshot()`.
* time: `now()` (seconds since the host was created), `start(intervalMs = 50)`, `stop()`,
  `pump()` (one step; returns the notifications delivered).
* GATT-like: `write(charUuid, data)` (pumps afterwards), `read(charUuid)` (throws `HostError` when
  the link is down).
* control: `setField(name, value)`, `fault(name, on, params?)`, `play(name | null, speed?, loop?)`,
  `handleControl(message)`. bad requests throw `HostError`.
* listeners: `addNotifyListener` / `removeNotifyListener` (`Outgoing`: `{ charUuid, data }`),
  `addLinkListener` / `removeLinkListener` (`(up, reason)`), `subscribe` / `unsubscribe` and
  `publish` for `HostEvent`.

shapes (snake_case keys, as the python twin publishes them):

* `Snapshot`: `{ type: "state", device, simulated, link_up, heart_rate, hrv, spo2, steps, calories,
  distance, battery, charging, worn, sleep_stage, live, faults, locked, recording, recordings,
  firmware, hardware }`; `recording` is `null` or `{ name, finished, position_s, duration_s }`.
* `HostEvent`: a `Snapshot`, `{ type: "log", record }` (a packet-log record: `ts`, `direction`,
  `char_uuid`, `hex`, `command`, `kind`, `summary`, `unknown_fields`, `note`),
  `{ type: "fault", name, on, params }` or `{ type: "event", kind, detail }` (blink, find_device,
  link_dropped, link_up).

the loop started by `start()` catches an exception of a tick exactly as the python loop does: it
adds a `host_error` record (direction `fault`) to the packet log and carries on.

other exports: `Twin`, `DeviceState`, `DeviceClock`, `FaultyLink`, `FaultConfig`,
`RecordingPlayer`, `parseRecording`, `PacketLog`, `PacketRecord`, the handlers table `HANDLERS`,
the codec helpers in `codec-ext.ts` (edge-case values, array sizes, packet summaries) and the
python-semantics helpers below.

## python semantics that parity depends on

| where | what is ported |
|---|---|
| `src/py.ts` `PyRandom` | `random.Random`: MT19937 seeded by `init_by_array` from the 32-bit words of `abs(seed)`; `random()` from two draws (53 bits); `getrandbits(k)` for k up to 32 (more throws); `randint` through the rejection loop of `_randbelow`; `uniform`. ranges wider than 2**32 are not ported. |
| `src/py.ts` `pyRound` | `round(x)` half to even; `round(x, n)` rounds the exact binary value (`BigInt` arithmetic) half to even on an exact tie, so `round(33.25, 1)` is `33.2` and `round(2.675, 2)` is `2.67`. |
| `src/py.ts` text | `repr()` of floats (`300.0`, `1e-05`, `1e+16`), strings, bytes, lists, dicts and sets; `str()`; `format(x, "g")`; truthiness; `float()` of a control value; hex text as `data.hex(" ").upper()`. |
| `src/py.ts` integers | `floorDiv` and `pyMod` with python's sign rules. |
| `src/time.ts` naive time | the device clock is a number of milliseconds in which the UTC fields are the wall-clock fields; every date calculation uses UTC arithmetic (civil-date algorithms), so no time zone and no daylight-saving change can move a result. days are day numbers since 1970-01-01. `isoMs` is `isoformat(timespec="milliseconds")`. `datetimeError` reproduces the `ValueError` text of `datetime(...)`. |
| codec text | the SDK codec's error and warning messages use python's quoting (`'name'`) and hex style (`0x1f`), so the packet-log notes match; `sdk/ts/test/messages.test.ts` pins the wording. |
| fault logs | fault parameters are floats in the python twin except `mtu`, so the log text shows `latency_ms=300.0` and `mtu=100`. |

known differences (none is reachable through the vectors):

* the text of a JSON syntax error in a malformed recording is the javascript engine's, not python's.
* `random`'s `getrandbits(k)` with k above 32 and `randint` over ranges wider than 2**32 are not
  ported and throw.
* `Math.exp` in the random-disconnect probability can differ from the c library's `exp` in the last
  bit; this matters only if a random draw falls within 1e-16 of the probability.
* an exception that python would name differently (for example an `AttributeError` for a control
  message that is not an object) is not mirrored; the twin's inputs are JSON objects.

## layout

| path | what |
|---|---|
| `src/state.ts` | `DeviceState`, `DeviceClock`, slots, the seeded history, device profiles. |
| `src/engine.ts` | `Twin`, handlers, readers. |
| `src/faults.ts` | `FaultyLink`, `FaultConfig`. |
| `src/recordings.ts` | `parseRecording`, `RecordingPlayer`. |
| `src/packetlog.ts` | `PacketLog`, `PacketRecord`. |
| `src/host.ts` | `TwinHost`, `Snapshot`, `HostEvent`, `HostError`. |
| `src/codec-ext.ts` | twin-only helpers over the SDK codec and the spec. |
| `src/py.ts`, `src/time.ts` | python semantics, naive time. |
| `test/` | `parity.test.ts` (vectors), `py.test.ts`, `host.test.ts`, `sanity.test.ts`, `vectors/`. |
