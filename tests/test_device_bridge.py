"""The real-device bridge, tested only through the loopback (the twin) and a fake ``bleak``.

Nothing here touches Bluetooth: ``--sim`` and ``LoopbackBleClient`` talk to an in-process twin,
and the bleak client is exercised with a fake module injected into ``sys.modules``.
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
import time
import types
from datetime import date, timedelta

import pytest

from moq1.cli import main
from moq1.device.ble import BleError
from moq1.device.bleak_client import BleakBleClient
from moq1.device.cli import parse_fields, parse_value
from moq1.device.loopback import LoopbackBleClient
from moq1.device.session import DeviceSession

BATTERY_REQUEST = "03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03"


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 30))


def make(spec, tmp_path):
    client = LoopbackBleClient(spec)
    return client, DeviceSession(client, spec, tmp_path)


def cli(capsys, *argv):
    code = main(list(argv))
    out = capsys.readouterr()
    return code, out.out, out.err


def device_cli(capsys, tmp_path, action, *extra, sim=True):
    argv = ["device", action, "--json", "--capture-dir", str(tmp_path)]
    if sim:
        argv.append("--sim")
    return cli(capsys, *argv, *extra)


# --- loopback + session


def test_scan_finds_the_sim_device(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        found = await s.scan(1)
        assert [f.address for f in found] == ["SIM-band-qc-01"]
        f = found[0]
        assert f.name == "band-qc-01 (simulated)" and f.rssi == -40 and f.matches
        assert s.service_uuid in f.service_uuids
        assert s.service_uuid == "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"  # derived from the spec

    run(body())


def test_scan_all_vs_matches_only(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        other = await client.scan(1, "0000aaaa-0000-1000-8000-00805f9b34fb")
        assert len(other) == 1 and not other[0].matches
        assert not (await client.scan(1, None))[0].matches
        assert await s.scan(1, all_devices=False)  # matches the main service

    run(body())


def test_connect_reads_versions_and_battery(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            found = await s.connect(None, 1)
            assert found.address == "SIM-band-qc-01"
            assert s.state["connected"] is True
            twin_state = client.host.twin.state
            fw = await s.request("firmware_version")
            hw = await s.request("hardware_version")
            bat = await s.request("battery", wait=1)
            assert fw.complete and fw.answers[0].values == {"version": twin_state.firmware}
            assert s.state["firmware"] == twin_state.firmware
            assert s.state["hardware"] == twin_state.hardware
            assert hw.answers[0].values == {"version": twin_state.hardware}
            assert bat.complete and len(bat.answers) == 1
            assert s.state["battery"] == {
                "level": twin_state.battery,
                "charging": twin_state.charging,
            }
            assert bat.request_hex == BATTERY_REQUEST
        assert s.state["connected"] is False

    run(body())


def test_request_unknown_command_lists_known_ones(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            with pytest.raises(ValueError, match="known commands: .*battery"):
                await s.request("not_a_command")

    run(body())


def test_request_needs_a_connection(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        with pytest.raises(BleError, match="not connected"):
            await s.request("battery")

    run(body())


def test_no_answer_command_completes_at_once(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            res = await s.request("realtime_stop", {"data_type": "heart_rate"}, wait=5)
            assert res.complete and res.answers == []

    run(body())


def test_blink_reports_unknown_confidence(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            res = await s.request("blink", wait=0.1)
            assert res.complete and "blink" in res.unknown_fields

    run(body())


def test_multi_packet_steps_history_assembles(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            # yesterday: a full day of seeded data at any time of day ("today" is empty just
            # after local midnight because only slots that have started are filled)
            res = await s.request("steps_history", {"day_offset": 1}, wait=3)
            assert res.complete
            assert res.assembled is not None
            assert all(a.command == "steps_history" for a in res.answers)
            assert res.answers[0].kind == "header"
            count = res.answers[0].values["packet_count"]
            assert len(res.answers) == count + 1
            # the header's flag is confidence unknown: it must surface
            assert any("calorie_scale_flag" in u for u in res.answers[0].unknown_fields)

    run(body())


def test_multi_packet_heart_rate_history_assembles(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            # yesterday: a full day of seeded data at any time of day (see the steps test)
            yesterday = client.host.twin.state.today() - timedelta(days=1)
            day_start = (yesterday - date(1970, 1, 1)).days * 86400
            res = await s.request("heart_rate_history", {"day_start": day_start}, wait=3)
            assert res.complete
            assert res.assembled is not None and len(res.assembled["values"]) >= 13

    run(body())


def test_big_data_sleep_history_reassembles(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            client.host.fault("mtu", True, {"mtu": 23})  # force the answer into small chunks
            res = await s.request("sleep_history", wait=3)
            assert res.complete
            (answer,) = res.answers
            assert answer.command == "sleep_history"
            assert answer.values["day_count"] == len(answer.values["days"])
            # the big-data header fields follow the spec's confidence (now vendor-doc)
            assert not any(u.startswith("big_data.") for u in answer.unknown_fields)
            chunks = [r for r in s.log if r.get("dir") == "notify"]
            assert len(chunks) > 1  # buffered chunks were captured one by one
            assert any("buffered" in (r.get("note") or "") for r in chunks)

    run(body())


def test_stream_delivers_several_answers_to_on_answer(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        client.host.twin.stream_interval = 0.1
        seen = []
        s.on_answer(seen.append)
        async with s:
            await s.connect(None, 1)
            res = await s.request(
                "realtime_start", {"data_type": "heart_rate", "action": "start"}, wait=0.8
            )
            assert len(res.answers) >= 3 and res.complete
            assert len([a for a in seen if a.command == "realtime_start"]) >= 3
            stop = await s.request("realtime_stop", {"data_type": "heart_rate"})
            assert stop.complete
            await asyncio.sleep(0.05)
            n = len(seen)
            await asyncio.sleep(0.4)
            assert len(seen) == n  # stopped
            assert "realtime_start" in s.state

    run(body())


def test_link_drop_is_captured_and_closes_the_session(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            client.host.fault("disconnect", True)
            assert s.state["connected"] is False
            assert any(r.get("event") == "disconnected" for r in s.log)
            with pytest.raises(BleError):
                await s.request("battery")
        return s

    s = run(body())
    lines = [json.loads(x) for x in s.capture_path.read_text().splitlines()]
    events = [x for x in lines if x["type"] == "event" and x["event"] == "disconnected"]
    assert events and events[0]["detail"]["reason"] is not None


def test_link_drop_during_a_request_raises(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            host = client.host

            def drop_instead_of_answering(uuid, data):
                host.fault("disconnect", True)

            host.write = drop_instead_of_answering
            started = time.monotonic()
            with pytest.raises(BleError, match="link lost during request"):
                await s.request("battery", wait=5)
            assert time.monotonic() - started < 2  # did not sit out the wait

    run(body())


def test_completed_result_survives_a_later_drop(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            res = await s.request("battery", wait=1)
            client.host.fault("disconnect", True)
            return res

    assert run(body()).complete


def test_cli_send_link_lost_exits_3(spec, tmp_path, capsys, monkeypatch):
    async def dropping_write(self, char_uuid, data, response=False):
        self.host.fault("disconnect", True)

    monkeypatch.setattr(LoopbackBleClient, "write", dropping_write)
    code, out, _ = device_cli(capsys, tmp_path, "send", "battery")
    assert code == 3 and "link lost" in json.loads(out)["error"]


def test_write_failure_is_captured_then_raised(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)

            async def boom(char_uuid, data, response=False):
                raise BleError("radio says no")

            client.write = boom
            with pytest.raises(BleError, match="radio says no"):
                await s.request("battery")
            ev = [r for r in s.log if r.get("event") == "write_failed"]
            assert len(ev) == 1 and ev[0]["detail"]["error"] == "radio says no"

    run(body())


def test_unsolicited_report_does_not_complete_a_pending_request(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            host = client.host
            orig = host.write

            def report_then_answer(uuid, data):
                host.set_field("battery", 12)  # makes the band send a battery device_report
                orig(uuid, data)

            host.write = report_then_answer
            res = await s.request("battery", wait=1)
            assert [a.command for a in res.answers] == ["battery"]
            assert res.complete and res.answers[0].values["level"] == 12
            assert s.state["device_report"]  # the report was still seen and stored

    run(body())


def test_capture_file_format(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            await s.request("battery")
            await s.request("firmware_version")
            await s.send_raw(b"\xde\xad", wait=0.1)
        return s

    s = run(body())
    assert s.capture_path.parent == tmp_path
    assert s.capture_path.name.endswith("-band-qc-01-sim.jsonl")
    lines = [json.loads(x) for x in s.capture_path.read_text().splitlines()]
    assert lines[0]["type"] == "session"
    assert lines[0]["simulated"] is True and lines[0]["device"] == "band-qc-01"
    assert lines[0]["address"] == "SIM-band-qc-01"
    assert lines[0]["started"].endswith("+00:00")
    packets = [x for x in lines if x["type"] == "packet"]
    assert {p["dir"] for p in packets} == {"write", "notify", "read"}
    monos = [x["mono"] for x in lines[1:]]
    assert monos == sorted(monos)
    battery_write = next(p for p in packets if p["dir"] == "write" and p["command"] == "battery")
    assert battery_write["hex"] == BATTERY_REQUEST and battery_write["kind"] == "request"
    assert battery_write["summary"] == "battery request"
    answer = next(p for p in packets if p["dir"] == "notify" and p["command"] == "battery")
    assert answer["summary"].startswith("battery response level=")
    raw = next(p for p in packets if p["hex"] == "DE AD")
    assert raw["command"] is None and raw["note"]
    assert len(s.log) == len(lines)


def test_garbage_notification_is_captured_not_raised(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            notify = s.codec.chars["uart.notify"].uuid
            s._on_notify(notify, b"\x01\x02\x03")  # wrong length, no checksum
            rec = s.log[-1]
            assert rec["command"] is None and "cannot decode" in rec["note"]

    run(body())


def test_log_is_bounded(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            for _ in range(5100):
                s._event("tick")
            assert len(s.log) == 5000

    run(body())


def test_connect_to_a_wrong_address_fails(spec, tmp_path):
    async def body():
        _, s = make(spec, tmp_path)
        async with s:
            with pytest.raises(BleError, match="no simulated device"):
                await s.connect("nope", 1)

    run(body())


def test_reconnect_after_a_drop(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        await s.connect(None, 1)
        client.host.fault("disconnect", True)
        await s.disconnect()
        await s.connect(None, 1)
        res = await s.request("battery", wait=1)
        await s.disconnect()
        return res

    assert run(body()).complete


def test_read_char_by_reference(spec, tmp_path):
    async def body():
        client, s = make(spec, tmp_path)
        async with s:
            await s.connect(None, 1)
            data = await s.read_char("device_information.firmware_revision")
            assert data.decode() == client.host.twin.state.firmware
            with pytest.raises(ValueError, match="unknown characteristic"):
                await s.read_char("nope.nope")

    run(body())


# --- CLI, through --sim


def test_cli_scan_json(spec, tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "scan")
    assert code == 0
    data = json.loads(out)
    assert data["ok"] is True and data["simulated"] is True
    assert data["service_uuid"] == "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"
    (dev,) = data["devices"]
    assert set(dev) >= {"address", "name", "rssi", "service_uuids", "matches"}
    assert dev["matches"] is True and dev["address"] == "SIM-band-qc-01"
    assert not list(tmp_path.iterdir())  # scan writes no capture


def test_cli_scan_text(tmp_path, capsys):
    code, out, _ = cli(capsys, "device", "scan", "--sim", "--all", "--capture-dir", str(tmp_path))
    assert code == 0 and "SIM-band-qc-01" in out


def test_cli_connect_json(spec, tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "connect")
    assert code == 0, out
    data = json.loads(out)
    assert data["ok"] is True and data["simulated"] is True
    assert data["address"] == "SIM-band-qc-01"
    assert data["firmware"] and data["hardware"]
    assert set(data["battery"]) == {"level", "charging"}
    assert data["capture"].endswith("-band-qc-01-sim.jsonl")
    assert (tmp_path / data["capture"].split("/")[-1]).exists() or data["capture"].startswith(
        str(tmp_path)
    )


def test_cli_connect_matches_twin_state(spec, tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "connect")
    data = json.loads(out)
    twin = LoopbackBleClient(spec).host.twin.state  # same seed: same state
    # firmware and hardware are device-provided text: wrapped as untrusted
    assert data["firmware"] == {"untrusted": True, "source": "device", "value": twin.firmware}
    assert data["hardware"] == {"untrusted": True, "source": "device", "value": twin.hardware}
    assert data["battery"]["level"] == twin.battery


def test_cli_connect_text(tmp_path, capsys):
    code, out, _ = cli(capsys, "device", "connect", "--sim", "--capture-dir", str(tmp_path))
    assert code == 0 and "firmware:" in out and "battery:" in out and "capture:" in out


def test_cli_send_battery_json(tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "send", "battery")
    assert code == 0
    data = json.loads(out)
    assert data["ok"] and data["simulated"] and data["command"] == "battery"
    assert data["request_hex"] == BATTERY_REQUEST
    (answer,) = data["answers"]
    assert answer["command"] == "battery" and answer["kind"] == "response"
    assert set(answer["values"]) == {"level", "charging"}
    assert answer["unknown_fields"] == [] and answer["hex"].startswith("03 ")
    assert data["capture"]


def test_cli_send_with_fields(tmp_path, capsys):
    code, out, _ = device_cli(
        capsys,
        tmp_path,
        "send",
        "realtime_stop",
        "data_type=heart_rate",
        "--wait",
        "0.1",
    )
    assert code == 0
    data = json.loads(out)
    assert data["request_hex"].startswith("6A 01") and data["answers"] == []


def test_cli_send_multi_packet_and_big_data(tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "send", "steps_history", "day_offset=0")
    data = json.loads(out)
    assert code == 0 and data["complete"] is True and len(data["answers"]) >= 1
    code, out, _ = device_cli(capsys, tmp_path, "send", "sleep_history")
    data = json.loads(out)
    assert (
        code == 0 and data["complete"] is True and data["answers"][0]["command"] == "sleep_history"
    )


def test_cli_send_raw_hex(tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "send", "--hex", BATTERY_REQUEST)
    data = json.loads(out)
    assert code == 0 and data["command"] == "battery"
    assert data["answers"][0]["command"] == "battery"


def test_cli_send_text(tmp_path, capsys):
    code, out, _ = cli(capsys, "device", "send", "battery", "--sim", "--capture-dir", str(tmp_path))
    assert code == 0 and "battery response" in out and "capture:" in out


def test_cli_send_unknown_command_exit_2(tmp_path, capsys):
    code, out, err = device_cli(capsys, tmp_path, "send", "nope")
    assert code == 2
    assert json.loads(out)["ok"] is False and "known commands" in json.loads(out)["error"]
    assert err.startswith("moq1 device send:")


@pytest.mark.parametrize(
    "extra",
    [
        ["--hex", "zz"],
        ["--hex", ""],
        ["battery", "--hex", BATTERY_REQUEST],
        [],
        ["battery", "bogus=1"],
        ["battery", "novalue"],
        ["realtime_stop", "data_type=not_an_enum"],
    ],
)
def test_cli_send_bad_input_exit_2(tmp_path, capsys, extra):
    code, out, _ = device_cli(capsys, tmp_path, "send", *extra)
    assert code == 2 and json.loads(out)["ok"] is False


def test_cli_unknown_device_id_exit_2(tmp_path, capsys):
    code, out, _ = device_cli(capsys, tmp_path, "scan", "--device", "no-such-device")
    assert code == 2 and json.loads(out)["ok"] is False


@pytest.mark.parametrize("action", ["connect", "send"])
def test_cli_wrong_address_exit_3(tmp_path, capsys, action):
    extra = ["battery"] if action == "send" else []
    code, out, _ = device_cli(capsys, tmp_path, action, *extra, "--address", "nope")
    assert code == 3
    assert json.loads(out)["ok"] is False


def test_parse_value():
    assert parse_value("12") == 12 and parse_value("0x0C") == 12 and parse_value("-3") == -3
    assert parse_value("true") is True and parse_value("False") is False
    assert parse_value("heart_rate") == "heart_rate" and parse_value("inf") == "inf"
    assert parse_value("1.5") == 1.5 and parse_value("010") == 10
    assert parse_fields(["a=1", "b=x=y"]) == {"a": 1, "b": "x=y"}
    with pytest.raises(ValueError):
        parse_fields(["=1"])


# --- --sim never touches bleak


class _NoBleak(types.ModuleType):
    def __getattr__(self, name):
        raise AssertionError(f"--sim touched bleak ({name})")


def test_sim_cli_never_touches_bleak(monkeypatch, tmp_path, capsys):
    monkeypatch.setitem(sys.modules, "bleak", _NoBleak("bleak"))
    for argv in (["scan"], ["connect"], ["send", "battery"], ["send", "--hex", BATTERY_REQUEST]):
        code, out, err = device_cli(capsys, tmp_path, *argv)
        assert code == 0, (argv, out, err)


def test_importing_the_bleak_client_does_not_import_bleak():
    code = (
        "import sys, moq1.device.bleak_client, moq1.device.cli, moq1.device.session;"
        "sys.exit(1 if 'bleak' in sys.modules else 0)"
    )
    assert subprocess.run([sys.executable, "-c", code], check=False).returncode == 0


# --- the bleak client, against a fake bleak module


class FakeBleak:
    """Just enough of the bleak 0.22 API, recording what it was asked."""

    def __init__(self):
        self.scan_error: Exception | None = None
        self.connect_error: Exception | None = None
        self.adverts: dict = {}
        self.clients: list = []
        outer = self

        class BleakScanner:
            @staticmethod
            async def discover(timeout=5.0, return_adv=False, **kw):
                assert return_adv is True
                if outer.scan_error:
                    raise outer.scan_error
                return outer.adverts

        class BleakClient:
            def __init__(self, address, disconnected_callback=None, **kw):
                self.address = address
                self.disconnected_callback = disconnected_callback
                self.is_connected = False
                self.notifies = {}
                self.writes = []
                outer.clients.append(self)

            async def connect(self, **kw):
                self.connect_kwargs = kw
                if outer.connect_error:
                    raise outer.connect_error
                self.is_connected = True
                return True

            async def disconnect(self):
                self.disconnect_calls = getattr(self, "disconnect_calls", 0) + 1
                self.is_connected = False
                return True

            async def start_notify(self, uuid, cb):
                self.notifies[uuid] = cb

            async def write_gatt_char(self, uuid, data, response=None):
                self.writes.append((uuid, bytes(data), response))

            async def read_gatt_char(self, uuid):
                return bytearray(b"V1.0.0")

        self.BleakScanner = BleakScanner
        self.BleakClient = BleakClient


@pytest.fixture
def fake_bleak(monkeypatch):
    fake = FakeBleak()
    monkeypatch.setitem(sys.modules, "bleak", fake)
    return fake


def _adv(name, rssi, uuids):
    return (
        types.SimpleNamespace(name=name),
        types.SimpleNamespace(local_name=name, rssi=rssi, service_uuids=uuids),
    )


def test_bleak_scan_maps_and_sorts(fake_bleak):
    fake_bleak.adverts = {
        "AAA": _adv("far", -90, ["6E40FFF0-B5A3-F393-E0A9-E50E24DCCA9E"]),
        "BBB": _adv(None, -50, ["0000180f-0000-1000-8000-00805f9b34fb"]),
        "CCC": _adv("near", -40, ["6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"]),
    }
    found = run(BleakBleClient().scan(1, "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"))
    assert [f.address for f in found] == ["CCC", "BBB", "AAA"]
    assert [f.matches for f in found] == [True, False, True]
    assert found[0].service_uuids == ["6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"]


def test_bleak_connect_notify_write_read_disconnect(fake_bleak):
    async def body():
        c = BleakBleClient()
        assert c.simulated is False and not c.is_connected
        with pytest.raises(BleError, match="not connected"):
            await c.write("u", b"\x00")
        await c.connect("UUID-1", 3.0)
        assert c.is_connected
        raw = fake_bleak.clients[0]
        assert raw.address == "UUID-1" and raw.connect_kwargs == {"timeout": 3.0}
        got = []
        await c.start_notify(
            "6E400003-B5A3-F393-E0A9-E50E24DCCA9E", lambda u, d: got.append((u, d))
        )
        raw.notifies["6e400003-b5a3-f393-e0a9-e50e24dcca9e"](object(), bytearray(b"\x01\x02"))
        assert got == [("6e400003-b5a3-f393-e0a9-e50e24dcca9e", b"\x01\x02")]
        await c.write("6E400002-B5A3-F393-E0A9-E50E24DCCA9E", b"\x03")
        assert raw.writes == [("6e400002-b5a3-f393-e0a9-e50e24dcca9e", b"\x03", False)]
        assert await c.read("00002a26-0000-1000-8000-00805f9b34fb") == b"V1.0.0"
        drops = []
        c.on_disconnect(drops.append)
        raw.disconnected_callback(raw)  # the link dropped
        assert drops == ["link lost"]
        await c.disconnect()
        assert not c.is_connected
        drops.clear()
        raw.disconnected_callback(raw)  # a deliberate disconnect is not reported as a drop
        assert drops == []

    run(body())


@pytest.mark.parametrize(
    "error, expect",
    [
        (Exception("Bluetooth device is turned off"), "switched off"),
        (Exception("Bluetooth not authorized"), "Privacy & Security > Bluetooth"),
        (Exception("something odd"), "something odd"),
    ],
)
def test_bleak_errors_become_ble_errors(fake_bleak, error, expect):
    fake_bleak.scan_error = error
    with pytest.raises(BleError) as info:
        run(BleakBleClient().scan(1, None))
    assert expect in str(info.value) and "docs/real-device.md" in str(info.value)
    fake_bleak.connect_error = error
    with pytest.raises(BleError) as info:
        run(BleakBleClient().connect("X", 1))
    assert "docs/real-device.md" in str(info.value)


def test_bleak_connect_timeout_is_a_ble_error(fake_bleak):
    fake_bleak.connect_error = TimeoutError()
    with pytest.raises(BleError, match="timed out"):
        run(BleakBleClient().connect("X", 1))


def test_bleak_failed_connect_leaves_nothing_half_open(fake_bleak):
    fake_bleak.connect_error = Exception("boom")
    c = BleakBleClient()
    with pytest.raises(BleError):
        run(c.connect("X", 1))
    raw = fake_bleak.clients[0]
    assert raw.disconnect_calls == 1 and not c.is_connected and c._client is None


def test_session_over_the_fake_bleak_client(spec, tmp_path, fake_bleak):
    """The session subscribes to every notify characteristic and finds no device -> BleError."""

    async def body():
        s = DeviceSession(BleakBleClient(), spec, tmp_path)
        with pytest.raises(BleError, match="scan --all"):
            await s.connect(None, 1)
        fake_bleak.adverts = {"ZZZ": _adv("band", -50, [s.service_uuid])}
        found = await s.connect(None, 1)
        assert found.address == "ZZZ"
        assert set(fake_bleak.clients[-1].notifies) == {
            c.uuid for c in s.codec.chars.values() if c.role == "notify"
        }
        res = await s.request("firmware_version")
        assert res.answers[0].values == {"version": "V1.0.0"}
        await s.disconnect()

    run(body())
