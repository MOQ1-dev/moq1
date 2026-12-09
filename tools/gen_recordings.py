#!/usr/bin/env python3
"""Generate the synthetic JSONL recordings for band-qc-01 and ring-qc-01 (deterministic, seeded).

Writes resting.jsonl, workout.jsonl and sleep-night.jsonl into
devices/band/band-qc-01/recordings/, and resting.jsonl into devices/ring/ring-qc-01/recordings/.
Same seed, same bytes. Wellness metrics only.

Usage: python tools/gen_recordings.py [--check]
  --check   exit 1 if the files on disk differ from what the generator produces
"""

from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "devices" / "band" / "band-qc-01" / "recordings"  # the band's folder (tests use it)

# device id -> (category folder, {session -> (seed, interval seconds, duration seconds)})
DEVICES = {
    "band-qc-01": (
        "band",
        {
            "resting": (101, 5, 30 * 60),
            "workout": (202, 5, 45 * 60),
            "sleep-night": (303, 60, 8 * 3600),
        },
    ),
    # The ring only gets a resting session for now (skin temperature is not a recording key).
    "ring-qc-01": ("ring", {"resting": (404, 5, 30 * 60)}),
}


def _clip(v: float, lo: int, hi: int) -> int:
    return int(max(lo, min(hi, round(v))))


def _resting(rng: random.Random, t: float, acc: dict, dt: int) -> dict:
    hr = 63 + 4 * math.sin(t / 240) + rng.gauss(0, 1.2)
    steps_now = rng.choice([0, 0, 0, 0, 1, 2, 4])
    acc["steps"] += steps_now
    acc["cal"] += 1.3 * dt / 60 + steps_now * 0.04  # about 1.3 kcal/min awake at rest
    acc["dist"] += steps_now * 0.7
    return {
        "heart_rate": _clip(hr, 52, 80),
        "hrv": _clip(55 + 8 * math.sin(t / 400) + rng.gauss(0, 3), 30, 90),
        "spo2": rng.choice([97, 97, 98, 98, 98, 99]),
        "sleep_stage": None,
    }


def _workout(rng: random.Random, t: float, acc: dict, dt: int) -> dict:
    m = t / 60
    if m < 8:  # warm-up
        hr, cadence = 82 + (130 - 82) * m / 8, 1.6
    elif m < 33:  # peak with intervals
        interval = 12 * math.sin(m * math.pi / 2.5)
        hr, cadence = 158 + interval, 2.7
    else:  # cool-down
        hr, cadence = 160 - (160 - 92) * (m - 33) / 12, 1.4
    hr += rng.gauss(0, 1.5)
    steps_now = max(0, round(cadence * 5 + rng.gauss(0, 1.5)))
    acc["steps"] += steps_now
    acc["cal"] += (1.4 + max(0.0, hr - 60) * 0.09) * dt / 60  # about 10 kcal/min at 160 bpm
    acc["dist"] += steps_now * 0.85
    return {
        "heart_rate": _clip(hr, 70, 188),
        "hrv": _clip(60 - (hr - 60) * 0.35 + rng.gauss(0, 3), 10, 80),
        "spo2": rng.choice([95, 96, 96, 97, 97, 98]),
        "sleep_stage": None,
    }


_CYCLE = ["light", "deep", "light", "rem"]  # repeated; each stage lasts 20 to 25 minutes
_STAGE_HR = {"awake": 66, "light": 58, "deep": 52, "rem": 62}
_STAGE_HRV = {"awake": 45, "light": 60, "deep": 75, "rem": 55}


def _sleep(rng: random.Random, t: float, acc: dict, dt: int) -> dict:
    if t < 10 * 60:
        stage = "awake"
    elif t >= 7.5 * 3600:
        stage = "awake" if t > 7.8 * 3600 else "light"
    else:
        stage = _CYCLE[int((t - 600) // (22 * 60)) % len(_CYCLE)]
    acc["cal"] += 1.0 * dt / 60  # about 1 kcal/min asleep
    return {
        "heart_rate": _clip(_STAGE_HR[stage] + rng.gauss(0, 1.5), 42, 80),
        "hrv": _clip(_STAGE_HRV[stage] + rng.gauss(0, 4), 20, 100),
        "spo2": rng.choice([95, 96, 96, 97, 97, 98]),
        "sleep_stage": stage,
    }


_MODELS = {"resting": _resting, "workout": _workout, "sleep-night": _sleep}


def generate(session: str, device: str = "band-qc-01") -> str:
    seed, interval, duration = DEVICES[device][1][session]
    rng = random.Random(seed)
    header = {
        "type": "header",
        "device": device,
        "synthetic": True,
        "session": session,
        "interval_s": interval,
        "seed": seed,
    }
    lines = [json.dumps(header, separators=(",", ":"))]
    acc = {"steps": 0, "cal": 0.0, "dist": 0.0}
    for t in range(0, duration + 1, interval):
        values = _MODELS[session](rng, t, acc, interval)
        sample = {
            "t": t,
            "heart_rate": values["heart_rate"],
            "hrv": values["hrv"],
            "spo2": values["spo2"],
            "steps": acc["steps"],
            "calories": round(acc["cal"]),
            "distance": round(acc["dist"]),
            "worn": True,
            "sleep_stage": values["sleep_stage"],
        }
        lines.append(json.dumps(sample, separators=(",", ":")))
    return "\n".join(lines) + "\n"


def main(argv: list[str]) -> int:
    check = "--check" in argv
    bad = 0
    for device, (category, sessions) in DEVICES.items():
        out = ROOT / "devices" / category / device / "recordings"
        for session in sessions:
            path = out / f"{session}.jsonl"
            text = generate(session, device)
            if check:
                if not path.is_file() or path.read_text(encoding="utf-8") != text:
                    print(f"out of date: {path}")
                    bad = 1
            else:
                out.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding="utf-8")
                print(f"wrote {path} ({len(text)} bytes)")
    return bad


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
