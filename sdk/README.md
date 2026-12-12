# device SDK

one app, every device. the SDK is **generated from the specs** in `platforms/` and `devices/`.
an app built on it contains no protocol code: it asks the SDK what a device can do and the SDK
turns commands into bytes and bytes into values. add a device spec, regenerate, and the same app
works with the new device. your agent can use it the same way a person does.

there are two targets: typescript in [`ts/`](ts/) and kotlin (a jvm library) in
[`kotlin/`](kotlin/). swift comes next. both run the same golden vectors, in
[`vectors/examples.json`](vectors/examples.json), so they agree with each other and with the twin.

## regenerate

```sh
uv run moq1 sdk                  # write every target: ts, kotlin and the shared vectors file
uv run moq1 sdk --target kotlin  # one target (ts, kotlin or vectors)
uv run moq1 sdk --check          # exit 1 if a generated file is stale, missing or extra (CI runs this)
uv run moq1 sdk --json           # machine-readable (contract: docs/cli.md)
```

never edit a generated file by hand: change a `device.yaml` (or `twin/sdkgen/capabilities.yaml`,
or the generator) and regenerate. the generated files are `ts/src/generated/`,
`kotlin/src/main/resources/dev/moq1/sdk/` and `kotlin/src/main/kotlin/dev/moq1/sdk/generated/`, and
`vectors/examples.json`. every generated file that can hold a comment starts with a `GENERATED`
header; the json resources carry it as a `generated` key.

## layout (typescript)

| path | what | written by |
|---|---|---|
| `ts/src/generated/specs.ts` | merged spec of every device, and of every platform, as `as const` data | generator |
| `ts/src/generated/devices.ts` | device registry (`DeviceId`), per-platform scan filters, identify rules | generator |
| `ts/src/generated/capabilities.ts` | what each device can do (`CapabilityId`), with confidence and the reason when it cannot | generator |
| `ts/src/generated/commands.ts` | command names and request field types per device | generator |
| `ts/src/generated/examples.ts` | conformance vectors: every spec example with the values the python codec decodes from it | generator |
| `ts/src/runtime/` | generic spec interpreter: framing, checksums, every field type, multi-packet assembly, big-data reassembly | hand |
| `ts/src/registry.ts` | helpers over the generated data: typed codec per device, capability queries, identify, scan options | hand |
| `ts/test/` | conformance, checksum, assembly, reassembly, garbled input, "no protocol constants in the runtime" | hand |

the runtime holds **no protocol constants**: no command ids, UUIDs, offsets or magic bytes. every
one comes from the spec object you give it, and a test fails if a hex literal or UUID appears in
`src/runtime/`. it mirrors the semantics of the twin's python codec (`twin/core/codec.py`,
`twin/core/assembler.py`), and the conformance vectors make both sides prove they agree.

## use

```ts
import {
  createDeviceCodec, hasCapability, identifyDevice, requestDeviceOptions,
} from "@moq1/sdk";

// 1. find a device: filter and optional services come from the platform spec
const device = await navigator.bluetooth.requestDevice(requestDeviceOptions("qc-wireless"));

// 2. pick the spec: identify rules when a source gives them, otherwise let the user choose
const [match] = identifyDevice({ name: device.name, platform: "qc-wireless" });

// 3. ask what it can do, then talk to it
const id = match?.device ?? "band-qc-01";
const codec = createDeviceCodec(id);
if (hasCapability(id, "live_heart_rate")) {
  const write = codec.characteristic("uart.write");            // UUID from the spec
  const packet = codec.encode("realtime_start", { data_type: "heart_rate", action: "start" });
  // ... write `packet` to the characteristic with UUID `write.uuid`
}
// notifications: codec.decode(bytes, { char: "uart.notify" }) -> { command, kind, fields, warnings }
```

multi-packet answers (step and heart-rate history) go through `codec.assembler(command)`;
big-data answers (sleep, SpO2) arrive in notification-sized chunks and go through
`codec.reassembler()` first. see the tests for both.

## use it from another project

the package is private and not published. install it from a local path
(`npm install /path/to/moq1/sdk/ts`, or `"@moq1/sdk": "file:../moq1/sdk/ts"`). it ships typescript
sources (`exports` points at `src/index.ts`), so use it from a bundler or `tsx`. the routes, what
does not work and a typechecked example are in [docs/integrate/web.md](../docs/integrate/web.md).

## confidence

every capability carries a `confidence`: the lowest confidence among the spec entries it relies
on, that is its commands, their multi-packet blocks and every response packet kind, the
notification kinds it uses and the enum fields it names. the order is strict: `verified`,
`vendor-doc`, `community`, `unknown` (so the lowest of a `community` and a `vendor-doc` entry is
`community`). **only a few capabilities are verified on a real band and ring so far** (hardware day,
2026-12-11: for example `battery` on the band, `firmware_version`; a history capability such as
`sleep_history` shows `verified` because its request was answered and decoded, while its fields
were not checked one by one); most others
top out at `vendor-doc` (for example `live_heart_rate`, which also lists unknown fields), some are
`community`, and some show `unknown`. these levels
change as the spec is cross-checked: read them at run time with `deviceCapabilities`, do not
hard-code them.

each capability also carries `unknownFields`: the request and response fields it relies on whose
own confidence is `unknown`, as dotted paths (for example `steps_history.slot.calories`). a
capability can be `community` overall and still depend on an unknown field, so show both. a
capability whose spec bytes are missing comes out `available: false` with a `reason`
(temperature, for the band, has no commands in the spec). at run time, `decoded.unknownFields`
reports the same for a single packet. build your app so it can show this, and so it does not
break when a value changes after real-band verification.

## kotlin

a plain kotlin/jvm gradle library (`group dev.moq1`, project `sdk`, jvm 17 bytecode), so android
apps and jvm tests use the same code. it is the port of the typescript runtime, with the same
behaviour. the only dependency is `kotlinx-serialization-json` (json parsing, no compiler plugin).

| path | what | written by |
|---|---|---|
| `kotlin/src/main/resources/dev/moq1/sdk/specs.json` | merged spec of every device and platform | generator |
| `kotlin/src/main/resources/dev/moq1/sdk/registry.json` | device and platform info, scan filters, identify rules, capabilities, command and notification names | generator |
| `kotlin/src/main/kotlin/dev/moq1/sdk/generated/Generated.kt` | typed constants: `DeviceIds`, `PlatformIds`, `CapabilityIds`, `Commands`, `ReadCommands`, `Notifications` | generator |
| `kotlin/src/main/kotlin/dev/moq1/sdk/*.kt` | the generic runtime: framing, checksums, every field type, assembly, registry | hand |
| `kotlin/src/test/kotlin/` | the golden vectors, checksum, fields, assembly, reassembly, registry, garbled input, "no protocol constants" | hand |

the JVM limits one constant to 64 KB, which is why the specs are json resources and not kotlin
strings. like the typescript runtime, the kotlin one holds no protocol constants (a test fails if
a UUID or a byte written as hex text appears in its sources).

### include it

from an android app (or any gradle build) as a composite build, depending on the coordinates
`dev.moq1:sdk`:

```kotlin
// settings.gradle.kts
includeBuild("path/to/moq1/sdk/kotlin")

// build.gradle.kts of the module
dependencies { implementation("dev.moq1:sdk") }
```

run its tests with `gradle -p sdk/kotlin test` (gradle 9.9.2; there is no wrapper jar in the repo,
only `gradle/wrapper/gradle-wrapper.properties` so an IDE picks the version).

### use

```kotlin
import dev.moq1.sdk.*

val id = Moq1Sdk.identifyDevice(name = advertisedName, platformId = "qc-wireless")
    .firstOrNull()?.device ?: "band-qc-01"
val codec = Moq1Sdk.codec(id)
if (Moq1Sdk.hasCapability(id, "live_heart_rate")) {
    val write = codec.writeCharacteristic(codec.defaultFraming)       // UUIDs come from the spec
    val packet = codec.encodeRequest("realtime_start", mapOf("data_type" to "heart_rate", "action" to "start"))
    // ... write `packet` to the characteristic with UUID `write.uuid`
}
// bytes that arrived on a notify characteristic:
val decoded = codec.decodeFrom("uart.notify", bytes)   // command, kind, fields, warnings, unknownFields
```

the scan filter of a platform is `Moq1Sdk.scanFilter("qc-wireless")`: `services` are what the
device advertises, `optionalServices` the other services to read after connecting. multi-packet
answers go through `codec.assembler(command)` and big-data answers through `codec.reassembler()`,
as in typescript.

### api

- `object Moq1Sdk`: `deviceIds`, `platformIds`, `capabilityIds`, `deviceSpec(id)`,
  `platformSpec(id)`, `codec(deviceId)`, `capabilities(deviceId)`, `hasCapability(deviceId,
  capability)`, `availableCapabilities(deviceId)`, `platformOf(deviceId)`, `deviceInfo(deviceId)`,
  `platformInfo(platformId)`, `scanFilter(platformId)`, `commandNames`, `readCommandNames`,
  `notificationNames`, `identifyDevice(name, hardwareRevision = null, platformId = null)`. an
  unknown id throws `CodecError`.
- `class Codec(spec)`: `encodeRequest(command, fields = emptyMap())`, `encodeResponse(command,
  fields, kind = null)`, `decode(bytes, direction = Direction.RESPONSE, framing = null)`,
  `decodeFrom(characteristic, bytes, direction = null, framing = null)` (the characteristic picks
  framing and direction), `decodeRead(command, bytes)`, `characteristic(refOrUuid)`,
  `findCharacteristic`, `characteristicOf(command)`, `writeCharacteristic(framing)`,
  `notifyCharacteristic(framing)` (the one to subscribe to), `framing(name)`, `framingOf(command)`,
  `command(name)`, `fieldSpec`, `enumCode`, `assembler(command)`, `assemble(command, packets)`,
  `reassembler(framing = null)`, `reassemble(chunks)`.
- `data class Decoded(command, kind, fields, warnings, unknownFields, raw)`.
- errors: `CodecError`, with the subclasses `FramingError` (length, checksum, magic),
  `UnknownCommand` and `AssemblyError`.

### values

the same on the way in and out:

| spec type | kotlin value |
|---|---|
| `u8` `u16` `u24` `u32` `i8` `i16` `i32` `bcd` | `Long` (a `Double` when the field has a `scale`); any `Number` is accepted when encoding |
| `bool` | `Boolean` |
| `enum` | the name as `String` when the byte is listed, else the number as `Long` |
| `flags` | `List<String>` of bit names, sorted (an unnamed set bit is `bitN`) |
| `bytes` | `ByteArray` |
| `utf8` | `String` |
| `array` | `List<Any?>` of the item type |
| `records` | `List<Map<String, Any?>>` |

### confidence

the library does not change what is known: **only a few capabilities are verified on a real band
and ring so far (live heart rate is not)**. `Moq1Sdk.capabilities(id)` gives the lowest confidence behind each capability and the
unknown fields it relies on; `Decoded.unknownFields` does the same for one packet. read them at
run time and show them, do not hard-code them. the golden vectors prove the kotlin runtime agrees
with the twin's python codec, not with a real band.

## daily scores

both SDKs also carry the three daily scores, recovery, effort and rest (0-100, with a confidence
tier, "not possible from this data" when an input is missing): `dailyScores` and `SCORE_STRINGS`
in typescript, `Scores.daily` and `ScoreStrings` in kotlin (`dev.moq1.sdk.analytics`). they are
hand-written ports of the python reference in `twin/analytics/` and run the golden vectors in
[`vectors/scores.json`](vectors/scores.json) (written by `moq1 sdk`). estimates, not medical.
what they mean, their formulas and sources, and a beginner example: [docs/scores.md](../docs/scores.md).

## add another target (swift)

the generator is target-pluggable. a target has two parts, both small because the protocol lives
in data:

1. **a renderer** in `twin/sdkgen/targets/`: subclass `Target` (`targets/base.py`), set `name`,
   `default_out` (e.g. `sdk/swift`) and `generated_dirs` (the folders the generator owns), and
   implement `render(model) -> {path: text}`. the neutral `SdkModel` (`twin/sdkgen/model.py`) holds
   the merged specs, the scan filter and identify rules, the capability map and the conformance
   vectors. register the class in `TARGETS` in `targets/__init__.py`; `moq1 sdk --target swift`
   and `--check` then work with no other change (and plain `moq1 sdk` includes it). render the
   same data the other targets do: specs, registry, capabilities. `targets/kotlin.py` is the
   shortest example (json resources plus a constants file).
2. **a generic runtime** in that language, hand-written next to the generated folder. port
   `ts/src/runtime/` (about 800 lines): fixed and length-prefixed framing, checksum by algorithm
   name, the field types, packet-kind matching, subcommands, the multi-packet `Assembler` and the
   big-data `Reassembler`. keep the rule: no protocol constants in it.

then add a test that loads `vectors/examples.json` and checks that decoding gives the recorded
values and encoding gives the recorded bytes. when every runtime passes the same vectors they
agree with the twin.

## gaps

- the generated specs are the full merged specs (descriptions, sources and examples included),
  which is large for a browser bundle. trimming is a later optimisation; the runtime needs only
  the structural fields.
- identify rules exist only when a source gives them. `band-qc-01` has none, so an app cannot
  tell it apart from other devices of the platform by name or hardware revision yet.
