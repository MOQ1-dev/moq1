"""Three daily scores, each 0-100: recovery, effort and rest.

This is the reference implementation. The typescript (``sdk/ts/src/analytics/``) and kotlin
(``sdk/kotlin/.../analytics/``) ports must give the same numbers; ``moq1 sdk`` writes golden
vectors from this file into ``sdk/vectors/scores.json`` and both ports run them.

Every score is an approximation built from published methods, not a clinical measure: an
estimate, not medical. Each function names its source in a comment; ``docs/scores.md`` has the
full list. Rules every port keeps:

- plain arithmetic in the order written here, so the three languages agree to the last digit;
- a score is rounded with ``round_half_up`` (``floor(x + 0.5)``), never the language's own round;
- a missing input gives ``value: None`` with a ``not_possible`` reason, never a made-up number;
- the baseline is the days *before* the scored day, never the day itself.

Inputs are plain dicts (the same shape as the JSON vectors), so a port can mirror them 1:1.

A day (``DayInput``)::

    {
      "date": "2026-12-11",            # ISO date, one entry per day, oldest first
      "sleep": {                        # the night that ended on this date, or None
        "deep_min": 90, "light_min": 230, "rem_min": 100, "awake_min": 12,
      },
      "night_hrv": 52.0,                # mean device HRV of the night, or None (device unit)
      "resting_hr": 56.0,               # lowest steady heart rate of the night, bpm, or None
      "hr": [72, 0, 75, ...],           # heart-rate samples of the day, 0 = no reading
      "hr_interval_min": 5,             # minutes between two samples of ``hr``
    }

A profile::

    {"age": 30, "sex": "other", "hr_max": None, "resting_hr": None, "sleep_need_min": 480}
"""

from __future__ import annotations

import math
from typing import Any

# --- tunables (all in one place; a change regenerates the vectors) -------------------------------

BASELINE_WINDOW = 28  # days before the scored day that form the baseline
TIER_BUILDING = 3  # baseline days needed for "building"
TIER_SOLID = 14  # baseline days needed for "solid"
DEFAULT_SLEEP_NEED_MIN = 480  # 8 h, inside the 7-9 h adults are advised (Hirshkowitz et al. 2015)
HRV_SD_FLOOR = 0.05  # floor of the spread of ln(HRV), so one quiet week does not inflate z
RHR_SD_FLOOR = 1.0  # floor of the spread of resting HR, bpm
EFFORT_HALF = 150.0  # TRIMP that gives an effort of 50 (a MOQ1 choice, see docs/scores.md)

NOT_POSSIBLE = "not possible from this data"


def round_half_up(x: float) -> int:
    """The one rounding rule of every port: halves go up (2.5 -> 3)."""
    return int(math.floor(x + 0.5))


def clamp(x: float, lo: float, hi: float) -> float:
    return lo if x < lo else hi if x > hi else x


def mean(xs: list[float]) -> float:
    total = 0.0
    for x in xs:
        total += x
    return total / len(xs)


def sample_sd(xs: list[float]) -> float:
    """Sample standard deviation (n - 1); 0 for fewer than two values."""
    if len(xs) < 2:
        return 0.0
    m = mean(xs)
    acc = 0.0
    for x in xs:
        acc += (x - m) * (x - m)
    return math.sqrt(acc / (len(xs) - 1))


def median(xs: list[float]) -> float:
    s = sorted(xs)
    n = len(s)
    mid = n // 2
    return s[mid] if n % 2 else (s[mid - 1] + s[mid]) / 2.0


def tier(baseline_days: int) -> str:
    """Confidence tier from how many days of baseline exist."""
    if baseline_days >= TIER_SOLID:
        return "solid"
    if baseline_days >= TIER_BUILDING:
        return "building"
    return "calibrating"


def _result(
    score: str,
    value: float | None,
    tier_name: str | None,
    baseline_days: int,
    reason: str | None,
    missing: list[str],
    parts: dict[str, float],
) -> dict[str, Any]:
    return {
        "score": score,
        "value": None if value is None else round_half_up(clamp(value, 0.0, 100.0)),
        "tier": tier_name if value is not None else None,
        "baseline_days": baseline_days,
        "not_possible": reason,
        "missing": missing,
        "parts": parts,
    }


def _not_possible(
    score: str, baseline_days: int, reason: str, missing: list[str]
) -> dict[str, Any]:
    return _result(score, None, None, baseline_days, reason, missing, {})


def _baseline(days: list[dict[str, Any]], index: int) -> list[dict[str, Any]]:
    """The days before ``index``, at most ``BASELINE_WINDOW`` of them, oldest first."""
    return days[max(0, index - BASELINE_WINDOW) : index]


# --- rest ---------------------------------------------------------------------------------------


def rest_score(
    day: dict[str, Any], baseline: list[dict[str, Any]], profile: dict[str, Any]
) -> dict[str, Any]:
    """How restorative the night was, 0-100, from the device's own sleep stages.

    - duration against need: adults are advised 7-9 h (Hirshkowitz et al. 2015, sleep health 1:40);
      the need is the profile's ``sleep_need_min`` or 8 h.
    - efficiency (time asleep / time in bed): 85 % or more counts as good sleep quality
      (Ohayon et al. 2017, sleep health 3:6). here 65 % maps to 0 and 85 % or more to 100.
    - deep share: deep (N3) sleep is about 15-25 % of a young adult's night (Ohayon et al. 2004,
      sleep 27:1255); 15 % or more maps to 100.
    - light share: a night that is mostly light sleep restores less; 55 % or less maps to 100,
      80 % or more to 0 (same source, adult light-sleep share about 50-60 %).
    - awake time after falling asleep (WASO): 10 min or less maps to 100, 60 min or more to 0
      (Ohayon et al. 2017 count 20 min or less as good; the slope is a MOQ1 choice).

    the weights (40/20/15/10/15) are a MOQ1 choice, published here, not a validated model.
    """
    baseline_days = sum(1 for d in baseline if d.get("sleep"))
    sleep = day.get("sleep")
    if not sleep:
        return _not_possible("rest", baseline_days, "no_sleep", ["sleep"])
    deep, light, rem = float(sleep["deep_min"]), float(sleep["light_min"]), float(sleep["rem_min"])
    awake = float(sleep["awake_min"])
    asleep = deep + light + rem
    if asleep <= 0:
        return _not_possible("rest", baseline_days, "no_sleep", ["sleep"])
    need = float(profile.get("sleep_need_min") or DEFAULT_SLEEP_NEED_MIN)
    duration = clamp(asleep / need, 0.0, 1.0) * 100.0
    efficiency_ratio = asleep / (asleep + awake)
    efficiency = clamp((efficiency_ratio - 0.65) / 0.20, 0.0, 1.0) * 100.0
    deep_share = deep / asleep
    deep_part = clamp(deep_share / 0.15, 0.0, 1.0) * 100.0
    light_share = light / asleep
    light_part = clamp((0.80 - light_share) / 0.25, 0.0, 1.0) * 100.0
    awake_part = clamp(1.0 - (awake - 10.0) / 50.0, 0.0, 1.0) * 100.0
    value = (
        0.40 * duration
        + 0.20 * efficiency
        + 0.15 * deep_part
        + 0.10 * light_part
        + 0.15 * awake_part
    )
    parts = {
        "asleep_min": asleep,
        "need_min": need,
        "duration": duration,
        "efficiency_ratio": efficiency_ratio,
        "efficiency": efficiency,
        "deep_share": deep_share,
        "deep": deep_part,
        "light_share": light_share,
        "light": light_part,
        "awake": awake_part,
    }
    return _result("rest", value, tier(baseline_days), baseline_days, None, [], parts)


# --- recovery -----------------------------------------------------------------------------------


def recovery_score(
    day: dict[str, Any], baseline: list[dict[str, Any]], profile: dict[str, Any]
) -> dict[str, Any]:
    """How recovered the body looks this morning, 0-100, against the wearer's own baseline.

    - HRV: the night's device HRV, log-transformed and compared with the mean and spread of the
      log values of the baseline nights (Plews et al. 2012, eur j appl physiol 112:3729, and
      2013, sports med 43:773: ln rMSSD against a rolling personal baseline). our devices give
      their own HRV number, not rMSSD from R-R intervals, so this is a trend of the device's
      value, not a clinical HRV.
    - resting HR: a resting heart rate above the wearer's own normal is read as less recovered
      (Buchheit 2014, front physiol 5:73).
    - sleep: the rest score of the same night, when there is one.

    z-scores become points around 65 (the score of an ordinary day): 65 + 15 * z. HRV weighs 0.6,
    resting HR 0.4; the result is 70 % body signals and 30 % rest. these weights are a MOQ1
    choice, published here, not a validated model.
    """
    # an HRV of 0 or below is no reading (the log needs a positive value)
    hrv_base = [float(d["night_hrv"]) for d in baseline if (d.get("night_hrv") or 0) > 0]
    rhr_base = [float(d["resting_hr"]) for d in baseline if d.get("resting_hr")]
    baseline_days = len(hrv_base)
    hrv = day.get("night_hrv")
    if not hrv or hrv <= 0:
        return _not_possible("recovery", baseline_days, "no_hrv", ["night_hrv"])
    if not hrv_base:
        return _not_possible("recovery", 0, "no_baseline", ["baseline"])
    missing: list[str] = []
    logs = [math.log(h) for h in hrv_base]
    hrv_mean = mean(logs)
    hrv_sd = max(sample_sd(logs), HRV_SD_FLOOR)
    z_hrv = (math.log(float(hrv)) - hrv_mean) / hrv_sd
    parts: dict[str, float] = {"z_hrv": z_hrv}
    rhr = day.get("resting_hr")
    if rhr and rhr_base:
        rhr_mean = mean(rhr_base)
        rhr_sd = max(sample_sd(rhr_base), RHR_SD_FLOOR)
        z_rhr = (float(rhr) - rhr_mean) / rhr_sd
        parts["z_rhr"] = z_rhr
        z = 0.6 * z_hrv - 0.4 * z_rhr
    else:
        missing.append("resting_hr")
        z = z_hrv
    body = clamp(65.0 + 15.0 * z, 0.0, 100.0)
    parts["body"] = body
    rest = rest_score(day, baseline, profile)
    if rest["value"] is not None:
        parts["rest"] = float(rest["value"])
        value = 0.7 * body + 0.3 * float(rest["value"])
    else:
        missing.append("sleep")
        value = body
    return _result("recovery", value, tier(baseline_days), baseline_days, None, missing, parts)


# --- effort -------------------------------------------------------------------------------------


def hr_max_tanaka(age: float) -> float:
    """Age-predicted maximal heart rate: 208 - 0.7 * age (Tanaka, Monahan, Seals 2001, j am
    coll cardiol 37:153). a population estimate; a measured maximum always wins."""
    return 208.0 - 0.7 * age


def effort_score(
    day: dict[str, Any], baseline: list[dict[str, Any]], profile: dict[str, Any]
) -> dict[str, Any]:
    """How hard the heart worked today, 0-100, from the day's heart-rate samples.

    - intensity of each sample as a fraction of heart-rate reserve, (HR - rest) / (max - rest)
      (Karvonen, Kentala, Mustala 1957, ann med exp biol fenn 35:307).
    - HR max: the profile's ``hr_max``, else Tanaka's formula from the age.
    - HR rest: the profile's ``resting_hr``, else the median resting HR of today and the
      baseline days.
    - load as Edwards' TRIMP: minutes in each band of %HR max (50-60, 60-70, 70-80, 80-90,
      90-100) weighted 1 to 5 (Edwards 1993, "the heart rate monitor book"). this is the number
      the score uses.
    - Banister's TRIMP is reported alongside: minutes x %HRR x 0.64 e^(1.92 %HRR) for men and
      0.86 e^(1.67 %HRR) for women, the mean of both otherwise (Banister 1991, in "physiological
      testing of the high-performance athlete").
    - score = 100 x TRIMP / (TRIMP + 150): a saturating curve, so 150 gives 50 (a MOQ1 choice).

    samples of 0 (no reading) are skipped. our heart-rate log holds one reading every few
    minutes, so short bursts are missed: an approximation of the day, not of a workout.
    """
    rhr_base = [float(d["resting_hr"]) for d in baseline if d.get("resting_hr")]
    baseline_days = len(rhr_base)
    samples = [float(h) for h in day.get("hr") or [] if h and h > 0]
    if not samples:
        return _not_possible("effort", baseline_days, "no_heart_rate", ["hr"])
    hr_max = profile.get("hr_max")
    if hr_max:
        hr_max = float(hr_max)
    elif profile.get("age"):
        hr_max = hr_max_tanaka(float(profile["age"]))
    else:
        return _not_possible("effort", baseline_days, "no_age", ["age"])
    hr_rest = profile.get("resting_hr")
    if hr_rest:
        hr_rest = float(hr_rest)
    else:
        rests = list(rhr_base)
        if day.get("resting_hr"):
            rests.append(float(day["resting_hr"]))
        if not rests:
            return _not_possible("effort", baseline_days, "no_resting_hr", ["resting_hr"])
        hr_rest = median(rests)
    if hr_max <= hr_rest:
        return _not_possible("effort", baseline_days, "no_heart_rate_reserve", ["hr_max"])
    interval = float(day.get("hr_interval_min") or 5)
    edwards = 0.0
    banister = 0.0
    zone_min = [0.0, 0.0, 0.0, 0.0, 0.0]
    peak = 0.0
    sex = profile.get("sex") or "other"
    for hr in samples:
        hrr = clamp((hr - hr_rest) / (hr_max - hr_rest), 0.0, 1.0)
        if hrr > peak:
            peak = hrr
        pct_max = hr / hr_max
        zone = int(math.floor((pct_max - 0.5) * 10.0)) if pct_max >= 0.5 else -1
        if zone > 4:
            zone = 4
        if zone >= 0:
            zone_min[zone] += interval
            edwards += interval * (zone + 1)
        male = 0.64 * math.exp(1.92 * hrr)
        female = 0.86 * math.exp(1.67 * hrr)
        weight = male if sex == "male" else female if sex == "female" else (male + female) / 2.0
        banister += interval * hrr * weight
    value = 100.0 * edwards / (edwards + EFFORT_HALF)
    parts = {
        "hr_max": hr_max,
        "hr_rest": hr_rest,
        "trimp_edwards": edwards,
        "trimp_banister": banister,
        "peak_hrr": peak,
        "zone1_min": zone_min[0],
        "zone2_min": zone_min[1],
        "zone3_min": zone_min[2],
        "zone4_min": zone_min[3],
        "zone5_min": zone_min[4],
    }
    if profile.get("hr_max") and profile.get("resting_hr"):
        tier_name = "solid"  # both anchors given by the wearer, no baseline needed
    else:
        tier_name = tier(baseline_days)
    missing = [] if profile.get("hr_max") else ["hr_max"]
    return _result("effort", value, tier_name, baseline_days, None, missing, parts)


# --- all three ----------------------------------------------------------------------------------


def daily_scores(
    days: list[dict[str, Any]], profile: dict[str, Any], index: int | None = None
) -> dict[str, Any]:
    """The three scores of ``days[index]`` (the last day by default), its baseline the days before.

    ``days`` is oldest first, one entry per day.
    """
    if not days:
        raise ValueError("no days")
    i = len(days) - 1 if index is None else index
    day, base = days[i], _baseline(days, i)
    return {
        "date": day["date"],
        "recovery": recovery_score(day, base, profile),
        "effort": effort_score(day, base, profile),
        "rest": rest_score(day, base, profile),
    }
