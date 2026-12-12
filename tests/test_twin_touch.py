"""Simulated touches (``TwinHost.touch``): the spec's device_report button_event reaches the app,
"double" is two single presses DOUBLE_GAP_S apart, nothing is sent while the link is down. The
TypeScript host has the same control (twin/ts/test/touch.test.ts)."""

from __future__ import annotations

import pytest
from conftest import HOST_NOW, ROOT

from moq1.core import Codec, DeviceClock, DeviceState, Twin
from moq1.spec import load_spec
from moq1.transports import TwinHost
from moq1.transports.base import DOUBLE_GAP_S, TOUCHES, HostError

DEVICES = {
    "band-qc-01": ROOT / "devices" / "band" / "band-qc-01" / "device.yaml",
    "ring-qc-01": ROOT / "devices" / "ring" / "ring-qc-01" / "device.yaml",
}


def rig(device: str):
    spec = load_spec(DEVICES[device])
    t = [0.0]
    host = TwinHost(
        Twin(spec, state=DeviceState(clock=DeviceClock(lambda: HOST_NOW))), monotonic=lambda: t[0]
    )
    codec = Codec(spec)
    outs = []
    events = []
    host.add_notify_listener(outs.append)
    host.subscribe(events.append)

    def presses():
        decoded = [codec.decode(o.data, "response") for o in outs]
        return [
            d.values["event"]
            for d in decoded
            if d.command == "device_report" and d.kind == "button_event"
        ]

    def at(s: float) -> None:
        t[0] = s

    return host, presses, events, at


@pytest.mark.parametrize("device", sorted(DEVICES))
def test_single_press_is_a_button_event(device):
    host, presses, events, _ = rig(device)
    host.touch("single")
    assert presses() == ["single"]
    assert any(e.get("kind") == "touch" and e["detail"]["gesture"] == "single" for e in events)


def test_single_press_bytes_are_the_spec_example():
    host, _, _, _ = rig("ring-qc-01")
    raw = []
    host.add_notify_listener(lambda o: raw.append(o.data.hex()))
    host.touch("single")
    assert "732d03000000000000000000000000a3" in raw


def test_double_is_two_single_presses():
    host, presses, _, at = rig("ring-qc-01")
    host.touch("double")
    assert presses() == ["single"]
    at(DOUBLE_GAP_S + 0.01)
    host.pump()
    assert presses() == ["single", "single"]


def test_long_press():
    host, presses, _, _ = rig("ring-qc-01")
    host.touch("long_press")
    assert presses() == ["long_press"]


def test_refusals_and_link_down():
    host, presses, _, at = rig("ring-qc-01")
    with pytest.raises(HostError):
        host.touch("triple")
    host.touch("double")
    host.twin.drop_link("test")
    with pytest.raises(HostError, match="link is down"):
        host.touch("single")
    host.twin.reconnect()
    at(1.0)
    host.pump()
    assert presses() == ["single"]  # the pending second press went with the link


def test_control_message():
    host, presses, _, _ = rig("band-qc-01")
    host.handle_control({"type": "touch", "gesture": "single"})
    assert presses() == ["single"]
    assert TOUCHES == ("single", "double", "long_press")
