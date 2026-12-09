"""Sensor recordings (JSONL) and a player that drives ``DeviceState`` from them.

Format: line 1 is a header
``{"type": "header", "device", "synthetic", "session", "interval_s", "seed"}``; every other line
is a sample ``{"t", "heart_rate", "hrv", "spo2", "steps", "calories", "distance", "worn",
"sleep_stage"}`` where steps, calories and distance are cumulative for the session. The header
may also carry ``"simulated"`` (bool) and ``"note"`` (a free-text string for people; the twin
never acts on it, it only reports it, and every output layer marks it untrusted). Wellness
metrics only; any other key is rejected.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from moq1.core.state import (
    HR_SLOT_MINUTES,
    HR_SLOTS_PER_DAY,
    HRV_SLOT_MINUTES,
    STEP_SLOTS_PER_DAY,
    DeviceState,
    SleepNight,
)

HEADER_KEYS = {"type", "device", "synthetic", "session", "interval_s", "seed"}
# ``simulated`` is written by ``moq1 device record``: true when the data came from the twin.
OPTIONAL_HEADER_KEYS = {"simulated", "note"}
SAMPLE_KEYS = {
    "t", "heart_rate", "hrv", "spo2", "steps", "calories", "distance", "worn", "sleep_stage",
}  # fmt: skip
SLEEP_STAGES = {"light", "deep", "rem", "awake", None}


class RecordingError(ValueError):
    """A recording file is malformed."""


@dataclass
class Recording:
    header: dict[str, Any]
    samples: list[dict[str, Any]] = field(default_factory=list)

    @property
    def note(self) -> str | None:
        return self.header.get("note")

    @property
    def duration(self) -> float:
        return self.samples[-1]["t"] if self.samples else 0.0


def parse_recording(text: str, name: str = "recording") -> Recording:
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if not lines:
        raise RecordingError(f"{name}: empty")
    try:
        rows = [json.loads(ln) for ln in lines]
    except json.JSONDecodeError as e:
        raise RecordingError(f"{name}: invalid JSON: {e}") from e
    header, samples = rows[0], rows[1:]
    keys = set(header) if isinstance(header, dict) else set()
    allowed = HEADER_KEYS | OPTIONAL_HEADER_KEYS
    if (
        not isinstance(header, dict)
        or header.get("type") != "header"
        or not (HEADER_KEYS <= keys <= allowed)
    ):
        raise RecordingError(
            f"{name}: line 1 must be a header with keys {sorted(HEADER_KEYS)} "
            f"(and optionally {sorted(OPTIONAL_HEADER_KEYS)})"
        )
    if "note" in header and not isinstance(header["note"], str):
        raise RecordingError(f"{name}: header note must be a string")
    last = -1.0
    for i, s in enumerate(samples, start=2):
        if set(s) != SAMPLE_KEYS:
            raise RecordingError(f"{name}:{i}: sample keys must be {sorted(SAMPLE_KEYS)}")
        if s["sleep_stage"] not in SLEEP_STAGES:
            raise RecordingError(f"{name}:{i}: bad sleep_stage {s['sleep_stage']!r}")
        if s["t"] < last:
            raise RecordingError(f"{name}:{i}: t goes backwards")
        last = s["t"]
    return Recording(header, samples)


def load_recording(path: str | Path) -> Recording:
    p = Path(path)
    return parse_recording(p.read_text(encoding="utf-8"), p.name)


class RecordingPlayer:
    """Applies recorded samples to a ``DeviceState`` over (scaled) time.

    ``speed`` multiplies recording time (2.0 plays twice as fast). With ``loop`` the recording
    restarts at its end. Cumulative steps, calories and distance are added to the step slot
    of the device clock's current time; heart rate is also written to the heart-rate log.
    """

    def __init__(
        self, state: DeviceState, recording: Recording, speed: float = 1.0, loop: bool = False
    ):
        if not recording.samples:
            raise RecordingError("recording has no samples")
        self.state, self.recording, self.speed, self.loop = state, recording, speed, loop
        self.started_at: float | None = None
        self.index = -1
        self.finished = False
        self._prev = (0, 0, 0)
        self._night: SleepNight | None = None

    def start(self, now: float) -> None:
        self.started_at = now
        self.index = -1
        self.finished = False
        self._prev = (0, 0, 0)
        self._night = None

    def update(self, now: float) -> bool:
        """Apply every sample due at ``now``. Returns False once playback is finished."""
        if self.started_at is None:
            self.start(now)
        if self.finished:
            return False
        elapsed = (now - self.started_at) * self.speed  # type: ignore[operator]
        dur = self.recording.duration
        if self.loop and dur > 0:
            elapsed %= dur
            if self.index >= 0 and elapsed < self.recording.samples[self.index]["t"]:
                self.index = -1
                self._prev = (0, 0, 0)
        samples = self.recording.samples
        while self.index + 1 < len(samples) and samples[self.index + 1]["t"] <= elapsed:
            self.index += 1
            self._apply(samples[self.index])
        if not self.loop and self.index + 1 >= len(samples):
            self.finished = True
        return not self.finished

    def _apply(self, s: dict[str, Any]) -> None:
        st = self.state
        st.heart_rate, st.hrv, st.spo2 = s["heart_rate"], s["hrv"], s["spo2"]
        st.sleep_stage = s["sleep_stage"]
        if "worn" not in st.locked:  # an active not_worn fault wins over the recording
            st.worn = s["worn"]
        now = st.clock.now()
        cur = (s["steps"], s["calories"], s["distance"])
        delta = [max(0, c - p) for c, p in zip(cur, self._prev, strict=True)]
        self._prev = cur
        if any(delta):
            slot = st.day_slots(now.date())[(now.hour * 60 + now.minute) // 15 % STEP_SLOTS_PER_DAY]
            slot.steps = min(65535, slot.steps + delta[0])
            slot.calories = min(65535, slot.calories + delta[1])
            slot.distance = min(65535, slot.distance + delta[2])
        if st.worn and s["heart_rate"] > 0:
            idx = (now.hour * 60 + now.minute) // HR_SLOT_MINUTES % HR_SLOTS_PER_DAY
            st.day_hr(now.date())[idx] = s["heart_rate"]
        if st.worn:
            self._record_history(s, now)

    def _record_history(self, s: dict[str, Any], now: Any) -> None:
        """Feed the HRV, SpO2 and sleep logs that the history commands answer from."""
        st = self.state
        day, minute = now.date(), now.hour * 60 + now.minute
        if s["hrv"] > 0:
            st.day_hrv(day)[minute // HRV_SLOT_MINUTES] = s["hrv"]
        if s["spo2"] > 0:
            hours = st.day_spo2(day)
            lo, hi = hours[now.hour]
            hours[now.hour] = (s["spo2"] if lo == 0 else min(lo, s["spo2"]), max(hi, s["spo2"]))
        stage = s["sleep_stage"]
        if stage is None:
            self._night = None
            return
        mins = max(1, round(self.recording.header["interval_s"] / 60))
        if self._night is None:
            st.sleep_log[:] = [n for n in st.sleep_log if n.day != day]
            self._night = SleepNight(day, minute, minute, [])
            st.sleep_log.insert(0, self._night)
        n = self._night
        if n.stages and n.stages[-1][0] == stage and n.stages[-1][1] + mins <= 255:
            n.stages[-1] = (stage, n.stages[-1][1] + mins)
        else:
            n.stages.append((stage, mins))
        n.end = (n.start + sum(m for _, m in n.stages)) % (24 * 60)
