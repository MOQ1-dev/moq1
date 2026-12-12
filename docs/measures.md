# measures: everything the band and the ring can measure, and what you can switch

every measure and setting the two devices document, per device, with what it is, how often it is
taken, whether an app can switch it on or off, and how far it can be trusted today. the apps
(white-label web, android, the playground's [M] panel) and the CLI build their "measurements"
screen from the same list: `twin/sdkgen/measures.yaml`, emitted into the SDKs as `measuresFor()`.

## read this first

> these numbers are estimates from a consumer wearable's light sensor; they are not a medical
> device and must not be used to diagnose or treat anything; builders who show them are
> responsible for the claims they make in their market.

the same text, as the apps show it:

- **pt-BR:** estes números são estimativas do sensor de luz de um wearable de consumo; não são um
  dispositivo médico e não devem ser usados para diagnosticar ou tratar nada; quem mostra esses
  números é responsável pelas afirmações que faz no seu mercado.
- **es:** estas cifras son estimaciones del sensor de luz de un wearable de consumo; no son un
  dispositivo médico y no deben usarse para diagnosticar ni tratar nada; quien las muestre es
  responsable de lo que afirme en su mercado.
- **fr:** ces chiffres sont des estimations du capteur optique d’un objet connecté grand public ;
  ce n’est pas un dispositif médical et ils ne doivent servir ni à diagnostiquer ni à traiter quoi
  que ce soit ; les créateurs qui les affichent sont responsables de ce qu’ils affirment sur leur
  marché.

(translated from english; if they differ, english wins.)

## the tags

- **verified**: proven on a real unit (the device's `verified:` block in its `device.yaml`).
  **unverified**: from the maker's documentation or community notes, not yet seen on a real unit.
  every new setting in this page is unverified.
- **estimate, not medical**: blood pressure, blood sugar, lipids, SpO2, HRV, stress, temperature
  and any score built on them.
- **medical** (blood pressure, blood sugar, lipids, ECG) and **sensitive** (menstruation): off by
  default in every app and never on the stand demo path. a builder switches them on
  (`medicalMeasures: true` in `moq1.app.json` or the web app's `brand.json`). menstruation settings
  stay on the device; our apps never store or send them.
- **changes the device**: factory reset and reboot. the CLI refuses them without `--yes`, the MCP
  server without `confirm: true`; they are never in an app's main screen.

"how often" is what the maker documents; "on/off" says whether our spec has the bytes to switch it
(command name in brackets). "documented, not in our spec" means the maker lists it but no source in
hand gives its bytes.

## band-qc-01 (screenless band)

| measure | what it is | how often | on/off | status |
|---|---|---|---|---|
| heart rate | beats per minute, live and an automatic log | log every 5 min (the interval setting offers 5 to 60 min) | yes, with interval (`heart_rate_settings`) | log and setting verified; live unverified (seen streaming on a real band, not yet recorded as verified) |
| SpO2 | blood oxygen, live and a log of the lowest and highest value per hour | hourly in the log | yes (`spo2_settings`) | log verified; setting unverified · estimate, not medical |
| HRV | heart rate variability, live and a log | every 30 min in the log | yes (`hrv_settings`) | log verified; setting unverified · estimate, not medical |
| stress | a stress level from the light sensor, live and a log | every 30 min in the log | yes (`stress_settings`) | unverified · estimate, not medical |
| steps, calories, distance | today's totals, a 15-minute log and live totals | live, and 15-min slots | — (goals: `goals`) | step log verified; today's totals (`today_summary`) unverified; calories' unit unsettled |
| sleep | sleep and its stages per night | per night | — | verified |
| temperature | the maker documents a temperature report | — | documented, not in our spec | unverified · estimate, not medical |
| blood pressure | estimated on demand | on demand | live start and stop only (`realtime_start`); no setting or answer layout in our spec | unverified · estimate, not medical · medical, off by default |
| blood sugar | estimated on demand | on demand | live start and stop only (`realtime_start`); no setting or answer layout in our spec | unverified · estimate, not medical · medical, off by default |
| lipids | the maker names it | — | documented, not in our spec | unverified · estimate, not medical · medical, off by default |
| ECG | start and stop only | on demand | live start and stop only (`realtime_start`); no answer layout in our spec | unverified · medical, off by default |
| menstruation | cycle settings and reminders kept on the device | — | yes (`menstruation_settings`) | unverified · sensitive, off by default |
| battery | level and charging | on request and when it changes | — | verified |

## ring-qc-01 (smart ring)

| measure | what it is | how often | on/off | status |
|---|---|---|---|---|
| heart rate | beats per minute, live and an automatic log | log every 5 min (5 to 60 min) | yes, with interval (`heart_rate_settings`) | log and setting verified; live unverified (seen streaming on a real ring after about 26 s) |
| SpO2 | blood oxygen, live and an hourly log | hourly in the log | yes (`spo2_settings`) | log verified; setting unverified · estimate, not medical |
| HRV | heart rate variability, live and a log | every 30 min in the log | yes (`hrv_settings`) | log verified; setting unverified · estimate, not medical |
| stress | a stress level, live and a log | every 30 min in the log | yes (`stress_settings`) | unverified · estimate, not medical |
| skin temperature | live and a daily log | the log's interval comes with it | documented, not in our spec (the maker's switch has no bytes in hand) | log verified; scale of the value unsettled · estimate, not medical |
| steps, calories, distance | today's totals, a 15-minute log and live totals | live, and 15-min slots | — (goals: `goals`) | step log verified; today's totals unverified |
| sleep | sleep and its stages per night | per night | — | verified |
| touch and gestures | what a tap or a gesture on the ring controls | — | yes (`touch_control`) | verified |
| blood pressure, blood sugar, ECG | as for the band | on demand | live start and stop only (`realtime_start`); no setting or answer layout in our spec | unverified · medical, off by default |
| lipids | the maker names it | — | documented, not in our spec | unverified · medical, off by default |
| menstruation | cycle settings and reminders | — | yes (`menstruation_settings`) | unverified · sensitive, off by default |
| battery | level and charging | on request and when it changes | — | verified |

## daily scores (both devices)

made by our code from the measures above, not by the device. formulas, sources and limits:
[scores.md](scores.md).

| score | what it is | made from | tag |
|---|---|---|---|
| recovery | how recovered you look this morning, against your own normal | night HRV, resting HR, last night's rest | unverified · estimate, not medical |
| effort | how hard your heart worked today | the heart-rate log | unverified · estimate, not medical |
| rest | how restorative last night was | the sleep log | unverified · estimate, not medical |

## the other settings

| setting | command | what it does | status |
|---|---|---|---|
| goals | `goals` | daily steps, calories, distance, exercise and sleep minutes kept on the device | unverified; byte order not stated by any source |
| profile | `user_profile` | 24 h or 12 h, metric or imperial, sex, age, height, weight: the device uses them for calories | unverified |
| which features the unit has | `set_time` answer | the unit lists what it supports when the app sets its clock; apps show only those measures | four flags vendor-doc, the rest community |
| factory reset | `factory_reset` | erases the device: changes the device, `--yes` only | unverified, never sent to a real unit |
| reboot | `reboot` | restarts the device: changes the device, `--yes` only | community |

documented by the maker, not yet in our spec (no bytes in hand): temperature, blood sugar, lipids
and uric acid switches; the blood pressure schedule; SpO2 and HRV intervals; wearing calibration;
shutdown; closing bluetooth; firmware update; sedentary data and reminders; drink reminder; alarms;
do not disturb; weather; units; camera shutter; message notifications; music; find phone; workouts
and starting a sport from the app (the maker lists 180 sport types); raw light-sensor data. they
are listed as gaps in `platforms/qc-wireless/platform.yaml`.

## try it (a beginner's example)

read every setting of a simulated ring (`--sim` runs a twin inside the command, nothing to start):

```sh
uvx --from . moq1 device settings get --device ring-qc-01 --sim
```

switch stress off, or set the heart-rate log to every 30 minutes; each command prints the device's
answer to the write, so you see the new value at once:

```sh
uvx --from . moq1 device settings set stress off --device ring-qc-01 --sim
uvx --from . moq1 device settings set heart_rate on --interval 30 --device ring-qc-01 --sim
```

set a daily goal:

```sh
uvx --from . moq1 device settings set goals --steps 9000 --device ring-qc-01 --sim
```

each `--sim` command starts a fresh twin, so a later `get` shows the defaults again; to keep state
across several steps, use the MCP server (`uvx --from . moq1 mcp ring-qc-01 --target twin`) and
`send_command`. each answer says `unverified` where the spec is below `verified`. writes to a
real unit print "to be checked on a real device": they have not been tried on hardware yet. in an
app, open the "measurements" screen (web and android) or press [M] in the playground.

menstruation settings are sensitive: `settings get --include-sensitive` reads them, and the CLI
has no `settings set` for them; an app writes them on the device or phone only.

for an agent: the measures are `measuresFor(deviceId)` in the TS SDK (`sdk/ts`) and
`Moq1Sdk.measuresFor(deviceId)` in the kotlin SDK; each has `settings`, `supportFlag`, `tags`,
`defaultEnabledInApps`, `battery`, `confidence` and `verified`. build on those, never on bytes.
