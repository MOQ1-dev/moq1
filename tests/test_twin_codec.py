"""Codec: checksum, framing, every field type, decode by match, unknown-confidence reporting."""

from __future__ import annotations

import pytest
from conftest import hx

from moq1.core import Codec, CodecError, FramingError, UnknownCommand
from moq1.core.codec import checksum


def test_sum8_checksum_wraps():
    assert checksum(bytes([0xFF, 0x02, 0x00]), "sum8", (0, 1)) == 0x01
    assert checksum(bytes([1, 2, 3]), "unknown", (0, 2)) is None


def test_encode_battery_response_matches_spec_example(codec):
    data = codec.encode_response("battery", {"level": 0x40, "charging": False})
    assert data == hx("03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43")


def test_encode_request_fills_consts(codec):
    data = codec.encode_request("steps_history", {"day_offset": 0})
    assert data == hx("43 00 0F 00 5F 01 00 00 00 00 00 00 00 00 00 B2")


def test_bad_checksum_and_length_rejected(codec):
    good = hx("03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03")
    assert codec.decode(good).command == "battery"
    with pytest.raises(FramingError, match="checksum"):
        codec.decode(good[:-1] + b"\x04")
    with pytest.raises(FramingError, match="length"):
        codec.decode(good[:-1])


def test_unknown_command(codec):
    data = bytearray(16)
    data[0] = 0x7E
    data[15] = 0x7E
    with pytest.raises(UnknownCommand):
        codec.decode(bytes(data))


def test_const_mismatch_is_accepted_with_warning(codec):
    data = hx("1E 33 00 00 00 00 00 00 00 00 00 00 00 00 00 51")
    d = codec.decode(data)
    assert d.command == "realtime_keepalive"
    assert d.warnings and "mode" in d.warnings[0]


def test_decode_picks_packet_kind_by_match(codec):
    header = codec.decode(hx("43 F0 05 01 00 00 00 00 00 00 00 00 00 00 00 39"), "response")
    assert (header.kind, header.values["packet_count"]) == ("header", 5)
    slot = codec.decode(hx("43 23 08 13 10 00 05 C8 00 30 00 1B 00 00 00 A9"), "response")
    assert slot.kind == "slot"
    assert (
        slot.values["slot"] == 16 and slot.values["steps"] == 48 and slot.values["distance"] == 27
    )
    assert slot.values["year"] == 23 and slot.values["month"] == 8
    nodata = codec.decode(hx("43 FF 00 00 00 00 00 00 00 00 00 00 00 00 00 42"), "response")
    assert nodata.kind == "no_data"


def test_unknown_confidence_fields_are_reported(codec):
    slot = codec.decode(hx("43 23 08 13 10 00 05 C8 00 30 00 1B 00 00 00 A9"), "response")
    assert "steps_history.slot.calories" in slot.unknown_fields
    blink = codec.decode(hx("10 00 00 00 00 00 00 00 00 00 00 00 00 00 00 10"))
    assert "blink" in blink.unknown_fields  # the command itself is unknown
    reboot = codec.decode(hx("08 01 00 00 00 00 00 00 00 00 00 00 00 00 00 09"))
    assert reboot.unknown_fields == []  # reboot is vendor-doc now
    keepalive = codec.command("realtime_keepalive")
    assert codec.unknown_fields(keepalive, "response", None) == ["realtime_keepalive.response"]
    battery = codec.decode(hx("03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03"))
    assert battery.unknown_fields == []


def test_unknown_extra_field_in_values_is_an_error(codec):
    with pytest.raises(CodecError, match="unknown field"):
        codec.encode_response("battery", {"level": 1, "chargin": True})


def test_range_checked_on_encode(codec):
    with pytest.raises(CodecError, match="range"):
        codec.encode_response("battery", {"level": 101, "charging": False})


def test_enum_by_name_or_int_and_flags_and_bool(codec):
    a = codec.encode_request("realtime_start", {"data_type": "heart_rate", "action": "start"})
    b = codec.encode_request("realtime_start", {"data_type": 1, "action": 1})
    assert a == b == hx("69 01 01 00 00 00 00 00 00 00 00 00 00 00 00 6B")
    resp = codec.encode_response(
        "set_time",
        {
            "supports_temperature": True,
            "feature_flags_1": {"supports_spo2"},
            "feature_flags_4": {"supports_hrv"},
        },
    )
    assert resp[1] == 1 and resp[4] == 0x02 and resp[14] == 0x20
    d = codec.decode(resp, "response")
    assert d.values["feature_flags_1"] == {"supports_spo2"}
    assert d.values["supports_temperature"] is True
    with pytest.raises(CodecError):
        codec.encode_request("realtime_start", {"data_type": "pulse", "action": "start"})


# --- every field type round-trips (synthetic spec; types per platforms/README.md)


def _synthetic_spec(order: str = "little") -> dict:
    return {
        "default_framing": "f",
        "framings": {
            "f": {
                "kind": "fixed",
                "packet_length": 40,
                "command_offset": 0,
                "payload": {"offset": 1, "length": 38},
                "padding": 0,
                "byte_order": order,
                "checksum": {"algorithm": "sum8", "offset": 39, "covers": [0, 38]},
            }
        },
        "gatt": {"services": []},
        "commands": [
            {
                "name": "t",
                "id": 0x10,
                "request": {"fields": []},
                "response": {
                    "fields": [
                        {"name": "a_u8", "offset": 1, "type": "u8"},
                        {"name": "a_u16", "offset": 2, "type": "u16"},
                        {"name": "a_u24", "offset": 4, "type": "u24"},
                        {"name": "a_u32", "offset": 7, "type": "u32"},
                        {"name": "a_i8", "offset": 11, "type": "i8"},
                        {"name": "a_i16", "offset": 12, "type": "i16"},
                        {"name": "a_i32", "offset": 14, "type": "i32"},
                        {"name": "a_be", "offset": 18, "type": "u16", "endian": "big"},
                        {"name": "a_bcd", "offset": 20, "type": "bcd"},
                        {"name": "a_bool", "offset": 21, "type": "bool"},
                        {
                            "name": "a_enum",
                            "offset": 22,
                            "type": "enum",
                            "values": {0: "zero", 5: "five"},
                        },
                        {
                            "name": "a_flags",
                            "offset": 23,
                            "type": "flags",
                            "bits": {0: "lo", 7: "hi"},
                        },
                        {"name": "a_bytes", "offset": 24, "type": "bytes", "length": 2},
                        {"name": "a_text", "offset": 26, "type": "utf8", "length": 4},
                        {"name": "n", "offset": 30, "type": "u8"},
                        {
                            "name": "a_arr",
                            "offset": 31,
                            "type": "array",
                            "item": "u8",
                            "count_from": "n",
                        },
                        {"name": "a_scaled", "offset": 34, "type": "u16", "scale": 0.5},
                    ]
                },
            },
            {
                "name": "rec",
                "id": 0x11,
                "request": {"fields": []},
                "response": {
                    "fields": [
                        {"name": "n", "offset": 1, "type": "u8"},
                        {
                            "name": "items",
                            "offset": 2,
                            "type": "records",
                            "count_from": "n",
                            "record_size": 4,
                            "fields": [
                                {"name": "id", "offset": 0, "type": "u8"},
                                {"name": "val", "offset": 1, "type": "u16"},
                            ],
                        },
                    ]
                },
            },
        ],
    }


@pytest.mark.parametrize("order", ["little", "big"])
def test_every_field_type_round_trips(order):
    c = Codec(_synthetic_spec(order))
    values = {
        "a_u8": 200,
        "a_u16": 0xABCD,
        "a_u24": 0x123456,
        "a_u32": 0xDEADBEEF,
        "a_i8": -5,
        "a_i16": -1234,
        "a_i32": -100000,
        "a_be": 0x0102,
        "a_bcd": 59,
        "a_bool": True,
        "a_enum": "five",
        "a_flags": {"lo", "hi"},
        "a_bytes": b"\x01\x02",
        "a_text": "abc",
        "n": 3,
        "a_arr": [7, 8, 9],
        "a_scaled": 10.5,
    }
    data = c.encode_response("t", values)
    assert len(data) == 40
    got = c.decode(data, "response").values
    assert got == values


def test_byte_order_changes_layout_and_endian_overrides():
    little = Codec(_synthetic_spec("little")).encode_response(
        "t", {"a_u16": 0x0102, "a_be": 0x0102}
    )
    big = Codec(_synthetic_spec("big")).encode_response("t", {"a_u16": 0x0102, "a_be": 0x0102})
    assert little[2:4] == b"\x02\x01" and big[2:4] == b"\x01\x02"
    assert little[18:20] == big[18:20] == b"\x01\x02"  # field endian wins


def test_records_round_trip_and_bad_bcd():
    c = Codec(_synthetic_spec())
    items = [{"id": 1, "val": 1000}, {"id": 2, "val": 65535}]
    data = c.encode_response("rec", {"items": items})
    got = c.decode(data, "response").values
    assert got == {"n": 2, "items": items}
    spec = _synthetic_spec()
    bad = Codec(spec).encode_response("t", {"a_bcd": 12})
    corrupt = bytearray(bad)
    corrupt[20] = 0x1A
    corrupt[39] = sum(corrupt[:39]) & 0xFF
    with pytest.raises(CodecError, match="BCD"):
        Codec(spec).decode(bytes(corrupt), "response")
    with pytest.raises(CodecError):
        Codec(spec).encode_response("t", {"a_bcd": 100})
    with pytest.raises(CodecError):
        Codec(spec).encode_response("t", {"a_u8": 256})
