"""``moq1 demo``: device discovery and order, steps, the --check table and the running mode.
Every test uses ephemeral ports (``--port 0``); nothing binds 4242."""

from __future__ import annotations

import asyncio
import json
import socket
import subprocess
import sys

import pytest

from moq1 import demo
from moq1.cli import main
from moq1.spec import find_root


def test_discover_defaults_to_every_device_band_first():
    targets = demo.discover([], 4242)
    ids = [t.id for t in targets]
    assert "band-qc-01" in ids and ids[0] == "band-qc-01"
    assert [t.port for t in targets] == [4242 + i for i in range(len(targets))]


def test_discover_explicit_and_port_zero():
    targets = demo.discover(["band-qc-01", "band-qc-01"], 0)
    assert [(t.id, t.port) for t in targets] == [("band-qc-01", 0)]


def test_discover_unknown_device():
    with pytest.raises(demo.DemoError, match="unknown device id 'nope'"):
        demo.discover(["nope"], 4242)


def test_order_puts_band_first_then_category_and_id():
    from pathlib import Path

    p = Path("x")
    ts = [demo.Target("ring", "ring-a", p, 0), demo.Target("band", "band-z", p, 0)]
    ts += [demo.Target("band", "band-a", p, 0)]
    assert [t.id for t in sorted(ts, key=demo._order)] == ["band-a", "band-z", "ring-a"]


def _info(device, category, port):
    base = f"127.0.0.1:{port}"
    return {"device": device, "category": category, "panel": f"http://{base}/", "port": port}


def test_steps_mirror_the_script_and_add_a_step_per_extra_device():
    one = demo.build_steps([_info("band-qc-01", "band", 4242)])
    text = json.dumps(one)
    assert [s["n"] for s in one] == list(range(1, len(one) + 1))
    for needle in (
        "npm --prefix apps/whitelabel-web run dev",
        "?brand=gym-chain",
        "uvx --from . moq1 mcp band-qc-01 --target twin",
        "low_battery",
        "disconnect",
        "ORDERING.md",
        "http://127.0.0.1:4242/",
    ):
        assert needle in text
    two = demo.build_steps([_info("band-qc-01", "band", 4242), _info("ring-qc-01", "ring", 4243)])
    assert len(two) == len(one) + 1
    assert "http://127.0.0.1:4243/" in json.dumps(two)
    assert "devices/ring/ring-qc-01/README.md" in json.dumps(two)
    assert two[-1]["title"] == "Ordering"


def test_port_free_detects_a_busy_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        assert not demo.port_free("127.0.0.1", port)
    assert demo.port_free("127.0.0.1", 0)


def test_check_text_table(capsys):
    assert main(["demo", "--check", "--port", "0"]) == 0
    out = capsys.readouterr().out
    assert "PASS  band-qc-01" in out and "battery over /ble" in out and "FAIL" not in out
    assert "checks passed" in out


def test_check_json(capsys):
    assert main(["demo", "--check", "--port", "0", "--json"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] is True
    checks = {(c["device"], c["check"]): c for c in out["checks"]}
    assert (
        checks[("band-qc-01", "panel")]["ok"] and checks[("band-qc-01", "battery over /ble")]["ok"]
    )
    assert checks[("band-qc-01", "live values")]["ok"]


def test_check_fails_when_a_port_is_busy(capsys):
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        code = main(["demo", "band-qc-01", "--check", "--port", str(port), "--json"])
    out = json.loads(capsys.readouterr().out)
    assert code == 1 and out["ok"] is False
    assert any(c["check"] == "port free" and not c["ok"] for c in out["checks"])


def test_check_no_recording_still_passes(capsys):
    assert main(["demo", "--check", "--port", "0", "--no-recording", "--json"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert any("no recording" in c["detail"] for c in out["checks"])


def test_unknown_device_is_a_usage_error(capsys):
    assert main(["demo", "nope", "--json"]) == 2
    captured = capsys.readouterr()
    assert json.loads(captured.out)["ok"] is False
    assert captured.err.startswith("moq1 demo: ")


def test_busy_port_when_serving_is_a_usage_error(capsys):
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        code = main(["demo", "band-qc-01", "--port", str(port), "--json"])
    assert code == 2
    assert json.loads(capsys.readouterr().out)["ok"] is False


@pytest.mark.parametrize("port", ["-1", "-4242"])
def test_negative_port_is_a_usage_error(capsys, port):
    assert main(["demo", "band-qc-01", "--port", port, "--json"]) == 2
    assert json.loads(capsys.readouterr().out)["ok"] is False


def test_serve_removes_its_signal_handlers_on_exit():
    import signal

    async def go():
        loop = asyncio.get_running_loop()
        added, removed = [], []
        add, remove = loop.add_signal_handler, loop.remove_signal_handler
        loop.add_signal_handler = lambda sig, *a: (added.append(sig), add(sig, *a))[1]
        loop.remove_signal_handler = lambda sig: (removed.append(sig), remove(sig))[1]

        async def on_ready(running):
            assert set(added) == {signal.SIGINT, signal.SIGTERM}
            assert removed == []

        await demo.serve(
            demo.discover(["band-qc-01"], 0), "127.0.0.1", 1, None, on_ready, wait=False
        )
        return added, removed

    added, removed = asyncio.run(go())
    assert added and set(removed) == set(added)


def test_serve_starts_every_twin_with_the_recording_looping_and_no_faults():
    targets = demo.discover([], 0)
    seen = {}

    async def on_ready(running):
        seen["infos"] = [r.info() for r in running]
        seen["snaps"] = [r.host.snapshot() for r in running]
        seen["loop"] = [r.host.player.loop for r in running if r.host.player]

    asyncio.run(demo.serve(targets, "127.0.0.1", 1, "resting", on_ready, wait=False))
    assert [i["device"] for i in seen["infos"]] == [t.id for t in targets]
    assert all(i["port"] > 0 and i["simulated"] for i in seen["infos"])
    assert seen["infos"][0]["recording"] == "resting" and seen["loop"][0] is True
    assert all(s["faults"] == [] and s["link_up"] for s in seen["snaps"])


def test_running_mode_prints_one_ready_line_and_stops_on_sigterm():
    proc = subprocess.Popen(
        [sys.executable, "-m", "moq1", "demo", "--port", "0", "--json"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        cwd=find_root(),
    )
    try:
        ready = json.loads(proc.stdout.readline())
    finally:
        proc.terminate()
        code = proc.wait(timeout=10)
    assert code == 0
    assert ready["ok"] is True and ready["type"] == "ready"
    assert ready["devices"][0]["device"] == "band-qc-01"
    assert ready["devices"][0]["panel"].startswith("http://127.0.0.1:")
    assert [s["n"] for s in ready["steps"]] == list(range(1, len(ready["steps"]) + 1))


def test_running_mode_text_lists_numbered_steps():
    proc = subprocess.Popen(
        [sys.executable, "-m", "moq1", "demo", "--port", "0"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        cwd=find_root(),
    )
    lines = []
    try:
        for line in proc.stdout:
            lines.append(line)
            if "Ctrl-C" in line:
                break
    finally:
        proc.terminate()
        proc.wait(timeout=10)
    text = "".join(lines)
    assert "What to show next" in text and "  1. Front door" in text
    assert "npm --prefix apps/whitelabel-web run dev" in text
