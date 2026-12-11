# react native and flutter

read [README.md](README.md) first for the routes and the confidence caveat. everything the twin
returns is simulated, and only a few commands are verified on a real band and ring so far.

**third-party libraries are not tested by us.** both routes below need a bluetooth library from
outside this project. we name the idea, not a product, and we have not run MOQ1 through any of
them. choose one that is maintained and supports notifications and writes without response, and
check its licence and permissions yourself.

## react native

react native can in principle reuse the typescript SDK: its protocol code is plain typescript and
does not use browser-only or node-only APIs (see the note on `TextEncoder` below). the split is:

- **from MOQ1 (tested in a browser app and in node, not in react native):** `@moq1/sdk` for the protocol. it gives
  you the characteristic UUIDs from the spec, `codec.encode(...)` to build request bytes,
  `codec.decode(...)` for notifications, the multi-packet assembler and the big-data reassembler,
  `hasCapability(...)` to ask what a device can do, and `unknownFields` for confidence.
- **from a third-party library (yours to choose and test):** scanning, connecting, writing bytes
  to a characteristic, subscribing to notifications, permissions on both platforms.

steps:

1. add the SDK as a local dependency. the routes, and what does and does not work, are in
   [web.md](web.md), section 1. metro (react native's bundler) compiles typescript sources, but it
   does not follow a symlink outside your project by default: either copy or vendor the folder, or
   add the SDK folder to `watchFolders` in `metro.config.js` (not tried by us).
2. wrap the bluetooth library in a small adapter with three functions, `write(charUuid, bytes)`,
   `subscribe(charUuid, onBytes)` and `disconnect()`. pass bytes between that adapter and the SDK
   codec. no command byte appears in your code.
3. develop against the twin first. a react native app can open a websocket to the twin's `/ble`
   endpoint ([twin/transports/README.md](../../twin/transports/README.md)); on an android emulator
   use `adb reverse tcp:4242 tcp:4242` (see [android.md](android.md)); the ios simulator reaches
   `127.0.0.1` directly. a second adapter with the same three functions that talks to the twin
   lets the rest of the app stay the same for both. see `watchHeartRate` in [web.md](web.md) for
   the message flow.
4. mind the data model: map decoded values into the records your app already stores, adding fields
   for `source` and `confidence`, as described in [README.md](README.md).

the SDK's runtime uses `TextEncoder` and `TextDecoder` (for text fields), and the twin adapter uses
`WebSocket`. check that your react native version provides them, and add a polyfill if it does not.
we have not run the SDK in react native.

## flutter

there is no dart SDK and none is planned yet. flutter ports the protocol from the spec, in the
same way as any other language: [other-languages.md](other-languages.md) has the full steps.

in short:

1. treat `device.yaml` (with its platform file) as the source. convert the merged spec to a JSON
   asset at build time, or take it from `sdk/ts/src/generated/specs.ts`. the bytes stay in data.
2. write a small generic interpreter in dart (framing, checksum by name, field types, packet
   assembly, big-data reassembly), using [`sdk/ts/src/runtime/`](../../sdk/ts/src/runtime/) as the
   reference.
3. check it with the conformance vectors in `sdk/ts/src/generated/examples.ts`: the same bytes
   in, the same values out.
4. use a third-party bluetooth plugin for the radio, behind a small adapter
   (`write`, `subscribe`, `disconnect`), plus a twin adapter over websocket
   (`ws://127.0.0.1:4242/ble`) for development.
5. test with the twin and the MCP server ([docs/agents/mcp.md](../agents/mcp.md)), and cross-check
   your encoder with `uv run moq1 device send <command> --sim --json`.

if a dart port is worth sharing, it is a good candidate for a new SDK target in the generator
([sdk/README.md](../../sdk/README.md), "add another target" describes the shape).

## fast alternative for both

if you only need summaries (a workout, a night of sleep) in your app, you do not need the protocol
in your app at all: use the backend route in [backend.md](backend.md).
