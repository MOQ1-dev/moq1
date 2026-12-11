# the twin inside the android emulator

the twin can show up as a real BLE peripheral inside the android emulator. an android app (the
kotlin sample in [apps/android-sample/](../apps/android-sample/README.md), your own app, or any BLE
scanner app) scans, connects and talks GATT to it exactly as it would to a band on a desk. no
phone, no USB dongle, no hardware: the emulator's virtual bluetooth controller (netsim) carries the
radio, and [google bumble](https://github.com/google/bumble) puts the twin on that virtual radio as
a second device.

everything the twin sends is **simulated**. only a few commands are verified on a real band and ring so far, so
treat every value as "to be checked on the real device".

this page is written so that you or your agent can follow it step by step. your agent can run every
command here; the only thing it cannot do for you is install android studio.

## what was tested

| what | version |
|---|---|
| host | macos on apple silicon (arm64) |
| android emulator | 37.3.10.0 (`emulator -version`) |
| system image | android 37, `google_apis_playstore`, arm64-v8a |
| AVD | `Medium_Phone_API_37.0` (the default phone android studio creates) |
| bumble | 0.0.236, with the `android` extra (grpc and protobuf) |
| result | the sample finds `band-qc-01 (simulated)` and `ring-qc-01 (simulated)`, connects, reads battery and firmware, and streams heart rate; a heart rate changed on the twin shows up in the app within a second |

other hosts (linux, windows, intel macs) run netsim too, but were not tried.

## what you need

- android studio, or at least the android SDK with `emulator` and `platform-tools`, and one AVD
  (android 12, API 31, or newer: the sample's minimum). nothing else from the SDK is needed for
  the twin; building the sample needs platform 37 and build-tools 36.0.0.
- this repository and [uv](https://docs.astral.sh/uv/).
- `emulator` and `adb` on your PATH (`~/Library/Android/sdk/emulator` and
  `~/Library/Android/sdk/platform-tools` on a mac).

## step by step

1. **start the emulator.** from android studio's device manager (press play), or headless:

   ```sh
   emulator -list-avds
   emulator -avd Medium_Phone_API_37.0 -no-window -no-audio -no-boot-anim -no-snapshot -packet-streamer-endpoint default
   ```

   on emulator 37, bluetooth emulation through netsim is on by default; `-packet-streamer-endpoint
   default` only makes that explicit. the emulator log should say `Activated packet streamer for
   bluetooth emulation`. wait until it has booted:

   ```sh
   adb shell getprop sys.boot_completed
   ```

   prints `1` when it is ready.

2. **start the twin on netsim.** from the repository root:

   ```sh
   uv run --extra android moq1 twin band-qc-01 --android
   ```

   (`uvx --from ".[android]" moq1 twin band-qc-01 --android` works too; use `ring-qc-01` for the
   ring.) plain `uv run moq1 ...` has no bumble: the `android` extra brings it. it prints:

   ```text
   twin band-qc-01 (simulated data; only a few commands are verified on hardware so far)
     panel: http://127.0.0.1:4242/
     ble:   ws://127.0.0.1:4242/ble
     android: advertising "band-qc-01 (simulated)" on netsim (service 6e40fff0-b5a3-f393-e0a9-e50e24dcca9e)
   press Ctrl-C to stop
   ```

   the panel and the MCP server keep working: whatever you change there (heart rate, battery, a
   recording, a fault) is what the android app sees. `--json` adds an `android` object to the ready
   line with the transport, name, address and advertised service.

3. **build and install the sample** (or your own app):

   ```sh
   gradle -p apps/android-sample assembleDebug
   adb install -r -g apps/android-sample/app/build/outputs/apk/debug/app-debug.apk
   ```

   `-g` grants the bluetooth permissions at install, so the app starts scanning right away.

4. **open the app** (tap "moq1 sample" in the emulator, or `adb shell am start -n
   dev.moq1.sample/.MainActivity`). it scans for the uart service, connects, shows the battery and
   then the heart rate, once a second. follow it in the log:

   ```sh
   adb logcat -s MOQ1Sample
   ```

   ```text
   found name=band-qc-01 (simulated) address=C3:D8:7A:E0:AB:22
   connected
   battery level=85 charging=false
   heart_rate bpm=72
   firmware revision=twin-fw-0.1.0
   heart_rate bpm=72
   ```

5. **check it in one go.** with the emulator booted and the sample built, this runs steps 2 to 4,
   then changes the twin's heart rate to 128 and waits until the app shows it:

   ```sh
   uv run --extra android python apps/android-sample/emulator_check.py
   uv run --extra android python apps/android-sample/emulator_check.py --device ring-qc-01 --json
   ```

   exit code 0 means every step passed, 1 a step failed, 2 the setup is missing (no adb, no booted
   emulator, no APK). CI builds the sample and runs its unit tests but has no emulator, so this
   check is local.

## what the twin looks like over the air

- **advertising:** flags and the complete list of 128-bit service UUIDs with the uart service
  (`6e40fff0-…`), the same service the web SDK scans for. the name, `<device id> (simulated)`,
  is in the scan response.
- **address:** a random static address made from the device id, so it stays the same between runs
  and band and ring differ. you can run `band-qc-01` and `ring-qc-01` at the same time (two
  terminals); netsim lists each chip by its device id.
- **GATT:** every service and characteristic of the merged spec: uart (write, notify), big data
  (write, notify) and device information (firmware and hardware revision, read). bumble adds the
  standard GAP and GATT services.
- **MTU:** the twin always splits big-data answers into 20-byte notifications (MTU 23), which fit
  whatever MTU the phone negotiates. an `mtu` fault from the panel makes them smaller.
- **link drop:** a `disconnect` fault (or a reboot command) drops the connection, as a real band
  would; the twin keeps advertising, so the app can reconnect.

## when something goes wrong

| what you see | what to do |
|---|---|
| `bumble is not installed` (exit code 2) | use `uv run --extra android ...`; plain `uv run moq1 ...` has no bumble. |
| `no netsim found: start the android emulator first` (exit code 3) | the emulator is not running, or it runs without bluetooth emulation. start it as in step 1 and look for `Activated packet streamer for bluetooth emulation` in its log. |
| the app finds nothing | check that bluetooth is on inside the emulator (settings → connected devices, or `adb shell cmd bluetooth_manager enable`), that the twin printed the `android:` line, and that only one twin per device id runs. |
| the app finds the twin but `connected` never comes | stop the app (`adb shell am force-stop dev.moq1.sample`), restart the twin, open the app again. android caches the GATT table per address; a cold restart of the emulator clears it. |
| permission errors in the log | install with `adb install -r -g ...`, or grant "nearby devices" in the app's settings. |
| lines like `Other threads are currently calling into gRPC, skipping fork() handlers` | harmless log noise from grpc, which bumble uses to talk to netsim. |
| `emulator` refuses to start headless | start it from android studio's device manager instead; the twin does not care how the emulator was started. |

## for your own app

nothing in the sample is special: any app that scans for `6e40fff0-b5a3-f393-e0a9-e50e24dcca9e`,
enables notifications on `6e400003-…` and writes 16-byte packets to `6e400002-…` works the same
against the twin and, later, against the real band. take the command bytes from
`devices/band/band-qc-01/protocol.txt` (generated from `device.yaml`) and never write them by hand;
the confidence of every field is there too. the same twin also serves the browser and the web SDK
over `ws://127.0.0.1:4242/ble` while it is on netsim.

## why this works this way

- the emulator does not pass the mac's bluetooth through to android. it has its own virtual
  controller, netsim, which several virtual devices can share. bumble connects to netsim over grpc
  as one more device, so the android bluetooth stack sees an ordinary peripheral.
- a real band reaches the browser, the CLI and the MCP server through the mac's own bluetooth
  (`--target real`, see [real-device.md](real-device.md)); it does not reach the emulator.
