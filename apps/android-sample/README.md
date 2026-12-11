# android sample

a minimal native android app in kotlin (plain views, no extra libraries). it scans for the
`qc-wireless` uart service, connects to the first match, reads the battery, subscribes to heart
rate and shows each reading. it also reads the firmware revision when the band offers it.

it looks for one kind of device: a band by default. start it with `--es kind ring` for a ring, or
`--es kind any` for every device of the family (`adb shell am start -n dev.moq1.sample/.MainActivity
--es kind ring`). a kind is the manufacturer data plus that kind's 16-bit service, a rule seen on
one band and two rings (see `ScanKind.kt`).

everything it does is **to be checked on the real device**: no value used here is verified on a
real band or ring yet.

## what is simulated

run against the device twin inside the android emulator, the peripheral is simulated: it
advertises the uart service with the name `band-qc-01 (simulated)`. against a real band the same
code runs unchanged. setup of the emulator and the twin: [docs/android-emulator.md](../../docs/android-emulator.md).

## build

needs the android sdk (platform `android-37`, build-tools `36.0.0`), a jdk 17 or newer and gradle
9.9.2 or newer (`minimumGradleVersion` 9.9.2; android gradle plugin 9.5.3, set in
`gradle/libs.versions.toml`). there is no gradle wrapper in the repo (binary files are not
allowed), so use your own gradle:

```sh
gradle -p apps/android-sample assembleDebug
gradle -p apps/android-sample testDebugUnitTest
```

or open the `apps/android-sample` folder in android studio. if gradle cannot find the sdk, create
`apps/android-sample/local.properties` (git ignores it) with `sdk.dir=/path/to/Android/sdk`.

## install and run

```sh
adb install -g apps/android-sample/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n dev.moq1.sample/.MainActivity
adb logcat -s MOQ1Sample
```

`-g` grants the bluetooth permissions, so the app starts scanning on launch. against the twin
(the emulator running, from the repository root):

```sh
uv run --extra android moq1 twin band-qc-01 --android
```

## check it end to end

with the emulator booted and the APK built, one command starts the twin on netsim, installs and
opens the app, waits for battery and heart rate, then changes the twin's heart rate and waits for
the app to show it (exit code 0 = passed, 1 = a step failed, 2 = setup missing):

```sh
uv run --extra android python apps/android-sample/emulator_check.py
uv run --extra android python apps/android-sample/emulator_check.py --device ring-qc-01
```

CI builds the app and runs its unit tests; it has no emulator, so this check is local.

## log lines

the app logs these exact lines with the tag `MOQ1Sample`:

```
found name=<name> address=<address>
connected
battery level=<n> charging=<true|false>
heart_rate bpm=<n>
disconnected
error <message>
```

## protocol values and their confidence

all constants live in `app/src/main/kotlin/dev/moq1/sample/Protocol.kt` and are checked against
the merged spec by `tests/test_android_sample.py`.

| value | spec field | confidence |
|---|---|---|
| uart service, write and notify characteristics | `gatt.services` uart | vendor-doc |
| firmware revision (device information service) | `gatt.services` device_information | vendor-doc |
| 16-byte packets, checksum = sum of bytes 0..14 | framing `packet16` | vendor-doc |
| `battery` id 0x03, answer level and charging | `commands` battery | vendor-doc; conflict C01: one vendor guide uses a 0-8 scale |
| `realtime_start` id 0x69, data_type 1, action 1 | `commands` realtime_start | vendor-doc; conflict C02: the vendor app starts heart rate with action 0 |
| heart rate answer, `error_code` | `commands` realtime_start response | `error_code` is unknown |

the notification descriptor (0x2902) is the bluetooth standard, not a spec field.

## wellness only

heart rate, battery and firmware only. no diagnosis, no medical claims.
