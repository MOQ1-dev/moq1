# device SDK

one app, every device. the SDK is **generated from the specs** in `platforms/` and `devices/`.
an app built on it contains no protocol code: it asks the SDK what a device can do and the SDK
turns commands into bytes and bytes into values. add a device spec, regenerate, and the same app
works with the new device. your agent can use it the same way a person does.

right now there is one target, typescript, in [`ts/`](ts/). kotlin and swift come next.

## regenerate

```sh
uv run moq1 sdk              # write sdk/ts/src/generated/
uv run moq1 sdk --check      # exit 1 if a generated file is stale, missing or extra (CI runs this)
uv run moq1 sdk --json       # machine-readable (contract: docs/cli.md)
```

never edit `src/generated/` by hand: change a `device.yaml` (or `twin/sdkgen/capabilities.yaml`,
or the generator) and regenerate. every generated file starts with a `GENERATED` header.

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
`community`). **nothing is verified on a real band yet**, so today the best you will see is
`vendor-doc` (for example `live_heart_rate`, which also lists unknown fields); other capabilities
are `community`, and `hrv_history` shows `unknown` because its multi-packet block is. these levels
change as the spec is cross-checked: read them at run time with `deviceCapabilities`, do not
hard-code them.

each capability also carries `unknownFields`: the request and response fields it relies on whose
own confidence is `unknown`, as dotted paths (for example `steps_history.slot.calories`). a
capability can be `community` overall and still depend on an unknown field, so show both. a
capability whose spec bytes are missing comes out `available: false` with a `reason`
(temperature, for the band, has no commands in the spec). at run time, `decoded.unknownFields`
reports the same for a single packet. build your app so it can show this, and so it does not
break when a value changes after real-band verification.

## add a kotlin or swift target

the generator is target-pluggable. a target has two parts, both small because the protocol lives
in data:

1. **a renderer** in `twin/sdkgen/targets/`: subclass `Target` (`targets/base.py`), set `name`,
   `default_out` (e.g. `sdk/kotlin`) and `generated_dirs` (the folders the generator owns), and
   implement `render(model) -> {path: text}`. the neutral `SdkModel` (`twin/sdkgen/model.py`) holds
   the merged specs, the scan filter and identify rules, the capability map and the conformance
   vectors. register the class in `TARGETS` in `targets/__init__.py`; `moq1 sdk --target kotlin`
   and `--check` then work with no other change. render the same data the typescript target does:
   specs, registry, capabilities, vectors.
2. **a generic runtime** in that language, hand-written next to the generated folder. port
   `ts/src/runtime/` (about 800 lines): fixed and length-prefixed framing, checksum by algorithm
   name, the field types, packet-kind matching, subcommands, the multi-packet `Assembler` and the
   big-data `Reassembler`. keep the rule: no protocol constants in it.

then add a test that loads the vectors and checks that decoding gives the recorded values and
encoding gives the recorded bytes. when both runtimes pass the same vectors they agree with the
twin.

## gaps

- the generated specs are the full merged specs (descriptions, sources and examples included),
  which is large for a browser bundle. trimming is a later optimisation; the runtime needs only
  the structural fields.
- identify rules exist only when a source gives them. `band-qc-01` has none, so an app cannot
  tell it apart from other devices of the platform by name or hardware revision yet.
