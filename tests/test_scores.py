"""Daily scores (moq1.analytics): pre-registered behaviour, the golden vectors, the twin story.

The behaviour tests below were written before the numbers were looked at
(the scores validation rules, rule 1). They check directions and boundaries, never a
number the scorer produced itself.
"""

from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import pytest

from moq1 import sdkgen
from moq1.analytics import SCORE_STRINGS, daily_scores, hr_max_tanaka, round_half_up, tier
from moq1.analytics.from_history import days_from_state, profile_from_state, resting_hr
from moq1.analytics.scores import BASELINE_WINDOW, effort_score, recovery_score, rest_score
from moq1.analytics.vectors import PROFILE, hard_day, morning_after, normal_day
from moq1.core.state import DeviceState

ROOT = Path(__file__).resolve().parents[1]


# --- pre-registered behaviour -------------------------------------------------------------------


def test_round_half_up_is_the_same_everywhere():
    assert [round_half_up(x) for x in (0.5, 1.5, 2.5, -0.5)] == [1, 2, 3, 0]


def test_tanaka():
    assert hr_max_tanaka(30) == pytest.approx(187.0)


def test_tiers():
    assert [tier(n) for n in (0, 2, 3, 13, 14, 40)] == [
        "calibrating", "calibrating", "building", "building", "solid", "solid",
    ]  # fmt: skip


def test_scores_stay_in_range_and_are_integers():
    days = [normal_day(i) for i in range(20)] + [hard_day(20), morning_after(21, True)]
    for i in range(len(days)):
        out = daily_scores(days, PROFILE, i)
        for name in ("recovery", "effort", "rest"):
            v = out[name]["value"]
            assert v is None or (isinstance(v, int) and 0 <= v <= 100)


def test_the_day_itself_is_never_its_own_baseline():
    days = [normal_day(i) for i in range(5)]
    assert daily_scores(days, PROFILE, 0)["recovery"]["not_possible"] == "no_baseline"
    assert daily_scores(days, PROFILE, 4)["recovery"]["baseline_days"] == 4


def test_baseline_is_capped():
    days = [normal_day(i) for i in range(BASELINE_WINDOW + 6)]
    assert daily_scores(days, PROFILE)["rest"]["baseline_days"] == BASELINE_WINDOW


def test_a_hard_day_raises_effort():
    days = [normal_day(i) for i in range(10)]
    quiet = effort_score(days[9], days[:9], PROFILE)["value"]
    hard = effort_score(hard_day(9), days[:9], PROFILE)["value"]
    assert hard > quiet + 20


def test_lower_hrv_and_higher_resting_hr_lower_recovery():
    days = [normal_day(i) for i in range(10)]
    normal = recovery_score(days[9], days[:9], PROFILE)["value"]
    after = recovery_score(morning_after(9, False), days[:9], PROFILE)["value"]
    assert after < normal - 20


def test_a_short_broken_night_lowers_rest():
    good = rest_score(normal_day(3), [], PROFILE)["value"]
    bad = rest_score(morning_after(3, True), [], PROFILE)["value"]
    assert bad < good - 25


def test_missing_inputs_say_not_possible():
    day = dict(normal_day(5), sleep=None, night_hrv=None, hr=[0] * 96)
    base = [normal_day(i) for i in range(5)]
    out = daily_scores(base + [day], PROFILE)
    assert out["rest"]["not_possible"] == "no_sleep"
    assert out["recovery"]["not_possible"] == "no_hrv"
    assert out["effort"]["not_possible"] == "no_heart_rate"
    for name in ("recovery", "effort", "rest"):
        assert out[name]["value"] is None and out[name]["tier"] is None
    no_age = dict(PROFILE, age=None)
    assert effort_score(base[4], base[:4], no_age)["not_possible"] == "no_age"


def test_a_measured_hr_max_wins_over_the_formula():
    p = dict(PROFILE, hr_max=200)
    out = effort_score(hard_day(3), [normal_day(i) for i in range(3)], p)
    assert out["parts"]["hr_max"] == 200
    assert "hr_max" not in out["missing"]


def test_strings_cover_four_languages_and_are_lowercase():
    keys = set(SCORE_STRINGS["en"])
    assert set(SCORE_STRINGS) == {"en", "pt-BR", "es", "fr"}
    for lang, table in SCORE_STRINGS.items():
        assert set(table) == keys, lang
        for text in table.values():
            assert text == text.lower(), (lang, text)


# --- golden vectors -----------------------------------------------------------------------------


def test_score_vectors_are_current():
    files = sdkgen.render(ROOT, "vectors")
    on_disk = (ROOT / "sdk" / "vectors" / "scores.json").read_text("utf-8")
    assert files["vectors/scores.json"] == on_disk, "run: uv run moq1 sdk"


def test_score_vectors_hold_every_case_with_answers():
    data = json.loads((ROOT / "sdk" / "vectors" / "scores.json").read_text("utf-8"))
    assert len(data["cases"]) >= 8
    for case in data["cases"]:
        assert case["expect"], case["name"]
        assert len(case["expected"]) == len(case["days"])


# --- the twin's story ---------------------------------------------------------------------------


@pytest.mark.parametrize("hour", [15, 9])
def test_twin_history_yields_all_three_scores(hour):
    now = datetime(2026, 12, 12, hour, 0)
    state = DeviceState.seeded(host_now=lambda: now)
    days = days_from_state(state)
    profile = profile_from_state(state)
    assert len(days) == 7
    rows = [daily_scores(days, profile, i) for i in range(len(days))]
    # every score is a number from the second day on, with a sensible tier
    for row in rows[1:]:
        for name in ("recovery", "effort", "rest"):
            assert row[name]["value"] is not None, (row["date"], name)
    assert rows[-1]["recovery"]["tier"] == "building"  # six days of baseline
    assert rows[1]["recovery"]["tier"] == "calibrating"
    # the story: yesterday the hardest day, last night the worst night, today least recovered
    efforts = [r["effort"]["value"] for r in rows[:-1]]
    assert efforts[-1] == max(efforts)
    assert rows[-1]["rest"]["value"] == min(r["rest"]["value"] for r in rows)
    assert rows[-1]["recovery"]["value"] == min(r["recovery"]["value"] for r in rows[1:])


def test_twin_history_before_eight_has_no_night_yet():
    # the twin logs last night from 08:00 (its existing rule); before that rest says so
    now = datetime(2026, 12, 12, 3, 0)
    state = DeviceState.seeded(host_now=lambda: now)
    days = days_from_state(state)
    today = daily_scores(days, profile_from_state(state))
    assert today["rest"]["not_possible"] == "no_sleep"
    assert today["recovery"]["value"] is not None and "sleep" in today["recovery"]["missing"]


@pytest.mark.parametrize(
    "flags", [["--age", "-5"], ["--hr-max", "0"], ["--hr-max", "60", "--resting-hr", "70"]]
)
def test_cli_scores_refuses_bad_flags(flags):
    out = subprocess.run(
        [sys.executable, "-m", "moq1", "scores", "--json", *flags],
        capture_output=True, text=True, cwd=ROOT,
    )  # fmt: skip
    assert out.returncode == 2
    assert json.loads(out.stdout)["ok"] is False


def test_twin_story_is_deterministic():
    now = datetime(2026, 12, 12, 15, 0)
    a = days_from_state(DeviceState.seeded(seed=3, host_now=lambda: now))
    b = days_from_state(DeviceState.seeded(seed=3, host_now=lambda: now))
    assert a == b


def test_resting_hr_takes_the_three_lowest_night_values():
    values = [0, 60, 52, 50, 70, 51] + [90] * 300
    assert resting_hr(values) == pytest.approx(51.0)


def test_cli_scores_json():
    out = subprocess.run(
        [sys.executable, "-m", "moq1", "scores", "--json"],
        capture_output=True, text=True, check=True, cwd=ROOT,
    )  # fmt: skip
    data = json.loads(out.stdout)
    assert len(data["days"]) == 7
    assert "estimate, not medical" in data["disclaimer"]
    assert {"recovery", "effort", "rest"} <= set(data["days"][-1])
