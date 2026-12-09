"""The MCP server as a real subprocess, speaking newline JSON-RPC, against the twin target."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import queue
import subprocess
import sys
import threading
import time

import pytest
from conftest import ROOT
from mcp_helpers import McpProc, scripted_session
from websockets.sync.client import connect

from moq1.mcp.cli import WrongTwin, pick_twin_target
from moq1.spec import load_device

# No twin listens here, so the embedded twin is used whatever else runs on the machine.
NO_TWIN = "ws://127.0.0.1:9"


def test_scripted_session_on_an_embedded_twin(tmp_path):
    mcp = McpProc(
        ["band-qc-01", "--target", "twin", "--no-serve", "--url", NO_TWIN], tmp_path / "err.txt"
    )
    try:
        scripted_session(mcp, expect_twin_tools=True)
        state, _ = mcp.call("get_state")
        assert state["mode"] == "embedded"
    finally:
        code = mcp.close()
    assert code == 0, mcp.stderr_text()  # end of input is a clean shutdown


def test_embedded_twin_is_served_on_the_port(tmp_path):
    """Without --no-serve the same twin is reachable by the panel: its /control sees the fault."""
    mcp = McpProc(
        ["band-qc-01", "--target", "twin", "--port", "0", "--url", NO_TWIN], tmp_path / "err.txt"
    )
    try:
        mcp.handshake()
        state, _ = mcp.call("get_state")
        assert state["panel"].startswith("http://127.0.0.1:")
        port = state["panel"].split(":")[2].rstrip("/")
        mcp.call("inject_fault", {"name": "not_worn"})
        with connect(f"ws://127.0.0.1:{port}/control", open_timeout=5) as ws:
            snap = json.loads(ws.recv(timeout=5))
        assert "not_worn" in snap["faults"]
    finally:
        mcp.close()


def test_moq1_root_env_finds_the_specs_from_any_directory(tmp_path):
    """The documented uvx-style config: not started in the checkout, MOQ1_ROOT points at it."""
    cwd = tmp_path / "elsewhere"
    cwd.mkdir()
    env = {**os.environ, "MOQ1_ROOT": str(ROOT)}
    args = ["band-qc-01", "--target", "twin", "--no-serve", "--url", NO_TWIN]
    mcp = McpProc(args, tmp_path / "err.txt", cwd=cwd, env=env)
    try:
        assert mcp.handshake()["serverInfo"]["name"] == "moq1"
        listing, err = mcp.call("list_commands")
        assert not err
        assert any(c["name"] == "battery" for c in listing["commands"])
    finally:
        assert mcp.close() == 0, mcp.stderr_text()


def test_startup_errors_use_stderr_only_even_with_json(tmp_path):
    proc = subprocess.run(
        [sys.executable, "-m", "moq1", "mcp", "no-such-device", "--json"],
        capture_output=True,
        text=True,
        cwd=ROOT,
        timeout=30,
    )
    assert proc.returncode == 2
    assert proc.stdout == ""
    assert "no-such-device" in proc.stderr


def test_attach_refuses_a_twin_for_another_device():
    twin, port = _start_twin()
    try:
        spec = {**load_device("band-qc-01"), "id": "other-device"}
        args = argparse.Namespace(url=f"ws://127.0.0.1:{port}", no_serve=True, port=0)
        with pytest.raises(WrongTwin, match="band-qc-01"):
            asyncio.run(pick_twin_target(spec, args))
    finally:
        twin.terminate()
        try:
            twin.wait(timeout=5)
        except subprocess.TimeoutExpired:
            twin.kill()


def _start_twin():
    proc = subprocess.Popen(
        [sys.executable, "-m", "moq1", "twin", "band-qc-01", "--port", "0", "--json"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        cwd=ROOT,
    )
    lines: queue.Queue[str] = queue.Queue()
    threading.Thread(target=lambda: lines.put(proc.stdout.readline()), daemon=True).start()
    try:
        info = json.loads(lines.get(timeout=20))
    except (queue.Empty, ValueError):
        proc.kill()
        raise
    return proc, int(info["panel"].split(":")[2].rstrip("/"))


def test_attach_to_a_running_twin(tmp_path):
    twin, port = _start_twin()
    url = f"ws://127.0.0.1:{port}"
    mcp = McpProc(["band-qc-01", "--target", "twin", "--url", url], tmp_path / "e.txt")
    try:
        mcp.handshake()
        state, err = mcp.call("get_state")
        assert not err and state["mode"] == "attached"
        assert state["link_up"] is True and state["simulated"] is True

        fault, err = mcp.call("inject_fault", {"name": "low_battery"})
        assert not err and "low_battery" in fault["faults"]
        bad, err = mcp.call("inject_fault", {"name": "mtu"})  # needs a parameter: the twin refuses
        assert err and "mtu" in bad["error"]
        # the twin itself, over its own /control, sees the fault
        with connect(f"ws://127.0.0.1:{port}/control", open_timeout=5) as ws:
            snap = json.loads(ws.recv(timeout=5))
        assert "low_battery" in snap["faults"]

        # commands go over /ble and the answers decode
        battery, err = mcp.call("send_command", {"command": "battery"})
        assert not err and battery["complete"] is True
        assert battery["answers"][0]["values"]["level"] == snap["battery"]
        fw, err = mcp.call("send_command", {"command": "firmware_version"})
        assert not err and fw["answers"][0]["values"]["version"]

        # packets the agent sent show up in the log kept from /control
        time.sleep(0.3)
        log, _ = mcp.call("get_packet_log", {})
        assert any(r["command"] == "battery" and r["dir"] == "notify" for r in log["records"])

        # a link drop closes /ble; the next command reconnects it
        mcp.call("inject_fault", {"name": "disconnect"})
        time.sleep(1.6)
        again, err = mcp.call("send_command", {"command": "battery"})
        assert not err and again["complete"] is True, again
    finally:
        assert mcp.close() == 0, mcp.stderr_text()
        twin.terminate()
        try:
            twin.wait(timeout=5)
        except subprocess.TimeoutExpired:
            twin.kill()
