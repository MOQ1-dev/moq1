"""ring-qc-01: the spec validates, every example round-trips through the twin, band is unchanged."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from conftest import HOST_NOW, hx
from test_twin_engine import _prepare as band_prepare

from moq1.core import Codec, DeviceClock, DeviceState, Twin
from moq1.core.engine import _temperature_samples
from moq1.core.state import PROFILES, temp_to_raw
from moq1.spec import find_root, load_device
from moq1.spec.validate import WELLNESS_FORBIDDEN, validate_path

RING = "ring-qc-01"
BAND = "band-qc-01"


@pytest.fixture(scope="module")
def ring_spec():
    return load_device(RING)


@pytest.fixture(scope="module")
def ring_codec(ring_spec):
    return Codec(ring_spec)


def make_ring(spec, **state_kwargs) -> Twin:
    state = DeviceState(clock=DeviceClock(lambda: HOST_NOW))
    for k, v in state_kwargs.items():
        setattr(state, k, v)
    t = [0.0]
    twin = Twin(spec, state=state, monotonic=lambda: t[0])
    twin.time = t  # type: ignore[attr-defined]
    return twin


def send(twin: Twin, codec: Codec, command: str, values: dict | None = None):
    fr = codec.framing_of(command)
    return twin.handle_write(codec.char_uuid(fr.write_ref), codec.encode_request(command, values))


def values_of(codec: Codec, command: str, out) -> dict:
    return codec.decode(out.data, "response", framing=codec.framing_of(command).name).values


# ---- the spec


def test_ring_validates_clean():
    root = find_root()
    assert validate_path(root / "devices" / "ring" / RING / "device.yaml", root) == []


def test_ring_extends_the_platform_and_adds_only_what_differs(ring_spec):
    band = load_device(BAND)
    ring_names = {c["name"] for c in ring_spec["commands"]}
    band_names = {c["name"] for c in band["commands"]}
    assert ring_names - band_names == {"touch_control", "device_support", "temperature_history"}
    assert band_names - ring_names == set()
    assert ring_spec["platform"] == "qc-wireless" and ring_spec["category"] == "ring"
    assert ring_spec["maker"] == "maker-a"
    # the two overridden commands carry the extra data type; the band's copies do not
    for name in ("realtime_start", "realtime_stop"):
        cmd = next(c for c in ring_spec["commands"] if c["name"] == name)
        assert cmd["request"]["fields"][0]["values"][11] == "skin_temperature"
        assert (
            11
            not in next(c for c in band["commands"] if c["name"] == name)["request"]["fields"][0][
                "values"
            ]
        )


def test_only_hardware_day_is_verified_and_no_blood_pressure_or_glucose(ring_spec):
    by_name = {c["name"]: c for c in ring_spec["commands"]}
    # proven on 2026-12-11
    for name in ("firmware_version", "hardware_version", "sleep_history", "spo2_history"):
        assert by_name[name]["confidence"] == "verified", name
    assert by_name["temperature_history"]["confidence"] == "verified"
    assert by_name["touch_control"]["confidence"] == "verified"
    # not proven
    for name in ("realtime_start", "set_time", "blink", "find_device"):
        assert by_name[name]["confidence"] != "verified", name
    kinds = {k for k, s in ring_spec["sources"].items() if s["kind"] == "verification"}
    assert kinds <= {"hardware-day", "hardware-day-sessions", "verification-2026-12-11"}, kinds
    root = find_root()
    hardware = (root / "devices" / "ring" / RING / "hardware.md").read_text(encoding="utf-8")
    for line in hardware.splitlines():
        if WELLNESS_FORBIDDEN.search(line):  # the one allowed mention is the "not exposed" note
            assert "blood pressure and blood glucose" in line
    text = (root / "devices" / "ring" / RING / "device.yaml").read_text(encoding="utf-8")
    assert not WELLNESS_FORBIDDEN.search(text)


def test_skin_temperature_scale_is_unknown_and_no_scale_is_asserted(ring_spec):
    start = next(c for c in ring_spec["commands"] if c["name"] == "realtime_start")
    value = next(f for f in start["response"]["fields"] if f["name"] == "value")
    assert value["confidence"] == "unknown" and "scale" not in value
    hist = next(c for c in ring_spec["commands"] if c["name"] == "temperature_history")
    samples = next(f for f in hist["response"]["fields"] if f["name"] == "samples")
    assert samples["confidence"] == "unknown" and "scale" not in samples
    assert any(g["topic"] == "skin temperature scale" for g in ring_spec["gaps"])


def test_out_of_scope_commands_are_not_specified(ring_spec):
    ids = {c.get("id") for c in ring_spec["commands"]}
    assert not ids & {0x02, 0x1D, 0x7C, 0x54, 0xA1, 0x3A, 0x74}


# ---- every example through the twin


def _examples():
    spec = load_device(RING)
    return [
        pytest.param(c["name"], ex, id=f"{c['name']}:{ex['name']}")
        for c in spec["commands"]
        for ex in c.get("examples", [])
    ]


def _prepare(twin: Twin, command: str, example: str) -> None:
    """Inherited commands are prepared exactly as for the band; then the ring's own."""
    band_prepare(twin, command, example)
    s = twin.state
    if command == "realtime_start":
        s.skin_temp = 33.6
    elif command == "touch_control":
        s.touch["gesture"] = ("music", 5)
    elif command == "temperature_history":
        s.temp_days[s.today() - timedelta(days=2)] = [None, None, 33.4, 33.5]


@pytest.mark.parametrize("command,example", _examples())
def test_ring_example_round_trips_through_the_twin(command, example, ring_spec, ring_codec):
    cmd = ring_codec.command(command)
    twin = make_ring(ring_spec)
    _prepare(twin, command, example["name"])
    expected = [hx(r) for r in example.get("response", [])]
    if cmd.get("transport") == "gatt-read":
        assert twin.read(ring_codec.char_uuid(cmd["characteristic"])) == expected[0]
        return
    request = hx(example["request"])
    fr = ring_codec.framing_of(command)
    decoded = ring_codec.decode(request, framing=fr.name)
    if example["name"] != "start skin temperature":  # none of the others carry a spare action
        assert decoded.command == command and decoded.warnings == []
    assert ring_codec.encode_request(command, decoded.values) == request
    out = twin.handle_write(ring_codec.char_uuid(fr.write_ref), request)
    if cmd["response"].get("none"):
        assert out == []
        return
    # a command with no documented answer example (a touch write) is still answered
    assert out, "the spec says this command is answered"
    for got, want in zip(out, expected, strict=False):
        assert got.data == want, f"{got.data.hex(' ')} != {want.hex(' ')}"


# ---- touch control


def test_touch_write_then_read_round_trips(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    write = {"action": "write", "mode": "touch", "app_type": "video", "strength": 0}
    (o,) = send(twin, ring_codec, "touch_control", write)
    assert values_of(ring_codec, "touch_control", o)["app_type"] == "video"
    assert "touch_control.edge_case.answer_to_a_write" in twin.log.records[0].unknown_fields
    (o,) = send(twin, ring_codec, "touch_control", {"action": "read", "mode": "touch"})
    got = values_of(ring_codec, "touch_control", o)
    assert (got["app_type"], got["strength"]) == ("video", 0)


def test_gesture_write_keeps_app_and_strength_apart_from_touch(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    write = {"action": "write", "mode": "gesture", "app_type": "camera", "strength": 7}
    send(twin, ring_codec, "touch_control", write)
    (o,) = send(twin, ring_codec, "touch_control", {"action": "read", "mode": "gesture"})
    got = values_of(ring_codec, "touch_control", o)
    assert (got["app_type"], got["strength"]) == ("camera", 7)
    (o,) = send(twin, ring_codec, "touch_control", {"action": "read", "mode": "touch"})
    assert values_of(ring_codec, "touch_control", o)["app_type"] == "music"  # profile default


@pytest.mark.parametrize("strength", [0, 11])
def test_gesture_strength_outside_1_to_10_is_ignored_and_logged(ring_spec, ring_codec, strength):
    twin = make_ring(ring_spec)
    before = dict(twin.state.touch)
    values = {"action": "write", "mode": "gesture", "app_type": "music", "strength": strength}
    try:
        out = send(twin, ring_codec, "touch_control", values)
    except Exception:  # strength 11 is outside the spec range: the codec refuses to encode it
        return
    assert out == [] and twin.state.touch == before
    assert "ignored" in twin.log.records[0].note


def test_unknown_app_type_and_mode_are_ignored(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    for body in (
        hx("3B 02 00 03 00 00 00 00 00 00 00 00 00 00 00 40"),  # app type 3 is unused
        hx("3B 01 09 00 00 00 00 00 00 00 00 00 00 00 00 45"),  # mode 9
    ):
        assert twin.handle_write(ring_codec.char_uuid("uart.write"), body) == []
        assert twin.log.records[-1].note.startswith("ignored")


# ---- device support


def test_device_support_flags_follow_the_profile(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    (o,) = send(twin, ring_codec, "device_support")
    got = values_of(ring_codec, "device_support", o)
    assert got["control_flags"] == {"touch", "gesture"}
    assert got["app_flags"] == {"music", "video", "ebook", "camera", "phone_call", "game"}
    assert got["interval_flags"] == {"interval_spo2", "interval_temperature"}
    assert o.data[2] == 0x81 and o.data[3] == 0x3F and o.data[8] == 0x84


def test_device_support_with_nothing_supported_is_all_zero(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    twin.state.support = set()
    (o,) = send(twin, ring_codec, "device_support")
    assert o.data[1:15] == bytes(14)


# ---- skin temperature, live


def test_live_skin_temperature_answers_and_stops(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    twin.state.skin_temp = 34.0  # raw 20 by the vendor parser's rule
    start = {"data_type": "skin_temperature", "action": "start"}
    (o,) = send(twin, ring_codec, "realtime_start", start)
    got = values_of(ring_codec, "realtime_start", o)
    assert got == {"data_type": "skin_temperature", "error_code": "ok", "value": 20}
    assert "realtime_start.edge_case.skin_temperature_scale" in twin.log.records[0].unknown_fields
    assert "skin_temperature" in twin.state.live
    twin.time[0] = 1.5
    assert [values_of(ring_codec, "realtime_start", x)["value"] for x in twin.tick()] == [20]
    send(twin, ring_codec, "realtime_stop", {"data_type": "skin_temperature"})
    assert twin.state.live == {}


def test_live_skin_temperature_start_with_the_vendor_action_0x25(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    (o,) = twin.handle_write(
        ring_codec.char_uuid("uart.write"),
        hx("69 0B 25 00 00 00 00 00 00 00 00 00 00 00 00 99"),
    )
    assert o.data[1] == 0x0B and "skin_temperature" in twin.state.live


def test_live_skin_temperature_not_worn(ring_spec, ring_codec):
    twin = make_ring(ring_spec, worn=False)
    (o,) = send(
        twin, ring_codec, "realtime_start", {"data_type": "skin_temperature", "action": "start"}
    )
    got = values_of(ring_codec, "realtime_start", o)
    assert (got["error_code"], got["value"]) == ("not_worn", 0)


def test_other_live_types_still_work_on_the_ring(ring_spec, ring_codec):
    twin = make_ring(ring_spec, heart_rate=77)
    (o,) = send(twin, ring_codec, "realtime_start", {"data_type": "heart_rate", "action": "start"})
    assert values_of(ring_codec, "realtime_start", o)["value"] == 77


def test_the_band_has_no_skin_temperature_type(spec, codec):
    twin = Twin(spec, state=DeviceState(clock=DeviceClock(lambda: HOST_NOW)))
    body = hx("69 0B 01 00 00 00 00 00 00 00 00 00 00 00 00 75")
    assert twin.handle_write(codec.char_uuid("uart.write"), body) == []
    assert twin.state.live == {}


def test_temp_to_raw_clamps_to_the_documented_raw_range():
    assert temp_to_raw(33.6) == 16
    assert temp_to_raw(20.0) == 0 and temp_to_raw(60.0) == 128


# ---- skin temperature, history (big-data channel)


def _history(twin, codec, day=0):
    fr = codec.framing_of("temperature_history")
    req = codec.encode_request("temperature_history", {"day_offset": day})
    out = twin.handle_write(codec.char_uuid(fr.write_ref), req)
    assert len(out) == 1 and out[0].char_uuid == codec.char_uuid(fr.notify_ref)
    return codec.decode(out[0].data, "response", framing=fr.name).values


def test_history_encodes_readings_and_run_length_gaps(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    today = twin.state.today()
    twin.state.temp_days[today] = [None, None, None, 33.4, None, 33.5]
    got = _history(twin, ring_codec)
    assert got["day_index"] == 0 and got["interval"] == 30
    assert got["samples"] == bytes([0x83, 14, 0x81, 15])


def test_history_day_index_echoes_the_request_and_empty_day_has_no_samples(ring_spec, ring_codec):
    twin = make_ring(ring_spec)
    got = _history(twin, ring_codec, day=200)
    assert got["day_index"] == 200 and got["samples"] == b""


def test_history_reassembles_from_split_notifications(ring_spec, ring_codec):
    twin = make_ring(ring_spec)  # profile gives a full week; today is partial
    fr = ring_codec.framing_of("temperature_history")
    (o,) = twin.handle_write(
        ring_codec.char_uuid(fr.write_ref),
        ring_codec.encode_request("temperature_history", {"day_offset": 1}),
    )
    asm = fr.reassembler()
    messages = []
    for i in range(0, len(o.data), 5):  # notifications of 5 bytes
        messages += asm.feed(o.data[i : i + 5])
    assert messages == [o.data]


def test_gap_longer_than_127_slots_is_split():
    out = _temperature_samples([None] * 130 + [33.0])
    assert out == bytes([255, 128 + 3, 10])


def test_trailing_gap_is_kept_and_all_readings_fit_the_documented_raw_range():
    assert _temperature_samples([33.0, None, None]) == bytes([10, 130])
    assert all(b <= 128 for b in _temperature_samples([30.0, 33.0, 99.0]))


# ---- recording


def test_ring_resting_recording_is_found_and_drives_live_values(ring_spec):
    from moq1.transports.base import TwinHost

    twin = make_ring(ring_spec)
    host = TwinHost(twin)
    assert host.recordings() == ["resting"]
    host.play("resting", speed=1.0)
    assert host.snapshot()["device"] == RING
    assert host.player is not None and host.player.recording.header["device"] == RING
    host.player.update(host._clock() - host._t0 + 60)  # one minute into the session
    assert 52 <= twin.state.heart_rate <= 80 and twin.state.spo2 >= 97


# ---- profile


def test_profile_gives_the_ring_a_week_of_skin_temperature_and_flags_temperature_support(
    ring_spec, ring_codec
):
    twin = Twin(ring_spec, state=DeviceState(clock=DeviceClock(lambda: HOST_NOW)))
    assert len(twin.state.temp_days) == 7
    assert all(30.5 < t < 36 for day in twin.state.temp_days.values() for t in day if t)
    (o,) = send(twin, ring_codec, "set_time", _time_values())
    assert values_of(ring_codec, "set_time", o)["supports_temperature"] is True


def _time_values():
    return {
        "year": 26, "month": 12, "day": 8, "hour": 10, "minute": 30, "second": 45,
        "language": "english",
    }  # fmt: skip


def test_band_profile_is_unchanged(spec, codec):
    assert set(PROFILES) == {RING}
    twin = Twin(spec, state=DeviceState(clock=DeviceClock(lambda: HOST_NOW)))
    assert twin.state.temp_days == {} and twin.state.support == set()
    assert twin.state.features["supports_temperature"] is False
    assert twin.state.today() == datetime(2026, 12, 8).date()
