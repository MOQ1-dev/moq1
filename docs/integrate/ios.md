# ios (native): add the band to an existing app

**status: the swift SDK is planned. it is not shipped.** nothing in this page about the
swift API exists in the repository yet. read [README.md](README.md) first for the routes and the
confidence caveat.

## what exists today

- the protocol spec, as docs and as data: `devices/band/band-qc-01/device.yaml`, merged with
  `platforms/qc-wireless/platform.yaml`; docs in `protocol.txt`, `protocol.md` and `commands/*.md`.
- the SDK generator is target-pluggable, and the typescript target is the working reference
  ([sdk/README.md](../../sdk/README.md), section "add a kotlin or swift target").
- the twin, the MCP server and the CLI, which you can test against from your own mac.

## planned (not shipped): the swift SDK

the plan is a generated swift target, produced by `uv run moq1 sdk --target swift` from the same
specs, with a small hand-written runtime that carries **no protocol constants**. a sketch of the
intended shape, **planned and likely to change**:

```swift
// PLANNED, NOT SHIPPED: names and signatures may change.
let codec = try DeviceCodec(device: "band-qc-01")
if codec.hasCapability("live_heart_rate") {
    let packet = try codec.encode("realtime_start", ["data_type": "heart_rate", "action": "start"])
    // write `packet` to the characteristic UUID the spec names (codec.characteristic("uart.write"))
}
let decoded = try codec.decode(data, char: "uart.notify")   // command, kind, fields, unknownFields
```

conformance vectors would prove the swift runtime against the twin's python codec, as for the
typescript one. do not code against the sketch above.

## what to do today

pick one.

### a. backend route (least work, works now)

your ios app stays as it is. a service you run, or the white-label web app on a device whose browser
supports web bluetooth, reads the band and sends the data to your backend through the webhook or
the CSV and JSON export; your app reads it from your backend like any other data. see
[backend.md](backend.md). note that safari on ios does not offer web bluetooth, so for a phone-only
user this route needs a computer or an android device near the band. it suits summaries, not live
data in your own screens.

### b. port the protocol from the spec

if the band must talk to your app directly, port the protocol layer from data:

1. read the framing, checksum and characteristic definitions in `protocol.txt`, and the command
   pages for the commands you need (for example `realtime_start`, `battery`, `steps_history`,
   `sleep_history`).
2. use [`sdk/ts/src/runtime/`](../../sdk/ts/src/runtime/) as the reference implementation (about 800
   lines): fixed and length-prefixed framing, checksum by algorithm name, field types, the
   multi-packet assembler and the big-data reassembler.
3. load the protocol from `device.yaml` converted to JSON at build time (`uv run moq1 validate`
   checks the file; the python loader is `moq1.spec.load_device`), so the bytes live in data and
   not in your swift code. (the merged specs of every device are also in
   `sdk/ts/src/generated/specs.ts` as plain data.)
4. prove the port with the **conformance vectors** in `sdk/ts/src/generated/examples.ts`: every spec
   example with the values the python codec decodes from it. decoding must give the same values,
   encoding the same bytes.
5. test the whole path against the twin (below) before touching a band.

use core bluetooth for the radio part (add the bluetooth usage description to your `Info.plist`).

## test against the twin from ios

```sh
uv run --directory /path/to/moq1 moq1 twin band-qc-01
```

in the ios simulator, which shares your mac's network, your app can open `ws://127.0.0.1:4242/ble`
(for example with `URLSessionWebSocketTask`); the format is in
[twin/transports/README.md](../../twin/transports/README.md). the twin listens on loopback only, so
a physical iphone cannot reach it directly. this set-up is described from how the twin is built and
has not been run by us (app transport security may need a local-network exception in a debug
build).

use the MCP server ([docs/agents/mcp.md](../agents/mcp.md)) to inject faults and to read the packet
log. to store the data in healthkit, see [health-platforms.md](health-platforms.md).
