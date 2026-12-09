"""Robustness of the host and the WebSocket server against bad input."""

from __future__ import annotations

import asyncio
import json

from conftest import hx
from test_transports import drain, recv_json, recv_until, serving, write_msg
from websockets.asyncio.client import connect


def test_fault_parameters_are_validated_and_the_loop_survives(spec):
    async def body(t, host):
        async with connect(t.control_url) as ctl:
            await recv_until(ctl, lambda m: m["type"] == "state")
            bad = [
                {"name": "mtu", "on": True, "params": {"mtu": 3}},  # below one fixed packet (19)
                {"name": "mtu", "on": True, "params": {"mtu": 18}},
                {"name": "mtu", "on": True, "params": {"mtu": 5000}},
                {"name": "mtu", "on": True, "params": {"mtu": "x"}},
                {"name": "mtu", "on": True},
                {"name": "latency", "on": True, "params": {"latency_ms": -1}},
                {"name": "latency", "on": True, "params": {"jitter_ms": 1e99}},
                {"name": "packet_loss", "on": True, "params": {"p": 2}},
                {"name": "packet_loss", "on": True, "params": {"p": True}},
                {"name": "disconnect", "on": True, "params": {"rate_per_min": -5}},
                {"name": "low_battery", "on": True, "params": {"bogus": 1}},
                {"name": "packet_loss", "on": True, "params": [1]},
            ]
            for fault in bad:
                await ctl.send(json.dumps({"type": "fault", **fault}))
                err = await recv_until(ctl, lambda m: m["type"] == "error")
                assert err["message"], fault
            assert host.active_faults == {} and host.link.config.mtu == 23
            ok = {"type": "fault", "name": "mtu", "on": True, "params": {"mtu": 19}}
            await ctl.send(json.dumps(ok))
            await recv_until(ctl, lambda m: m["type"] == "fault")
            assert host.link.config.mtu == 19
        assert host._task is not None and not host._task.done()  # the loop is still running

    serving(spec, body)


def test_loop_survives_an_exception_in_pump(spec):
    async def body(t, host):
        calls = {"n": 0}
        real = host.link.poll

        def flaky(now):
            calls["n"] += 1
            if calls["n"] == 2:
                raise RuntimeError("boom")
            return real(now)

        host.link.poll = flaky
        await asyncio.sleep(0.4)
        assert host._task is not None and not host._task.done() and calls["n"] > 3
        assert any(r.command == "host_error" for r in host.twin.log.records)

    serving(spec, body)


BLE_JUNK = [
    "[]",
    "5",
    '"x"',
    "null",
    "{not json",
    '{"op":"write"}',
    '{"op":"write","char":5,"hex":"zz"}',
    '{"op":"write","char":"a","hex":[]}',
    '{"op":"nope"}',
    '{"op":"read","char":"' + "0" * 40 + '"}',
    '{"op":"subscribe","char":5}',
]
CONTROL_JUNK = [
    "[]",
    "5",
    "null",
    "{bad",
    '{"type":"set","field":"heart_rate","value":Infinity}',
    '{"type":"set","field":"heart_rate","value":NaN}',
    '{"type":"set","field":"heart_rate","value":-Infinity}',
    '{"type":"set","field":"steps","value":1e999}',
    '{"type":"set","field":[],"value":1}',
    '{"type":"fault","name":[],"on":true}',
    '{"type":"recording","name":5}',
]


def test_malformed_messages_leave_the_sockets_working(spec, codec):
    async def body(t, host):
        host.twin.state.battery = 70
        notify = codec.char_uuid("uart.notify")
        async with connect(t.ble_url) as ble, connect(t.control_url) as ctl:
            await recv_json(ble)
            await ble.send(json.dumps({"op": "subscribe", "char": notify}))
            await recv_json(ble)
            for junk in BLE_JUNK:
                await ble.send(junk)
                assert (await recv_json(ble))["op"] == "error", junk
            request = codec.encode_request("battery")
            await ble.send(write_msg(codec.char_uuid("uart.write"), request))
            notes = [m for m in await drain(ble) if m["op"] == "notify"]
            assert notes
            answer = codec.decode(bytes.fromhex(notes[0]["hex"]), "response")
            assert answer.values["level"] == 70

            # garbage binary frames: ignored and logged; the socket then still answers
            async with connect(t.ble_url) as raw:
                await recv_json(raw)
                await raw.send(b"\xff\x00garbage")
                await raw.send(b"")
                await raw.send(request)
                reply = await asyncio.wait_for(raw.recv(), 3)
                while codec.decode(reply, "response").command == "device_report":
                    reply = await asyncio.wait_for(raw.recv(), 3)
                assert codec.decode(reply, "response").values["level"] == 70

            await recv_until(ctl, lambda m: m["type"] == "state")
            for junk in CONTROL_JUNK:
                await ctl.send(junk)
                err = await recv_until(ctl, lambda m: m["type"] == "error")
                assert err["message"], junk
            await ctl.send(b"binary")
            assert (await recv_until(ctl, lambda m: m["type"] == "error"))["message"]
            await ctl.send(json.dumps({"type": "set", "field": "heart_rate", "value": 99}))
            await recv_until(ctl, lambda m: m["type"] == "state" and m["heart_rate"] == 99)
        assert host.twin.state.heart_rate == 99

    serving(spec, body)


def test_reassembler_resyncs_on_an_absurd_declared_length(codec):
    fr = codec.framings["big_data"]
    asm = fr.reassembler()
    good = hx("BC 27 01 00 00 00 FF")
    # a header that declares 0xFFFF bytes would swallow everything that follows
    assert asm.feed(hx("BC 27 FF FF 00 00")) == []
    assert asm.pending < 6 or asm.dropped > 0
    assert asm.feed(good) == [good]
    assert asm.dropped > 0
