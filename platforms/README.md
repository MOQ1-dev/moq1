# spec format (platforms and devices)

a **platform** (`platforms/<platform>/platform.yaml`) describes a protocol family: GATT services,
framing, checksum and the commands every device of the family shares. a **device**
(`devices/<category>/<device-id>/device.yaml`) says `extends: <platform>` and adds or overrides
only what differs, plus its metadata. tools always work on the **merged** spec
(`moq1.spec.load_device`). the JSON schema is `twin/spec/device.schema.json`; `moq1 validate`
checks the schema and the rules below.

## top level

| key | platform | device | meaning |
|---|---|---|---|
| `schema_version` | required | required | `1` |
| `kind` | `platform` | `device` | |
| `id` | required | required | lowercase slug; must match the folder name |
| `name`, `summary` | required | required | plain text |
| `extends` | no | required | platform id |
| `category` | no | required | `band`, `ring`, `glasses`, ... ; must match the parent folder |
| `maker` | no | required | anonymised maker id, e.g. `maker-a`; real maker names are not used in public files |
| `status` | no | required | `twin-only`, `verified` or `orderable` (feeds `CATALOG.md`) |
| `sensors` | no | optional | list of `{name, kind, part, description, confidence, source}` |
| `features` | no | optional | wellness feature slugs (`time-sync`, `battery`, `heart-rate`, ...) |
| `identify` | no | optional | `{name_prefixes, hardware_revision_prefixes, confidence, source}`: how an app tells this device from others of its platform (used by `moq1 sdk`). only when a source gives the values; never guessed |
| `sources` | required | optional | map of source id to `{kind, title, url, license, private}`; `kind` is `community`, `vendor-doc` or `verification` |
| `gatt.services` | required | optional | services with `characteristics`, each with `name`, `uuid`, `role` (`write`, `notify`, `read`) |
| `default_framing`, `framings` | required | optional | see framing |
| `commands`, `notifications` | required | optional | see commands |
| `edge_cases` | optional | optional | `{when, behaviour, confidence, source}` |
| `gaps` | optional | optional | `{topic, missing, source}`: what we know is missing; nothing is guessed |
| `remove` | no | optional | `{commands: [names], notifications: [names]}` dropped from the platform |
| `verified` | no | written by tool | list of `{target, date, report}`; see "the `verified` block" |

## confidence and source

every service, characteristic, framing, checksum, command, field, packet kind, multi-packet
description and edge case carries `confidence` and `source`.

- `confidence`: `verified` (proven on the real device) > `vendor-doc` / `community` > `unknown`.
- `source`: list of keys from `sources`. `verified` requires at least one source of kind
  `verification`.
- when sources disagree and nothing breaks the tie, the value is `unknown` and the field's
  `description` says what each side claims. `SOURCES.md` records the conflict.

## the `verified` block

only `moq1 device verify` writes this (device specs only, never platforms). it is the last thing
in `device.yaml`, after the exact marker line
`# --- verified: written by moq1 device verify; do not edit by hand ---`; everything above the
marker is yours and is never touched.

```yaml
verified:
  - target: "command:battery"
    date: "2026-12-12"
    report: "devices/band/band-qc-01/verification/2026-12-12-101500.md"
```

`target` names one thing the report proved on the real device. grammar:

| target | names |
|---|---|
| `command:<name>` | a command or notification |
| `field:<command>.<request or response>[.<packet kind>].<field>` | a field (the packet kind is needed for multi-packet answers) |
| `service:<name>`, `char:<service>.<char>` | a GATT service or characteristic |
| `framing:<name>`, `checksum:<framing>` | a framing, or its checksum rule |

when the spec is loaded (after merging with the platform), every target that resolves gets
`confidence: verified` and a source `verification-<date>` of kind `verification` (title "moq1
device verify on the real device, <date>", `url` the report). the raw file is not otherwise
edited. a target that does not resolve is a `moq1 validate` issue. fields whose confidence is
`unknown` are never upgraded by a run, only listed in the report as observed. a run with `--sim`
or `--dry-run` never writes the block.

## framing

`framings` maps a name to a framing; commands use `default_framing` unless they set `framing`.

- `kind: fixed`: `packet_length`, `command_offset`, `payload {offset, length}`, `padding`,
  `byte_order` (`little` or `big`, default for multi-byte fields), `write` and `notify`
  (`service.characteristic`), `checksum {algorithm, offset, covers [first, last]}`.
  algorithms: `sum8` (sum of the covered bytes, low 8 bits) or `unknown`.
- `kind: length-prefixed` (variable size, reassembled from several notifications): `magic`,
  `header` (list of fields), `length_field`, `header_length`, `write`, `notify`, `checksum`.

## commands and notifications

```yaml
- name: battery            # snake_case, unique among commands
  id: 0x03                 # command byte
  subcommand: {offset: 1, value: 0x27}   # optional: same id, told apart by one byte
  framing: packet16        # optional
  transport: packet        # or gatt-read (value read from a characteristic, no framing)
  characteristic: device_information.firmware_revision   # gatt-read only
  summary: ...
  direction: app-to-device # notifications are device-to-app
  request: {fields: [...]}
  response:
    none: true             # no answer; or:
    stream: true           # answers keep coming until stopped
    fields: [...]          # single-packet answer; or:
    packets: [...]         # multi-packet answer: packet kinds, see below
    multi_packet: {mode: sequence, description, index_field, count_field, end_condition}
  examples: [{name, request: "hex", response: ["hex", ...], note, derived, source}]
  edge_cases: [...]
  confidence: community
  source: [community-client]
```

a **field**: `name`, `offset` (byte index in the packet, or in the reassembled payload for
length-prefixed framings), `type`, plus optional `unit`, `range [min, max]`, `scale`, `const`,
`values` (enum), `bits` (flags), `endian`, `description`, and required `confidence` and `source`.

types: `u8 u16 u24 u32 i8 i16 i32` (byte order from the framing unless `endian`), `bcd` (one
byte, two decimal digits), `bool` (one byte, 0 or 1), `enum` (one byte, `values` map), `flags`
(one byte, `bits` map of bit index to name), `bytes` / `utf8` (`length` required, or to the end),
`array` (`item` scalar type, `count` or `count_from: <field>`), `records` (repeating group with
its own `fields` at relative offsets; `record_size`, or `record_size_from` (a field of the same
record) + `record_size_adjust`; how many records: `count`, `count_from` (an earlier field),
`length_from` (an earlier field holding a byte length) + `length_adjust`, or none = to the end of
the payload).

a **packet kind** (multi-packet answers): `kind`, `match` (`{offset, equals}` or
`{default: true}`), `fields`, `confidence`, `source`. exactly one kind per answer may be the
default.

## rules checked by `moq1 validate` (beyond the JSON schema)

1. every `source` key exists in `sources`; `verified` cites a `verification` source.
2. command names are unique; `(id, subcommand)` pairs are unique per framing.
3. fields fit inside the payload, do not overlap within a packet, and `range` fits the type.
4. every packet command has at least one example. every example decodes: right length, right
   command byte, valid checksum (`sum8`), consts match, enum values known, ranges respected.
5. `extends` resolves; `id` and `category` match the folder.
6. every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.
7. every `verified` target resolves to something in the merged spec.
