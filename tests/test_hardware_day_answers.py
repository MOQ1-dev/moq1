"""Answers real devices sent on hardware day (2026-12-11) that the spec now records."""

from __future__ import annotations

import pytest

from moq1.core import Codec
from moq1.spec import load_device


def hexbytes(text: str) -> bytes:
    return bytes.fromhex(text.replace(" ", ""))


@pytest.fixture(scope="module")
def ring() -> Codec:
    return Codec(load_device("ring-qc-01"))


@pytest.fixture(scope="module")
def band() -> Codec:
    return Codec(load_device("band-qc-01"))


def test_ring_report_before_its_battery_answer_decodes(ring):
    got = ring.decode(hexbytes("73 3E 00 00 00 00 00 00 00 00 00 00 00 00 00 B1"), "response")
    assert got.command == "device_report" and got.kind == "ring_report_3e"
    assert got.values == {}


@pytest.mark.parametrize("name", ["ring", "band"])
def test_battery_answer_still_decodes(name, request):
    codec = request.getfixturevalue(name)
    got = codec.decode(hexbytes("03 64 00 00 00 00 00 00 00 00 00 00 00 00 00 67"), "response")
    assert got.command == "battery" and got.values["level"] == 100


@pytest.mark.parametrize("device", ["band-qc-01", "ring-qc-01"])
def test_observed_answers_are_recorded_not_guessed(device):
    spec = load_device(device)
    cmds = {c["name"]: c for c in spec["commands"]}
    set_time = cmds["set_time"]
    assert set_time["confidence"] != "verified"
    observed = [e for e in set_time.get("edge_cases", []) if e.get("value") == 0x2F]
    assert observed and observed[0]["confidence"] == "unknown"
    assert "2F F4" in observed[0]["behaviour"]
    start = cmds["realtime_start"]
    whens = {e["when"] for e in start.get("edge_cases", [])}
    assert {"first answers after a start", "error answer to the first start"} <= whens
    assert cmds["blink"]["id"] == 0x10
