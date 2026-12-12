# the android app, for agents and the people they work with

how to get from a fresh clone to your own native android app on a phone, with one agent doing
the commands and one human doing what only a human can. the app is made from a `moq1.app.json`
(the studio's file, see [studio.md](studio.md)) and talks to a band or ring over BLE, or to the
twin when no device is free. every measure it shows is tagged verified or unverified and, where it
applies, "estimate, not medical" (see [docs/measures.md](../measures.md)); medical estimates are off
unless the config turns them on.

**for the agent:** every step below says who does it. steps marked **only the human can do this**
need a person at the keyboard or holding the phone: say so plainly, tell the human what to do,
and wait. do not try to script them and do not pretend they are done. answer the human in their
language.

## what you get, and what is only simulated

- a project in `apps/<slug>/`: kotlin and jetpack compose, android 12 and newer, the screens and
  modules the config asks for (the same module model as the web app).
- the app starts on the twin, a simulator that speaks the same protocol as the real device. every
  heart rate, step count and night of sleep it shows there is made up. the app marks simulated
  values as such.
- with a real band or ring, the values are real but **only a few commands in the specs are verified on
  hardware so far** (live heart rate is not): most fields the app reads have a confidence below `verified`. tell the human: "to be
  checked on the real device".
- modules the android app does not have yet are **preview only**: `moq1 app new` lists them.

## the steps

| # | who | step | time |
|---|---|---|---|
| 1 | agent | clone and set up | 2 min |
| 2 | agent | design or get `moq1.app.json` | 2 to 10 min |
| 3 | agent | generate the android project | under 1 min |
| 4 | **only the human can do this** | install android studio | 15 to 30 min (download) |
| 5 | **only the human can do this** | turn on developer options and USB debugging on the phone | 2 min |
| 6 | **only the human can do this** | accept the USB debugging prompt | 10 s |
| 7 | **only the human can do this** | open the project and pick the phone in android studio | 5 to 10 min (first gradle sync downloads a lot) |
| 8 | **only the human can do this** | allow bluetooth ("nearby devices") when the app asks | 10 s |
| 9 | agent and human | connect to a real device, or stay on the twin | 2 min |
| 10 | agent and human | walk through the today home, first on the twin, then on the real device | 5 min |

the whole route is about 30 to 60 minutes, almost all of it the first download. if the human has
android studio and a phone ready, it is about 15.

### 1. clone and set up (agent, about 2 min)

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uv sync
```

read [AGENTS.md](../../AGENTS.md) and follow its rules. node and npm are **not** needed for the
android route (the web app needs them, this one does not).

### 2. design or get `moq1.app.json` (agent, 2 to 10 min)

the human designs the app in the studio (the "app config" side of
[/playground/](https://moq1.dev/playground/), pick "android phone" as the platform, press `S`,
download `moq1.app.json`) and gives you the file. without one, ask what they want, write a config
with the template `starter` and their choices, and check it. put the file in the root of the clone
and run every command below from there:

```sh
uv run moq1 app validate moq1.app.json
```

exit 0 means valid, 2 means not (the errors say what to fix). the schema is
[schemas/moq1.app.schema.json](../../schemas/moq1.app.schema.json).

### 3. generate the android project (agent, under 1 min)

```sh
uv run moq1 app new --from moq1.app.json --platform android
```

add `--json` to read the result (the shape is in [docs/cli.md](../cli.md): `application_id`,
`preview_only`, `wrapper`, `steps`, `run`). it copies `apps/whitelabel-android` to
`apps/<slug>/`, sets the app's name, its application id (`dev.moq1.app.<slug>` with every `-` turned into `_`: the slug `my-band`
gives `dev.moq1.app.my_band`; `--json` prints it) and the config in
it, writes a README, and makes the gradle wrapper files. **it starts and installs nothing.** the
folder must be `<repo>/apps/<name>` because the project includes the SDK from `../../sdk/kotlin`.
a second run needs `--force`, which only rebuilds a folder that `moq1 app new` made (it keeps
`.gradle`, `.idea`, `.kotlin` and `local.properties`).

tell the human which modules are preview only (`preview_only`), and that everything is simulated
until a real device is connected.

### 4. install android studio (only the human can do this, 15 to 30 min)

download it from https://developer.android.com/studio and install it. the first start downloads
the android sdk; accept the licences. the project needs platform 37 and build tools 36.0.0, and
studio offers them when it syncs. nothing here can be done by the agent.

### 5. developer options and USB debugging on the phone (only the human can do this, 2 min)

on the phone (android 12 or newer):

1. settings > about phone > tap "build number" seven times. the phone says developer mode is on.
2. settings > system > developer options > turn on "USB debugging".
3. plug the phone into the computer with a data cable (a charge-only cable does not work).

(menus differ by maker; the steps are the same.)

### 6. accept the USB debugging prompt (only the human can do this, 10 s)

the phone asks "allow USB debugging?" with the computer's key. tick "always allow from this
computer" and accept. the agent can check that it worked: `adb devices` must list the phone as
`device` (not `unauthorized`). `adb` is in the android sdk's `platform-tools`.

### 7. open the project and pick the phone (only the human can do this, 5 to 10 min)

in android studio: file > open, choose the folder `apps/<slug>` (the exact path is in the
command's output), and wait for the gradle sync to finish (the first one downloads gradle
9.9.2 and the android libraries). pick the phone in the device list at the top and press run.
no phone? create or start an emulator in the device manager and pick that: see
[docs/android-emulator.md](../android-emulator.md).

an agent that has `adb` and a connected phone can build and install without the run button:

```sh
gradle -p apps/<slug> installDebug
```

this form works whatever the command reported for `wrapper` (`gradlew` or `properties-only`), as
long as gradle 9.9.2 or newer is on the path. with no gradle on the path but `wrapper: gradlew`,
use the wrapper instead: `apps/<slug>/gradlew -p apps/<slug> installDebug`. the first run still needs the android sdk, which step 4
installs.

### 8. allow bluetooth (only the human can do this, 10 s)

the app opens with a short notice about bluetooth. pressing continue shows android's own
"nearby devices" permission: allow it, or the app cannot look for a band or ring and stays on the
twin. only the person holding the phone can answer that prompt.

### 9. connect to a real device, or stay on the twin (agent and human, about 2 min)

at the stand there are four devices: band 1, band 2, ring 1 and ring 2. the name is on the
sticker. **one app per device at a time**: ask the crew which one is free, and build for the
device in the config (`device` in `moq1.app.json`: a band app for a band, a ring app for a ring).

the app opens on the twin. with the permission given and bluetooth on, it shows a device picker:
the devices of the kind in the config (a band app lists bands, a ring app lists rings), with
their friendly name (from the stand name map, `stand/names.json`: "moq1 ring 1" and so on,
written "ring 1" on the sticker; the advertised name is never shown) and a signal bar, nearest
first, refreshed while the picker is open. if you do not see your device, press "list every
nearby device": it lists every device of the family, whatever its kind, and the same button takes
you back. **it never connects by
itself**, not even when only one device is listed. **only the human can do this:** tap the device
whose friendly name is on the sticker (ask the crew if unsure; the short code under a name tells two
devices with the same name apart, and the nearest one is at the top). the friendly names on a phone
are to be checked on the real device. if the list stays empty for about 10 seconds,
the picker says no device was found and offers the twin.

**the band shows as a mouse, or the scan finds nothing.** a computer or another phone that used
the band before can keep it connected as a bluetooth input device (a mac lists it as a mouse). a
device held like that stops advertising, so no scan can see it. the picker also lists what the phone
already holds: a device connected to this phone is marked "connected to this phone", a paired one
"paired", and tapping either connects to it. if nothing shows up, the empty picker says what to do:
turn bluetooth off and on on the computer or phone that held it (or pick the band in that system's
own bluetooth list), then try again. the same goes for a ring.

the top bar shows which link is in use (real device, twin, or simulated demo). on a real device it
has "switch device" (back to the picker) and "back to the twin"; on the twin, "connect real
device" opens the picker again.

no device free, bluetooth fails, or no phone at all? use the twin, the same protocol in software:

- **in the emulator:** the twin shows up as a BLE peripheral inside it:

  ```sh
  uv run --extra android moq1 twin band-qc-01 --android
  ```

  (use `ring-qc-01` for a ring; details and the emulator command are in
  [docs/android-emulator.md](../android-emulator.md)).
- **on a phone:** run the twin on the computer and forward its port over USB:

  ```sh
  uv run moq1 twin band-qc-01
  adb reverse tcp:4242 tcp:4242
  ```

  the app tries `ws://127.0.0.1:4242/ble` first. the twin accepts only loopback names, which is why
  `adb reverse` is used and not the emulator's `10.0.2.2` address.
- with neither, the app shows an offline demo with simulated values and says how to start the twin.

**check it (agent).** with `adb` seeing the phone or the emulator, install, start and read the app's
log (debug builds log under the tag `MOQ1App`; release builds log nothing):

```sh
adb install -r -g apps/<slug>/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n <application_id>/dev.moq1.whitelabel.MainActivity
adb logcat -d -s MOQ1App:V
```

(`-g` grants the bluetooth permission, so you will not see the prompt of step 8; the application
id is the `application_id` that `app new --json` printed, and the activity name stays
`dev.moq1.whitelabel.MainActivity`.) look for `picked name=...` after the human tapped a device,
then `connected source=REAL_DEVICE simulated=false name=...` (a device over BLE: a real one, or the
twin inside the emulator) or `connected source=TWIN` (the twin over `adb reverse`), then
`heart_rate bpm=` once a second. `simulated=true` is the offline demo. to see live values move,
change the heart rate on the twin, with the slider of its panel at http://localhost:4242 or the
`set` message on its `/control` socket (see [docs/integrate/web.md](../integrate/web.md), "testing
without a browser"), and watch the new value show in the log and on screen.

### 10. the today home (agent and human, about 5 min)

the app opens on **today**. walk through it with the human, first on the twin, then on the real
device. the full description of each part is in the app's
[README](../../apps/whitelabel-android/README.md), "what the home shows".

**on the twin (nothing to set up beyond step 9):**

1. **what to expect.** a card on first run says what happens next: live heart rate now, scores that
   calibrate over a few nights, and what this device can and cannot measure. close it once read; the
   settings bring it back.
2. **three score rings**: recovery, effort and rest, 0 to 100, each with a pill: calibrating, building
   or solid (how many days of the wearer's own data it rests on). the twin has a seeded week, so the
   rings show numbers at once and say "building". a ring that cannot be computed is dashed and says
   "not possible from this data" with the reason. they are estimates, not medical
   ([docs/scores.md](../scores.md) has every formula).
3. **live heart rate**, marked "simulated" on the twin. move the slider on the twin's panel
   (http://localhost:4242) and the number follows.
4. **cards with a 7-day trend**: activity (steps, distance, calories, exercise time against the
   goals), sleep (stages), resting heart rate, workouts, SpO2 ("estimate, not medical") and, on a
   ring only, temperature. each says "verified on real hardware" or "to be checked on the real device".
   "edit cards" shows up and down buttons; the order is kept on the phone. the first order follows
   the modules in `moq1.app.json`, so the studio's arrows decide it.
5. **settings**: goals (steps, distance, calories, exercise time, sleep time), alert limits (low
   battery, no data for some hours) and the notification switch. android 13 and newer asks for the
   notification permission only when the switch is turned on; there is no background service, so
   notifications show while the app runs.
6. **what this device can measure**: three groups made from the spec, "verified on real hardware",
   "to be checked on the real device" and "not on this device".

**example.** you tell your agent: "build me an android app for my ring". it runs steps 1 to 3 with
`"device": "ring-qc-01"`, starts `uv run --extra android moq1 twin ring-qc-01 --android`, and the app
opens on today with a temperature card (a ring has temperature history; a band does not). it tells
you the rings say "building" because the twin has one week of made-up history.

**on the real device:**

- pick it as in step 9. live heart rate takes about 30 seconds to the first value ("measuring,
  about 30 s"); the label changes to "to be checked on the real device".
- **nothing is read from a real device until you press "read today's data from the device"**: then
  the cards and rings fill from its history, one request at a time.
- the rings start at "calibrating" on a new device: it has no history in the app yet.
- alerts show in a strip on today while they hold: low battery, no data for some hours, device not
  worn, link lost. they never disappear silently.

**check it (agent).** the twin run is covered by the app's unit tests
(`gradle -p apps/<slug> testDebugUnitTest`) and by `emulator_check.py` (step 9). on a real device
only the human sees the screen: ask them to read the three ring numbers and the live heart rate
back to you.

## the measurements screen

the main screen has a "measurements" card with an open button. it opens a settings screen with
one row per measure the device offers (from `Moq1Sdk.measuresFor(device)`): its name, a line on
what it is, an on/off switch, an interval choice when the measure has one, a battery note, a
verified or unverified chip and, for estimates, the tag "estimate, not medical". a disclaimer
block sits on top whenever such a row is shown. a row is hidden when the device's set_time answer
says it does not support the measure (no answer yet: it stays). a measure with no bytes in our
spec shows "documented by the maker, not yet in our spec" and no switch.

on open the app only reads each setting. a switch writes and then reads back, so the row shows
what the device says. on the twin, writes work at once. on a real device they are off until the
visitor turns on "try on a real device (not checked yet)" at the top (it is off every time the
screen opens): writing to real hardware is not verified yet.

**example.** you ask your agent for "an android app for my ring", and want stress measured
automatically. the agent generates the app for `ring-qc-01`, starts the twin and the app against
it, opens "measurements", and turns the stress switch on. the app writes `stress_settings` with
`action: write` and `enabled: on`, reads it back, and the row shows on. it tells you this ran
against the twin only, and that the stress command is `community` confidence, below `verified`.

**`medicalMeasures`.** an optional boolean in `moq1.app.json` (default `false`; the app reads it
from its config file). left off, rows tagged medical, and the sensitive menstruation row, are not
listed. on, they are listed with the same disclaimer. whoever turns it on owns the claims made in
their market; run the compliance checklist first. the menstruation row only switches the device's
own setting: the app never stores or sends it.

## troubleshooting

| problem | try |
|---|---|
| gradle sync fails with "sdk location not found" | open the project once in android studio, which writes `local.properties`; or set `ANDROID_HOME` to the sdk folder. |
| sync says it cannot find platform 37 or build tools 36.0.0 | accept studio's offer to install them, or `sdkmanager "platforms;android-37.0" "build-tools;36.0.0"`. |
| sync fails on the SDK (`includeBuild`, `../../sdk/kotlin`) | the project must sit at `<repo>/apps/<name>` inside a full clone: check that `sdk/kotlin` exists two folders up. do not move the folder. |
| `gradlew: no such file` | the command said `wrapper: properties-only` (no gradle was installed). android studio does not need it. in a terminal, install gradle 9.9.2 and use `gradle -p apps/<slug> installDebug`. |
| no device found, `adb devices` is empty | a data cable, USB debugging on, the prompt accepted (step 6), another USB port. then `adb kill-server`. if it still fails, use the emulator or the twin: the app works without a phone. |
| device shows `unauthorized` | unplug, replug, accept the prompt on the phone. |
| permission denied for bluetooth | settings > apps > the app > permissions > nearby devices > allow. without it the app stays on the twin. |
| the app shows "simulated" or the twin | expected when no real device was found. check that the device is on, free (one app at a time) and close; press "connect real device" again. |
| `app new` says "not empty" or "not an app made by moq1" | use `--force` for a folder that `moq1 app new` made. it refuses any other folder, on purpose. |
| `app new` says the app must be at `<repo>/apps/<name>` | run it from the root of the clone, and give `--out` only as `apps/<name>`. |
| npm errors | the android route does not use npm. ignore them; they come from the web app's commands. |

## before the app stores or sends health data

run the compliance checklist for the countries in the config, before the app stores or sends
anyone's health data: `uv run moq1 compliance <region> --json` (the region is in
`moq1 app validate --json`, `resolved.region`) or the MCP tool `compliance_checklist`; the notes
are in [docs/compliance/](../compliance/README.md). with no countries in the config, use the
strictest defaults and write the assumption down. the checklist is not legal advice. the generated
app sends nothing anywhere itself: no accounts, no analytics, no telemetry; the only network use
is the twin on your own computer.

## see also

- [studio.md](studio.md): the file and the studio.
- [docs/cli.md](../cli.md): the `--json` contract of `moq1 app new`.
- [apps/whitelabel-android/README.md](../../apps/whitelabel-android/README.md): how the app is built.
- [docs/integrate/android.md](../integrate/android.md): adding the kotlin SDK to an app you already have.
- [docs/android-emulator.md](../android-emulator.md): the twin inside the emulator.
