"""Fault injection: each fault on and off, determinism, MTU edge, reconnect, loss, ordering."""

from __future__ import annotations

import pytest

from moq1.core import FaultConfig, FaultyLink


@pytest.fixture
def make_link(make_twin):
    def factory(seed: int = 0, **cfg):
        twin = make_twin()
        return twin, FaultyLink(twin, FaultConfig(**cfg), seed=seed)

    return factory


def _battery(codec):
    return codec.encode_request("battery")


def _roundtrip(link, codec, now=0.0, step=0.05, until=5.0):
    """Send one battery request at ``now`` and poll until something arrives or time runs out."""
    link.send(codec.char_uuid("uart.write"), _battery(codec), now)
    t = now
    while t <= now + until:
        got = link.poll(t)
        if got:
            return got, t
        t += step
    return [], t


def fault_notes(twin):
    return [r.command for r in twin.log.records if r.direction == "fault"]


def test_no_faults_is_transparent(make_link, codec):
    twin, link = make_link()
    twin.state.battery = 64
    got, t = _roundtrip(link, codec)
    assert got[0].data == codec.encode_response("battery", {"level": 64, "charging": False})
    assert t == 0.0


def test_latency_delays_both_directions(make_link, codec):
    twin, link = make_link(latency_ms=200)
    link.send(codec.char_uuid("uart.write"), _battery(codec), 0.0)
    assert link.poll(0.1) == []  # not yet at the device
    assert link.poll(0.2) == []  # reached the device, answer in flight
    assert [r.direction for r in twin.log.records] == ["in", "out"]
    assert len(link.poll(0.4)) == 1


def test_latency_keeps_order_despite_jitter(make_link, codec):
    twin, link = make_link(seed=3, latency_ms=100, jitter_ms=90)
    levels = []

    def collect(outs):
        levels.extend(
            codec.decode(o.data, "response").values["level"] for o in outs if o.data[0] == 0x03
        )

    for i in range(20):
        twin.state.battery = i
        link.send(codec.char_uuid("uart.write"), _battery(codec), i * 0.01)
        collect(link.poll(i * 0.01))
    for k in range(60):
        collect(link.poll(0.3 + k * 0.01))
    assert levels == sorted(levels) and len(levels) == 20


def test_mtu_edge_19_works_18_drops(make_link, codec):
    twin, link = make_link(mtu=19)
    assert len(_roundtrip(link, codec)[0]) == 1
    twin, link = make_link(mtu=18)
    got, _ = _roundtrip(link, codec, until=1.0)
    assert got == [] and "mtu_drop" in fault_notes(twin)
    assert twin.log.records[-1].summary.startswith("fault mtu_drop direction=in")


def test_mtu_blocks_outgoing_when_only_the_answer_is_too_big(make_link, codec):
    twin, link = make_link(mtu=19)
    link.config.mtu = 19
    link.send(codec.char_uuid("uart.write"), _battery(codec), 0.0)
    link.config.mtu = 18  # shrinks while the request is in flight
    assert link.poll(0.0) == []
    assert any("direction=out" in r.summary for r in twin.log.records if r.direction == "fault")


def test_variable_length_answers_are_chunked_at_mtu_minus_3(make_link, codec, monkeypatch):
    twin, link = make_link(mtu=23)
    monkeypatch.setattr(link, "_is_fixed", lambda *a, **k: False)
    from moq1.core import Outgoing

    link._outbound(Outgoing(codec.char_uuid("uart.notify"), bytes(45)), 0.0)
    sizes = [len(o.data) for o in link.poll(0.0)]
    assert sizes == [20, 20, 5]


def test_packet_loss_each_direction(make_link, codec):
    twin, link = make_link(packet_loss_in=1.0)
    assert _roundtrip(link, codec, until=0.5)[0] == []
    assert "packet_loss" in fault_notes(twin) and [r.direction for r in twin.log.records] == [
        "fault"
    ]
    twin, link = make_link(packet_loss_out=1.0)
    assert _roundtrip(link, codec, until=0.5)[0] == []
    assert [r.direction for r in twin.log.records] == ["in", "out", "fault"]  # engine answered
    twin, link = make_link(packet_loss_in=0.5, packet_loss_out=0.5)
    link.inject("packet_loss", p=0.0)
    assert len(_roundtrip(link, codec)[0]) == 1


def test_loss_is_deterministic_per_seed(make_link, codec):
    def run(seed):
        twin, link = make_link(seed=seed, packet_loss_out=0.5)
        got = 0
        for i in range(60):
            twin.state.battery = i % 100
            link.send(codec.char_uuid("uart.write"), _battery(codec), i)
            got += len(link.poll(i))
        return got, twin.log.to_dicts()

    a, b, c = run(7), run(7), run(8)
    assert a == b and 5 < a[0] < 55
    assert a[0] != c[0] or a[1] != c[1]


def test_disconnect_and_reconnect(make_link, codec):
    twin, link = make_link(reconnect_after_s=2.0)
    link.poll(0.0)
    link.inject("disconnect", now=1.0)
    assert twin.link_up is False and twin.events[-1].kind == "link_dropped"
    link.send(codec.char_uuid("uart.write"), _battery(codec), 1.5)  # dropped, link down
    assert link.poll(1.6) == []
    assert "write_dropped" in fault_notes(twin)
    link.poll(3.1)
    assert twin.link_up is True and twin.events[-1].kind == "link_up"
    assert len(_roundtrip(link, codec, now=3.2)[0]) == 1


def test_disconnect_drops_inflight_packets(make_link, codec):
    twin, link = make_link(latency_ms=500)
    link.send(codec.char_uuid("uart.write"), _battery(codec), 0.0)
    link.disconnect(0.1)
    assert link.poll(5.0) == []  # nothing from before the drop
    assert not [r for r in twin.log.records if r.direction == "in"]


def test_random_disconnect_rate(make_link):
    twin, link = make_link(seed=1, disconnect_rate_per_min=600.0, reconnect_after_s=0.5)
    for i in range(100):
        link.poll(i * 0.1)
    assert fault_notes(twin).count("disconnect") >= 3
    twin2, link2 = make_link(seed=1)
    for i in range(100):
        link2.poll(i * 0.1)
    assert "disconnect" not in fault_notes(twin2)


def test_reboot_through_the_link_comes_back(make_link, codec):
    twin, link = make_link()
    link.send(codec.char_uuid("uart.write"), codec.encode_request("reboot", {}), 0.0)
    link.poll(0.0)
    assert twin.link_up is False
    link.poll(1.5)
    assert twin.link_up is True


def test_low_battery_on_off(make_link, codec):
    twin, link = make_link()
    twin.state.battery = 80
    link.inject("low_battery")
    answers = [o for o in _roundtrip(link, codec)[0] if o.data[0] == 0x03]  # skip device reports
    assert len(answers) == 1
    assert codec.decode(answers[0].data, "response").values["level"] == 5
    link.clear("low_battery")
    assert twin.state.battery == 80


def test_low_battery_report_skipped_when_spec_has_none(spec, make_twin):
    import copy

    from moq1.core import Twin

    s = copy.deepcopy(spec)
    s["notifications"] = []
    twin = Twin(s, state=make_twin().state)
    link = FaultyLink(twin)
    link.inject("low_battery")  # must not raise
    assert link.poll(0.0) == []


def _spec_with_battery_report(spec):
    """A copy of the platform spec with a device_report battery kind.

    The id 0x73 and match byte 0x0C here are HYPOTHETICAL test fixtures, not protocol facts;
    the real platform spec does not need to define them for this test.
    """
    import copy

    s = copy.deepcopy(spec)
    s["notifications"] = [
        {
            "name": "device_report",
            "id": 0x73,  # hypothetical fixture value
            "response": {
                "packets": [
                    {
                        "kind": "battery",
                        "match": {"offset": 1, "equals": 0x0C},  # hypothetical fixture value
                        "fields": [
                            {"name": "level", "offset": 2, "type": "u8"},
                            {"name": "charging", "offset": 3, "type": "bool"},
                        ],
                    }
                ]
            },
        }
    ]
    return s


def test_low_battery_report_emitted_when_spec_has_device_report(spec, make_twin):
    from moq1.core import Codec, Twin

    s = _spec_with_battery_report(spec)
    twin = Twin(s, state=make_twin().state)
    link = FaultyLink(twin)
    link.inject("low_battery")
    (o,) = link.poll(0.0)
    d = Codec(s).decode(o.data, "response")
    assert (d.command, d.kind, d.values["level"]) == ("device_report", "battery", 5)


def test_low_battery_report_goes_through_mtu_and_loss(spec, make_twin):
    from moq1.core import Twin

    s = _spec_with_battery_report(spec)
    twin = Twin(s, state=make_twin().state)
    link = FaultyLink(twin, FaultConfig(mtu=18))  # 15 byte payload: a 16 byte report is dropped
    link.inject("low_battery")
    assert link.poll(0.0) == []
    assert "mtu_drop" in fault_notes(twin)

    twin = Twin(s, state=make_twin().state)
    link = FaultyLink(twin, FaultConfig(packet_loss_out=1.0))
    link.inject("low_battery")
    assert link.poll(0.0) == []
    assert "packet_loss" in fault_notes(twin)

    twin = Twin(s, state=make_twin().state)
    link = FaultyLink(twin, FaultConfig(mtu=19))  # control: exactly fits
    link.inject("low_battery")
    assert len(link.poll(0.0)) == 1


def test_low_battery_clear_keeps_charge_gained_meanwhile(make_link):
    twin, link = make_link(charge_pct_per_min=60.0)
    twin.state.battery = 50
    link.poll(0.0)
    link.inject("low_battery")  # battery 5, saved 50
    link.inject("charging")
    link.poll(120.0)  # +100 percent, capped
    assert twin.state.battery == 100
    link.clear("low_battery")
    assert twin.state.battery == 100  # not lowered back to the saved 50


def test_faults_lock_the_fields_they_control(make_link):
    twin, link = make_link()
    link.inject("not_worn")
    link.inject("low_battery")
    link.inject("charging")
    assert twin.state.locked == {"worn", "battery", "charging"}
    for name in ("not_worn", "low_battery", "charging"):
        link.clear(name)
    assert twin.state.locked == set()


def test_not_worn_on_off_live_answers(make_link, codec):
    twin, link = make_link()
    link.inject("not_worn")
    start = codec.encode_request("realtime_start", {"data_type": "heart_rate", "action": "start"})
    link.send(codec.char_uuid("uart.write"), start, 0.0)
    v = codec.decode(link.poll(0.0)[0].data, "response").values
    assert (v["error_code"], v["value"]) == ("not_worn", 0)
    link.clear("not_worn")
    assert twin.state.worn is True
    v = codec.decode(link.poll(1.0)[0].data, "response").values
    assert (v["error_code"], v["value"]) == ("ok", twin.state.heart_rate)


def test_charging_raises_battery_over_time_and_stops_when_cleared(make_link):
    twin, link = make_link(charge_pct_per_min=60.0, charging_link_drop=False)
    twin.state.battery = 50
    link.poll(0.0)
    link.inject("charging")
    assert twin.state.charging is True and twin.link_up
    link.poll(10.0)
    assert twin.state.battery == 60
    link.poll(1000.0)
    assert twin.state.battery == 100
    link.clear("charging")
    assert twin.state.charging is False
    twin.state.battery = 50
    link.poll(1060.0)
    assert twin.state.battery == 50


def test_charging_link_drop_only_with_spec_edge_case(spec, make_twin):
    import copy

    from moq1.core import Twin

    s = copy.deepcopy(spec)
    s["edge_cases"].append({"when": "Charging starts", "behaviour": "link restarts"})
    twin = Twin(s, state=make_twin().state)
    link = FaultyLink(twin)
    link.inject("charging")
    assert twin.link_up is False
    twin2 = Twin(s, state=make_twin().state)
    link2 = FaultyLink(twin2, FaultConfig(charging_link_drop=False))
    link2.inject("charging")
    assert twin2.link_up is True


def test_band_spec_hooks_are_live(make_link, codec):
    """The unmodified spec has a device_report battery kind and a "charging starts" edge case."""
    twin, link = make_link()
    link.inject("low_battery")
    reports = [codec.decode(o.data, "response") for o in link.poll(0.0)]
    battery = [d for d in reports if (d.command, d.kind) == ("device_report", "battery")]
    assert battery and battery[-1].values["level"] == 5
    link.clear("low_battery")
    link.inject("charging")
    assert twin.link_up is False
    assert twin.events[-1].kind == "link_dropped"


def test_latency_and_mtu_clear(make_link):
    twin, link = make_link()
    link.inject("latency", latency_ms=300, jitter_ms=20)
    link.inject("mtu", mtu=30)
    assert (link.config.latency_ms, link.config.jitter_ms, link.config.mtu) == (300, 20, 30)
    link.clear("latency")
    link.clear("mtu")
    assert (link.config.latency_ms, link.config.jitter_ms, link.config.mtu) == (0, 0, 23)


def test_unknown_fault_name(make_link):
    twin, link = make_link()
    with pytest.raises(ValueError):
        link.inject("gremlins")
    with pytest.raises(ValueError):
        link.clear("gremlins")


def test_every_fault_event_is_logged(make_link):
    twin, link = make_link()
    for name in ("latency", "mtu", "packet_loss", "low_battery", "not_worn", "charging"):
        link.inject(name, **({"mtu": 23} if name == "mtu" else {}))
        link.clear(name)
    link.inject("disconnect", now=0.0)
    kinds = fault_notes(twin)
    assert kinds.count("inject") == 6
    assert kinds.count("clear") == 6 and "disconnect" in kinds
