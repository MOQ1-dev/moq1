"""Transports: base host, WebSocket (/, /ble, /control), Bumble stub, `moq1 twin`."""

from __future__ import annotations

import asyncio
import inspect
import json
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime

import pytest
from colmi_r02_client import battery as c_battery
from colmi_r02_client import hr_settings as c_hrs
from colmi_r02_client import real_time as c_rt
from conftest import ROOT
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from moq1.core import DeviceClock, DeviceState, Twin, assemble, reassemble
from moq1.transports import Transport, TwinHost
from moq1.transports.base import HostError
from moq1.transports.bumble_netsim import BumbleNetsimTransport
from moq1.transports.websocket import WebSocketTransport

HOST_NOW = datetime(2026, 12, 8, 10, 30, 45)


def serving(spec, body, state: DeviceState | None = None):
    """Run ``body(transport, host)`` against a live server on an ephemeral port."""

    async def main():
        st = state or DeviceState(clock=DeviceClock(lambda: HOST_NOW))
        host = TwinHost(Twin(spec, state=st))
        transport = WebSocketTransport("127.0.0.1", 0)
        async with host.running():  # the host owns the loop; the transport only attaches
            await transport.start(host)
            try:
                await asyncio.wait_for(body(transport, host), timeout=20)
            finally:
                await transport.stop()

    asyncio.run(main())


async def recv_json(ws, timeout=3.0):
    return json.loads(await asyncio.wait_for(ws.recv(), timeout))


async def recv_until(ws, pred, timeout=5.0):
    async def loop():
        while True:
            m = json.loads(await ws.recv())
            if pred(m):
                return m

    return await asyncio.wait_for(loop(), timeout)


async def drain(ws, quiet=0.25):
    """Collect JSON messages until nothing arrives for ``quiet`` seconds."""
    out = []
    while True:
        try:
            out.append(json.loads(await asyncio.wait_for(ws.recv(), quiet)))
        except TimeoutError:
            return out


def write_msg(char, data: bytes):
    return json.dumps({"op": "write", "char": char, "hex": data.hex(" ")})


async def get(url):
    def fetch():
        try:
            with urllib.request.urlopen(url, timeout=5) as r:
                return r.status, r.headers.get("Content-Type"), r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type"), e.read().decode()

    return await asyncio.to_thread(fetch)


# --- panel


def test_panel_is_served_as_html(spec):
    async def body(t, host):
        status, ctype, text = await get(t.panel_url)
        assert status == 200 and ctype.startswith("text/html")
        assert "<title>MOQ1 device twin</title>" in text
        assert "simulated data" in text and "/control" in text
        assert "blood" not in text.lower() and "glucose" not in text.lower()
        assert (await get(f"http://127.0.0.1:{t.port}/nothing"))[0] == 404

    serving(spec, body)


def test_foreign_origin_and_host_are_refused(spec):
    async def body(t, host):
        with pytest.raises(InvalidStatus) as e:
            async with connect(t.control_url, origin="http://evil.example"):
                pass
        assert e.value.response.status_code == 403
        async with connect(t.control_url, origin=f"http://127.0.0.1:{t.port}"):
            pass  # the panel's own origin is accepted

        def fetch():
            req = urllib.request.Request(t.panel_url, headers={"Host": "evil.example"})
            try:
                return urllib.request.urlopen(req, timeout=5).status
            except urllib.error.HTTPError as err:
                return err.code

        assert await asyncio.to_thread(fetch) == 403

    serving(spec, body)


# --- /ble


def test_every_spec_command_round_trips_over_the_socket(spec, codec):
    async def body(t, host):
        async with connect(t.ble_url) as ws:
            assert (await recv_json(ws)) == {"op": "link", "up": True, "reason": ""}
            for ref in ("uart.notify", "big_data.notify"):
                await ws.send(json.dumps({"op": "subscribe", "char": codec.char_uuid(ref)}))
                assert (await recv_json(ws))["op"] == "subscribed"
            host.twin.state.day_hr(host.twin.state.today())[:] = [60] * 288
            host.twin.state.day_hrv(host.twin.state.today())[:] = [50] * 48
            host.twin.state.day_slots(host.twin.state.today())[8].steps = 10
            for cmd in spec["commands"]:
                if cmd.get("transport") == "gatt-read":
                    continue
                fr = codec.framing_of(cmd["name"])
                example = next(iter(cmd.get("examples") or []), None)
                req = bytes.fromhex(example["request"]) if example else None
                if req is None or "request" not in (example or {}):
                    req = codec.encode_request(cmd["name"])
                if cmd["name"] == "heart_rate_history":
                    day = int(datetime(2026, 12, 8).replace(tzinfo=None).timestamp())
                    req = codec.encode_request(cmd["name"], {"day_start": (day // 86400) * 86400})
                if cmd["name"] in ("reboot", "factory_reset"):
                    continue  # reboot is tested separately; both drop the socket
                await ws.send(write_msg(codec.char_uuid(fr.write_ref), req))
                msgs = [m for m in await drain(ws) if m["op"] == "notify"]
                if cmd["response"].get("none"):
                    assert msgs == [], cmd["name"]
                    continue
                assert msgs, f"{cmd['name']} was not answered"
                chunks = [bytes.fromhex(m["hex"]) for m in msgs]
                if fr.kind == "length-prefixed":
                    assert all(len(c) <= 20 for c in chunks)  # mtu 23 minus 3
                    chunks = reassemble(codec, chunks)
                # the device may also report on its own (battery, live activity); skip those
                decoded = [codec.decode(c, "response", framing=fr.name) for c in chunks]
                answers = [d for d in decoded if d.command != "device_report"]
                assert answers and all(d.command == cmd["name"] for d in answers), cmd["name"]
                if cmd["name"] in ("steps_history", "heart_rate_history", "hrv_history"):
                    assemble(codec, cmd["name"], [d.raw for d in answers])

    serving(spec, body)


def test_community_client_packets_over_the_socket(spec, codec):
    async def body(t, host):
        host.twin.state.battery = 64
        write, notify = codec.char_uuid("uart.write"), codec.char_uuid("uart.notify")
        async with connect(t.ble_url) as ws:
            await recv_json(ws)
            await ws.send(json.dumps({"op": "subscribe", "char": notify}))
            await recv_json(ws)

            async def ask(packet):
                await ws.send(write_msg(write, bytes(packet)))
                notes = [m for m in await drain(ws, 0.2) if m["op"] == "notify"]
                packets = [bytearray.fromhex(m["hex"]) for m in notes]
                # skip the device's own reports (a battery change was just made)
                return [
                    p
                    for p in packets
                    if codec.decode(bytes(p), "response").command != "device_report"
                ]

            (answer,) = await ask(c_battery.BATTERY_PACKET)
            assert c_battery.parse_battery(answer).battery_level == 64
            (answer,) = await ask(c_hrs.READ_HEART_RATE_LOG_SETTINGS_PACKET)
            s = c_hrs.parse_heart_rate_log_settings(answer)
            assert (s.enabled, s.interval) == (True, 60)
            heart = c_rt.RealTimeReading.HEART_RATE
            host.twin.state.heart_rate = 77
            answers = await ask(c_rt.get_start_packet(heart))
            assert c_rt.parse_real_time_reading(answers[0]).value == 77
            await asyncio.sleep(1.3)  # the stream keeps going about once per second
            more = [m for m in await drain(ws, 0.2) if m["op"] == "notify"]
            assert more
            await ask(c_rt.get_stop_packet(heart))

    serving(spec, body)


def test_binary_frames_are_writes_to_the_uart_characteristic(spec, codec):
    async def body(t, host):
        host.twin.state.battery = 50
        async with connect(t.ble_url) as ws:
            await recv_json(ws)
            await ws.send(codec.encode_request("battery"))
            reply = await asyncio.wait_for(ws.recv(), 3)
            assert isinstance(reply, bytes)
            assert codec.decode(reply, "response").values["level"] == 50

    serving(spec, body)


def test_read_firmware_revision_and_errors(spec, codec):
    async def body(t, host):
        host.twin.state.firmware = "V9.9.9"
        async with connect(t.ble_url) as ws:
            await recv_json(ws)
            char = codec.char_uuid("device_information.firmware_revision")
            await ws.send(json.dumps({"op": "read", "char": char}))
            m = await recv_json(ws)
            assert (m["op"], m["char"]) == ("read", char)
            assert bytes.fromhex(m["hex"]) == b"V9.9.9"
            await ws.send(json.dumps({"op": "read", "char": codec.char_uuid("uart.write")}))
            assert (await recv_json(ws))["op"] == "error"
            await ws.send(json.dumps({"op": "dance"}))
            assert (await recv_json(ws))["op"] == "error"
            await ws.send("{not json")
            assert (await recv_json(ws))["op"] == "error"

    serving(spec, body)


def test_notifications_need_a_subscription(spec, codec):
    async def body(t, host):
        async with connect(t.ble_url) as ws:
            await recv_json(ws)
            await ws.send(write_msg(codec.char_uuid("uart.write"), codec.encode_request("battery")))
            assert await drain(ws, 0.3) == []

    serving(spec, body)


def test_disconnect_fault_closes_the_ble_socket_and_it_comes_back(spec, codec):
    async def body(t, host):
        host.link.config.reconnect_after_s = 0.3
        async with connect(t.ble_url) as ble, connect(t.control_url) as ctl:
            await recv_json(ble)
            await recv_until(ctl, lambda m: m["type"] == "state")
            await ctl.send(json.dumps({"type": "fault", "name": "disconnect", "on": True}))
            m = await recv_until(ble, lambda m: m["op"] == "link")
            assert m["up"] is False
            with pytest.raises(ConnectionClosed):
                await asyncio.wait_for(ble.recv(), 3)
            assert ble.close_code == 1001 and "fault" in ble.close_reason
            st = await recv_until(ctl, lambda m: m["type"] == "state" and not m["link_up"])
            assert st["link_up"] is False
            await recv_until(ctl, lambda m: m["type"] == "state" and m["link_up"], timeout=5)
        async with connect(t.ble_url) as again:
            assert (await recv_json(again))["up"] is True

    serving(spec, body)


def test_client_gone_without_close_frame_logs_one_line(spec, caplog):
    """An MCP client that exits without a close frame used to print two full tracebacks."""
    caplog.set_level("INFO")

    async def body(t, host):
        for url in (t.ble_url, t.control_url):
            ws = await connect(url)
            await recv_json(ws)
            ws.transport.abort()  # drop the TCP link: no close frame
        for _ in range(50):  # the server notices on its next read
            if len([r for r in caplog.records if "without a close frame" in r.getMessage()]) == 2:
                break
            await asyncio.sleep(0.05)
        async with connect(t.ble_url) as again:  # the twin keeps serving
            assert (await recv_json(again))["op"] == "link"

    serving(spec, body)
    lines = [r.getMessage() for r in caplog.records if "without a close frame" in r.getMessage()]
    assert sorted(lines) == [
        "/ble: client went away without a close frame",
        "/control: client went away without a close frame",
    ]
    assert not [r for r in caplog.records if r.levelname == "ERROR" or r.exc_info]


def test_reboot_command_drops_the_ble_socket(spec, codec):
    async def body(t, host):
        async with connect(t.ble_url) as ws:
            await recv_json(ws)
            await ws.send(
                write_msg(codec.char_uuid("uart.write"), codec.encode_request("reboot", {}))
            )
            m = await recv_until(ws, lambda m: m["op"] == "link")
            assert m["up"] is False and m["reason"] == "reboot"
            with pytest.raises(ConnectionClosed):
                await asyncio.wait_for(ws.recv(), 3)
            assert ws.close_code == 1001

    serving(spec, body)


# --- /control


def test_control_set_and_fault_are_reflected_in_the_stream(spec, codec):
    async def body(t, host):
        async with connect(t.control_url) as ctl:
            first = await recv_json(ctl)
            assert first["type"] == "state" and first["simulated"] is True
            assert first["device"] == "band-qc-01" and first["recordings"]
            await ctl.send(json.dumps({"type": "set", "field": "heart_rate", "value": 120}))
            st = await recv_until(ctl, lambda m: m["type"] == "state" and m["heart_rate"] == 120)
            assert host.twin.state.heart_rate == 120 and st["link_up"] is True
            await ctl.send(json.dumps({"type": "set", "field": "steps", "value": 1234}))
            await recv_until(ctl, lambda m: m["type"] == "state" and m["steps"] == 1234)
            await ctl.send(json.dumps({"type": "fault", "name": "not_worn", "on": True}))
            f = await recv_until(ctl, lambda m: m["type"] == "fault")
            assert (f["name"], f["on"]) == ("not_worn", True)
            st = await recv_until(ctl, lambda m: m["type"] == "state" and not m["worn"])
            assert "not_worn" in st["faults"] and "worn" in st["locked"]
            await ctl.send(json.dumps({"type": "set", "field": "worn", "value": True}))
            err = await recv_until(ctl, lambda m: m["type"] == "error")
            assert "fault" in err["message"]
            await ctl.send(json.dumps({"type": "fault", "name": "not_worn", "on": False}))
            await recv_until(ctl, lambda m: m["type"] == "state" and m["worn"])
            for bad in (
                {"type": "set", "field": "firmware", "value": 1},
                {"type": "set", "field": "battery", "value": 500},
                {"type": "fault", "name": "gremlins", "on": True},
                {"type": "fault", "name": "mtu", "on": True},
                {"type": "recording", "name": "../../etc/passwd"},
                {"type": "teleport"},
            ):
                await ctl.send(json.dumps(bad))
                assert (await recv_until(ctl, lambda m: m["type"] == "error"))["message"]

    serving(spec, body)


def test_control_streams_decoded_log_records(spec, codec):
    async def body(t, host):
        async with connect(t.control_url) as ctl, connect(t.ble_url) as ble:
            await recv_json(ble)
            await ble.send(
                write_msg(codec.char_uuid("uart.write"), codec.encode_request("blink", {}))
            )
            rec = await recv_until(
                ctl, lambda m: m["type"] == "log" and m["record"]["command"] == "blink"
            )
            r = rec["record"]
            assert r["direction"] == "in" and "blink" in r["summary"]
            assert "blink" in r["unknown_fields"]  # confidence: unknown is reported

    serving(spec, body)


def test_log_history_is_sent_on_connect(spec, codec):
    async def body(t, host):
        host.write(codec.char_uuid("uart.write"), codec.encode_request("battery"))
        async with connect(t.control_url) as ctl:
            msgs = await drain(ctl, 0.3)
            logs = [m for m in msgs if m["type"] == "log"]
            assert [m["record"]["direction"] for m in logs] == ["in", "out"]

    serving(spec, body)


def test_recording_playback_via_control(spec, codec):
    async def body(t, host):
        async with connect(t.control_url) as ctl:
            await recv_until(ctl, lambda m: m["type"] == "state")
            await ctl.send(json.dumps({"type": "recording", "name": "workout", "speed": 600}))
            st = await recv_until(
                ctl,
                lambda m: (
                    m["type"] == "state"
                    and m["recording"]
                    and m["recording"]["name"] == "workout"
                    and m["recording"]["position_s"] > 300
                ),
            )
            assert st["heart_rate"] != 72 or st["steps"] > 0
            await ctl.send(json.dumps({"type": "recording", "name": None}))
            st = await recv_until(ctl, lambda m: m["type"] == "state" and m["recording"] is None)
            assert st["recording"] is None

    serving(spec, body)


# --- host (no sockets)


def test_host_validates_and_publishes(spec):
    twin = Twin(spec, state=DeviceState(clock=DeviceClock(lambda: HOST_NOW)))
    host = TwinHost(twin, monotonic=lambda: 0.0)
    events = []
    host.subscribe(events.append)
    host.set_field("battery", 40)
    assert twin.state.battery == 40
    assert any(e["type"] == "state" and e["battery"] == 40 for e in events)
    with pytest.raises(HostError):
        host.set_field("battery", "full")
    host.set_field("steps", 500)
    host.set_field("steps", 200)
    assert twin.state.steps == 200
    host.fault("packet_loss", True)
    assert host.snapshot()["faults"] == ["packet_loss"]
    host.fault("packet_loss", False)
    assert host.snapshot()["faults"] == []
    host.fault("charging", True)
    assert any(
        e["type"] == "event" and e["kind"] == "link_dropped" for e in events
    )  # spec edge case


# --- Bumble transport contract (the GATT behaviour is in test_bumble_netsim.py)


def test_bumble_transport_contract():
    assert issubclass(BumbleNetsimTransport, Transport)
    assert not inspect.isabstract(BumbleNetsimTransport)
    assert BumbleNetsimTransport().name == "bumble-netsim"
    for method in ("start", "stop"):
        assert inspect.iscoroutinefunction(getattr(BumbleNetsimTransport, method))
    asyncio.run(BumbleNetsimTransport().stop())  # a no-op: nothing was started


def test_bumble_module_imports_no_bumble():
    code = (
        "import sys, moq1.transports.bumble_netsim, moq1.transports.runner;"
        "sys.exit(1 if 'bumble' in sys.modules else 0)"
    )
    assert subprocess.run([sys.executable, "-c", code], timeout=60).returncode == 0


def test_transport_abc_requires_start_and_stop():
    class Half(Transport):
        async def start(self, host):  # pragma: no cover
            pass

    with pytest.raises(TypeError):
        Half()  # type: ignore[abstract]


# --- CLI


def test_moq1_twin_json_startup_and_clean_stop():
    proc = subprocess.Popen(
        [sys.executable, "-m", "moq1", "twin", "band-qc-01", "--port", "0", "--json"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        cwd=ROOT,
    )
    try:
        line = proc.stdout.readline()
        info = json.loads(line)
        assert info["device"] == "band-qc-01"
        assert info["panel"].startswith("http://127.0.0.1:") and info["ble"].endswith("/ble")
        assert info["panel"].rstrip("/").rsplit(":", 1)[1] != "0"  # the real port is printed

        async def check():
            status, _, text = await get(info["panel"])
            assert status == 200 and "MOQ1 device twin" in text

        asyncio.run(check())
    finally:
        proc.send_signal(2)  # SIGINT, like Ctrl-C
        proc.wait(timeout=10)
    assert proc.returncode == 0


def test_moq1_twin_unknown_device_is_a_usage_error(capsys):
    from moq1.cli import main

    assert main(["twin", "no-such-device"]) == 2
    assert "no-such-device" in capsys.readouterr().err
