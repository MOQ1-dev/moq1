# white-label android app

a native android app (kotlin and jetpack compose, android 12 and up) for a band or ring, made from
the same `moq1.app.json` the studio writes. it has the same feature modules, screen order and
brand model as the web app in [apps/whitelabel-web](../whitelabel-web/README.md), turned on or off
by what the device can do. wellness only: it is not a medical app and it shows no diagnosis.

## run it in android studio

1. open this folder (`apps/whitelabel-android`) in android studio. it picks gradle 9.9.2 from
   `gradle/wrapper/gradle-wrapper.properties`; there is no wrapper jar in the repo, so use the
   gradle that studio installs, or any gradle 9.9.2 on your path.
2. pick a phone (android 12 or newer, with usb debugging) or the emulator and press run.
3. the app opens on the twin and shows a notice about bluetooth. press continue and allow the
   "nearby devices" permission to look for a real band or ring.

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
- `AppViewModel.kt` and `ui/Screens.kt`: state and the one screen.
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
