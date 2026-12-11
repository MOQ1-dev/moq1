# sources for band-qc-01

where every fact in the band-qc-01 spec (`device.yaml`, merged with
`platforms/qc-wireless/platform.yaml`) comes from. source ids match the `sources:` keys in the
specs. written in our own words; nothing here is copied from the maker's material.

only what the hardware day of 2026-12-11 proved is `verified` (see [verification/](verification/)); everything else still needs a real unit and the real-device bridge (`moq1 device verify`).

## the sources

| id | kind | what it is | what we took from it |
|---|---|---|---|
| `community-client` | community | [colmi_r02_client](https://github.com/tahnok/colmi_r02_client), an open-source python client for rings of the same protocol family (MIT). | framing, checksum, main UUIDs, device information characteristics, and byte layouts for set time, battery, blink, reboot, live measurements, step history, heart-rate log and heart-rate settings. several complete hex examples from its docstrings. |
| `community-api-notes` | community | [community BLE API notes](https://colmi.puxtril.com), a reference of command ids and structures. license not stated. | command id list, live-measurement data types and actions, the big-data channel and its UUIDs, settings layout, device-report types. |
| `community-gadgetbridge` | community | [gadgetbridge](https://github.com/Freeyourgadget/Gadgetbridge) support for this protocol family (AGPL-3.0; read via its github mirror). | command constants, big-data request and reassembly, sleep and SpO2 history layouts, HRV history, device reports (battery, live activity), find device, error codes on live answers, sync order after connecting. facts only; no code copied. |
| `vendor-sdk-ios` | vendor-doc | the SDK platform vendor's ios SDK guide and headers. private copy, not redistributed. | meaning of features and enums (feature flags returned by set time, live heart-rate start/stop/hold, measurement error kinds, device-report type numbers), units and ranges. no byte layouts. |
| `vendor-sdk-android` | vendor-doc | the SDK platform vendor's android SDK guide and sample app. private copy, not redistributed. | units, ranges and history depths; layouts of two device reports (battery, live activity) that match the community sources byte for byte; firmware and hardware version read from the standard device information characteristics. |
| `vendor-sdk-android-code` | vendor-doc | the SDK platform vendor's android SDK package. private copy, not redistributed. written for the vendor's rings. | command ids, request bytes, answer offsets, byte order, the big-data header and its CRC-16/MODBUS check, sleep and SpO2 record layouts. facts only; no vendor code or text included. |
| `vendor-user-manual` | vendor-doc | the band maker's multi-language user manual. private copy. | charging (magnetic USB cable, red light while charging, green when full), bluetooth 5.0, phone OS minimums. |
| `vendor-catalogue` | vendor-doc | the band maker's product catalogue, page for this band. private copy. | bluetooth SoC, PPG sensor, 6-axis motion sensor, water rating and battery-life claim (see `hardware.md`). |

provenance: the protocol is documented from the cited community projects and the maker's private
SDK material, read for facts and written in our own words; no vendor code or text is included or
redistributed. testing against a real unit's bluetooth traffic comes next (`moq1 device verify`).

how the maker's material was used: a read-only helper opened it and reported facts in its own
words to private notes (never committed). the maker's guides describe an SDK API, not the bytes
on the wire, so they mostly confirm what fields **mean**. the maker's android SDK package does
give bytes, and every fact it confirms is marked `vendor-doc` with a `vendor_ref` in the spec
saying where (guide page and section, or the role of the SDK part; vendor names left out). where
the maker's material disagrees with the spec, the spec keeps its value and records the maker's in
a `conflict:` block, to be settled when a real band is checked.

## what each source covers

| feature | community bytes | vendor docs | notes |
|---|---|---|---|
| framing (16 bytes, sum8 checksum) | all three agree | not stated | |
| main UUIDs (`6e40fff0`, `6e400002`, `6e400003`) | all three agree | names only, no values | |
| big-data UUIDs (`de5bf728`, `de5bf72a`, `de5bf729`) | API notes, gadgetbridge | not stated | |
| set time (0x01) | client, gadgetbridge | feature flags in the answer agree | time zone and byte 7 disputed |
| battery (0x03) | all three | android 0-100, ios 0-8 | |
| firmware / hardware version | client (device information 0x2A26 / 0x2A27) | android reads the same characteristics | |
| find device (0x50) | API notes, gadgetbridge | API exists, no bytes | |
| live HR / SpO2 / HRV (0x69, 0x6A, 0x1E) | client, API notes, gadgetbridge | start / stop / hold enum, "not worn" error | |
| step history (0x43) | client, gadgetbridge | 96 slots of 15 minutes, first and last slot agree | API notes describe a different single-packet layout |
| heart-rate log (0x15) | client, gadgetbridge, API notes | 5-minute points, local-time timestamp | |
| HRV history (0x39) | gadgetbridge, API notes | day offset 0-6, one value per 30 minutes | value scale disputed |
| SpO2 history (big data 0x2A) | gadgetbridge, API notes | 24 hourly min/max pairs (agrees) | |
| sleep history (big data 0x27) | gadgetbridge, API notes | sleep stage list per day | stage codes 1 and 5 disputed |
| device reports (0x73) | gadgetbridge, API notes | report type numbers agree with gadgetbridge | |
| temperature | **none** | API, units (tenths of a degree), report type 5 | no bytes anywhere: recorded as a gap |

## conflicts, side by side

what we chose before the cross-check against the maker's android code. many rows were settled by
that code since: the big-data check is CRC-16/MODBUS and its length little-endian; set time is
local wall-clock time and byte 7 a language code; 0x08 is reboot; the live start action is 0
(heart rate) or 0x25 (other types) in the maker's app; HRV history's request is the day offset
and its first answer packet carries the day offset at byte 2; SpO2 blocks start with the day
offset. what is still open, maker against spec, is in the `conflict:` blocks of the spec;
current confidences are in the spec and the generated docs. a value is `unknown` when sources of
equal standing disagree and nothing breaks the tie (a standing rule of this repository).

| topic | one side | other side | chosen | confidence |
|---|---|---|---|---|
| set time: clock | client sends UTC | gadgetbridge sends local wall-clock time | twin stores what it receives | unknown |
| set time: byte 7 | client sends 1 ("english") | gadgetbridge sends 0; API notes call it unused | 1, as the client sends | unknown |
| battery scale | community and vendor android: 0-100 | vendor ios guide: 0-8 | 0-100 | community |
| charging flag | gadgetbridge: equals 1 | client: any non-zero | twin sends 1 | community (tie-break: all sources agree 0 = not charging and 1 = charging; they differ only on values above 1, which no source has seen) |
| live HR start | client and API notes: data type + action (1 start ... 4 stop) | gadgetbridge: data type then 0 | data type + action; twin also treats 0 as start | community (0 = start: unknown) |
| live HR keep-alive (0x1E) | API notes: value 3; vendor enum "hold" = 3 | client sends the character "3" (0x33) | 3; twin also accepts 0x33 | community |
| step history layout | client, gadgetbridge: header + indexed slot packets | API notes: one packet, other offsets | client / gadgetbridge layout | community |
| step calories | client multiplies by 10 when a header flag is set | gadgetbridge ignores the flag | raw value, flag documented | unknown |
| heart-rate log request time | gadgetbridge, API notes, vendor android: local midnight as epoch seconds | client: UTC midnight | local midnight | community |
| 0x08 meaning | client: reboot | gadgetbridge: power off | named `reboot`; twin drops the link and returns | unknown |
| HRV history request | gadgetbridge: day offset as 4 little-endian bytes at 1-4; vendor android: a day offset 0-6 | API notes: byte 1 is a packet index | day offset (gadgetbridge width) | community |
| HRV value scale | gadgetbridge: milliseconds | vendor android: divide by 10 | raw value, both readings documented | unknown |
| big-data request bytes | gadgetbridge: length 1, check field, one 0xFF payload byte | API notes: length 0, check field 0xFFFF | gadgetbridge form; twin accepts both | unknown |
| big-data check field | neither source states the algorithm; gadgetbridge never checks it | | algorithm unknown | unknown |
| big-data length byte order | inferred little-endian from gadgetbridge's code | not stated anywhere | little-endian | unknown |
| live-activity calories scale | gadgetbridge divides by 10 | vendor android gives the offsets, no scale | 0.1 kcal, described as gadgetbridge-only | community (offsets agree) |
| SpO2 history block start | gadgetbridge: day offset at byte 6 | API notes: one extra unknown byte first | gadgetbridge layout (the vendor android guide confirms only the 24 min/max pairs) | unknown |
| sleep stage 1 | API notes: error; vendor ios: awake; vendor android: taken off | gadgetbridge: not used | not named | unknown |
| sleep stage 5 | gadgetbridge, API notes, vendor android: awake | vendor ios: not worn | awake | community |
| sleep stage 4 | gadgetbridge, vendor ios: REM | API notes: absent | REM | community |
| device report types | gadgetbridge and vendor: 0x01 HR, 0x03 SpO2, 0x04 steps, 0x0C battery, 0x12 live activity | API notes: a shorter, partly different list | gadgetbridge / vendor list | community |
| blink id | client (github main and its pypi release): 0x10 | API notes: 0x0F | 0x10, as the working client sends | unknown |
| live start action byte | client main and API notes: 1 = start | older client release sends 0 (HR) and 0x25 (SpO2); gadgetbridge sends 0 | 1; twin treats 0 as start (edge case) and ignores other unknown values | community |
| error flag in command byte | API notes: bit 7 marks an error | client rejects 0x7F and up; gadgetbridge ignores it | documented, not relied on | unknown |

## gaps (known unknowns)

- **temperature**: no source gives the bytes for live temperature or temperature history. the
  maker's docs show the band can report temperature and that values are in tenths of a degree;
  the device-report type 5 is "temperature" in two sources, payload unknown. needs a real-band
  capture.
- **UUID `7905fff0-b5ce-4e99-a40f-4b1e122d00d0`**: a string in the maker's ios SDK next to a
  16-bit UUID and the SDK version text; not used in any of the maker's documents, headers,
  samples, the android SDK or community sources. purpose unknown.
- **MTU and notification size** on this band: not stated anywhere.
- whether reading a history deletes it on the band: not stated for the wellness histories; the
  maker's app sends no delete after a sync.
- settled by the maker's code: the big-data check algorithm (CRC-16/MODBUS of the payload) and
  the length field's byte order (little-endian).
