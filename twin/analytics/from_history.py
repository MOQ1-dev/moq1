"""From device history to the daily inputs of the scores (``DayInput``, see scores.py).

The rules are the same an app follows with the decoded history answers (docs/scores.md,
"from history to inputs"); here they read the twin's state, which holds the same logs:

- sleep: the night that ended on that date (``sleep_history``), minutes per stage summed;
  awake spells are ``awake_min``.
- night HRV: the mean of the non-zero HRV log values (``hrv_history``, every 30 min) between
  00:00 and 07:00.
- resting HR: the mean of the 3 lowest non-zero heart-rate log values (``heart_rate_history``,
  every 5 min) between 00:00 and 07:00. a simple, stated approximation of a resting heart rate.
- hr: the whole heart-rate log of the day, 0 = no reading.

These are approximations: our devices give a log value every few minutes, not beat-to-beat data.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from moq1.core.state import HR_SLOT_MINUTES, HRV_SLOT_MINUTES, DeviceState

NIGHT_END_MIN = 7 * 60


def night_hrv(values: list[int], slot_minutes: int = HRV_SLOT_MINUTES) -> float | None:
    night = [v for v in values[: NIGHT_END_MIN // slot_minutes] if v > 0]
    return sum(night) / len(night) if night else None


def resting_hr(values: list[int], slot_minutes: int = HR_SLOT_MINUTES) -> float | None:
    night = sorted(v for v in values[: NIGHT_END_MIN // slot_minutes] if v > 0)[:3]
    return sum(night) / len(night) if night else None


def sleep_input(stages: list[tuple[str, int]]) -> dict[str, int] | None:
    out = {"deep_min": 0, "light_min": 0, "rem_min": 0, "awake_min": 0}
    for name, minutes in stages:
        key = f"{name}_min"
        if key in out:
            out[key] += minutes
    return out if out["deep_min"] + out["light_min"] + out["rem_min"] > 0 else None


def days_from_state(state: DeviceState) -> list[dict[str, Any]]:
    """One ``DayInput`` per day the twin has a log for, oldest first."""
    nights = {n.day: n for n in state.sleep_log}
    dates: set[date] = set(state.hr_days) | set(state.hrv_days) | set(nights)
    out = []
    for day in sorted(dates):
        night = nights.get(day)
        out.append(
            {
                "date": day.isoformat(),
                "sleep": sleep_input(night.stages) if night else None,
                "night_hrv": night_hrv(state.hrv_days.get(day, [])),
                "resting_hr": resting_hr(state.hr_days.get(day, [])),
                "hr": list(state.hr_days.get(day, [])),
                "hr_interval_min": HR_SLOT_MINUTES,
            }
        )
    return out


def profile_from_state(state: DeviceState) -> dict[str, Any]:
    p = state.profile
    return {
        "age": p.age or None,
        "sex": p.sex if p.sex in ("male", "female") else "other",
        "hr_max": None,
        "resting_hr": None,
        "sleep_need_min": state.goals.sleep_minutes or None,
    }
