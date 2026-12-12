# daily scores: recovery, effort, rest

three numbers a day, each from 0 to 100, made only from what our band and ring already give. they
are **estimates, not medical**: approximations from a consumer wearable, not clinical measures.
they do not diagnose, treat or prevent any condition. every formula below names the published
method it comes from, and says where we made our own choice.

| score | the question it answers | made from |
|---|---|---|
| **recovery** | how recovered do you look this morning, against your own normal? | night HRV against your baseline, resting HR against your baseline, last night's rest |
| **effort** | how hard did your heart work today? | the day's heart-rate log, your HR max and resting HR |
| **rest** | how restorative was last night? | sleep duration against need, efficiency, deep and light share, awake time |

each score comes with a **confidence tier**, and says **"not possible from this data"** instead
of a number when an input is missing. the code is in three languages that give the same numbers:
python (the reference, `twin/analytics/`), typescript (`sdk/ts/src/analytics/`) and kotlin
(`sdk/kotlin/.../analytics/`). shared golden vectors (`sdk/vectors/scores.json`) prove they agree.

## try it in one minute

```sh
uv run moq1 scores            # the twin's week: ordinary days, a hard workout yesterday, a bad night
uv run moq1 scores --json     # the same, for an agent (contract: docs/cli.md)
uv run moq1 scores --age 45 --hr-max 182
```

the twin's week tells a story on purpose: ordinary days, then 90 minutes of hard exercise
yesterday from 17:30 (effort is the highest of the week), then a late, short night with long
awake spells (rest and recovery are the lowest of the week this morning). the seed keeps it the
same every time. the twin logs last night from 08:00 on: before that, today's rest says "not
possible from this data" and recovery is made without sleep (`missing: ["sleep"]`). today's
effort grows during the day.

## confidence tiers

how many earlier days of your own data the score could lean on (the **baseline**: up to the 28
days before the scored day, never the day itself).

| tier | baseline days | what it means |
|---|---|---|
| calibrating | 0 to 2 | the number is a first guess; it will move as days come in |
| building | 3 to 13 | the baseline is forming; trends are starting to mean something |
| solid | 14 or more | a full personal baseline |

recovery counts nights with HRV; effort counts days with a resting HR (or is solid at once when
you set both your HR max and your resting HR); rest counts nights with sleep. recovery cannot be
made on the very first day (`no_baseline`): there is nothing yet to compare with.

## recovery

1. **HRV against your baseline.** take the natural log of last night's HRV and of each baseline
   night's HRV; z = (ln today − mean of the baseline logs) / their standard deviation (the
   spread is never taken below 0.05). log-transformed HRV against a rolling personal baseline
   is how plews et al. track training adaptation (2012, eur j appl physiol 112:3729; 2013,
   sports med 43:773). **our devices give their own HRV number** (a log value every 30 minutes),
   not RMSSD from beat-to-beat intervals, so this follows the trend of the device's value; it is
   not a clinical HRV.
2. **resting HR against your baseline.** z = (today − baseline mean) / spread (at least 1 bpm).
   a resting heart rate above your own normal reads as less recovered (buchheit 2014, front
   physiol 5:73).
3. **body** = 65 + 15 × (0.6 × z HRV − 0.4 × z resting HR), kept between 0 and 100. an ordinary
   morning scores about 65.
4. **recovery** = 0.7 × body + 0.3 × rest (last night's rest score). without sleep data, the
   body part alone, and `missing` lists `sleep`.

the weights (0.6/0.4, 70/30) and the 65 ± 15 scale are our choice, published here; they are not
a validated model.

## effort

1. **HR max**: the one you set, else 208 − 0.7 × age (tanaka, monahan, seals 2001, j am coll
   cardiol 37:153). a population formula: a measured maximum always wins.
2. **HR rest**: the one you set, else the median resting HR of today and the baseline days.
3. **intensity** of each heart-rate reading as a share of heart-rate reserve, `%HRR` = (HR −
   rest) / (max − rest) (karvonen, kentala, mustala 1957, ann med exp biol fenn 35:307).
4. **load (TRIMP)** after edwards (1993, "the heart rate monitor book"): minutes in each band of
   `%HRmax`, 50-60, 60-70, 70-80, 80-90 and 90-100, weighted 1, 2, 3, 4 and 5.
5. **effort** = 100 × TRIMP / (TRIMP + 150): a saturating curve, so a TRIMP of 150 gives 50 and
   no day goes past 100. the 150 is our choice.

banister's TRIMP is reported next to it in `parts` (minutes × `%HRR` × 0.64 e^(1.92 `%HRR`) for men,
0.86 e^(1.67 `%HRR`) for women, the mean of both otherwise; banister 1991, in "physiological testing
of the high-performance athlete"), with the minutes per band and the peak `%HRR`.

our heart-rate log holds one reading every 5 minutes, so a reading stands for 5 minutes and short
bursts are missed. today's effort is the day so far.

effort is a **day total**, not a workout score: everyday movement that lifts the heart above half
of its maximum counts too, so a day on your feet already reads moderate. the twin's daytime heart
rate is on the high side, so its ordinary days read about 55-70 and the hard day near 80; a real
desk day reads lower.

## rest

from the night that ended on that date, with the device's own stages (deep, light, REM, awake).

| part | weight | 0 points | 100 points | source |
|---|---|---|---|---|
| duration (asleep / need) | 40 % | no sleep | the need or more (your sleep goal, else 8 h) | adults are advised 7-9 h (hirshkowitz et al. 2015, sleep health 1:40) |
| efficiency (asleep / in bed) | 20 % | 65 % or less | 85 % or more | 85 % or more counts as good quality (ohayon et al. 2017, sleep health 3:6) |
| deep share | 15 % | none | 15 % of sleep or more | deep sleep is about 15-25 % of a young adult's night (ohayon et al. 2004, sleep 27:1255) |
| light share | 10 % | 80 % or more | 55 % or less | same source: light sleep is about half of an adult's night |
| awake time after falling asleep | 15 % | 60 min or more | 10 min or less | 20 min or less counts as good (ohayon et al. 2017) |

between the two ends each part is a straight line. the weights are our choice, published here.

## from history to inputs

the scores take one entry per day, oldest first. this is how an app (or the twin, in
`twin/analytics/from_history.py`) builds it from the history answers:

| input | from | rule |
|---|---|---|
| `sleep` | `sleep_history` | the night that ended on that date: minutes of deep, light, REM and awake summed |
| `night_hrv` | `hrv_history` | mean of the non-zero values between 00:00 and 07:00 (0 or below counts as no reading) |
| `resting_hr` | `heart_rate_history` | mean of the 3 lowest non-zero values between 00:00 and 07:00 |
| `hr`, `hr_interval_min` | `heart_rate_history` | every value of the day in whole bpm (0 = no reading), 5 minutes apart |

the profile is `age`, `sex` (`male`, `female` or `other`), and optionally `hr_max`, `resting_hr`
and `sleep_need_min`. check the `confidence` of each history command in the protocol docs before
you rely on it: the sleep and HRV logs are verified on a real device; most single fields are not.

## use it in an app

typescript (`@moq1/sdk`):

```ts
import { dailyScores, scoreString } from "@moq1/sdk";

const days = [/* one DayInput per day, oldest first, see the table above */];
const today = dailyScores(days, { age: 30, sex: "other", hr_max: null, resting_hr: null, sleep_need_min: 480 });
for (const name of ["recovery", "effort", "rest"] as const) {
  const s = today[name];
  const label = scoreString("pt-BR", name);
  console.log(label, s.value ?? scoreString("pt-BR", "not_possible"), s.tier && scoreString("pt-BR", `tier.${s.tier}`));
}
```

kotlin (`dev.moq1:sdk`):

```kotlin
import dev.moq1.sdk.analytics.*

val today = Scores.daily(days, ScoreProfile(age = 30.0, sex = "other", hrMax = null, restingHr = null, sleepNeedMin = 480.0))
val text = today.recovery.value?.toString() ?: ScoreStrings.get("es", "not_possible")
```

show the tier next to every number, show "estimate, not medical" with the scores, and show "not
possible from this data" when `value` is null. the labels exist in english, portuguese (brazil),
spanish and french:

| key | en | pt-BR | es | fr |
|---|---|---|---|---|
| recovery | recovery | recuperação | recuperación | récupération |
| effort | effort | esforço | esfuerzo | effort |
| rest | rest | descanso | descanso | repos |
| tier.calibrating | calibrating | calibrando | calibrando | calibrage |
| tier.building | building | em formação | en construcción | en construction |
| tier.solid | solid | sólido | sólido | solide |
| not_possible | not possible from this data | não é possível com estes dados | no es posible con estos datos | impossible avec ces données |
| estimate | estimate, not medical | estimativa, não é medida médica | estimación, no es una medida médica | estimation, pas une mesure médicale |

the full table, with a short "about" line per score and tier and the disclaimer, is
`SCORE_STRINGS` (typescript) and `ScoreStrings` (kotlin). translated from english; if they
differ, english wins.

## what the scores cannot do

- they are not medical. a low recovery is not a diagnosis, and a high one is not a clearance.
- they know nothing about illness, alcohol, medication, travel or stress at work unless those
  move the heart rate, the HRV or the sleep log.
- **no HRV from RR intervals**: our devices do not stream beat-to-beat intervals; the HRV here is
  the device's own number.
- sleep stages come from the device's own staging, which no one has compared with a sleep lab.
- the weights and scales marked "our choice" were set by reasoning, not fitted to data. if they
  are ever tuned, it is on older days and checked on newer ones (see how we validate below).
- in the first days (calibrating) the numbers move a lot; that is expected.

## how we keep them honest

- the expected behaviour of each case is written down before the numbers (`expect` in the
  vectors, and the tests in `tests/test_scores.py`): a hard day raises effort, a short broken
  night lowers rest, lower HRV with a higher resting HR lowers recovery, a missing input says
  "not possible".
- a score is never checked against a reference the scorer produced.
- the definition travels with the number: every result carries its `tier`, `baseline_days`,
  `missing` inputs and the `parts` it was made from.
- the three languages run the same golden vectors; `moq1 sdk --check` fails in CI if the vectors
  are stale.

see also: [measures.md](measures.md) (every measure and its tag), [cli.md](cli.md) (`moq1 scores`).
