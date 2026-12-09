"""Recordings: generator determinism, committed files, format checks, the player."""

from __future__ import annotations

import importlib.util
import json
import sys
from datetime import date
from pathlib import Path

import pytest
from conftest import ROOT

from moq1.core import RecordingPlayer, load_recording
from moq1.core.recordings import RecordingError, parse_recording

_spec = importlib.util.spec_from_file_location(
    "gen_recordings", ROOT / "tools" / "gen_recordings.py"
)
gen = importlib.util.module_from_spec(_spec)
sys.modules["gen_recordings"] = gen
_spec.loader.exec_module(gen)

SESSIONS = ["resting", "workout", "sleep-night"]
TODAY = date(2026, 12, 8)


@pytest.mark.parametrize("session", SESSIONS)
def test_regenerating_gives_identical_bytes_to_the_committed_file(session):
    path: Path = gen.OUT / f"{session}.jsonl"
    assert gen.generate(session) == gen.generate(session)
    assert path.read_text(encoding="utf-8") == gen.generate(session)
    assert path.stat().st_size < 300_000


def test_check_mode_passes():
    assert gen.main(["--check"]) == 0


@pytest.mark.parametrize(
    ("session", "minutes"), [("resting", 30), ("workout", 45), ("sleep-night", 480)]
)
def test_committed_recordings_are_valid_and_synthetic(session, minutes):
    rec = load_recording(gen.OUT / f"{session}.jsonl")
    h = rec.header
    assert (h["device"], h["synthetic"], h["session"]) == ("band-qc-01", True, session)
    assert rec.duration == minutes * 60
    ts = [s["t"] for s in rec.samples]
    assert ts[1] - ts[0] == h["interval_s"] and ts == sorted(ts)
    assert all(30 <= s["heart_rate"] <= 200 and 85 <= s["spo2"] <= 100 for s in rec.samples)


def test_session_shapes():
    workout = load_recording(gen.OUT / "workout.jsonl").samples
    hr = [s["heart_rate"] for s in workout]
    assert max(hr) > 150 and hr[0] < 100 and hr[-1] < 110
    assert workout[-1]["steps"] > 3000
    sleep = load_recording(gen.OUT / "sleep-night.jsonl").samples
    stages = {s["sleep_stage"] for s in sleep}
    assert {"light", "deep", "rem", "awake"} <= stages
    assert load_recording(gen.OUT / "resting.jsonl").samples[5]["sleep_stage"] is None


def test_only_wellness_keys_allowed():
    ok = load_recording(gen.OUT / "resting.jsonl")
    lines = [json.dumps(ok.header), json.dumps({**ok.samples[0], "extra_metric": 1})]
    with pytest.raises(RecordingError, match="sample keys"):
        parse_recording("\n".join(lines))
    with pytest.raises(RecordingError, match="header"):
        parse_recording(json.dumps({"type": "sample"}))
    with pytest.raises(RecordingError, match="empty"):
        parse_recording("")
    bad = {**ok.samples[0], "sleep_stage": "nap"}
    with pytest.raises(RecordingError, match="sleep_stage"):
        parse_recording("\n".join([json.dumps(ok.header), json.dumps(bad)]))


def _player(twin, session="workout", **kw):
    return RecordingPlayer(twin.state, load_recording(gen.OUT / f"{session}.jsonl"), **kw)


def test_player_drives_state_over_time(twin):
    p = _player(twin)
    p.start(100.0)
    assert p.update(100.0)
    first = p.recording.samples[0]
    assert twin.state.heart_rate == first["heart_rate"]
    p.update(100.0 + 20 * 60)  # 20 minutes in: peak
    assert twin.state.heart_rate > 140
    assert twin.state.steps == p.recording.samples[p.index]["steps"]
    assert twin.state.has_hr(TODAY) and twin.state.worn is True


def test_player_speed_scales_time(twin):
    p = _player(twin, speed=60.0)
    p.start(0.0)
    p.update(10 * 60 / 60)  # 10 real seconds = 10 recorded minutes
    assert p.recording.samples[p.index]["t"] <= 600 < p.recording.samples[p.index + 1]["t"]


def test_player_finishes_and_stops_changing_state(twin):
    p = _player(twin, "resting")
    p.start(0.0)
    assert p.update(31 * 60) is False and p.finished
    last = p.recording.samples[-1]
    assert twin.state.heart_rate == last["heart_rate"]
    twin.state.heart_rate = 1
    assert p.update(40 * 60) is False and twin.state.heart_rate == 1


def test_player_loops_without_double_counting_cumulative_totals(twin):
    p = _player(twin, "resting", loop=True)
    p.start(0.0)
    p.update(29 * 60)
    before = twin.state.steps
    p.update(31 * 60)  # wrapped around to ~1 minute
    assert p.finished is False and p.index < 40
    assert twin.state.steps >= before


def test_player_sets_sleep_stage_and_not_worn(twin):
    p = _player(twin, "sleep-night")
    p.update(0.0)
    p.update(3 * 3600)
    assert twin.state.sleep_stage in {"light", "deep", "rem"}
    rec = p.recording
    rec.samples[0] = {**rec.samples[0], "worn": False}
    q = RecordingPlayer(twin.state, rec)
    q.update(0.0)
    assert twin.state.worn is False


def test_not_worn_fault_wins_over_the_recording(twin):
    from moq1.core import FaultyLink

    link = FaultyLink(twin)
    p = _player(twin, "resting")  # every sample says worn=True
    p.update(0.0)
    assert twin.state.worn is True
    link.inject("not_worn")
    hr_slots_before = sum(1 for v in twin.state.day_hr(TODAY) if v)
    p.update(10 * 60)
    assert twin.state.worn is False  # fault kept it
    assert sum(1 for v in twin.state.day_hr(TODAY) if v) == hr_slots_before  # nothing logged
    link.clear("not_worn")
    p.update(11 * 60)
    assert twin.state.worn is True  # the recording drives it again


def test_sleep_recording_fills_sleep_hrv_and_spo2_logs(twin):
    p = _player(twin, "sleep-night", speed=100000.0)
    p.start(0.0)
    p.update(1.0)  # the whole night
    (night,) = twin.state.sleep_log
    names = [s for s, _ in night.stages]
    assert {"light", "deep", "rem", "awake"} <= set(names)
    assert sum(m for _, m in night.stages) >= 470  # about 8 hours
    assert twin.state.has_hrv(TODAY) and any(hi for _, hi in twin.state.day_spo2(TODAY))
