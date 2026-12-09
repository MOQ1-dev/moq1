"""RealTarget against a fake session (the pinned DeviceSession interface), so the real-target
path is covered even where the loopback client is not available. No Bluetooth."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from moq1.device.session import Answer, Result
from moq1.mcp.targets import RealTarget, TargetError
from moq1.spec import load_device


class FakeSession:
    def __init__(self):
        self.state = {"battery": {"level": 64, "charging": False}}
        self.log = [{"type": "packet", "dir": "write", "hex": "03", "command": "battery"}]
        self.calls: list[tuple] = []

        self.client = SimpleNamespace(simulated=False, is_connected=True)

    def _result(self, command, request_hex, complete=True):
        if command == "firmware_version":
            values, text = {"version": "V1.0"}, "56 31 2E 30"
        else:
            values, text = {"level": 64, "charging": False}, "03 40"
        answer = Answer(
            command,
            "response",
            values,
            text,
            "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
            unknown_fields=["battery.response.level"],
        )
        return Result(command, request_hex, [answer], complete)

    async def request(self, command, values=None, wait=2.0):
        self.calls.append(("request", command, values, wait))
        return self._result(command, "03 00")

    async def send_raw(self, data, char_uuid=None, wait=2.0):
        self.calls.append(("send_raw", data, char_uuid, wait))
        return self._result("battery", data.hex(" "), complete=False)

    async def disconnect(self):
        self.calls.append(("disconnect",))


def make_target() -> RealTarget:
    target = RealTarget(load_device("band-qc-01"), None, sim=False)
    target.session = FakeSession()
    target.address = "AA:BB"
    return target


def run(coro):
    return asyncio.run(coro)


def test_state_and_log():
    t = make_target()
    state = run(t.get_state())
    assert state["connected"] is True and state["link_up"] is True
    assert state["address"] == "AA:BB"
    assert state["state"]["battery"]["level"] == 64
    log = run(t.get_packet_log(10, 0))
    assert log["records"][0]["seq"] == 1 and log["latest_seq"] == 1
    assert run(t.get_packet_log(10, 1))["records"] == []


def test_send_command_goes_through_the_session():
    t = make_target()
    out = run(t.send_command("battery", {}, None, 1.5))
    assert t.session.calls == [("request", "battery", {}, 1.5)]
    assert out["complete"] is True and out["answers"][0]["values"]["level"] == 64
    assert out["unknown_fields"] == ["battery.response.level"]


def test_raw_hex_and_incomplete_answers():
    t = make_target()
    hex_text = "03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03"
    out = run(t.send_command(None, {}, hex_text, 0.5))
    kind, data, char, wait = t.session.calls[0]
    assert kind == "send_raw" and data.hex(" ").upper() == hex_text and wait == 0.5
    assert out["complete"] is False and "no complete answer" in out["note"]


def test_gatt_read_goes_through_request():
    t = make_target()
    out = run(t.send_command("firmware_version", {}, None, 1))
    assert t.session.calls == [("request", "firmware_version", {}, 1)]
    assert out["answers"][0]["values"] == {"version": "V1.0"}


def test_initial_reads_ask_firmware_hardware_and_battery():
    t = make_target()
    run(t._initial_reads())
    assert [c[1] for c in t.session.calls] == ["firmware_version", "hardware_version", "battery"]
    assert t.notes == []


def test_initial_reads_skip_what_the_spec_lacks():
    t = make_target()
    del t.codec.commands["hardware_version"]
    run(t._initial_reads())
    assert [c[1] for c in t.session.calls] == ["firmware_version", "battery"]
    assert "hardware_version" in t.notes[0]
    assert run(t.get_state())["notes"] == t.notes


def test_bad_input_never_reaches_the_session():
    t = make_target()
    with pytest.raises(TargetError):
        run(t.send_command("no_such_command", {}, None, 1))
    with pytest.raises(TargetError):
        run(t.send_command("battery", {"bogus": 1}, None, 1))
    assert t.session.calls == []


def test_twin_only_calls_are_refused():
    t = make_target()
    for coro in (
        t.set_value("battery", 5),
        t.inject_fault("disconnect", True, {}),
        t.play_recording(None, 1, False),
    ):
        with pytest.raises(TargetError, match="only available on the twin target"):
            run(coro)


def test_close_disconnects():
    t = make_target()
    run(t.close())
    assert t.session.calls == [("disconnect",)]
