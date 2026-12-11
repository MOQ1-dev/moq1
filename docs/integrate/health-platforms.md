# mapping MOQ1 data to apple healthkit and android health connect

if your app keeps its users' health data in the phone's own store, this is how each type in
[wellness-data.schema.json](wellness-data.schema.json) lines up with it. the identifiers below are
the platform vendors' public names; check their current documentation before you rely on a detail,
because we do not test against either platform yet (as of 2026-12-09).

read [the schema](wellness-data.schema.json) and [README](README.md) first for the record shapes.

## do not write simulated data into a real health store

records with `"source": "twin"` come from the simulator. **never write them to a real person's
healthkit or health connect store.** write only `"source": "real"` records there, and use a test
device, a simulator or a throwaway account while you build. keep `source` (and `confidence`) as
metadata where the platform allows it, or in your own database next to the record.

## mapping table

| MOQ1 (schema) | unit in schema | apple healthkit | android health connect |
|---|---|---|---|
| `heartRate[].samples[].bpm` | beats per minute | `HKQuantityTypeIdentifierHeartRate`, unit `count/min` | `HeartRateRecord` (samples with `beatsPerMinute`) |
| `steps[].samples[]` | count per interval | `HKQuantityTypeIdentifierStepCount`, unit `count`, one sample per interval | `StepsRecord` (`count`, `startTime`, `endTime`) |
| `steps[].samples[].distanceM` | metres | `HKQuantityTypeIdentifierDistanceWalkingRunning`, unit `m` | `DistanceRecord` |
| `sleep[]` | minutes, UTC times | `HKCategoryTypeIdentifierSleepAnalysis`, one sample per stage interval | `SleepSessionRecord` with stages |
| `sleep[].stages[].stage` = `light` | | `asleepCore` | `STAGE_TYPE_LIGHT` |
| `deep` | | `asleepDeep` | `STAGE_TYPE_DEEP` |
| `rem` | | `asleepREM` | `STAGE_TYPE_REM` |
| `awake` | | `awake` | `STAGE_TYPE_AWAKE` |
| `unspecified` | | `asleepUnspecified` | `STAGE_TYPE_SLEEPING` (or `STAGE_TYPE_UNKNOWN`) |
| whole night, if you also want it | | `inBed` | the `SleepSessionRecord` itself |
| `spo2[].samples[].percent` | percent, 1 to 100 | `HKQuantityTypeIdentifierOxygenSaturation`, a **fraction 0 to 1**: write `percent / 100` | `OxygenSaturationRecord` (`percentage`, 0 to 100) |
| `hrv[].samples[].value` | ms | `HKQuantityTypeIdentifierHeartRateVariabilitySDNN`, unit `ms` (SDNN only) | `HeartRateVariabilityRmssdRecord` (`heartRateVariabilityMillis`, RMSSD only) |
| `workouts[]` | seconds, UTC times | `HKWorkout` with an `HKWorkoutActivityType` (for example running, walking, cycling) | `ExerciseSessionRecord` with an exercise type |
| `temperature[].samples[].celsius` | degrees celsius | `HKQuantityTypeIdentifierBodyTemperature`, unit `degC` | `BodyTemperatureRecord` (measurement location from `site`); `SkinTemperatureRecord` is newer and works with baselines |

## caveats, honestly

- **only a few commands are verified on a real band and ring so far.** every value carries a
  `confidence` and most are `community` or `vendor-doc`. decide whether you are willing to put such values in a user's
  health record. showing them in your own screens first is the safer start.
- **HRV: do not relabel.** the band's HRV method and unit are not known (`method: "unknown"` in the
  schema). healthkit stores SDNN and health connect stores RMSSD: they are different measures, so
  you cannot copy the same number into either and call it correct. until the method is known, keep
  HRV in your own data and leave it out of the phone's store.
- **light sleep is mapped to `asleepCore`.** apple's "core" sleep is not defined as identical to
  light sleep; the mapping is the usual one, not an exact one. health connect has `STAGE_TYPE_LIGHT`
  directly. the band's stage numbering has its own open question (the spec records a conflict about
  whether stage 5 means awake or not worn), so read `confidence` before mapping `awake`.
- **both platforms want intervals, the webhook sends totals.** healthkit sleep samples and health
  connect stages each have a start and an end. the `moq1.session.v1` payload gives only minutes per
  stage. the schema has an optional `segments` list for a real timeline. do not invent times from
  the totals; with only totals, write the night as one session (health connect) or as an `inBed`
  sample (healthkit) and keep the stage totals in your own data.
- **times.** the schema uses UTC. the band reports local clock times (set by `set_time`), so
  converting needs the wearer's time zone; the platforms store the zone or offset with the record.
- **calories are not in the schema** because the band's calorie unit and scale are unsettled in the
  spec (confidence `unknown`).
- **temperature has no bytes in the spec yet**, so a real band cannot produce it today.
- **duplicates.** both platforms can reject or duplicate repeated writes. use the webhook `id`
  (stable across retries) or your own key as the client-side record id, and write each record once.
- **permissions.** both platforms ask the user, per data type, before you may read or write. ask
  only for the types you use. healthkit also needs usage descriptions in the app's `Info.plist`;
  health connect needs permissions declared in the app manifest and the health connect app
  installed on older android versions.
- **wellness only.** the schema, and this mapping, cover heart rate, HRV, SpO2, steps, sleep,
  temperature and workouts. nothing else is in scope for MOQ1.
