# a real band in the browser

the playground (`/playground/`) can read a real band-qc-01 or ring-qc-01 next to the twin, over
web bluetooth: no install, no phone, no server. it uses the same protocol layer as everything
else: the TS SDK's codec, built from `device.yaml`, encodes the requests and decodes the answers.
the mac (or pc) talks to the band over its own bluetooth, as `moq1 device` does in a terminal.

only a few commands are verified on a real band and ring so far (live heart rate is not), so treat every value as "to be checked".
the twin stays the reference.

## where it works

| browser | real band mode |
|---|---|
| chrome or edge on macos, windows, chromeos | yes (the toggle shows) |
| chrome on linux | only with `chrome://flags/#enable-experimental-web-platform-features`; otherwise the toggle stays hidden |
| firefox, safari, any browser on ios | no web bluetooth: the toggle stays hidden |
| chrome on android | the API exists and the toggle shows, but the playground's layout is made for a desktop; untested |

the page must be a secure page: https://moq1.dev, or `http://127.0.0.1` / `http://localhost` for a
local build. on macos, chrome itself needs bluetooth permission (system settings → privacy and
security → bluetooth); the first connect asks for it.

## how to use it

1. open the playground and press **[R] real band** (next to the language switch). the panel opens
   above the twin's controls (side by side on a wide screen). it says what the page reads and
   where it goes before anything is asked.
2. pick the device at the top (band or ring): its spec is the one the panel reads with, and the
   panel says which spec it used. chrome's chooser cannot tell band from ring by itself (see
   "what a real unit advertises" below), so the pick is yours.
3. press **connect a real band**. the browser shows its own list of nearby devices; pick the band.
   if the band does not show up, tick **list every nearby device** and try again.
4. the panel shows battery and charging, live heart rate, worn or not, today's steps, calories
   and distance, the firmware and hardware texts, and the link. with **the studio preview follows
   the real band** ticked (the default), the studio ("app config") shows the band's heart rate,
   steps, battery and link; sleep and history still come from the twin.
5. **disconnect** (or the [x], [R] again, or picking another device) stops the live measurement and
   closes the link. a dropped link is tried again three times, without the chooser.

## what the page reads, and where it goes

- on connect it sets the band's clock to the computer's time (`set_time`), reads `battery`, reads
  the `firmware_version` and `hardware_version` texts, and starts a live heart-rate measurement
  (`realtime_start`, kept alive with `realtime_keepalive` every 10 s). it listens to the band's
  reports (`device_report`: battery, today's activity).
- it reads no history (sleep, steps per day, HRV, SpO2) and writes nothing else to the band.
- the values live in the browser tab only. nothing is stored (no cookie, no local storage) and
  nothing is sent anywhere: the page has no server to send to, and its content-security-policy
  allows no other origin. closing the tab or disconnecting forgets everything.
- the browser remembers that this site may talk to that band; remove it in the site settings
  (the padlock in the address bar).

## why web bluetooth can reach the band

web bluetooth refuses a short blocklist of services and characteristics (for example HID and the
serial-number string). the band's three services are not on it: the main command service
(`6e40fff0-...`), the big-data service (`de5bf728-...`) and the standard device information service
(`0x180a`, of which the panel reads only the firmware and hardware revision texts, not the serial
number). the scan filter is the spec's (`platforms/qc-wireless/platform.yaml`, through
`requestDeviceOptions` in the SDK), and all three services are declared up front as optional
services, as the API requires. whether macos lets chrome connect while another app holds the band
is still to be checked on the real device.

## what a real unit advertises (hardware day, 2026-12-11)

seen on one band and two rings from a mac (a raw scan, then a read-only connect):

- **the main service is not advertised.** none of the three puts `6e40fff0-...` in its
  advertisement; it appears only after connecting. a chooser that filters on it alone is empty.
- **all three carry manufacturer data** with company id `0x1234` whose payload starts `fe e7`.
- **the band advertises the 16-bit service `FE00`, the rings `FEE7`.** that is how band and ring
  differ before connecting (one band and two rings: likely the rule, not proven for every unit).
- the name is a model prefix, an underscore and 4 hex digits; band and ring prefixes differ.

so the chooser now asks for any of: the manufacturer data (`0x1234`, `fe e7`), `FE00`, `FEE7`,
or the main service (which the twin's mock still uses), with the three services as optional
services. chrome's chooser shows names, not which filter matched; where chrome can watch the
chosen device's advertisements (`watchAdvertisements`, not on by default in every chrome), the
white-label app preselects band or ring from `FE00` or `FEE7` in its "which device is this?" step,
else it starts on the config's device. both are to be checked in chrome on the real device.

## friendly names

chrome's chooser cannot be changed: it lists devices by the name they advertise, a model prefix
that ends in 4 hex digits. pick the entry that ends in the suffix on the device's sticker (the
table in `docs/stand/runbook.md`). once connected, the white-label app's top bar and the playground
panel show the friendly name instead, such as `moq1 ring 1`, from the stand name map
(`stand/names.json`, carried by the SDK as `friendlyName`); a device that is not in the map shows as
`moq1 band · XXXX` or `moq1 ring · XXXX` with its own suffix. the advertised name itself is never
shown by our apps. see [real-device.md](real-device.md) for the CLI side.

## how it is tested without a radio

CI never touches a radio. the tests put the twin behind a mocked `navigator.bluetooth`: the
chooser, the GATT server, its services and characteristics and their notifications are a small
fake whose writes go into a twin host and whose notifications come out of it. the panel's real
code runs on top: `apps/playground/test/realband.test.ts` (the client and the link against a twin
of each device) and `apps/playground/e2e/realband.spec.ts` (the whole page: toggle, permission
text, chooser, values, the studio following, a dropped link coming back, refusals, four
languages, no other origin).

## troubleshooting

**the chooser no longer lists the band after an earlier session.** macos can keep a band connected
as an input device, after which it stops advertising; chrome may then not list it (its chooser
asks the system for already connected devices only for services in the filter, and we have not
checked this on a real unit), so switch the computer's bluetooth off and on, or power-cycle the
band, and open the chooser again.

## hardware day: the browser check

about 15 minutes with the band (and 5 with the ring), after the terminal checks of
[real-device.md](real-device.md#hardware-day) or before them. use chrome on the mac.

1. close everything else that may hold the band: `moq1 device` commands, a phone app (switch the
   phone's bluetooth off to be sure). a band talks to one central at a time.
2. charge the band, put it on, open https://moq1.dev/playground/ (or a local build:
   `npm --prefix apps/playground run serve:site`, then http://127.0.0.1:4180/playground/).
3. check that **[R] real band** shows. if it does not: the browser is not chrome or edge, or the
   page is not secure. press it and read the panel in all four languages ([L]).
4. press **connect a real band**. if macos asks whether chrome may use bluetooth, allow it.
   - the band is listed: pick it. write down the name it shows (for the identify rule, below).
   - the list is empty: close it, tick **list every nearby device**, connect again, pick the band.
     write down that the filter on the manufacturer data and `FE00`/`FEE7` did not list it: the
     spec's `advertising` section needs a change (a spec correction, with this as the source).
   - "did not offer the services of the spec": write down the exact text; the band may run
     another firmware. stop here and run `moq1 device scan` and `moq1 device verify` instead.
5. once connected, compare with the band itself and with `moq1 device` later:
   - battery: within a few percent of what the band shows when charging starts.
   - heart rate: a number within about 30 s, steady while you sit still, rising after a few
     squats. take the band off: the panel should say "not worn" (or keep the last value: write down
     which, it settles question C03).
   - steps: walk 50 steps; today's steps should rise by about that much.
   - firmware and hardware: write down both texts.
6. look at "app config" on the right (the studio is always there): the preview's heart rate and steps should follow the band,
   with "live values from the real band" at the top of the preview.
7. walk away until the link drops (or switch the band off): the panel says it is trying again;
   come back: it reconnects without the chooser (or says to connect again after three tries).
8. press **disconnect**. remove the permission in chrome's site settings to check that the
   chooser asks again next time.
9. same for the ring: pick ring-qc-01 at the top first, then connect.
10. put what you wrote down in the verification notes (`moq1 device verify` writes the report;
    these notes go next to it, in your own words): the advertised name (for an identify rule), the
    scan result, the two version texts, and anything that looked wrong. nothing from the panel is
    saved by itself.

if web bluetooth cannot reach the band at all (step 4 fails both ways on two computers), the mode
stays as it is (it only shows a clear error) and the terminal bridge (`moq1 device`) is the way
to the real band; write down why in the verification notes.
