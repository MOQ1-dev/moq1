"""Golden vectors of the scores: fixed inputs, the reference answers, and the UI strings.

``moq1 sdk`` writes them to ``sdk/vectors/scores.json``; the typescript and kotlin ports load
that file and must give the same answers (scores exactly, the parts to 1e-9). The inputs are made
by plain arithmetic, no random numbers, so anyone can read what each case means.

Each case states what is expected *before* the numbers are computed (``expect``): the test
suite checks those statements too (pre-registered behaviour, see the scores validation rules).
"""

from __future__ import annotations

from typing import Any

from moq1.analytics.scores import (
    BASELINE_WINDOW,
    TIER_BUILDING,
    TIER_SOLID,
    daily_scores,
    hr_max_tanaka,
    round_half_up,
)
from moq1.analytics.strings import SCORE_STRINGS

START = (2026, 11, 1)


def _date(i: int) -> str:
    # november has 30 days; the cases stay below 40 days
    y, m, d = START
    d += i
    if d > 30:
        m, d = m + 1, d - 30
    return f"{y:04d}-{m:02d}-{d:02d}"


def _hr_day(interval: int, rest: int, workout: tuple[int, int, int] | None, i: int) -> list[int]:
    """One day of heart-rate samples: night near ``rest``, daytime higher, an optional workout
    ``(start minute, minutes, bpm)``, and a gap of no readings (0) every so often."""
    out = []
    for k in range(24 * 60 // interval):
        minute = k * interval
        if minute < 7 * 60:
            hr = rest + (k + i) % 4
        elif minute < 22 * 60:
            hr = 72 + (k * 7 + i * 3) % 19
            if (k + i) % 13 == 0:
                hr = 98 + (k % 3) * 3  # now and then some brisk walking
        else:
            hr = rest + 8 + (k + i) % 5
        if workout and workout[0] <= minute < workout[0] + workout[1]:
            hr = workout[2] + (k % 3) * 4
        if (k + i) % 23 == 0:
            hr = 0
        out.append(hr)
    return out


def normal_day(i: int, interval: int = 15) -> dict[str, Any]:
    return {
        "date": _date(i),
        "sleep": {
            "deep_min": 80 + (i * 5) % 25,
            "light_min": 230 + (i * 11) % 40,
            "rem_min": 95 + (i * 3) % 20,
            "awake_min": 8 + (i * 7) % 10,
        },
        "night_hrv": 50.0 + ((i * 7) % 9) - 4,
        "resting_hr": 56.0 + (i * 5) % 3,
        "hr": _hr_day(interval, 54, None, i),
        "hr_interval_min": interval,
    }


def hard_day(i: int, interval: int = 15) -> dict[str, Any]:
    day = normal_day(i, interval)
    day["hr"] = _hr_day(interval, 54, (17 * 60, 75, 150), i)
    return day


def morning_after(i: int, bad_night: bool) -> dict[str, Any]:
    """The day after a hard day: HRV down, resting HR up; ``bad_night``: a short broken night."""
    day = normal_day(i)
    day["night_hrv"] = 38.0
    day["resting_hr"] = 63.0
    if bad_night:
        day["sleep"] = {"deep_min": 25, "light_min": 190, "rem_min": 45, "awake_min": 55}
    return day


PROFILE = {"age": 30, "sex": "other", "hr_max": None, "resting_hr": None, "sleep_need_min": 480}


def cases() -> list[dict[str, Any]]:
    base = [normal_day(i) for i in range(16)]
    story = [normal_day(i) for i in range(14)] + [hard_day(14), morning_after(15, True)]
    no_sleep = [normal_day(i) for i in range(5)]
    no_sleep[-1] = dict(no_sleep[-1], sleep=None)
    no_hrv = [normal_day(i) for i in range(5)]
    no_hrv[-1] = dict(no_hrv[-1], night_hrv=None)
    no_rhr = [normal_day(i) for i in range(5)]
    no_rhr[-1] = dict(no_rhr[-1], resting_hr=None)
    no_hr = [normal_day(i) for i in range(3)]
    no_hr[-1] = dict(no_hr[-1], hr=[0] * 96)
    fine = [normal_day(i, interval=5) for i in range(4)]
    fine[-1] = hard_day(3, interval=5)
    long_run = [normal_day(i) for i in range(BASELINE_WINDOW + 4)]
    edges = [normal_day(i) for i in range(6)]
    edges[2] = dict(edges[2], hr_interval_min=None, hr=[0, 160, 175, 190, 55] * 12)
    edges[3] = dict(edges[3], night_hrv=0)
    edges[4] = dict(edges[4], night_hrv=-12.5)
    sleepless = {"deep_min": 0, "light_min": 0, "rem_min": 0, "awake_min": 30}
    edges[5] = dict(edges[5], sleep=sleepless)
    return [
        {
            "name": "baseline weeks",
            "profile": PROFILE,
            "days": base,
            "expect": [
                "day 1 has no baseline: recovery is not possible (no_baseline)",
                f"tiers: calibrating, building at {TIER_BUILDING} days, solid at {TIER_SOLID}",
                "every rest and effort is a number",
            ],
        },
        {
            "name": "hard day then a bad night",
            "profile": PROFILE,
            "days": story,
            "expect": [
                "the hard day's effort is clearly above every ordinary day's",
                "the morning after: recovery and rest are the lowest of the case",
            ],
        },
        {
            "name": "no sleep recorded",
            "profile": PROFILE,
            "days": no_sleep,
            "expect": ["last day: rest not possible (no_sleep); recovery a number without sleep"],
        },
        {
            "name": "no HRV",
            "profile": PROFILE,
            "days": no_hrv,
            "expect": ["last day: recovery not possible (no_hrv)"],
        },
        {
            "name": "no resting HR",
            "profile": PROFILE,
            "days": no_rhr,
            "expect": ["last day: recovery a number, resting_hr listed as missing"],
        },
        {
            "name": "no heart-rate readings",
            "profile": PROFILE,
            "days": no_hr,
            "expect": ["last day: effort not possible (no_heart_rate)"],
        },
        {
            "name": "wearer sets HR max and rest, male",
            "profile": {
                "age": 45,
                "sex": "male",
                "hr_max": 182,
                "resting_hr": 52,
                "sleep_need_min": 450,
            },
            "days": fine,
            "expect": ["effort is solid from day 1 (both anchors set)", "5-minute samples"],
        },
        {
            "name": "female, no age and no HR max",
            "profile": {
                "age": None,
                "sex": "female",
                "hr_max": None,
                "resting_hr": None,
                "sleep_need_min": None,
            },
            "days": base[:3],
            "expect": ["effort not possible (no_age); rest uses the 8 h default need"],
        },
        {
            "name": "female with age",
            "profile": {
                "age": 28,
                "sex": "female",
                "hr_max": None,
                "resting_hr": None,
                "sleep_need_min": 510,
            },
            "days": story,
            "expect": ["the same story as above with the female Banister weights"],
        },
        {
            "name": "longer than the baseline window",
            "profile": PROFILE,
            "days": long_run,
            "expect": [f"baseline_days never exceeds {BASELINE_WINDOW}"],
        },
        {
            "name": "edges: odd inputs",
            "profile": {"age": 0, "sex": "", "hr_max": 0, "resting_hr": 0, "sleep_need_min": 0},
            "days": edges,
            "expect": [
                "age, hr_max, resting_hr and sleep_need_min of 0 count as not set: effort "
                "not possible (no_age), rest uses the 8 h default",
            ],
        },
        {
            "name": "edges: above HR max, no interval, zero and negative HRV",
            "profile": {"age": 30, "sex": None, "hr_max": 150, "resting_hr": None},
            "days": edges,
            "expect": [
                "readings above HR max count in the top band (zone5_min)",
                "a missing hr_interval_min counts as 5 minutes",
                "an HRV of 0 or below is no reading: recovery not possible (no_hrv) that day",
                "a night of only awake minutes: rest not possible (no_sleep)",
            ],
        },
        {
            "name": "edges: HR max not above rest",
            "profile": {"age": 30, "sex": "male", "hr_max": 60, "resting_hr": 61},
            "days": edges[:2],
            "expect": ["effort not possible (no_heart_rate_reserve)"],
        },
    ]


def build() -> dict[str, Any]:
    out_cases = []
    for case in cases():
        expected = [
            daily_scores(case["days"], case["profile"], i) for i in range(len(case["days"]))
        ]
        out_cases.append({**case, "expected": expected})
    return {
        "round_half_up": [
            [x, round_half_up(x)] for x in (0.5, 1.5, 2.5, 49.5, 99.49999, -0.5, 0.0)
        ],
        "hr_max_tanaka": [[age, hr_max_tanaka(age)] for age in (20, 30, 45, 61.5)],
        "strings": SCORE_STRINGS,
        "cases": out_cases,
    }
