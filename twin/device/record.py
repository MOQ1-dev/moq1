"""``moq1 device record``: write a live session to a recording file (JSONL).

The file has the same format as ``devices/*/*/recordings/*.jsonl`` (``moq1.core.recordings``), so
the twin can play it back. The header carries ``synthetic: false`` and ``simulated: <bool>``.
Recording never changes the band: it connects, starts the live heart-rate measurement, listens,
and stops the measurement at the end (also on Ctrl-C or an error).

Where the numbers come from:
- heart rate: the live measurement's answers (last value above zero; zero means "no reading
  yet" in the spec, so no sample is written until the first real value arrives);
- steps, calories, distance: today's totals are read once from ``steps_history`` (day 0) as the
  baseline; afterwards the device's own ``device_report`` live-activity notifications give the
  totals. If none arrive, ``steps_history`` is read again every ``RESYNC_S`` seconds. Samples
  hold the change since the start of the session. The calories unit is not settled in the spec.
- HRV, SpO2 and sleep stage are not recorded (0, 0 and null: "no reading").

Every request value comes from the spec's examples (``moq1.device.examples``). The keepalive
period is not given by the spec; ``KEEPALIVE_S`` is this host's choice.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from moq1.device.ble import BleError
from moq1.device.examples import request_values
from moq1.device.session import Answer, DeviceSession

log = logging.getLogger("moq1.device")

INTERVAL_S = 1.0
KEEPALIVE_S = 10.0  # not in the spec (it documents no period); a host choice
RESYNC_S = 60.0  # re-read steps_history this often while no live-activity report arrives
READ_WAIT = 5.0


@dataclass
class RecordState:
    """What a recording has done so far (also readable after Ctrl-C)."""

    path: Path
    simulated: bool = False
    samples: int = 0
    duration_s: float = 0.0
    interrupted: bool = False
    notes: list[str] = field(default_factory=list)


def _sum_slots(answers: list[Answer]) -> tuple[int, int, int]:
    """Steps, calories, distance summed over the slot packets of a steps_history answer."""
    slots = [a.values for a in answers if a.kind == "slot"]
    return (
        sum(int(s.get("steps", 0)) for s in slots),
        sum(int(s.get("calories", 0)) for s in slots),
        sum(int(s.get("distance", 0)) for s in slots),
    )


async def _read_totals(session: DeviceSession) -> tuple[int, int, int] | None:
    """Today's totals from steps_history, or None if the spec or the band does not give them."""
    if "steps_history" not in session.codec.commands:
        return None
    values = request_values(session.codec, "steps_history")
    if values is None:
        return None
    values = {**values, "day_offset": 0}  # the spec: 0 is today
    res = await session.request("steps_history", values, wait=READ_WAIT)
    return _sum_slots(res.answers) if res.complete else None


async def record(
    session: DeviceSession,
    out: Path,
    duration: float,
    state: RecordState,
    on_sample: Callable[[dict[str, Any]], None] | None = None,
    interval: float = INTERVAL_S,
) -> RecordState:
    """Record for ``duration`` seconds into ``out``. The session must be connected."""
    codec = session.codec
    start = request_values(codec, "realtime_start", lambda v: v.get("data_type") == "heart_rate")
    stop = request_values(codec, "realtime_stop", lambda v: v.get("data_type") == "heart_rate")
    if start is None or stop is None:
        raise ValueError("the spec has no heart-rate example for realtime_start / realtime_stop")
    keepalive = (
        request_values(codec, "realtime_keepalive")
        if "realtime_keepalive" in codec.commands
        else None
    )
    if keepalive is None:
        state.notes.append("no realtime_keepalive in the spec; none sent")
    else:
        state.notes.append(f"realtime_keepalive every {KEEPALIVE_S:g} s (period not in the spec)")

    hr = 0
    live: tuple[int, int, int] | None = None  # latest live-activity totals

    def heard(a: Answer) -> None:
        nonlocal hr, live
        v = a.values
        if a.command == "realtime_start" and v.get("data_type") == start["data_type"]:
            value = v.get("value")
            if v.get("error_code") == "ok" and isinstance(value, int) and value > 0:
                hr = value
        elif a.command == "device_report" and a.kind == "live_activity":
            live = (int(v["steps"]), round(v["calories"]), int(v["distance"]))

    session.on_answer(heard)
    out.parent.mkdir(parents=True, exist_ok=True)
    header = {
        "type": "header",
        "device": session.device_id,
        "synthetic": False,
        "session": f"live-{time.strftime('%Y%m%d-%H%M%S')}",
        "interval_s": interval,
        "seed": None,
        "simulated": session.simulated,
    }
    started = False
    try:
        with open(out, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(header) + "\n")
            fh.flush()
            base = await _read_totals(session)
            if base is None:
                state.notes.append("today's totals not read; the first reading is the baseline")
            totals = base
            # Live reports and history sums may use different calorie units (C06 vs C13), so
            # once live reports take over, calories are measured from the first live report.
            # Steps (count) and distance (m) have one unit in both and keep the history base.
            live_base: tuple[int, int, int] | None = None
            delta = [0, 0, 0]  # cumulative since the start; never goes down
            carried = delta  # what was counted before the switch to live reports
            await session.request("realtime_start", start, wait=0)
            started = True
            t0 = time.monotonic()
            last_sync = t0
            last_keep = t0
            for k in range(1, int(duration / interval) + 1):
                await asyncio.sleep(max(0.0, t0 + k * interval - time.monotonic()))
                if not session.state.get("connected"):
                    raise BleError("the band disconnected during the recording")
                now = time.monotonic()
                if keepalive is not None and now - last_keep >= KEEPALIVE_S:
                    last_keep = now
                    await session.request("realtime_keepalive", keepalive, wait=0)
                if live is not None:
                    if live_base is None:
                        live_base, carried = live, list(delta)
                    totals = live
                elif now - last_sync >= RESYNC_S:
                    last_sync = now
                    totals = await _read_totals(session) or totals
                if base is None and totals is not None:
                    base = totals
                if hr == 0:
                    continue  # no heart-rate reading yet: nothing to record
                now_delta = [
                    max(0, t - b)
                    for t, b in zip(totals or (0, 0, 0), base or (0, 0, 0), strict=True)
                ]
                if live is not None and live_base is not None:  # calories: live units only
                    now_delta[1] = carried[1] + max(0, live[1] - live_base[1])
                delta = [max(d, n) for d, n in zip(delta, now_delta, strict=True)]
                sample = {
                    "t": round(k * interval, 3),
                    "heart_rate": hr,
                    "hrv": 0,
                    "spo2": 0,
                    "steps": delta[0],
                    "calories": delta[1],
                    "distance": delta[2],
                    "worn": True,
                    "sleep_stage": None,
                }
                fh.write(json.dumps(sample) + "\n")
                fh.flush()
                state.samples += 1
                state.duration_s = sample["t"]
                if on_sample is not None:
                    on_sample(sample)
    except asyncio.CancelledError:
        state.interrupted = True
        raise
    finally:
        if started and session.state.get("connected"):
            with contextlib.suppress(Exception):
                await session.request("realtime_stop", stop, wait=0)
    return state
