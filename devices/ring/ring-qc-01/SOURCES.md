# sources for ring-qc-01

where every fact in the ring-qc-01 spec (`device.yaml`, merged with
`platforms/qc-wireless/platform.yaml`) comes from. source ids match the `sources:` keys in the
specs. written in our own words; nothing here is copied from the maker's material.

only what the hardware day of 2026-12-11 proved is `verified` (see [verification/](verification/)); everything else still needs a real unit and the real-device bridge (`moq1 device verify`).

the ring inherits the platform's sources and their notes (see
[the band's SOURCES.md](../../band/band-qc-01/SOURCES.md) for the full table: community client,
community API notes, gadgetbridge, the maker's ios and android guides and the maker's android
SDK package) and its provenance line. this file lists only what the ring adds.

## the ring's own source

| id | kind | what it is | what we took from it |
|---|---|---|---|
| `vendor-ring-guide` | vendor-doc | the SDK platform vendor's guide for its ring products (touch control, device support and temperature sections). private copy, not redistributed. | what touch and gesture control mean (modes, app types, strength 1 to 10), that a manual skin-temperature measurement exists and its data type, and which commands the ring uses unchanged (set time, battery, heart-rate settings, find device, step and heart-rate history, live measurements for types 1, 3 and 10, device reports, version reads). |
| `vendor-sdk-android-code` | vendor-doc | the vendor's android SDK package (platform source, see the band's SOURCES.md). | the byte layouts of touch control (request and answer), device support, the skin-temperature start and stop, and the temperature history. facts only; no vendor code or text included. |
| `community-api-notes` | community | [community BLE API notes](https://colmi.puxtril.com/commands/). | only one note: find device lights the ring's green LED for about 10 seconds. kept in `hardware.md`, not in the spec. |

a read-only helper opened the maker's material and reported facts in its own words to private
notes (never committed). every maker fact in the spec carries a `vendor_ref` saying where, with
package names and prefixes left out. examples marked `derived` were computed from the layout and
the checksum rule, then checked with `moq1 validate`.

## what each command rests on

| command | bytes from | notes |
|---|---|---|
| `touch_control` (0x3B) | vendor ring guide, vendor android code | layout of request and read answer. answer bytes 1 and 2 are not read by the vendor code (unknown). the answer to a write is undocumented. |
| `device_support` (0x3C) | vendor android code | flag bits only; other bytes are not read. |
| skin temperature live (0x69 / 0x6A, data type 11) | vendor ring guide, vendor android code | the platform's commands with one more data type. the scale of the value is unknown, see below. |
| skin temperature history (big data 0x25) | vendor android code | samples are raw bytes; the decoding rule is the vendor parser's and nothing confirms it. |
| everything else | the platform | inherited unchanged. the ring guide confirms set time, battery, heart-rate settings, find device, step and heart-rate history, live types 1, 3 and 10, device reports and version reads. it does not mention sleep, SpO2 or HRV history: they are inherited without confirmation. |

## conflict, side by side: the skin-temperature scale

| reading | where | what it implies |
|---|---|---|
| divide the raw value by 10 | the vendor ring guide (manual measurement) | one unsigned byte tops out at 25.5, so it cannot hold a body temperature. |
| raw / 10 + 32 degrees celsius | the vendor history parser | one byte covers 32.0 to 57.5 (the history parser caps readings at raw 128, 44.8). |
| three 16-bit little-endian values, each divided by 100 | a variant answer for another data type (15) in the vendor code | hundredths of a degree. data type 15 is not in this spec. |

chosen: no scale is asserted. the live `value` field and the history `samples` field are
`unknown` and describe all three readings. the twin sends raw / 10 + 32 (the only reading that
fits one byte) and flags every use as unknown in the packet log. a real-ring capture settles it.

## gaps (known unknowns)

- **ring size**: not in any source in hand.
- **wear calibration**: the vendor code has a command (0xA1) whose id is reused for other
  purposes; its byte mapping was not read.
- **temperature settings**: two paths in the vendor code (command 0x3A with type 3, and 0x74);
  which one the ring answers is unknown.
- **per-minute temperature list** (big data 0x74): not specified.
- **device-initiated touch events**: no bytes known. the vendor sample app also names id 0x3B as
  a measured-temperature report (see the band's temperature gap).
- **skin-temperature scale**: see above.
- **telling the ring from the band**: no source gives a name prefix or hardware revision for
  the ring, so `device.yaml` has no `identify` block and an app cannot detect it automatically.
- **parts and battery**: see `hardware.md`.

## seen, deliberately not specified

camera control (0x02), music events (0x1D), button events (device report type 0x2D), user id
(0x7C), factory reset, bluetooth close (0x54) and shutdown: not wellness, or destructive.
