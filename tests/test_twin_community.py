"""Round-trip against the open-source community client (MIT), pure packet builders and parsers only.

No BLE and no bleak calls: this is an in-process shim (the WebSocket version is in the transports).
Places where the client and the spec disagree are pinned in the ``disagreement`` tests.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest
from colmi_r02_client import battery as c_battery
from colmi_r02_client import blink_twice as c_blink
from colmi_r02_client import hr as c_hr
from colmi_r02_client import hr_settings as c_hrs
from colmi_r02_client import real_time as c_rt
from colmi_r02_client import reboot as c_reboot
from colmi_r02_client import set_time as c_time
from colmi_r02_client import steps as c_steps

from moq1.core.state import Slot

TODAY = date(2026, 12, 8)


@pytest.fixture
def send(twin, codec):
    def _send(packet) -> list[bytearray]:
        out = twin.handle_write(codec.char_uuid("uart.write"), bytes(packet))
        return [bytearray(o.data) for o in out]

    return _send


def test_battery(twin, send):
    twin.state.battery, twin.state.charging = 64, True
    (answer,) = send(c_battery.BATTERY_PACKET)
    info = c_battery.parse_battery(answer)
    assert (info.battery_level, info.charging) == (64, True)


def test_set_time_utc_is_accepted_and_features_parse(twin, send):
    (answer,) = send(c_time.set_time_packet(datetime(2026, 12, 8, 10, 30, 45, tzinfo=UTC)))
    assert twin.state.clock.now() == datetime(2026, 12, 8, 10, 30, 45)
    caps = c_time.parse_set_time_packet(answer)
    assert caps["mSupportBloodOxygen"] is True and caps["mSupportHrv"] is True
    assert caps["mSupportTemperature"] is False and caps["mNewSleepProtocol"] is False


def test_steps_detail_round_trip(twin, send):
    slots = twin.state.day_slots(TODAY)
    want = {16: Slot(48, 16, 24), 20: Slot(1206, 402, 603), 76: Slot(495, 165, 247)}
    for i, s in want.items():
        slots[i] = s
    parser = c_steps.SportDetailParser()
    result = None
    for pkt in send(c_steps.read_steps_packet(0)):
        result = parser.parse(pkt) or result
    assert [(d.year, d.month, d.day) for d in result] == [(2026, 12, 8)] * 3
    assert [(d.time_index, d.steps, d.calories, d.distance) for d in result] == [
        (i, s.steps, s.calories, s.distance) for i, s in want.items()
    ]


def test_steps_no_data(twin, send):
    parser = c_steps.SportDetailParser()
    results = [parser.parse(p) for p in send(c_steps.read_steps_packet(0))]
    assert len(results) == 1 and isinstance(results[0], c_steps.NoData)


def test_heart_rate_log_round_trip(twin, send):
    day = date(2025, 3, 4)  # a past day: the client treats "today" differently
    values = [0 if i % 40 == 0 else 55 + (i * 7) % 60 for i in range(288)]
    twin.state.day_hr(day)[:] = values
    target = datetime(2025, 3, 4, tzinfo=UTC)  # UTC midnight, as the client sends
    parser = c_hr.HeartRateLogParser()
    result = None
    for pkt in send(c_hr.read_heart_rate_packet(target)):
        result = parser.parse(pkt) or result
    assert isinstance(result, c_hr.HeartRateLog)
    assert result.heart_rates == values and result.range == 5 and result.size == 24
    assert result.timestamp.date() == day


def test_heart_rate_log_no_data(twin, send):
    parser = c_hr.HeartRateLogParser()
    packets = send(c_hr.read_heart_rate_packet(datetime(2025, 3, 4, tzinfo=UTC)))
    results = [parser.parse(p) for p in packets]
    assert len(results) == 1 and isinstance(results[0], c_hr.NoData)


def test_hr_settings_read_and_write(twin, send):
    (answer,) = send(c_hrs.READ_HEART_RATE_LOG_SETTINGS_PACKET)
    s = c_hrs.parse_heart_rate_log_settings(answer)
    assert (s.enabled, s.interval) == (True, 60)
    write = c_hrs.hr_log_settings_packet(c_hrs.HeartRateLogSettings(enabled=False, interval=30))
    (answer,) = send(write)
    assert (twin.state.hr_auto.enabled, twin.state.hr_auto.interval) == (False, 30)
    s = c_hrs.parse_heart_rate_log_settings(answer)
    assert (s.enabled, s.interval) == (False, 30)


HR, SPO2 = c_rt.RealTimeReading.HEART_RATE, c_rt.RealTimeReading.SPO2


def test_live_heart_rate_with_the_clients_packets(twin, send):
    twin.state.heart_rate = 66
    (first,) = send(c_rt.get_start_packet(HR))
    r = c_rt.parse_real_time_reading(first)
    assert (r.kind, r.value) == (HR, 66)
    # The client's keepalive sends 0x33; the spec documents 3. Both are accepted.
    assert send(c_rt.CONTINUE_HEART_RATE_PACKET) == []
    assert twin.log.records[-1].command == "realtime_keepalive"
    assert not (twin.log.records[-1].note or "").startswith("ignored")
    twin.state.heart_rate = 80
    answers = twin.tick(1.0) + twin.tick(2.0)
    assert [c_rt.parse_real_time_reading(bytearray(a.data)).value for a in answers] == [80, 80]
    assert send(c_rt.get_stop_packet(HR)) == []
    assert twin.tick(10.0) == []


def test_live_spo2_and_pause_continue(twin, send):
    twin.state.spo2 = 96
    (first,) = send(c_rt.get_start_packet(SPO2))
    assert c_rt.parse_real_time_reading(first).value == 96
    assert send(c_rt.get_continue_packet(SPO2)) == []
    assert len(twin.tick(1.0)) == 1
    assert send(c_rt.get_stop_packet(SPO2)) == []
    assert twin.state.live == {}


def test_live_not_worn_is_a_reading_error(twin, send):
    twin.state.worn = False
    (first,) = send(c_rt.get_start_packet(HR))
    r = c_rt.parse_real_time_reading(first)
    assert isinstance(r, c_rt.ReadingError) and r.code == 1 and r.kind == HR


def test_reboot_packet_drops_the_link(twin, send):
    assert send(c_reboot.REBOOT_PACKET) == []
    assert twin.link_up is False


def test_blink_round_trips_with_the_clients_packet(twin, codec, send):
    """The spec uses the client's blink byte (0x10); the API notes' 0x0F is not accepted."""
    assert codec.command("blink")["id"] == c_blink.CMD_BLINK_TWICE
    assert send(c_blink.BLINK_TWICE_PACKET) == []
    assert [e.kind for e in twin.events] == ["blink"]


def test_other_blink_byte_from_the_api_notes_is_ignored(twin, send):
    other = bytearray(16)
    other[0] = 0x0F
    other[15] = 0x0F
    assert send(other) == []
    assert "unknown command" in twin.log.records[-1].note
    assert twin.events == []
