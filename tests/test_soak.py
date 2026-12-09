"""Soak: engine + FaultyLink + a recording + a client sending random valid and corrupted packets.

Slow (default 600 s). Run with ``uv run pytest -m slow -q tests/test_soak.py``; set
``MOQ1_SOAK_SECONDS`` for a shorter or longer run.
"""

from __future__ import annotations

import contextlib
import os
import random
import time
from collections import Counter

import pytest
from conftest import ROOT

from moq1.core import FaultConfig, FaultyLink, RecordingPlayer, load_recording
from moq1.core.codec import FramingError, UnknownCommand

SOAK_SECONDS = float(os.environ.get("MOQ1_SOAK_SECONDS", "600"))
RECORDINGS = ROOT / "devices" / "band" / "band-qc-01" / "recordings"
FAULTS = ("latency", "mtu", "packet_loss", "disconnect", "low_battery", "not_worn", "charging")


def random_value(rng: random.Random, f: dict):
    t = f["type"]
    if t == "enum":
        keys = list((f.get("values") or {"0": "x"}).keys())
        return int(rng.choice(keys)) if rng.random() < 0.9 else rng.randrange(256)
    if t == "bool":
        return rng.random() < 0.5
    if t == "bcd":
        lo, hi = f.get("range", [0, 99])
        return rng.randint(lo, min(hi, 99))
    if t in ("u8", "u16", "u32"):
        top = {"u8": 255, "u16": 65535, "u32": 2**32 - 1}[t]
        if "range" in f:  # honour the spec range for every integer type
            lo, hi = f["range"]
            return rng.randint(max(lo, 0), min(hi, top))
        if t == "u32":  # no range: a plausible timestamp (day starts)
            return rng.randint(1_700_000_000, 1_800_000_000)
        return rng.randint(0, top)
    return 0


def answered_commands(codec) -> set[str]:
    """Packet commands whose spec says the device answers (not ``none``)."""
    out = set()
    for name, cmd in codec.commands.items():
        resp = cmd.get("response") or {}
        if cmd.get("transport", "packet") == "packet" and (
            resp.get("fields") is not None or resp.get("packets") or resp.get("stream")
        ):
            out.add(name)
    return out


def shuffled_deck(rng: random.Random, items) -> list:
    deck = list(items)
    rng.shuffle(deck)
    return deck


def random_request(rng: random.Random, codec, name: str, size: int) -> bytes:
    cmd = codec.commands[name]
    if cmd.get("transport", "packet") != "packet":
        return bytes(size)
    values = {
        f["name"]: random_value(rng, f)
        for f in cmd["request"]["fields"]
        if "const" not in f and f["type"] in ("enum", "bool", "bcd", "u8", "u16", "u32")
    }
    try:
        return codec.encode_request(name, values)
    except Exception:  # an out-of-range random value for this command: send noise instead
        return bytes(rng.randrange(256) for _ in range(size))


def corrupt(rng: random.Random, data: bytes, size: int) -> bytes:
    kind = rng.choice(["flip", "short", "long", "noise", "checksum"])
    b = bytearray(data)
    if kind == "flip":
        b[rng.randrange(len(b))] ^= 1 << rng.randrange(8)
    elif kind == "short":
        b = b[: rng.randrange(len(b))]
    elif kind == "long":
        b += bytes(rng.randrange(1, 8))
    elif kind == "noise":
        b = bytearray(rng.randrange(256) for _ in range(rng.choice([1, size, size, 40])))
    else:
        b[-1] = (b[-1] + 1) & 0xFF
    return bytes(b)


def check_invariants(twin):
    s = twin.state
    assert 0 <= s.battery <= 100
    assert 0 <= s.heart_rate <= 255 and 0 <= s.spo2 <= 100 and s.hrv >= 0
    assert 0 <= s.hr_auto.interval <= 255
    for slots in s.step_days.values():
        assert len(slots) == 96
        assert all(0 <= x.steps <= 65535 and 0 <= x.distance <= 65535 for x in slots)
    for vals in s.hr_days.values():
        assert len(vals) == 288 and all(0 <= v <= 255 for v in vals)
    assert len(twin.log) <= 5000
    for m in s.live.values():
        assert m.kind in ("heart_rate", "spo2", "hrv")


@pytest.mark.slow
def test_soak_random_faults_and_traffic(make_twin, codec, spec):
    """Needs at least ~30 s to be meaningful: coverage is asserted at the end (see below)."""
    rng = random.Random(20261208)
    size = spec["framings"][spec["default_framing"]]["packet_length"]
    twin = make_twin(seeded=True)
    link = FaultyLink(twin, FaultConfig(reconnect_after_s=0.5, charge_pct_per_min=30), seed=7)
    player = RecordingPlayer(twin.state, load_recording(RECORDINGS / "workout.jsonl"), 20.0, True)
    uart_w, uart_n = codec.char_uuid("uart.write"), codec.char_uuid("uart.notify")
    big_n = codec.char_uuid("big_data.notify")
    big_rx = codec.framings["big_data"].reassembler()
    twin._monotonic = time.monotonic
    t0 = time.monotonic()
    next_fault = t0 + 2.0
    next_check = t0 + 5.0
    active: set[str] = set()
    sent = received = faults = 0
    answers: Counter[str] = Counter()  # informational: answers that reached the client intact
    twin_answered: Counter[str] = Counter()  # coverage: answers the twin sent (packet log)
    log_seen = twin.log.total
    injected: Counter[str] = Counter()  # fault name -> times injected
    must_answer = answered_commands(codec)
    # Decks make sure every command and every fault comes up regularly, not just by luck.
    command_deck: list[str] = []
    fault_deck: list[str] = []
    while (now := time.monotonic()) - t0 < SOAK_SECONDS:
        if now >= next_fault:
            next_fault = now + rng.uniform(0.5, 4.0)
            faults += 1
            if not fault_deck:
                fault_deck = shuffled_deck(rng, FAULTS)
            name = fault_deck.pop()
            if name in active and rng.random() < 0.7:
                link.clear(name)
                active.discard(name)
            else:
                params = {
                    "latency": {"latency_ms": rng.uniform(0, 300), "jitter_ms": rng.uniform(0, 80)},
                    "mtu": {"mtu": rng.randint(10, 40)},
                    "packet_loss": {"p": rng.uniform(0.0, 0.4)},
                    "disconnect": {"now": now},
                }.get(name, {})
                link.inject(name, **params)
                injected[name] += 1
                if name != "disconnect":
                    active.add(name)
        if rng.random() < 0.3:
            if not command_deck:
                command_deck = shuffled_deck(rng, sorted(codec.commands))
            cname = command_deck.pop()
            req = random_request(rng, codec, cname, size)
            if rng.random() < 0.3:
                req = corrupt(rng, req, size)
            wref = codec.framing_of(cname).write_ref
            link.send(codec.char_uuid(wref) if wref else uart_w, req, now)
            sent += 1
        player.update(now)
        outs = link.poll(now)
        for rec in twin.log.since(log_seen):
            if rec.direction == "out" and rec.command:
                twin_answered[rec.command] += 1
        log_seen = twin.log.total
        for out in outs:
            received += 1
            if out.char_uuid == big_n:  # big data arrives in chunks; lost chunks can garble one
                for msg in big_rx.feed(out.data):
                    with contextlib.suppress(FramingError, UnknownCommand):  # spliced message
                        answers[codec.decode(msg, "response", framing="big_data").command] += 1
                continue
            assert out.char_uuid == uart_n
            if len(out.data) == size:
                try:
                    answers[codec.decode(out.data, "response").command] += 1
                except (FramingError, UnknownCommand) as e:  # pragma: no cover
                    raise AssertionError(f"twin sent an invalid packet: {out.data.hex()}") from e
        if now >= next_check:
            next_check = now + 5.0
            check_invariants(twin)
        time.sleep(0.01)
    check_invariants(twin)
    assert sent > 0 and faults > 0 and len(twin.log) > 0

    # Coverage: the run must have exercised what it claims to.
    # Under heavy loss multi-chunk answers rarely arrive intact, so coverage counts what the
    # twin answered (its packet log), not what the client received.
    missing = must_answer - set(twin_answered)
    assert not missing, f"never answered by the twin: {sorted(missing)}"
    assert not (set(FAULTS) - set(injected)), (
        f"never injected: {sorted(set(FAULTS) - set(injected))}"
    )

    # The twin is still alive: clear every fault, wait out any reconnect, ask for the battery.
    for name in FAULTS:
        link.clear(name)
    now = time.monotonic()
    deadline = now + 10.0
    while not twin.link_up and now < deadline:  # random drops and reboots reconnect by themselves
        link.poll(now)
        time.sleep(0.05)
        now = time.monotonic()
    assert twin.link_up, "twin did not come back after the faults were cleared"
    # Ask like an app would: a request still queued from the run (a reboot, say) can drop the
    # link and discard this one, so ask again every second until the deadline.
    final = None
    next_ask = now
    while final is None and now < deadline:
        if twin.link_up and now >= next_ask:
            link.send(uart_w, codec.encode_request("battery"), now)
            next_ask = now + 1.0
        for out in link.poll(now):
            if out.char_uuid != uart_n:
                continue
            d = codec.decode(out.data, "response")
            if d.command == "battery":
                final = d
        time.sleep(0.02)
        now = time.monotonic()
    assert final is not None, "no battery answer after clearing all faults"
    assert final.values["level"] == twin.state.battery
    assert final.values["charging"] == twin.state.charging
    print(
        f"soak: {SOAK_SECONDS:.0f}s sent={sent} received={received} faults={faults} "
        f"twin_answered={dict(twin_answered)} client_received={dict(answers)} "
        f"injected={dict(injected)}"
    )
