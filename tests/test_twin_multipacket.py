"""Multi-packet answers: twin builds them from state, the assembler reads them back."""

from __future__ import annotations

import calendar
from datetime import date

import pytest

from moq1.core import Assembler, AssemblyError, assemble
from moq1.core.state import Slot

TODAY = date(2026, 12, 8)


def _ask(twin, codec, name, values):
    out = twin.handle_write(codec.char_uuid("uart.write"), codec.encode_request(name, values))
    return [o.data for o in out]


def _day_start(day: date) -> int:
    return calendar.timegm(day.timetuple())


def _fill_steps(twin):
    slots = twin.state.day_slots(TODAY)
    slots[3] = Slot(steps=10, calories=2, distance=7)
    slots[40] = Slot(steps=1200, calories=60, distance=900)
    slots[95] = Slot(steps=65535, calories=65535, distance=65535)
    return [(3, slots[3]), (40, slots[40]), (95, slots[95])]


def test_steps_history_assembled_back_to_state(twin, codec):
    expected = _fill_steps(twin)
    packets = _ask(twin, codec, "steps_history", {"day_offset": 0})
    assert len(packets) == 4  # header + 3 slots
    res = assemble(codec, "steps_history", packets)
    assert not res.no_data and res.merged["packet_count"] == 3
    got = [(s["slot"], s["steps"], s["calories"], s["distance"]) for s in res.by_kind["slot"]]
    assert got == [(i, s.steps, s.calories, s.distance) for i, s in expected]
    assert {(s["year"], s["month"], s["day"]) for s in res.by_kind["slot"]} == {(26, 12, 8)}
    assert [s["packet_index"] for s in res.by_kind["slot"]] == [0, 1, 2]


def test_steps_history_earlier_day_offset(twin, codec):
    twin.state.day_slots(date(2026, 12, 6))[8] = Slot(steps=5, calories=1, distance=3)
    res = assemble(codec, "steps_history", _ask(twin, codec, "steps_history", {"day_offset": 2}))
    assert res.by_kind["slot"][0]["slot"] == 8 and res.by_kind["slot"][0]["day"] == 6


def test_steps_history_no_data(twin, codec):
    packets = _ask(twin, codec, "steps_history", {"day_offset": 1})
    assert len(packets) == 1
    res = assemble(codec, "steps_history", packets)
    assert res.no_data and res.by_kind == {"no_data": [{}]}
    twin.state.day_slots(TODAY)  # created but empty is still no data
    assert assemble(
        codec, "steps_history", _ask(twin, codec, "steps_history", {"day_offset": 0})
    ).no_data


def _hr_values(seed: int = 3):
    return [0 if i % 50 == 0 else 50 + (i * seed) % 70 for i in range(288)]


def test_hr_history_assembled_back_to_state(twin, codec):
    values = _hr_values()
    twin.state.day_hr(TODAY)[:] = values
    packets = _ask(twin, codec, "heart_rate_history", {"day_start": _day_start(TODAY)})
    assert len(packets) == 24
    res = assemble(codec, "heart_rate_history", packets)
    assert res.merged["packet_count"] == 24 and res.merged["interval"] == 5
    assert res.merged["timestamp"] == _day_start(TODAY)
    assert res.merged["values"][:288] == values
    assert res.merged["values"][288:] == [0] * (len(res.merged["values"]) - 288)  # padding
    assert [d.kind for d in res.packets[:3]] == ["header", "first_values", "values"]


def test_hr_history_midnight_or_now_finds_the_day(twin, codec):
    twin.state.day_hr(TODAY)[:] = _hr_values()
    # midnight, or the vendor app's "now" (current time plus the UTC offset): floor to the day
    for shift in (0, 3 * 3600, 12 * 3600 + 34 * 60 + 56, 86399):
        packets = _ask(twin, codec, "heart_rate_history", {"day_start": _day_start(TODAY) + shift})
        res = assemble(codec, "heart_rate_history", packets)
        assert not res.no_data and res.merged["timestamp"] == _day_start(TODAY), shift
    # one second before midnight belongs to the previous day, which has no data
    before = _day_start(TODAY) - 1
    assert assemble(
        codec, "heart_rate_history", _ask(twin, codec, "heart_rate_history", {"day_start": before})
    ).no_data


def test_hrv_first_values_days_ago_echoes_the_requested_offset(twin, codec):
    for ago in (0, 3):
        twin.state.day_hrv(date(2026, 12, 8 - ago))[:] = [40] * 48
        res = assemble(codec, "hrv_history", _ask(twin, codec, "hrv_history", {"day_offset": ago}))
        first = next(d for d in res.packets if d.kind == "first_values")
        assert first.values["days_ago"] == ago


def test_hr_history_no_data(twin, codec):
    packets = _ask(twin, codec, "heart_rate_history", {"day_start": _day_start(date(2026, 12, 7))})
    assert assemble(codec, "heart_rate_history", packets).no_data


# --- assembler faults


@pytest.fixture
def hr_packets(twin, codec):
    twin.state.day_hr(TODAY)[:] = _hr_values()
    return _ask(twin, codec, "heart_rate_history", {"day_start": _day_start(TODAY)})


def test_missing_packet_is_a_clear_error(codec, hr_packets):
    with pytest.raises(AssemblyError, match="out of order, expected packet index 5, got 6"):
        assemble(codec, "heart_rate_history", hr_packets[:5] + hr_packets[6:])


def test_truncated_answer_is_incomplete(codec, hr_packets):
    with pytest.raises(AssemblyError, match="incomplete"):
        assemble(codec, "heart_rate_history", hr_packets[:-1])
    asm = Assembler(codec, "heart_rate_history")
    asm.feed(hr_packets[0])
    assert asm.done is False


def test_out_of_order_and_leading_gap(codec, hr_packets):
    swapped = [hr_packets[0], hr_packets[2], hr_packets[1], *hr_packets[3:]]
    with pytest.raises(AssemblyError, match="out of order"):
        assemble(codec, "heart_rate_history", swapped)
    with pytest.raises(AssemblyError, match="missing header"):
        assemble(codec, "heart_rate_history", hr_packets[1:])  # header lost


def test_steps_out_of_order_and_extra_packet(twin, codec):
    _fill_steps(twin)
    packets = _ask(twin, codec, "steps_history", {"day_offset": 0})
    with pytest.raises(AssemblyError, match="out of order"):
        assemble(codec, "steps_history", [packets[0], packets[2], packets[1], packets[3]])
    with pytest.raises(AssemblyError, match="after the end"):
        assemble(codec, "steps_history", [*packets, packets[-1]])


def test_assembler_rejects_wrong_command_and_no_data_mid_answer(twin, codec):
    battery = twin.handle_write(codec.char_uuid("uart.write"), codec.encode_request("battery"))
    asm = Assembler(codec, "steps_history")
    with pytest.raises(AssemblyError, match="expected steps_history"):
        asm.feed(battery[0].data)
    _fill_steps(twin)
    packets = _ask(twin, codec, "steps_history", {"day_offset": 0})
    nodata = _ask(twin, codec, "steps_history", {"day_offset": 5})[0]
    asm = Assembler(codec, "steps_history")
    asm.feed(packets[0])
    with pytest.raises(AssemblyError, match="no_data"):
        asm.feed(nodata)
    with pytest.raises(AssemblyError, match="multi-packet"):
        Assembler(codec, "battery")


def test_steps_slot_without_header_is_rejected(twin, codec):
    _fill_steps(twin)
    packets = _ask(twin, codec, "steps_history", {"day_offset": 0})
    with pytest.raises(AssemblyError, match="missing header"):
        assemble(codec, "steps_history", packets[1:])
