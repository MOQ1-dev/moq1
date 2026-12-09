# android (native): add the band to an existing app

**status: the kotlin SDK is planned. it is not shipped.** nothing in this page about
the kotlin API exists in the repository yet. read [README.md](README.md) first for the routes and
the confidence caveat.

## what exists today

- the protocol spec, as docs and as data: `devices/band/band-qc-01/device.yaml`, merged with
  `platforms/qc-wireless/platform.yaml`; docs in `protocol.txt`, `protocol.md` and `commands/*.md`.
- the SDK generator is target-pluggable, and the typescript target is the working reference
  ([sdk/README.md](../../sdk/README.md), section "add a kotlin or swift target").
- the twin, the MCP server and the CLI, which you can test against from your own machine.

## planned (not shipped): the kotlin SDK

the plan is a generated kotlin target next to `sdk/ts/`, produced by `uv run moq1 sdk --target
kotlin` from the same specs, with a small hand-written runtime (framing, checksum, field types,
packet assembly) that carries **no protocol constants**, like the typescript one. a sketch of the
intended shape, **planned and likely to change**:

```kotlin
// PLANNED, NOT SHIPPED: names and signatures may change.
val codec = DeviceCodec.create("band-qc-01")
if (codec.hasCapability("live_heart_rate")) {
    val packet = codec.encode("realtime_start", mapOf("data_type" to "heart_rate", "action" to "start"))
    // write `packet` to the characteristic UUID the spec names (codec.characteristic("uart.write"))
}
val decoded = codec.decode(bytes, char = "uart.notify")   // command, kind, fields, unknownFields
```

it would also come with conformance vectors, so a kotlin runtime is proven against the twin's
python codec the same way the typescript one is. do not code against the sketch above.

## what to do today

pick one.

### a. backend route (least work, works now)

your android app stays as it is. the white-label web app (chrome on android supports web
bluetooth) or a service you run reads the band and sends the data to your backend through the
webhook or the CSV and JSON export; your app then reads it from your backend like any other data.
see [backend.md](backend.md). good for sleep and workout summaries; it is not live data inside
your own screens.

### b. port the protocol from the spec

if the band must talk to your app directly, port the protocol layer yourself, from data, not from
memory:

1. read the platform framing, checksum and characteristic definitions in `protocol.txt`, and the
   command pages for the commands you need (for example `realtime_start`, `battery`,
   `steps_history`, `sleep_history`).
2. use [`sdk/ts/src/runtime/`](../../sdk/ts/src/runtime/) as the reference implementation (about 800
   lines): fixed and length-prefixed framing, checksum by algorithm name, field types, the
   multi-packet assembler and the big-data reassembler.
3. load the protocol from `device.yaml` converted to JSON at build time (`uv run moq1 validate`
   checks the file; the python loader is `moq1.spec.load_device`), so the bytes live in data and
   not in your kotlin code. (the merged specs of every device are also in
   `sdk/ts/src/generated/specs.ts` as plain data.)
4. prove the port with the **conformance vectors**: `sdk/ts/src/generated/examples.ts` holds every
   spec example with the values the python codec decodes from it. your decoder must give the same
   values and your encoder the same bytes.
5. test the whole path against the twin (below) before touching a band.

use the android bluetooth LE APIs (or a library you choose) for the radio part; we do not test
third-party libraries. mind the usual android bluetooth permissions.

## test against the twin from android

```sh
uv run --directory /path/to/moq1 moq1 twin band-qc-01
adb reverse tcp:4242 tcp:4242
```

your app then opens `ws://127.0.0.1:4242/ble` (the format is in
[twin/transports/README.md](../../twin/transports/README.md)). the twin accepts only loopback host
names, which is why `adb reverse` is used instead of the emulator's `10.0.2.2` address. this
set-up is described from how the twin is built and has not been run by us. a BLE-level twin for the
android emulator is planned.

use the MCP server ([docs/agents/mcp.md](../agents/mcp.md)) to inject faults and to read the packet
log.
