// Three daily scores, each 0-100: recovery, effort and rest.
//
// Hand-written port of the python reference (twin/analytics/scores.py). The golden vectors in
// sdk/vectors/scores.json are written from the reference and run against this file, so the two
// give the same numbers.
//
// Every score is an approximation built from published methods: an estimate, not a clinical or
// medical measure. Each function names its source in a comment.
//
// Rules kept so the languages agree to the last digit:
// - plain arithmetic in the order of the reference;
// - rounding is roundHalfUp (floor(x + 0.5)), never Math.round;
// - a missing input gives value null with a not_possible reason, never a made-up number;
// - the baseline is the days before the scored day, never the day itself;
// - python truthiness (null, undefined and 0 count as missing) is mirrored with `!x`.

export type ScoreName = "recovery" | "effort" | "rest";
export type ScoreTier = "calibrating" | "building" | "solid";
export type ScoreSex = "male" | "female" | "other";

export interface SleepNight {
  deep_min: number;
  light_min: number;
  rem_min: number;
  awake_min: number;
}

export interface DayInput {
  date: string;
  sleep: SleepNight | null;
  night_hrv: number | null;
  resting_hr: number | null;
  hr: Array<number | null> | null;
  hr_interval_min: number | null;
}

export interface ScoreProfile {
  age: number | null;
  sex: ScoreSex | string | null;
  hr_max: number | null;
  resting_hr: number | null;
  sleep_need_min: number | null;
}

export interface ScoreResult {
  score: ScoreName;
  value: number | null;
  tier: ScoreTier | null;
  baseline_days: number;
  not_possible: string | null;
  missing: string[];
  parts: Record<string, number>;
}

export interface DailyScores {
  date: string;
  recovery: ScoreResult;
  effort: ScoreResult;
  rest: ScoreResult;
}

// --- tunables (same values as the reference) ---------------------------------------------------

export const BASELINE_WINDOW = 28;
export const TIER_BUILDING = 3;
export const TIER_SOLID = 14;
// 8 h, inside the 7-9 h adults are advised (Hirshkowitz et al. 2015)
export const DEFAULT_SLEEP_NEED_MIN = 480;
const HRV_SD_FLOOR = 0.05;
const RHR_SD_FLOOR = 1.0;
// TRIMP that gives an effort of 50 (a MOQ1 choice)
export const EFFORT_HALF = 150.0;

export const NOT_POSSIBLE = "not possible from this data";

/** The one rounding rule of every port: halves go up (2.5 -> 3). */
export function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function mean(xs: number[]): number {
  let total = 0.0;
  for (const x of xs) total += x;
  return total / xs.length;
}

/** Sample standard deviation (n - 1); 0 for fewer than two values. */
function sampleSd(xs: number[]): number {
  if (xs.length < 2) return 0.0;
  const m = mean(xs);
  let acc = 0.0;
  for (const x of xs) acc += (x - m) * (x - m);
  return Math.sqrt(acc / (xs.length - 1));
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  const mid = Math.floor(n / 2);
  return n % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2.0;
}

/** Confidence tier from how many days of baseline exist. */
export function scoreTier(baselineDays: number): ScoreTier {
  if (baselineDays >= TIER_SOLID) return "solid";
  if (baselineDays >= TIER_BUILDING) return "building";
  return "calibrating";
}

function result(
  score: ScoreName,
  value: number | null,
  tierName: ScoreTier | null,
  baselineDays: number,
  reason: string | null,
  missing: string[],
  parts: Record<string, number>,
): ScoreResult {
  return {
    score,
    value: value === null ? null : roundHalfUp(clamp(value, 0.0, 100.0)),
    tier: value !== null ? tierName : null,
    baseline_days: baselineDays,
    not_possible: reason,
    missing,
    parts,
  };
}

function notPossible(
  score: ScoreName,
  baselineDays: number,
  reason: string,
  missing: string[],
): ScoreResult {
  return result(score, null, null, baselineDays, reason, missing, {});
}

/** The days before `index`, at most BASELINE_WINDOW of them, oldest first. */
function baselineOf(days: DayInput[], index: number): DayInput[] {
  return days.slice(Math.max(0, index - BASELINE_WINDOW), index);
}

// --- rest --------------------------------------------------------------------------------------

/**
 * How restorative the night was, 0-100, from the device's own sleep stages. An estimate, not
 * medical.
 *
 * - duration against need: adults are advised 7-9 h (Hirshkowitz et al. 2015, sleep health 1:40);
 *   the need is the profile's sleep_need_min or 8 h.
 * - efficiency (time asleep / time in bed): 85 % or more counts as good (Ohayon et al. 2017,
 *   sleep health 3:6). here 65 % maps to 0 and 85 % or more to 100.
 * - deep share: deep (N3) sleep is about 15-25 % of a young adult's night (Ohayon et al. 2004,
 *   sleep 27:1255); 15 % or more maps to 100.
 * - light share: 55 % or less maps to 100, 80 % or more to 0 (same source).
 * - awake time after falling asleep: 10 min or less maps to 100, 60 min or more to 0 (Ohayon et
 *   al. 2017; the slope is a MOQ1 choice).
 *
 * the weights (40/20/15/10/15) are a MOQ1 choice, not a validated model.
 */
export function restScore(
  day: DayInput,
  baseline: DayInput[],
  profile: ScoreProfile,
): ScoreResult {
  let baselineDays = 0;
  for (const d of baseline) if (d.sleep) baselineDays += 1;
  const sleep = day.sleep;
  if (!sleep) return notPossible("rest", baselineDays, "no_sleep", ["sleep"]);
  const deep = sleep.deep_min;
  const light = sleep.light_min;
  const rem = sleep.rem_min;
  const awake = sleep.awake_min;
  const asleep = deep + light + rem;
  if (asleep <= 0) return notPossible("rest", baselineDays, "no_sleep", ["sleep"]);
  const need = !profile.sleep_need_min ? DEFAULT_SLEEP_NEED_MIN : profile.sleep_need_min;
  const duration = clamp(asleep / need, 0.0, 1.0) * 100.0;
  const efficiencyRatio = asleep / (asleep + awake);
  const efficiency = clamp((efficiencyRatio - 0.65) / 0.2, 0.0, 1.0) * 100.0;
  const deepShare = deep / asleep;
  const deepPart = clamp(deepShare / 0.15, 0.0, 1.0) * 100.0;
  const lightShare = light / asleep;
  const lightPart = clamp((0.8 - lightShare) / 0.25, 0.0, 1.0) * 100.0;
  const awakePart = clamp(1.0 - (awake - 10.0) / 50.0, 0.0, 1.0) * 100.0;
  const value =
    0.4 * duration + 0.2 * efficiency + 0.15 * deepPart + 0.1 * lightPart + 0.15 * awakePart;
  const parts: Record<string, number> = {
    asleep_min: asleep,
    need_min: need,
    duration,
    efficiency_ratio: efficiencyRatio,
    efficiency,
    deep_share: deepShare,
    deep: deepPart,
    light_share: lightShare,
    light: lightPart,
    awake: awakePart,
  };
  return result("rest", value, scoreTier(baselineDays), baselineDays, null, [], parts);
}

// --- recovery ----------------------------------------------------------------------------------

/**
 * How recovered the body looks this morning, 0-100, against the wearer's own baseline. An
 * estimate, not medical.
 *
 * - HRV: the night's device HRV, log-transformed and compared with the mean and spread of the
 *   log values of the baseline nights (Plews et al. 2012, eur j appl physiol 112:3729, and 2013,
 *   sports med 43:773). the device gives its own HRV number, not rMSSD from R-R intervals, so
 *   this is a trend of that value, not a clinical HRV.
 * - resting HR: above the wearer's own normal reads as less recovered (Buchheit 2014, front
 *   physiol 5:73).
 * - sleep: the rest score of the same night, when there is one.
 *
 * z-scores become points around 65: 65 + 15 * z. HRV weighs 0.6, resting HR 0.4; the result is
 * 70 % body signals and 30 % rest (a MOQ1 choice, not a validated model).
 */
export function recoveryScore(
  day: DayInput,
  baseline: DayInput[],
  profile: ScoreProfile,
): ScoreResult {
  const hrvBase: number[] = [];
  const rhrBase: number[] = [];
  for (const d of baseline) {
    // an HRV of 0 or below is no reading (the log needs a positive value)
    if (d.night_hrv && d.night_hrv > 0) hrvBase.push(d.night_hrv);
    if (d.resting_hr) rhrBase.push(d.resting_hr);
  }
  const baselineDays = hrvBase.length;
  const hrv = day.night_hrv;
  if (!hrv || hrv <= 0) return notPossible("recovery", baselineDays, "no_hrv", ["night_hrv"]);
  if (hrvBase.length === 0) return notPossible("recovery", 0, "no_baseline", ["baseline"]);
  const missing: string[] = [];
  const logs = hrvBase.map((h) => Math.log(h));
  const hrvMean = mean(logs);
  const hrvSd = Math.max(sampleSd(logs), HRV_SD_FLOOR);
  const zHrv = (Math.log(hrv) - hrvMean) / hrvSd;
  const parts: Record<string, number> = { z_hrv: zHrv };
  const rhr = day.resting_hr;
  let z: number;
  if (rhr && rhrBase.length > 0) {
    const rhrMean = mean(rhrBase);
    const rhrSd = Math.max(sampleSd(rhrBase), RHR_SD_FLOOR);
    const zRhr = (rhr - rhrMean) / rhrSd;
    parts["z_rhr"] = zRhr;
    z = 0.6 * zHrv - 0.4 * zRhr;
  } else {
    missing.push("resting_hr");
    z = zHrv;
  }
  const body = clamp(65.0 + 15.0 * z, 0.0, 100.0);
  parts["body"] = body;
  const rest = restScore(day, baseline, profile);
  let value: number;
  if (rest.value !== null) {
    parts["rest"] = rest.value;
    value = 0.7 * body + 0.3 * rest.value;
  } else {
    missing.push("sleep");
    value = body;
  }
  return result("recovery", value, scoreTier(baselineDays), baselineDays, null, missing, parts);
}

// --- effort ------------------------------------------------------------------------------------

/**
 * Age-predicted maximal heart rate: 208 - 0.7 * age (Tanaka, Monahan, Seals 2001, j am coll
 * cardiol 37:153). A population estimate; a measured maximum always wins.
 */
export function hrMaxTanaka(age: number): number {
  return 208.0 - 0.7 * age;
}

/**
 * How hard the heart worked today, 0-100, from the day's heart-rate samples. An estimate, not
 * medical.
 *
 * - intensity of each sample as a fraction of heart-rate reserve, (HR - rest) / (max - rest)
 *   (Karvonen, Kentala, Mustala 1957, ann med exp biol fenn 35:307).
 * - HR max: the profile's hr_max, else Tanaka's formula from the age (Tanaka et al. 2001).
 * - HR rest: the profile's resting_hr, else the median resting HR of today and the baseline.
 * - load as Edwards' TRIMP: minutes in each band of %HR max (50-60, 60-70, 70-80, 80-90, 90-100)
 *   weighted 1 to 5 (Edwards 1993, "the heart rate monitor book"). The score uses this number.
 * - Banister's TRIMP is reported alongside: minutes x %HRR x 0.64 e^(1.92 %HRR) for men and
 *   0.86 e^(1.67 %HRR) for women, the mean of both otherwise (Banister 1991, in "physiological
 *   testing of the high-performance athlete").
 * - score = 100 x TRIMP / (TRIMP + 150): a saturating curve, 150 gives 50 (a MOQ1 choice).
 *
 * samples of 0 (no reading) are skipped. the log holds one reading every few minutes, so short
 * bursts are missed: an approximation of the day, not of a workout.
 */
export function effortScore(
  day: DayInput,
  baseline: DayInput[],
  profile: ScoreProfile,
): ScoreResult {
  const rhrBase: number[] = [];
  for (const d of baseline) if (d.resting_hr) rhrBase.push(d.resting_hr);
  const baselineDays = rhrBase.length;
  const samples: number[] = [];
  for (const h of day.hr ?? []) if (h && h > 0) samples.push(h);
  if (samples.length === 0) {
    return notPossible("effort", baselineDays, "no_heart_rate", ["hr"]);
  }
  let hrMax: number;
  if (profile.hr_max) {
    hrMax = profile.hr_max;
  } else if (profile.age) {
    hrMax = hrMaxTanaka(profile.age);
  } else {
    return notPossible("effort", baselineDays, "no_age", ["age"]);
  }
  let hrRest: number;
  if (profile.resting_hr) {
    hrRest = profile.resting_hr;
  } else {
    const rests = [...rhrBase];
    if (day.resting_hr) rests.push(day.resting_hr);
    if (rests.length === 0) {
      return notPossible("effort", baselineDays, "no_resting_hr", ["resting_hr"]);
    }
    hrRest = median(rests);
  }
  if (hrMax <= hrRest) {
    return notPossible("effort", baselineDays, "no_heart_rate_reserve", ["hr_max"]);
  }
  const interval = !day.hr_interval_min ? 5 : day.hr_interval_min;
  let edwards = 0.0;
  let banister = 0.0;
  const zoneMin = [0.0, 0.0, 0.0, 0.0, 0.0];
  let peak = 0.0;
  const sex = profile.sex || "other";
  for (const hr of samples) {
    const hrr = clamp((hr - hrRest) / (hrMax - hrRest), 0.0, 1.0);
    if (hrr > peak) peak = hrr;
    const pctMax = hr / hrMax;
    let zone = pctMax >= 0.5 ? Math.floor((pctMax - 0.5) * 10.0) : -1;
    if (zone > 4) zone = 4;
    if (zone >= 0) {
      zoneMin[zone] = (zoneMin[zone] as number) + interval;
      edwards += interval * (zone + 1);
    }
    const male = 0.64 * Math.exp(1.92 * hrr);
    const female = 0.86 * Math.exp(1.67 * hrr);
    const weight = sex === "male" ? male : sex === "female" ? female : (male + female) / 2.0;
    banister += interval * hrr * weight;
  }
  const value = (100.0 * edwards) / (edwards + EFFORT_HALF);
  const parts: Record<string, number> = {
    hr_max: hrMax,
    hr_rest: hrRest,
    trimp_edwards: edwards,
    trimp_banister: banister,
    peak_hrr: peak,
    zone1_min: zoneMin[0] as number,
    zone2_min: zoneMin[1] as number,
    zone3_min: zoneMin[2] as number,
    zone4_min: zoneMin[3] as number,
    zone5_min: zoneMin[4] as number,
  };
  let tierName: ScoreTier;
  if (profile.hr_max && profile.resting_hr) {
    tierName = "solid"; // both anchors given by the wearer, no baseline needed
  } else {
    tierName = scoreTier(baselineDays);
  }
  const missing = profile.hr_max ? [] : ["hr_max"];
  return result("effort", value, tierName, baselineDays, null, missing, parts);
}

// --- all three ---------------------------------------------------------------------------------

/**
 * The three scores of days[index] (the last day by default), its baseline the days before.
 * `days` is oldest first, one entry per day.
 */
export function dailyScores(
  days: DayInput[],
  profile: ScoreProfile,
  index?: number,
): DailyScores {
  if (days.length === 0) throw new Error("no days");
  const i = index === undefined ? days.length - 1 : index;
  const day = days[i] as DayInput;
  const base = baselineOf(days, i);
  return {
    date: day.date,
    recovery: recoveryScore(day, base, profile),
    effort: effortScore(day, base, profile),
    rest: restScore(day, base, profile),
  };
}
