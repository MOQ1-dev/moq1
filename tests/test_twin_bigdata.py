"""Big-data framing, the new band commands and device reports."""

from __future__ import annotations

from datetime import timedelta

import pytest
from conftest import hx

from moq1.core import AssemblyError, FaultConfig, FaultyLink, assemble, reassemble
from moq1.core.codec import FramingError, checksum, crc16_modbus
from moq1.core.state import SleepNight

BIG_W = "big_data.write"
SLEEP_REQ = hx("BC 27 01 00 FF 00 FF")
SPO2_REQ = hx("BC 2A 01 00 FF 00 FF")


def _write(twin, codec, data, char=BIG_W):
    return twin.handle_write(codec.char_uuid(char), data)


# --- framing


def test_frame_layout_and_reassembly_in_pieces(codec):
    msg = codec.encode_response("sleep_history", {"day_count": 0, "days": []})
    assert msg == hx("BC 27 01 00 BF 40 00")  # CRC-16/MODBUS of the single payload byte 00
    fr = codec.framings["big_data"]
    asm = fr.reassembler()
    big = codec.encode_request("sleep_history", {})
    assert [asm.feed(big[:3]), asm.pending] == [[], 3]
    assert asm.feed(big[3:]) == [big]
    assert asm.feed(b"\x00\x01" + big + big) == [big, big]  # junk before the magic is dropped


def test_framing_errors(codec):
    fr = codec.framings["big_data"]
    with pytest.raises(FramingError, match="magic"):
        fr.check(hx("00 27 00 00 00 00"))
    with pytest.raises(FramingError, match="wrong length"):
        fr.check(hx("BC 27 05 00 00 00 01"))
    with pytest.raises(FramingError, match="wrong length"):
        fr.check(hx("BC 27"))


def test_request_with_empty_payload_is_accepted(twin, codec):
    twin.state.sleep_log = []
    out = _write(twin, codec, hx("BC 27 00 00 FF FF"))  # the API notes' form
    assert (
        out and codec.decode(out[0].data, "response", framing="big_data").values["day_count"] == 0
    )


def test_vendor_two_byte_sleep_request_is_answered(twin, codec):
    # The vendor app's main sleep sync sends payload FF 01 (spec conflict C09); the twin answers
    # it like the one-byte form, so apps built either way work against the twin.
    one = _write(twin, codec, SLEEP_REQ)
    two = _write(twin, codec, hx("BC 27 02 00 81 80 FF 01"))
    assert one and [p.data for p in two] == [p.data for p in one]


def test_crc16_modbus_vectors():
    assert crc16_modbus(b"") == 0xFFFF
    assert crc16_modbus(b"\xff") == 0x00FF
    assert crc16_modbus(b"\xff\x01") == 0x8081
    assert crc16_modbus(b"\x00\x01") == 0x70C0
    assert checksum(b"\xff\x01", "crc16-modbus") == 0x8081
    assert checksum(b"\xff", "unknown") is None


def test_request_encoding_matches_the_community_examples(codec):
    assert codec.encode_request("sleep_history", {}) == SLEEP_REQ  # payload FF: check FF 00
    assert codec.encode_request("spo2_history", {}) == SPO2_REQ
    fr = codec.framings["big_data"]
    assert fr.frame(0xBC, 0x27, b"") == hx("BC 27 00 00 FF FF")
    assert fr.frame(0xBC, 0x27, b"\x00\x01") == hx("BC 27 02 00 C0 70 00 01")


def test_answers_carry_the_crc_of_the_payload(twin, codec):
    twin.state.spo2_days[twin.state.today()] = [(95, 98)] * 24
    _write(twin, codec, SLEEP_REQ)
    _write(twin, codec, SPO2_REQ)
    _, sleep_out, _, spo2_out = twin.log.records
    for rec in (sleep_out, spo2_out):
        data = bytes.fromhex(rec.hex.replace(" ", ""))
        assert data[4:6] == crc16_modbus(data[6:]).to_bytes(2, "little")
        assert codec.decode(data, "response", framing="big_data").warnings == []
    # nothing in the framing is unknown any more: follows the spec's confidence
    assert "big_data.check" not in sleep_out.unknown_fields
    assert "big_data.length" not in sleep_out.unknown_fields


def test_wrong_check_on_decode_is_a_warning_not_an_error(twin, codec):
    bad = hx("BC 27 01 00 00 00 FF")  # payload FF needs check FF 00
    d = codec.decode(bad, "request", framing="big_data")
    assert d.command == "sleep_history"
    assert len(d.warnings) == 1 and "crc16-modbus" in d.warnings[0]
    out = _write(twin, codec, bad)
    assert len(out) == 1  # still answered
    assert codec.decode(hx("BC 27 01 00 FF 00 FF"), "request", framing="big_data").warnings == []


def test_split_write_is_buffered_then_answered(twin, codec):
    assert _write(twin, codec, SLEEP_REQ[:4]) == []
    assert "buffered" in twin.log.records[-1].note
    assert len(_write(twin, codec, SLEEP_REQ[4:])) == 1
    assert _write(twin, codec, b"\x01\x02") == []
    assert "no magic" in twin.log.records[-1].note


def test_bad_big_data_message_is_ignored(twin, codec):
    unknown = hx("BC 99 01 00 00 00 FF")
    assert _write(twin, codec, unknown) == []
    assert "unknown command" in twin.log.records[-1].note


# --- sleep and SpO2


def test_sleep_history_values_round_trip(twin, codec):
    today = twin.state.today()
    twin.state.sleep_log = [
        SleepNight(today, 1400, 400, [("light", 30), ("deep", 120), ("awake", 5)]),
        SleepNight(today - timedelta(days=1), 1380, 420, [("rem", 255)]),
    ]
    (o,) = _write(twin, codec, SLEEP_REQ)
    v = codec.decode(o.data, "response", framing="big_data").values
    assert v["day_count"] == 2
    d0, d1 = v["days"]
    assert (d0["days_ago"], d0["sleep_start"], d0["sleep_end"]) == (0, 1400, 400)
    assert [(s["stage"], s["minutes"]) for s in d0["stages"]] == [
        ("light", 30), ("deep", 120), ("awake", 5)
    ]  # fmt: skip
    assert d1["days_ago"] == 1 and d1["stages"] == [{"stage": "rem", "minutes": 255}]


def test_spo2_history_values_round_trip(twin, codec):
    today = twin.state.today()
    hours = [(90 + h % 5, 95 + h % 5) for h in range(24)]
    twin.state.spo2_days[today] = hours
    twin.state.spo2_days[today - timedelta(days=2)] = [(96, 99)] * 24
    twin.state.spo2_days[today - timedelta(days=1)] = [(0, 0)] * 24  # empty: skipped
    (o,) = _write(twin, codec, SPO2_REQ)
    blocks = codec.decode(o.data, "response", framing="big_data").values["blocks"]
    assert [b["days_ago"] for b in blocks] == [0, 2]
    assert [(h["min"], h["max"]) for h in blocks[0]["hours"]] == hours


def test_seeded_history_has_sleep_spo2_and_hrv(make_twin, codec):
    twin = make_twin(seeded=True)
    assert len(twin.state.sleep_log) >= 6
    (o,) = _write(twin, codec, SLEEP_REQ)
    assert codec.decode(o.data, "response", framing="big_data").values["day_count"] >= 6
    (o,) = _write(twin, codec, SPO2_REQ)
    assert codec.decode(o.data, "response", framing="big_data").values["blocks"]
    packets = twin.handle_write(
        codec.char_uuid("uart.write"), codec.encode_request("hrv_history", {"day_offset": 1})
    )
    assert assemble(codec, "hrv_history", [p.data for p in packets]).merged["values"][:48]


# --- chunking through the link and client-side reassembly


def test_answers_are_chunked_at_mtu_minus_3_and_reassemble(make_twin, codec):
    twin = make_twin(seeded=True)
    link = FaultyLink(twin, FaultConfig(mtu=23))
    link.send(codec.char_uuid(BIG_W), SPO2_REQ, 0.0)
    chunks = link.poll(0.0)
    assert len(chunks) > 5 and all(len(c.data) <= 20 for c in chunks)
    assert all(c.char_uuid == codec.char_uuid("big_data.notify") for c in chunks)
    (msg,) = reassemble(codec, [c.data for c in chunks])
    assert codec.decode(msg, "response", framing="big_data").values["blocks"]


def test_reassemble_detects_a_missing_chunk(twin, codec):
    twin.state.spo2_days[twin.state.today()] = [(95, 98)] * 24
    (o,) = _write(twin, codec, SPO2_REQ)
    chunks = [o.data[i : i + 20] for i in range(0, len(o.data), 20)]
    with pytest.raises(AssemblyError, match="incomplete"):
        reassemble(codec, chunks[:-1])
    assert reassemble(codec, chunks) == [o.data]


# --- hrv history


def test_hrv_history_assembles_back_to_state(twin, codec):
    values = [30 + i for i in range(48)]
    twin.state.day_hrv(twin.state.today())[:] = values
    pk = twin.handle_write(
        codec.char_uuid("uart.write"), codec.encode_request("hrv_history", {"day_offset": 0})
    )
    assert len(pk) == 5
    res = assemble(codec, "hrv_history", [p.data for p in pk])
    assert res.merged["values"][:48] == values and res.merged["interval"] == 30
    assert "hrv_history.values.values" in twin.log.records[-1].unknown_fields


def test_hrv_history_no_data_and_assembler_errors(twin, codec):
    pk = twin.handle_write(
        codec.char_uuid("uart.write"), codec.encode_request("hrv_history", {"day_offset": 3})
    )
    assert assemble(codec, "hrv_history", [p.data for p in pk]).no_data
    twin.state.day_hrv(twin.state.today())[:] = [50] * 48
    pk = [
        p.data
        for p in twin.handle_write(
            codec.char_uuid("uart.write"), codec.encode_request("hrv_history", {"day_offset": 0})
        )
    ]
    with pytest.raises(AssemblyError, match="out of order"):
        assemble(codec, "hrv_history", [pk[0], pk[2], pk[1], *pk[3:]])
    with pytest.raises(AssemblyError, match="incomplete"):
        assemble(codec, "hrv_history", pk[:-1])


# --- find device


def test_find_device_emits_event(twin, codec):
    req = codec.encode_request("find_device")
    assert twin.handle_write(codec.char_uuid("uart.write"), req) == []
    assert [e.kind for e in twin.events] == ["find_device"]


# --- device reports


def test_battery_report_on_change_and_charging(twin, codec):
    assert twin.tick(1.0) == []  # nothing changed since the twin started
    twin.state.battery = 79
    (o,) = twin.tick(2.0)
    d = codec.decode(o.data, "response")
    assert (d.command, d.kind, d.values) == (
        "device_report",
        "battery",
        {"level": 79, "charging": False},
    )
    assert twin.tick(3.0) == []
    twin.state.charging = True
    (o,) = twin.tick(4.0)
    assert codec.decode(o.data, "response").values["charging"] is True


def test_battery_report_matches_the_spec_example(twin, codec):
    twin.state.battery, twin.state.charging = 80, True
    (o,) = twin.tick(0.0)
    assert o.data == hx("73 0C 50 01 00 00 00 00 00 00 00 00 00 00 00 D0")


def test_live_activity_report_matches_example_and_is_periodic(twin, codec):
    slots = twin.state.day_slots(twin.state.today())
    slots[10].steps, slots[10].calories, slots[10].distance = 1234, 10, 900
    (o,) = twin.tick(10.0)
    assert o.data == hx("73 12 00 04 D2 00 00 64 00 03 84 00 00 00 00 46")
    slots[10].steps = 1300
    assert twin.tick(11.0) == []  # too soon
    (o,) = twin.tick(12.5)
    assert codec.decode(o.data, "response").values["steps"] == 1300
    assert twin.tick(20.0) == []  # unchanged totals


def test_device_report_skipped_cleanly_without_the_notification(spec, make_twin):
    import copy

    from moq1.core import Twin

    s = copy.deepcopy(spec)
    s["notifications"] = []
    twin = Twin(s, state=make_twin().state)
    twin.state.battery = 3
    twin.state.day_slots(twin.state.today())[0].steps = 5
    assert twin.tick(100.0) == []


def test_low_battery_fault_reports_through_the_link(make_twin, codec):
    twin = make_twin()
    twin.state.battery = 80
    link = FaultyLink(twin)
    link.inject("low_battery")
    out = link.poll(0.0)
    reports = [codec.decode(o.data, "response") for o in out if o.data[0] == 0x73]
    assert len(reports) == 1 and reports[0].values["level"] == 5


def test_charging_fault_drops_the_link_per_spec_edge_case(make_twin):
    twin = make_twin()
    link = FaultyLink(twin)
    link.inject("charging")
    assert twin.link_up is False
    twin2 = make_twin()
    FaultyLink(twin2, FaultConfig(charging_link_drop=False)).inject("charging")
    assert twin2.link_up is True


# --- history handlers survive a device clock far from the recorded days


def _set_clock(twin, codec, y, mo, d):
    req = codec.encode_request(
        "set_time", {"year": y, "month": mo, "day": d, "hour": 12, "minute": 0, "second": 0}
    )
    twin.handle_write(codec.char_uuid("uart.write"), req)


def _history_answers(twin, codec):
    """Ask every history command; return {command: list of decoded answers}."""
    uart, big = codec.char_uuid("uart.write"), codec.char_uuid("big_data.write")
    asks = {
        "steps_history": (uart, codec.encode_request("steps_history", {"day_offset": 0})),
        "heart_rate_history": (
            uart,
            codec.encode_request("heart_rate_history", {"day_start": 1_800_000_000}),
        ),
        "hrv_history": (uart, codec.encode_request("hrv_history", {"day_offset": 0})),
        "sleep_history": (big, codec.encode_request("sleep_history", {})),
        "spo2_history": (big, codec.encode_request("spo2_history", {})),
    }
    out = {}
    for name, (char, req) in asks.items():
        fr = codec.framing_of(name)
        answers = twin.handle_write(char, req)
        assert answers, f"{name} was not answered"
        out[name] = [codec.decode(a.data, "response", framing=fr.name) for a in answers]
    return out


@pytest.mark.parametrize(("y", "mo", "d"), [(99, 12, 31), (0, 1, 1), (2, 1, 1), (50, 6, 15)])
def test_history_handlers_answer_when_the_clock_is_far_away(make_twin, codec, y, mo, d):
    twin = make_twin(seeded=True)
    assert len(twin.state.sleep_log) >= 6  # nights recorded around 2026
    _set_clock(twin, codec, y, mo, d)
    answers = _history_answers(twin, codec)
    # nothing from 2026 is within 255 days of the new date: empty (but valid) answers
    assert answers["sleep_history"][0].values["day_count"] == 0
    assert answers["spo2_history"][0].values["blocks"] == []
    for name in ("steps_history", "hrv_history"):
        assert [d.kind for d in answers[name]] == ["no_data"], name


def test_history_window_is_the_field_maximum(make_twin, codec):
    twin = make_twin()
    today = twin.state.today()
    twin.state.sleep_log = [
        SleepNight(today - timedelta(days=255), 0, 60, [("light", 5)]),
        SleepNight(today - timedelta(days=256), 0, 60, [("light", 5)]),
        SleepNight(today + timedelta(days=1), 0, 60, [("light", 5)]),
    ]
    twin.state.spo2_days[today - timedelta(days=255)] = [(95, 98)] * 24
    twin.state.spo2_days[today - timedelta(days=300)] = [(95, 98)] * 24
    twin.state.spo2_days[today + timedelta(days=2)] = [(95, 98)] * 24
    answers = _history_answers(twin, codec)
    assert [n["days_ago"] for n in answers["sleep_history"][0].values["days"]] == [255]
    assert [b["days_ago"] for b in answers["spo2_history"][0].values["blocks"]] == [255]


def test_a_handler_bug_never_escapes_the_engine(make_twin, codec, monkeypatch):
    from moq1.core import engine

    twin = make_twin()
    monkeypatch.setitem(engine.HANDLERS, "battery", lambda t, r: 1 / 0)
    assert twin.handle_write(codec.char_uuid("uart.write"), codec.encode_request("battery")) == []
    assert "internal error" in twin.log.records[-1].note
