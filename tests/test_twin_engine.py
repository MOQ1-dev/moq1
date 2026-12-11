"""Engine: every spec command is decoded and answered; faults are ignored and logged."""

from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest
from conftest import DEVICE, hx

from moq1.core import Twin
from moq1.core.state import SleepNight, Slot
from moq1.spec import load_spec

EXAMPLE_DAY = date(2023, 8, 13)
HR_EXAMPLE_DAY = date(2026, 12, 8)


def _prepare(twin: Twin, command: str, example: str) -> None:
    """Put the twin in the state an example describes."""
    s = twin.state
    if command == "battery":
        s.battery, s.charging = 64, False
    elif command == "heart_rate_settings":
        s.hr_auto.enabled, s.hr_auto.interval = True, 60
    elif command == "steps_history" and example == "today":
        s.clock.set(datetime(2023, 8, 13, 12, 0, 0))
        s.calorie_scale_flag = True  # the example header carries the flag
        slots = s.day_slots(EXAMPLE_DAY)
        slots[16] = Slot(steps=48, calories=200, distance=27)
        for i, st in zip((20, 24, 28, 76), (1206, 556, 524, 495), strict=True):
            slots[i] = Slot(steps=st, calories=st // 3, distance=st // 2)
    elif command == "heart_rate_history" and example.startswith("request"):
        s.day_hr(HR_EXAMPLE_DAY)[:] = [60 + (i % 7) for i in range(288)]
    elif command == "today_summary":
        slots = s.day_slots(s.today())
        slots[40] = Slot(steps=1000, calories=25000, distance=450)
        slots[41] = Slot(steps=234, calories=25000, distance=450)
    elif command == "realtime_start":
        s.heart_rate = 72
    elif command == "hrv_history" and example == "today":
        s.day_hrv(s.today())[:] = [40 + i for i in range(48)]
    elif command == "sleep_history":
        s.sleep_log = [
            SleepNight(
                s.today(),
                23 * 60,
                7 * 60,
                [("light", 60), ("deep", 90), ("rem", 60), ("awake", 10)],
            )
        ]
    elif command == "spo2_history":
        s.spo2_days[s.today() - timedelta(days=1)] = [(95, 98)] * 24
    elif command in ("firmware_version", "hardware_version"):
        s.firmware, s.hardware = "V1.0.0", "H1.0"


def _send(twin: Twin, codec, request: bytes, char: str = "uart.write"):
    return twin.handle_write(codec.char_uuid(char), request)


def test_spec_has_the_band_commands(spec):
    names = {c["name"] for c in spec["commands"]}
    assert {
        "set_time", "battery", "blink", "reboot", "realtime_start", "realtime_stop",
        "realtime_keepalive", "steps_history", "heart_rate_history", "heart_rate_settings",
        "find_device", "firmware_version", "hardware_version", "hrv_history", "sleep_history",
        "spo2_history", "spo2_settings", "stress_settings", "hrv_settings", "stress_history",
        "goals", "user_profile", "today_summary", "menstruation_settings", "factory_reset",
    } == names  # fmt: skip


def test_every_command_has_a_handler(spec):
    from moq1.core.engine import HANDLERS, READERS

    for c in spec["commands"]:
        if c.get("transport") == "gatt-read":
            assert c["characteristic"].split(".")[1] in READERS
        else:
            assert c["name"] in HANDLERS


def pytest_generate_tests(metafunc):
    if "example" in metafunc.fixturenames:
        spec = load_spec(DEVICE)
        params = [
            pytest.param(c["name"], ex, id=f"{c['name']}:{ex['name']}")
            for c in spec["commands"]
            for ex in c.get("examples", [])
        ]
        metafunc.parametrize("command,example", params)


def test_example_request_decodes_and_is_answered_per_spec(command, example, make_twin, codec):
    cmd = codec.command(command)
    twin = make_twin()
    _prepare(twin, command, example["name"])
    expected = [hx(r) for r in example.get("response", [])]
    if cmd.get("transport") == "gatt-read":  # no request packet: a GATT read
        assert "request" not in example
        assert twin.read(codec.char_uuid(cmd["characteristic"])) == expected[0]
        return
    request = hx(example["request"])
    fr = codec.framing_of(command)
    decoded = codec.decode(request, framing=fr.name)
    assert decoded.command == command and decoded.warnings == []
    # the request round-trips byte for byte (big-data check field is the CRC of the payload)
    again = codec.encode_request(command, decoded.values)
    assert codec.decode(again, framing=fr.name).values == decoded.values
    assert again == request

    out = _send(twin, codec, request, fr.write_ref)
    if cmd["response"].get("none"):
        assert out == []
        assert twin.log.records[0].note is None
        return
    if command == "set_time":
        assert twin.state.clock.now() == datetime(2026, 12, 8, 10, 30, 45)
    assert out, "the spec says this command is answered"
    assert all(o.char_uuid == codec.char_uuid(fr.notify_ref) for o in out)
    assert len(out) >= len(expected)
    for got, want in zip(out, expected, strict=False):  # byte-exact, illustrative or not
        assert got.data == want, f"{got.data.hex(' ')} != {want.hex(' ')}"
    # every answer is a valid packet of the right command
    for o in out:
        assert codec.decode(o.data, "response", framing=fr.name).command == command


def test_battery_charging_and_level(twin, codec):
    twin.state.battery, twin.state.charging = 100, True
    (o,) = _send(twin, codec, codec.encode_request("battery"))
    assert codec.decode(o.data, "response").values == {"level": 100, "charging": True}


def test_set_time_stores_time_and_reports_features(twin, codec):
    req = codec.encode_request(
        "set_time",
        {
            "year": 26,
            "month": 12,
            "day": 8,
            "hour": 23,
            "minute": 59,
            "second": 58,
            "language": "english",
        },
    )
    (o,) = _send(twin, codec, req)
    assert twin.state.clock.now() == datetime(2026, 12, 8, 23, 59, 58)
    assert "set_time.edge_case.time_zone" in twin.log.records[0].unknown_fields
    v = codec.decode(o.data, "response").values
    assert v["feature_flags_1"] == {"supports_spo2"}
    assert v["feature_flags_4"] == {"supports_stress", "supports_hrv"}
    assert v["feature_flags_3"] == {"supports_manual_heart_rate"}
    assert v["supports_temperature"] is False and v["supports_plate"] is False


def test_set_time_invalid_date_ignored(twin, codec):
    req = codec.encode_request(
        "set_time", {"year": 26, "month": 2, "day": 30, "hour": 1, "minute": 1, "second": 1}
    )
    assert _send(twin, codec, req) == []
    assert "invalid date" in twin.log.records[-1].note


def test_set_time_rejects_bad_dates_in_the_twins_own_words(twin, codec):
    cases = [
        ({"month": 13, "day": 1}, "month 13 is not 1 to 12"),
        ({"month": 0, "day": 1}, "month 0 is not 1 to 12"),
        ({"month": 2, "day": 30}, "day 30 is not in month 2 of 2026"),
        ({"month": 2, "day": 29}, "day 29 is not in month 2 of 2026"),
        ({"month": 4, "day": 31}, "day 31 is not in month 4 of 2026"),
        ({"month": 6, "day": 0}, "day 0 is not in month 6 of 2026"),
        ({"month": 6, "day": 15, "hour": 24}, "hour 24 is not 0 to 23"),
        ({"month": 6, "day": 15, "minute": 60}, "minute 60 is not 0 to 59"),
        ({"month": 6, "day": 15, "second": 60}, "second 60 is not 0 to 59"),
    ]
    for values, problem in cases:
        base = {"year": 26, "month": 1, "day": 1, "hour": 1, "minute": 1, "second": 1}
        req = codec.encode_request("set_time", base | values, check_ranges=False)
        assert _send(twin, codec, req) == []
        assert twin.log.records[-1].note == f"ignored: invalid date or time: {problem}"
    ok = codec.encode_request(
        "set_time", {"year": 28, "month": 2, "day": 29, "hour": 1, "minute": 1, "second": 1}
    )
    assert len(_send(twin, codec, ok)) == 1  # a real leap day is fine


def test_heart_rate_settings_write_then_read(twin, codec):
    w = codec.encode_request(
        "heart_rate_settings", {"action": "write", "enabled": "off", "interval": 30}
    )
    (o,) = _send(twin, codec, w)
    assert (twin.state.hr_auto.enabled, twin.state.hr_auto.interval) == (False, 30)
    assert codec.decode(o.data, "response").values["enabled"] == "off"
    (o,) = _send(twin, codec, codec.encode_request("heart_rate_settings", {"action": "read"}))
    v = codec.decode(o.data, "response").values
    assert (v["enabled"], v["interval"], v["action"]) == ("off", 30, 1)
    # the response action is vendor-doc now, so it is no longer reported as unknown
    assert "heart_rate_settings.response.action" not in twin.log.records[-1].unknown_fields


def test_heart_rate_settings_bad_action_ignored(twin, codec):
    raw = codec.encode_request("heart_rate_settings", {"action": 9})
    assert _send(twin, codec, raw) == []


def test_blink_emits_event_without_packet(twin, codec):
    assert _send(twin, codec, codec.encode_request("blink")) == []
    assert [e.kind for e in twin.events] == ["blink"]


def test_reboot_drops_link_and_clears_streams(twin, codec):
    start = codec.encode_request("realtime_start", {"data_type": "heart_rate", "action": "start"})
    _send(twin, codec, start)
    assert twin.state.live
    assert _send(twin, codec, codec.encode_request("reboot", {})) == []
    assert twin.link_up is False and twin.events[-1].kind == "link_dropped"
    assert twin.state.live == {}
    assert _send(twin, codec, codec.encode_request("battery")) == []
    assert "link is down" in twin.log.records[-1].note
    twin.reconnect()
    assert len(_send(twin, codec, codec.encode_request("battery"))) == 1


# --- streaming


def _start(codec, kind="heart_rate", action="start"):
    return codec.encode_request("realtime_start", {"data_type": kind, "action": action})


def test_live_heart_rate_streams_about_once_per_second(twin, codec):
    twin.state.heart_rate = 70
    first = _send(twin, codec, _start(codec))
    assert codec.decode(first[0].data, "response").values == {
        "data_type": "heart_rate", "error_code": "ok", "value": 70,
    }  # fmt: skip
    assert twin.tick(0.5) == []
    twin.state.heart_rate = 75
    out = twin.tick(1.0)
    assert codec.decode(out[0].data, "response").values["value"] == 75
    assert twin.tick(1.4) == []
    assert len(twin.tick(2.0)) == 1 and len(twin.tick(3.0)) == 1


def test_stop_and_pause_continue(twin, codec):
    _send(twin, codec, _start(codec))
    _send(twin, codec, _start(codec, action="pause"))
    assert twin.tick(5.0) == []
    _send(twin, codec, _start(codec, action="continue"))
    assert len(twin.tick(10.0)) == 1
    _send(twin, codec, _start(codec, action="stop"))
    assert twin.tick(20.0) == [] and twin.state.live == {}
    _send(twin, codec, _start(codec, "spo2"))
    _send(twin, codec, codec.encode_request("realtime_stop", {"data_type": "spo2"}))
    assert twin.tick(30.0) == []


def test_spo2_and_hrv_values(twin, codec):
    twin.state.spo2, twin.state.hrv = 96, 41
    a = codec.decode(_send(twin, codec, _start(codec, "spo2"))[0].data, "response").values
    b = codec.decode(_send(twin, codec, _start(codec, "hrv"))[0].data, "response").values
    assert (a["value"], b["value"]) == (96, 41)


def test_not_worn_gives_error_and_zero(twin, codec):
    twin.state.worn = False
    v = codec.decode(_send(twin, codec, _start(codec))[0].data, "response").values
    assert (v["error_code"], v["value"]) == ("not_worn", 0)
    v = codec.decode(twin.tick(1.0)[0].data, "response").values
    assert (v["error_code"], v["value"]) == ("not_worn", 0)


def test_action_zero_starts_heart_rate_as_the_vendor_app_does(twin, codec):
    out = _send(twin, codec, _start(codec, action=0))
    assert len(out) == 1 and "heart_rate" in twin.state.live
    # The edge case is vendor-doc since the vendor cross-check, so relying on it is not an unknown.
    assert not any("action_byte" in f for f in twin.log.records[0].unknown_fields)


def test_action_0x25_starts_spo2_as_the_vendor_app_does(twin, codec):
    out = _send(twin, codec, _start(codec, kind=3, action=0x25))
    assert len(out) == 1 and "spo2" in twin.state.live


def test_unsupported_action_or_type_ignored(twin, codec):
    assert _send(twin, codec, _start(codec, action=0x26)) == []
    assert "unsupported action" in twin.log.records[-1].note
    assert _send(twin, codec, _start(codec, kind=0x42)) == []
    assert twin.state.live == {}


def test_keepalive_accepts_documented_and_ascii_modes(twin, codec):
    for mode in (0x03, 0x33):
        raw = (
            codec.encode_request("realtime_keepalive", {"mode": mode})
            if mode == 3
            else hx("1E 33 00 00 00 00 00 00 00 00 00 00 00 00 00 51")
        )
        assert _send(twin, codec, raw) == []
        rec = twin.log.records[-1]
        assert rec.command == "realtime_keepalive" and not (rec.note or "").startswith("ignored")
        assert "realtime_keepalive.response" in rec.unknown_fields
        if mode == 0x33:
            assert "realtime_keepalive.edge_case.mode_differs_from_const" in rec.unknown_fields


# --- faults


def test_bad_checksum_short_and_unknown_command_are_ignored_and_logged(twin, codec):
    good = codec.encode_request("battery")
    assert _send(twin, codec, good[:-1] + b"\x00") == []
    assert _send(twin, codec, good[:10]) == []
    unknown = bytearray(16)
    unknown[0] = 0x7E
    unknown[15] = 0x7E
    assert _send(twin, codec, bytes(unknown)) == []
    notes = [r.note for r in twin.log.records]
    assert (
        "bad checksum" in notes[0] and "wrong length" in notes[1] and "unknown command" in notes[2]
    )
    assert all(n.startswith("ignored") for n in notes)
    assert len(_send(twin, codec, good)) == 1  # and the twin still works


def test_write_to_unknown_or_unimplemented_characteristic_is_ignored(twin, codec):
    good = codec.encode_request("battery")
    assert twin.handle_write("00000000-0000-0000-0000-000000000000", good) == []
    assert twin.handle_write(codec.char_uuid("uart.notify"), good) == []
    assert all(r.note.startswith("ignored") for r in twin.log.records)


# --- log


def test_log_records_in_and_out_with_decoded_summary(twin, codec):
    twin.state.battery = 64
    _send(twin, codec, codec.encode_request("battery"))
    rin, rout = twin.log.records
    assert (rin.direction, rout.direction) == ("in", "out")
    assert rin.char_uuid == codec.char_uuid("uart.write")
    assert rout.char_uuid == codec.char_uuid("uart.notify")
    assert rout.hex == "03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43"
    assert "level=64" in rout.summary and rin.command == rout.command == "battery"
    assert twin.log.to_dicts()[0]["ts"].startswith("2026-12-08T10:30:45")


def test_unknown_confidence_fields_reported_in_log(twin, codec):
    _send(twin, codec, codec.encode_request("blink", {}))
    assert "blink" in twin.log.records[0].unknown_fields
    assert twin.link_up
    twin.reconnect()
    twin.state.day_slots(date(2026, 12, 8))[5] = Slot(steps=10, calories=1, distance=7)
    _send(twin, codec, codec.encode_request("steps_history", {"day_offset": 0}))
    outs = [r for r in twin.log.records if r.direction == "out"]
    assert any("steps_history.slot.calories" in r.unknown_fields for r in outs)
    assert any("steps_history.header.calorie_scale_flag" in r.unknown_fields for r in outs)


def test_gatt_reads(twin, codec):
    twin.state.firmware, twin.state.hardware = "fw-9", "hw-3"
    assert twin.read(codec.char_uuid("device_information.firmware_revision")) == b"fw-9"
    assert twin.read(codec.char_uuid("device_information.hardware_revision")) == b"hw-3"
    assert twin.log.records[-1].direction == "read"
    with pytest.raises(KeyError):
        twin.read(codec.char_uuid("uart.write"))
    with pytest.raises(KeyError):
        twin.read("00000000-0000-0000-0000-000000000000")


def test_seeded_state_is_deterministic(make_twin):
    a, b = make_twin(seeded=True), make_twin(seeded=True)
    assert a.state.hr_days == b.state.hr_days
    assert a.state.step_days == b.state.step_days
    assert a.state.steps == b.state.steps
    assert len(a.state.step_days) == 7 and a.state.has_hr(a.state.today())


def test_legacy_start_action_comes_from_the_spec(spec, make_twin, codec):
    import copy

    twin = make_twin()
    # `value: 0` and `value: 0x25` on the realtime_start edge cases
    assert set(twin.start_action_aliases) == {0, 0x25}
    stripped = copy.deepcopy(spec)
    for case in next(c for c in stripped["commands"] if c["name"] == "realtime_start")[
        "edge_cases"
    ]:
        case.pop("value", None)
    other = Twin(stripped, state=make_twin().state)
    assert other.start_action_aliases == {}
    assert _send(other, codec, _start(codec, action=0)) == []  # now ignored like any unknown action


def test_unknown_start_alias_is_logged_as_unknown(spec, make_twin, codec):
    import copy

    weak = copy.deepcopy(spec)
    cmd = next(c for c in weak["commands"] if c["name"] == "realtime_start")
    for case in cmd["edge_cases"]:
        if case.get("value") == 0:
            case["confidence"] = "unknown"
    twin = Twin(weak, state=make_twin().state)
    _send(twin, codec, _start(codec, action=0))
    assert "realtime_start.edge_case.action_byte_is_0" in twin.log.records[0].unknown_fields


def test_sleep_day_bytes_follow_the_spec_layout(spec, make_twin, codec):
    import copy

    twin = make_twin()
    twin.state.sleep_log = [SleepNight(twin.state.today(), 0, 60, [("light", 5), ("deep", 6)])]
    req = codec.encode_request("sleep_history", {})
    (out,) = twin.handle_write(codec.char_uuid("big_data.write"), req)
    assert (
        codec.decode(out.data, "response", framing="big_data").values["days"][0]["day_bytes"] == 8
    )
    changed = copy.deepcopy(spec)
    days = next(c for c in changed["commands"] if c["name"] == "sleep_history")["response"][
        "fields"
    ][1]
    next(f for f in days["fields"] if f["name"] == "stages")["length_adjust"] = -10
    other = Twin(changed, state=make_twin().state)
    other.state.sleep_log = twin.state.sleep_log
    assert twin_day_bytes(other) == 14


def twin_day_bytes(twin):
    from moq1.core.engine import _sleep_day_bytes

    return _sleep_day_bytes(twin, 2)
