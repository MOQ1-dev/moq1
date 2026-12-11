# talking to a real band from your mac

`moq1 device` uses your mac's own bluetooth. no phone, no extra hardware. everything it can do
with the band it can also do with the twin: add `--sim` and the same code runs against an
in-process simulator, never touching the radio.

## hardware day

the day a band (and a ring) arrives. about 30 minutes per device, most of it wearing it.

1. charge the band, switch it on, and make sure no phone app is connected to it.
2. on the mac: `moq1 device scan`. the first time, macos asks whether your terminal may use
   bluetooth: **allow** (see below if you missed it). the band should be listed with a `*`.
3. put the band on your wrist and run `moq1 device verify band-qc-01`. it takes a few minutes.
   stay at the keyboard: it asks you to watch the band's light twice, and to take the band off and
   put it back on once. it writes the report under `devices/band/band-qc-01/verification/` and
   marks what it proved as `verified` in `device.yaml`.
4. keep the band on and run `moq1 device record --minutes 5` three times: once sitting, once
   walking, once after a short climb of stairs. each writes a session file under
   `captures/recordings/` (not committed: it is your health data).
5. same for the ring: `moq1 device scan --device ring-qc-01`, then
   `moq1 device verify ring-qc-01`, then `moq1 device record --device ring-qc-01 --minutes 5`
   three times.
6. commit what `verify` changed (`git status` shows it): the reports, `device.yaml`, and the
   generated docs and SDK it regenerated. the recordings and captures stay on your mac. a real
   report redacts health data; the numbers behind the probe answers are shown only in your
   terminal.

7. the browser check: the playground's real band mode, over web bluetooth in chrome
   ([real-band-browser.md](real-band-browser.md#hardware-day-the-browser-check), about 15 minutes).

to rehearse all of this without hardware, add `--sim` to every command: the twin plays the band,
the report is called `simulated` and nothing in `device.yaml` changes.

### the open questions verify settles

where the sources disagree, the spec marks the field `unknown` (or records a conflict). besides
its normal checks, `verify` runs one probe per open question and writes the answer in the report
under "open questions". a probe never edits `device.yaml`: once the answer is in a real report,
change the spec by hand (or ask your agent) and cite the report as the source.

| question | spec | what the probe does | what settles it |
|---|---|---|---|
| blink byte | `blink` (0x10 or 0x0F) | sends each byte; you say whether the light flashed | your answers |
| HRV unit | `hrv_history` values, conflict C08 | reads stored HRV, looks at the median raw value | a median of 10 to 150 looks like milliseconds; otherwise the vendor's divide-by-10 is likelier ("likely", not proven) |
| SpO2 min/max order | `spo2_history` hourly pairs, C12 | reads stored SpO2, compares the two values of every hour | first always ≤ second means (min, max); always ≥ means (max, min) |
| calories scale and flag | `steps_history` calories and header flag, C06; live report calories, C13 | reads today's steps; divides raw calories by steps | roughly 0.03 to 0.06 kcal per step tells kcal, tenths of kcal and small calories apart. needs a few hundred steps |
| steps reserved byte | `steps_history` byte 5, C05 | sends the request with 0x01, then with 0x00 | which answers, and whether they match |
| live error codes | `realtime_start` `error_code`, C03 | starts heart rate while the band is off your wrist | the codes the band sends when not worn |
| keep-alive answer | `realtime_keepalive`, C04 | sends a keep-alive with and without a live measurement | whether any answer arrives |
| bit-7 error flag | framing `error_flag` | watches every answer of the run, and sends one out-of-range request | whether any answer sets the flag, and what it carries |

the HRV, SpO2 and calories probes read stored history, so they answer better after the band
has been worn for a few hours (ideally overnight). run `moq1 device verify band-qc-01` again the
next morning: it adds to the report and never takes back what was already proven.

without a person at the keyboard (`--json`, or output piped elsewhere), the blink and error-code
probes report `needs-person` and list the `moq1 device send` commands to run by hand. add
`--no-probes` to run only the normal checks.

## what you need

- a mac with bluetooth, switched on.
- the band, charged and within a metre or two of the mac.
- the band **not connected to a phone app.** a band talks to one device at a time; if the phone
  app is connected, the mac will not see it. close the app, or turn off bluetooth on the phone.

## macos bluetooth permission

the first time you run `moq1 device scan`, macos asks whether the terminal app you ran it from
(terminal, iterm, the terminal inside an editor) may use bluetooth. allow it.

to change your mind later: system settings > privacy & security > bluetooth, and switch the
terminal app on. if you answered "don't allow", enable it there and then quit and reopen the
terminal. until you do, scans find nothing or fail with a permission message.

## what a real unit advertises (hardware day, 2026-12-11)

seen on one band and two rings, with a raw scan and a read-only connect from a mac:

- **the main service (`6e40fff0-...`) is not advertised.** it shows up only after connecting,
  with the big-data service (`de5bf728-...`) and device information (`180a`). a scan that filters
  on the main service finds nothing real.
- **every unit carries manufacturer data** with company id `0x1234` whose payload starts `fe e7`,
  then 6 bytes; the last two are the last two bytes of the device's address.
- **band or ring:** the band advertises the 16-bit service `FE00`, the rings `FEE7`. one band and
  two rings, so this is likely the rule, not proven for every unit.
- **the advertised name** is a model prefix, an underscore and 4 hex digits (the end of the
  address). band and ring prefixes differ. the spec does not list the prefixes.

### friendly names

the prefix of an advertised name is a model code, so our tools never show it. they show a friendly
name instead, from the stand name map, `stand/names.json`: a small file keyed by the last 4 hex
digits (the suffix), for example `moq1 ring 1`. a device of the family that is not in the map shows
as `moq1 band · XXXX` or `moq1 ring · XXXX` with its own suffix (`moq1 device · XXXX` when the
category is unknown). `moq1 device scan`, `connect` and the other commands print the friendly name,
in text and in `--json` (the `name` field), and so do the MCP server, the white-label app, the
playground and the android apps. `--name` takes a friendly name (`--name "moq1 ring 1"`, or `--name "ring 1"`, the form on the
sticker; any case, extra spaces are fine), the 4 hex digits (`--name B65A`) or the advertised
name. devices outside the family (only listed by
`scan --all`) are not renamed. the SDKs carry the same map (`friendlyName` in typescript and kotlin),
regenerated by `moq1 sdk`.

`moq1 device scan` matches a device when it shows that manufacturer data, `FE00` or `FEE7` (or the
main service, as the twin used to), and says `[band]` or `[ring]`. all of it is in the spec's
`advertising` section (`platforms/qc-wireless/platform.yaml`), which the SDKs and apps read.

## what hardware day showed

`moq1 device verify` ran on one band and one ring on 2026-12-11. the reports are in each
device's `verification/` folder.

- **what was proven:** firmware and hardware version reads, battery (band), the step history
  request and answer, heart-rate history, heart-rate settings, HRV, and sleep and SpO2 history
  requests, all answered and decoded. the band's 16-byte framing and checksum held.
- **the ring sends an extra packet before its battery answer:** `73 3E 00 ... B1`. its meaning is
  unknown. the spec decodes it as a `device_report` of kind `ring_report_3e`, and apps ignore it.
- **set_time:** both devices answered with `2F F4 00 ... 23` (command byte 0x2F, which is not in
  the spec) before the set_time answer. set_time stays unverified.
- **live heart rate is slow to start:** the first non-zero value came about 26 s after the start
  command, on the band and on the ring. the ring once answered the first start with an
  error-flagged packet (`9E ...`); a later start streamed. the apps retry once after 2 s and show
  "measuring" meanwhile.
- **blink:** byte 0x10 flashes the band and the ring; 0x0F flashes only the band. use 0x10.
- **macos may hold on to the band** after a session (it reconnects to it as an input device), and
  the band then stops advertising. see "troubleshooting" and `docs/stand/runbook.md`.

## addresses on macos

macos does not show bluetooth MAC addresses. each device appears with a UUID that macos makes up
for your machine. on hardware day a UUID copied from an earlier scan did not connect ("not found",
or a timeout), while a connect straight after a fresh scan worked at once. so `connect`, `send`,
`record` and `verify` always scan first and connect to the device that scan saw:

- with `--address UUID`, the device with that UUID in the fresh scan (an error if it is not seen);
- with `--name NAME`, the device with that friendly name (`"moq1 ring 1"`, or `"ring 1"` as on the
  sticker), that 4-hex suffix or that advertised name (any case);
- with neither, the one match of the right kind (`--device band-qc-01` takes bands only). with
  several, it lists them and asks for `--name` or `--address`.

`--name` is the easy one: the name stays the same between scans and between macs. the friendly
name (see "friendly names" above) is the one to give.

be patient with the connect itself: from a mac, a real ring took about half a minute to connect
(the scan before it is quick). keep the device close and let the command run.

## commands

```sh
moq1 device scan                  # find bands (the default device's kind); --device ring-qc-01 for rings
moq1 device scan --all            # list every Bluetooth device nearby
moq1 device connect               # read firmware and hardware versions and battery
moq1 device connect --name "moq1 ring 1"   # the same, for one device by its friendly name ("ring 1" works too)
moq1 device send battery          # send one command, print the decoded answers
moq1 device send realtime_start data_type=heart_rate action=start --wait 5
moq1 device send --hex HEX        # raw bytes, for experiments
moq1 device record --duration 60  # wear the band; write a session file under captures/recordings/
moq1 device verify band-qc-01     # run the spec's commands and report what holds (about a minute)
```

`moq1 decode HEX` explains any packet you see in the output or in a capture.

`verify` is the step that proves the spec on the real band. the plain-language procedure (what
to paste, what you should see) is in
[devices/band/band-qc-01/verification/README.md](../devices/band/band-qc-01/verification/README.md).
add `--sim` to rehearse it against the twin: that writes a report marked SIMULATED and changes
nothing.

without `--address` or `--name`, `connect` and `send` use the only matching device of the right
kind; with several around, run `scan` first and pass `--name` (see "addresses on macos"). add
`--json` to any command for machine-readable output
(see [cli.md](cli.md)).

try the same thing without hardware:

```sh
moq1 device scan --sim
moq1 device connect --sim
moq1 device send battery --sim
```

answers that rely on spec fields marked `confidence: unknown` are listed in the output
(`unknown_fields`). treat those values as unconfirmed.

## captures

every packet sent or received, and events such as a dropped link, are written to a JSON lines
file under `captures/` (one file per session, named with the start time and the device id,
`-sim` when simulated). the folder is gitignored. **captures may contain personal data**
(heart rate, sleep, steps), so do not commit or share them. use `--capture-dir DIR` to put them
elsewhere.

## troubleshooting

**nothing found.**
check the band is charged and awake, and close to the mac. check it is not connected to a phone
app. run `moq1 device scan --all`: if other devices show up but not the band, the band is
probably connected elsewhere or asleep (a connected unit stops advertising). a unit that shows
none of the spec's advertising marks (see "what a real unit advertises") will not match without
`--all`.

**the band was fine, then the next command finds nothing.**
after a session macos can reconnect the band as an input device, and the band then stops
advertising. `moq1 device` handles it: when its scan finds nothing, it asks the system for devices
already connected with the platform's service and connects through one (it says so on stderr). such
a device has no advertisement, so its category (band or ring) shows as unknown: when a ring is the
only one held, a band session would pick it, so use `--address` or `--name` to be sure. this
handling is not yet checked on a real unit. if even that finds nothing, switch the mac's bluetooth off and on, or power-cycle the band.

**permission or "not authorized" errors, or scans that always return nothing.**
open system settings > privacy & security > bluetooth, enable your terminal app, restart the
terminal. also make sure bluetooth is switched on in the menu bar.

**connects, then the link drops.**
move closer, and make sure no phone is trying to connect to the band at the same time.

**timeouts on `connect`.**
raise `--timeout` (seconds), or wake the band and try again.

exit codes: 0 success, 1 `verify` found a conflict with the spec, 2 bad input (unknown command,
bad field value), 3 bluetooth problem (nothing found, off, not permitted, timeout).
