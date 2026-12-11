# android (native): add the band to an existing app

**status: the kotlin SDK exists in [`sdk/kotlin/`](../../sdk/kotlin/), as a jvm library.** it is
proven against the twin's python codec by the same golden vectors as the typescript SDK, but
**the SDK itself is not tested on a real band** (only a few spec commands are `verified` so far;
check each field's confidence). read [README.md](README.md) first for the routes and the confidence caveat.

## what exists today

- the protocol spec, as docs and as data: `devices/band/band-qc-01/device.yaml`, merged with
  `platforms/qc-wireless/platform.yaml`; docs in `protocol.txt`, `protocol.md` and `commands/*.md`.
- the kotlin SDK in [`sdk/kotlin/`](../../sdk/kotlin/), generated from the specs by `uv run moq1 sdk`
  (usage and the api: [sdk/README.md](../../sdk/README.md), section "kotlin").
- the twin, the MCP server and the CLI, which you can test against from your own machine.

## the kotlin SDK

a gradle library (`dev.moq1:sdk`, jvm 17 bytecode) with a small hand-written runtime (framing,
checksum, field types, packet assembly) that carries **no protocol constants**; the specs it reads
are json resources made by the generator. include it from your app as a composite build:

```kotlin
// settings.gradle.kts of your app
includeBuild("path/to/moq1/sdk/kotlin")

// app/build.gradle.kts
dependencies { implementation("dev.moq1:sdk") }
```

```kotlin
val codec = Moq1Sdk.codec("band-qc-01")
if (Moq1Sdk.hasCapability("band-qc-01", "live_heart_rate")) {
    val packet = codec.encodeRequest("realtime_start", mapOf("data_type" to "heart_rate", "action" to "start"))
    // write `packet` to codec.writeCharacteristic(codec.defaultFraming).uuid
}
val decoded = codec.decodeFrom("uart.notify", bytes)   // command, kind, fields, warnings, unknownFields
```

the radio part (scan, connect, write, subscribe) stays yours: use the android bluetooth LE APIs.
the SDK tells you which UUIDs to use and turns bytes into values.

### adding the SDK to an app you already have

two ways, both from a clone of this repository (the SDK is not published to a package registry):

1. **composite build (recommended).** keep the clone next to your app and point `includeBuild` at
   its `sdk/kotlin` folder, as above. gradle builds the SDK with your app and resolves
   `dev.moq1:sdk` to it; no copying and an update is a `git pull`. the path is relative to your
   `settings.gradle.kts`. your app's gradle must be able to read the SDK's jvm 17 bytecode (any
   current android gradle plugin can).
2. **copy the module.** copy `sdk/kotlin/` into your project as a gradle module
   (`include(":moq1-sdk")` in `settings.gradle.kts`, then `implementation(project(":moq1-sdk"))`).
   re-copy it after every `uv run moq1 sdk`, which regenerates it from the specs, and never edit
   the generated files by hand.

the SDK has one dependency, `kotlinx-serialization-json`. it makes no bluetooth or network calls
and holds no protocol constants: the bytes come from the spec data inside it. check the
`confidence` of each field you use (`Moq1Sdk.hasCapability` and the decoded `warnings` help);
only a few commands are verified on a real band and ring so far.

**bluetooth permissions in your manifest and at run time.** android 12 (API 31) and newer, which is
what a new app should target:

- `<uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />`
  to scan (the flag says you do not derive location from scans).
- `<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />` to connect.
- ask for both at run time, in one request, before the first scan: they are "nearby devices" to the
  user. if the user refuses, stay off the radio and say why; do not loop the prompt.
- below android 12 the old `BLUETOOTH`, `BLUETOOTH_ADMIN` and a location permission apply; the
  white-label app targets android 12 and newer and does not support them.
- check that bluetooth is on (`BluetoothAdapter.isEnabled`) and handle a refused or revoked
  permission by falling back to the twin.

[apps/whitelabel-android](../../apps/whitelabel-android/README.md) is a working reference for all of
this (scan, permission notice, fallback to the twin).

## if you have no app yet: generate one

if you are not adding the band to an existing app, you do not need this page: a `moq1.app.json`
from the studio becomes a ready android project with `uv run moq1 app new --from moq1.app.json
--platform android`. the step-by-step route, with what only a person can do, is
[docs/agents/android.md](../agents/android.md).

## other routes

pick one.

### a. backend route (least work, works now)

your android app stays as it is. the white-label web app (chrome on android supports web
bluetooth) or a service you run reads the band and sends the data to your backend through the
webhook or the CSV and JSON export; your app then reads it from your backend like any other data.
see [backend.md](backend.md). good for sleep and workout summaries; it is not live data inside
your own screens.

### b. port the protocol from the spec (only if you cannot use the kotlin SDK)

if the band must talk to your app directly and you cannot use the library above, port the
protocol layer yourself, from data, not from memory:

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
4. prove the port with the **conformance vectors**: `sdk/vectors/examples.json` holds every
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
set-up is described from how the twin is built and has not been run by us. to test the real BLE
path without hardware, the twin can also be a BLE peripheral inside the android emulator: see
[docs/android-emulator.md](../android-emulator.md).

use the MCP server ([docs/agents/mcp.md](../agents/mcp.md)) to inject faults and to read the packet
log.
