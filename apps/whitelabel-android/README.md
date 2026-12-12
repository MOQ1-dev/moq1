# white-label android app

a native android app (kotlin and jetpack compose, android 12 and up) for a band or ring, made from
the same `moq1.app.json` the studio writes. it has the same feature modules, screen order and
brand model as the web app in [apps/whitelabel-web](../whitelabel-web/README.md), turned on or off
by what the device can do. it shows no diagnosis: every measure is tagged verified or unverified and,
where it applies, "estimate, not medical"; medical estimates stay off unless the config turns them on.

## what the home shows

the first screen after connecting is **today**. the older screens (live, workouts, sleep, history,
export, measurements) are all still there: "all details" and "measurements" are at the bottom of
today, and back always returns to it.

- **three score rings**: recovery, effort and rest, each 0 to 100, made by the SDK's own rules
  (`dev.moq1.sdk.analytics`, [docs/scores.md](../../docs/scores.md)) from the week's history. under each
  ring a pill says how much of your own data it rests on: calibrating (0 to 2 days), building (3 to 13)
  or solid (14 or more). when an input is missing the ring is dashed and says "not possible from this
  data" with the short reason (no sleep recorded, no HRV, nothing to compare with yet). the scores
  are **estimates, not medical**, and the footnote says so. effort needs a maximum heart rate; the app
  does not ask for an age, so it uses the config's `maxHr` (190 unless the template says otherwise)
  and says that it does.
- **live heart rate**: the same flow and texts as the details screen ("measuring, about 30 s" until the
  first value, "simulated" on made-up values, "to be checked on the real device" on a real one).
- **cards with a 7-day trend**, each a small line drawn on a canvas: activity (steps against the goal,
  distance, calories, exercise minutes), sleep (last night against the goal and a stage bar), resting
  heart rate, workouts (start and stop; workouts are not stored, so no trend), temperature (only on a
  device that has temperature history, the ring) and SpO2 (tagged "estimate, not medical"). every card
  says "verified on real hardware" or "to be checked on the real device", from the spec's confidence of
  what it shows. a card that cannot be read says so and the others carry on.
- **edit cards**: up and down buttons (spoken by talkback) change the order; the order is kept on the
  phone. the default order follows the studio's module order in `moq1.app.json` (hr is heart, steps,
  goals and minutes are activity, sleep and routine are sleep, workouts and zones are workouts), so the
  studio's arrows decide it; "reset card order" in the settings goes back to it.
- **reading the history**: on the twin (and the offline demo) the week is read by itself when today
  opens, one request at a time, each card with its own timeout. with a **real device nothing is read
  until you press "read today's data from the device"**.
- **layout**: one column on a phone, two on a wide window (a tablet, or a phone on its side), with the
  picker, alerts, scores and live heart rate across the full width.

## goals, alerts, first run, capabilities

- **goals** (settings): steps, distance, calories, exercise time and sleep time, changed with plus and
  minus buttons inside fixed bounds, kept on the phone. the defaults are the app's own, 8000 steps, 5 km,
  400 kcal, 30 minutes and 8 hours, because the templates carry no goals. "reset to the app's defaults"
  brings them back. the sleep goal is the need the rest score is measured against. calories come from
  a spec field whose unit is not settled, and exercise minutes are our own rule (15 minutes for every
  15-minute slot with about 70 steps a minute or more); the card says both.
- **alerts**, shown in a strip on today while they hold, never dropped silently: low battery (at or under
  a threshold, 20 % unless changed, not while charging), no data for some hours (12 unless changed),
  device not worn (the live start answered with the spec's "not worn" code) and link lost (also when the app
  fell back to the twin: it holds until that kind of device is connected again, or you go back to the twin
  yourself). a link that never delivered anything raises no "no data" alert; the link alert covers it.
- **notifications**: off until you switch them on in the settings. then each alert is also posted
  once, as a local notification on the one channel "alerts", while it holds. there is **no background
  service in this version**: notifications appear only while the app is running, and the settings
  say so. android 13 and up asks for the notification permission at that moment and never at start; if
  you refuse, the switch goes back off and the settings say why. the pure rules (state and time in, alerts
  out) are in `today/Alerts.kt` with unit tests.
- **what to expect**: a card on first run (the flag is kept on the phone), reopened from the settings:
  live heart rate now (about 30 s to the first value on a real device), scores calibrating over a few
  nights, and what this device can and cannot measure.
- **what this device can measure**: made from the spec through the SDK (`Moq1Sdk.measuresFor`), in three
  groups: verified on real hardware, to be checked on the real device, and not on this device (what
  another device of the family has). medical and menstruation rows show only when the config's
  `medicalMeasures` is true.

## permissions

the manifest asks for these and nothing else, each at the moment it is used:

| permission | asked | why |
|---|---|---|
| `BLUETOOTH_SCAN` (never for location) | when you continue from the connect notice, to find a real device | android 12 and up, so no location permission is needed |
| `BLUETOOTH_CONNECT` | together with the scan permission | to talk to the device you picked |
| `POST_NOTIFICATIONS` | only when you switch notifications on in the settings (android 13 and up) | local alert notifications |
| `INTERNET` | never shown to you: it is not a runtime permission | only for the twin on your own computer (`127.0.0.1`, `10.0.2.2`) |

there is no location permission (the app's lowest android is 12, where scanning for a device does not
need it, so there is no `maxSdkVersion` limit to keep), no account, no contacts, no calls or messages.
goals, card order, alert settings and the first-run flag are kept in the app's private preferences on
the phone and never sent anywhere.

## run it in android studio

1. open this folder (`apps/whitelabel-android`) in android studio. it picks gradle 9.9.2 from
   `gradle/wrapper/gradle-wrapper.properties`; there is no wrapper jar in the repo, so use the
   gradle that studio installs, or any gradle 9.9.2 on your path.
2. pick a phone (android 12 or newer, with usb debugging) or the emulator and press run.
3. the app opens on the twin, on the today screen, and shows a notice about bluetooth. press continue
   and allow the "nearby devices" permission to look for a real band or ring.

from a terminal: `gradle -p apps/whitelabel-android assembleDebug testDebugUnitTest`. you need the
android platform 37 and build tools 36.0.0 (`sdkmanager "platforms;android-37.0" "build-tools;36.0.0"`).

## against the twin

the twin is a simulator that speaks the same protocol as the real device.

```sh
uv run moq1 twin band-qc-01
adb reverse tcp:4242 tcp:4242
```

the app tries `ws://127.0.0.1:4242/ble` (a phone with `adb reverse`) and then `ws://10.0.2.2:4242/ble`
(the emulator reaching your computer). inside the android emulator the twin can also show up as a
real BLE peripheral: see [docs/android-emulator.md](../../docs/android-emulator.md) and
`uv run --extra android moq1 twin band-qc-01 --android`. `emulator_check.py` is the end-to-end
check for that (it needs the emulator running; see "what is simulated, what is unknown").

if nothing answers, the app shows an offline demo with simulated values and says how to start the
twin.

## how it connects

1. the app always starts on the twin.
2. with the bluetooth permission and bluetooth on, it also opens a picker: a list of the devices in
   range of the kind in the config (a band app lists bands, a ring app lists rings), nearest first,
   each with its friendly name (match it to the sticker on the device), the last characters of its
   address and a signal indicator. the list keeps refreshing while the picker is open, and a device
   that goes quiet drops off it. "list every nearby device" shows every device of the family, of
   any kind, and the same button goes back.
   the filter is built from the SDK's scan data: a band must advertise the manufacturer data and
   the band's 16-bit service, a ring the manufacturer data and the ring's (`device/ScanPlan.kt`).
   that rule comes from one band and two rings seen on hardware day, so it is to be checked on more
   units.
3. nothing connects on its own, not even when only one device is in range: the real device is
   connected only when you tap it in the list. if the connection fails, the app is back on the twin.
4. an empty list after about 10 seconds says no band (or ring) was found and what to try, and
   offers the twin ("use the twin" closes the picker and stops the scan). see "when the band shows
   as a mouse" below.
5. without the permission or with bluetooth off, there is no picker and the app stays on the twin
   with a line that says why.
6. if the twin is not reachable either, it shows simulated values, marked "simulated".

on the twin or the offline demo the top bar has "connect real device", which opens the picker. on
a real device it has "switch device" (lets the device go, so it can advertise again, and opens the
picker) and "back to the twin". the band or ring is told apart by the config's device id: the specs
have no name rules yet (a note: to be checked on the real device).

## when the band shows as a mouse

a computer (a mac, say) or another phone that used the band before can keep it connected as a
bluetooth input device: the mac's bluetooth list shows it as a mouse. a device held like that stops
advertising, so a scan finds nothing, however close it is. two things help:

- the picker also lists devices this phone already holds, next to the ones it hears: a device
  connected to this phone is marked "connected to this phone", a paired one "paired" (needs the
  same nearby devices permission). tap it to connect. only names of the family are listed (a name in
  the stand name map or one the SDK knows), of the config's kind unless "list every nearby device"
  is on.
- when the picker stays empty, it says so in plain words: turn bluetooth off and on on the
  computer or phone that held it, or pick the band in that system's own bluetooth list, then try
  again (for a ring the same, with ring).

whether a phone really lists a held band this way is to be checked on the real device.

## what is in the folder

- `app/src/main/assets/moq1.app.json`: the studio config, read at start and resolved in kotlin with the
  same rules as `twin/appconfig.py`. `moq1 app new --platform android` rewrites this file, the
  `moq1.applicationId` line of `gradle.properties` and `res/values/brand.xml` (the app name). nothing
  else in the folder depends on the config.
- `assets/templates.json`, `assets/rules.json`, `theme/Tokens.kt` and
  `src/test/resources/resolve-cases.json`: generated from the repo's own sources by
  `uv run python tools/android_assets.py`. a test fails when one is out of date.
- `settings.gradle.kts` includes the kotlin SDK (`includeBuild("../../sdk/kotlin")`, used as
  `dev.moq1:sdk`): it carries the specs of every device, the codec and the capability table. keep that
  relative path: the app generator copies this folder to `apps/<name>/`, next to its siblings.
- `device/`: the `DeviceClient` interface (what the screens need); the `Link` interface (bytes) with
  `BleLink` and `TwinSocketLink`; `SdkDeviceClient`, the protocol client built on the SDK's codec;
  `LinkSpec` (scan filters, advertisement matching and notify characteristics, all asked from the
  SDK: real units are found by their manufacturer data and a 16-bit service, which also says band or
  ring; the twin advertises both too); `ScanPlan` (the picker's filters: one kind by default, every
  device with the escape hatch) and `HeldDevices` (which connected or paired devices are listed),
  both plain kotlin with unit tests; a ring picked by a band config talks as `ring-qc-01` and
  the features and commands follow that device's capabilities, not the config's; a unit found by
  manufacturer data alone has no label and is used as the config's device, to be checked on the
  real device, as is how a phone scans a real unit); the fake client; and
  `DeviceClientFactory.kt`, which gives a link the protocol client and no link the simulated demo.
- `AppViewModel.kt`, `ui/Today.kt`, `ui/SettingsScreens.kt` and `ui/Screens.kt`: state, the today home,
  the settings, capability and what-to-expect screens, and the details screen the app had before.
- `today/`: plain kotlin for the home, all with unit tests: card order (`CardOrder`), goals (`Goals`),
  alerts (`Alerts`), what is kept on the phone (`AppPrefs`), the week's data and the scores built from it
  (`TodayData`, which feeds the SDK's `Inputs` and `Scores`), the history reader (`TodayLoader`), the
  capability groups (`CapabilityGroups`) and the notification poster (`AlertNotifier`, the only part
  that needs android).
- `res/values*/strings.xml`: english, brazilian portuguese, spanish and french, all lowercase. the
  config's language wins over the phone's.

## what is simulated, what is unknown

- the offline demo (no link at all) is simulated: every heart rate, step count and night of sleep is
  made up. the app says "simulated" wherever it shows them.
- on a real band or ring and on the twin, `SdkDeviceClient` reads the values from the device through
  the SDK's codec: the live heart rate, battery, time sync, find device, the sleep log (big-data
  channel, reassembled), and steps and heart rate histories (several packets, assembled). the twin
  is a simulator, so its values are made up by the twin, but they arrive as the protocol's packets.
  requests go one at a time; an answer that does not come in time is reported, and the other
  features carry on. on exit the live measurement is stopped (the same command with the stop action).
- `emulator_check.py` is the end-to-end proof: with the emulator running it starts one twin per
  `--device` as a BLE peripheral, installs the app, checks that the picker lists every twin and that
  nothing connected by itself, taps the one named by `--pick`, and waits until the app is linked to
  that twin and a heart rate set on it shows in the app's log. it fails if the app reports simulated
  values. the stand check is two twins at once:
  `uv run --extra android python apps/whitelabel-android/emulator_check.py --device band-qc-01 --device ring-qc-01 --pick ring-qc-01`.
- the temperature card decodes the ring's log by the rule in the spec's field description (one byte per
  sample, `raw / 10 + 32` degrees, run-length empty slots). the spec marks that scale `unknown` and no
  capture has confirmed it, so the card says "to be checked on the real device" and "estimate, not
  medical"; skin temperature is not body temperature.
- the HRV log's unit is in dispute in the spec; the recovery score only follows the trend of the device's
  own number, so the dispute does not change it.
- only a few commands are verified on a real band and ring so far: most values the app reads have a confidence
  below `verified`. the app says "to be checked on the real device" next to them on a real device.
- the histories use the spec's day rules as written (a day is asked for by offset or by local
  midnight); which of the sources' variants the real band needs is an open question (see the notes
  of `day_start` in `devices/band/band-qc-01/protocol.md`).
- fonts: no font file is bundled. `inter` and `system` use the system sans, `mono` uses the system
  monospace.
- units: distances are in miles for the countries us, us-ca and us-wa, in kilometres elsewhere.

## known limits

- the picker lists devices by their friendly name (the stand name map, `stand/names.json`, read
  through the SDK: the advertised name is never shown) and their signal; a device that is not in
  the map shows as "moq1 band · XXXX" with the last 4 hex digits of its advertised name. it cannot
  tell two devices with the same name apart beyond the last characters of their address, and there
  is no bonding. match the name to the sticker on the device. the connected screen shows the same
  friendly name under the link line.
- the twin links and the cleartext addresses are meant for development. a build you ship to users
  without a twin should drop `TwinSocketLink` from `AndroidLinkFactory` and the entries in
  `res/xml/network_security_config.xml`.
- heart rates and other readings go to logcat (tag `MOQ1App`) in debuggable builds only.

## privacy

nothing leaves the phone: no accounts, no analytics, no telemetry. the only network use is the twin on
your own computer (`127.0.0.1` and `10.0.2.2`, the only cleartext addresses the app allows). the
export button shares a json file through the android share sheet and sends nothing itself. before
you store or send anyone's health data, run `uv run moq1 compliance <region>`.
