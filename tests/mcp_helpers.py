"""A tiny MCP client for subprocess tests: newline JSON-RPC over the server's stdin and stdout."""

from __future__ import annotations

import json
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

from conftest import ROOT

from moq1.spec import load_device

TIMEOUT = 10.0


class McpProc:
    def __init__(
        self,
        args: list[str],
        stderr_path: Path,
        cwd: Path = ROOT,
        env: dict[str, str] | None = None,
    ):
        self._stderr = stderr_path.open("wb")
        self.stderr_path = stderr_path
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "moq1", "mcp", *args],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self._stderr,
            cwd=cwd,
            env=env,
        )
        self.lines: queue.Queue[bytes | None] = queue.Queue()
        self.stray: list[bytes] = []  # stdout lines that were not JSON-RPC (must stay empty)
        threading.Thread(target=self._pump, daemon=True).start()
        self._next_id = 1

    def _pump(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def stderr_text(self) -> str:
        self._stderr.flush()
        return self.stderr_path.read_text(errors="replace")

    def send(self, obj: dict[str, Any]) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps(obj).encode() + b"\n")
        self.proc.stdin.flush()

    def request(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        msg_id = self._next_id
        self._next_id += 1
        msg: dict[str, Any] = {"jsonrpc": "2.0", "id": msg_id, "method": method}
        if params is not None:
            msg["params"] = params
        self.send(msg)
        deadline = time.monotonic() + TIMEOUT
        while True:
            try:
                line = self.lines.get(timeout=max(0.01, deadline - time.monotonic()))
            except queue.Empty:
                raise AssertionError(
                    f"no reply to {method} in {TIMEOUT}s\n{self.stderr_text()}"
                ) from None
            if line is None:
                raise AssertionError(f"server exited before {method} reply\n{self.stderr_text()}")
            reply = json.loads(line)  # a non-JSON line on stdout fails the test here
            assert reply["jsonrpc"] == "2.0"
            if reply.get("id") == msg_id:
                return reply

    def call(
        self, name: str, arguments: dict[str, Any] | None = None
    ) -> tuple[dict[str, Any], bool]:
        reply = self.request("tools/call", {"name": name, "arguments": arguments or {}})
        result = reply["result"]
        payload = json.loads(result["content"][0]["text"])
        assert payload == result["structuredContent"]
        return payload, result["isError"]

    def handshake(self) -> dict[str, Any]:
        reply = self.request(
            "initialize",
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "pytest", "version": "0"},
            },
        )
        self.send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        return reply["result"]

    def close(self) -> int | None:
        """End the session by closing stdin; kill the process if it does not exit."""
        try:
            if self.proc.stdin and not self.proc.stdin.closed:
                self.proc.stdin.close()
            self.proc.wait(timeout=8)
        except (subprocess.TimeoutExpired, OSError):
            self.proc.kill()
            self.proc.wait(timeout=5)
        finally:
            self._stderr.close()
        return self.proc.returncode


def realtime_heart_rate_values() -> dict[str, str]:
    """Request values for starting a heart-rate measurement, names taken from the spec's enums."""
    spec = load_device("band-qc-01")
    cmd = next(c for c in spec["commands"] if c["name"] == "realtime_start")
    fields = {f["name"]: f for f in cmd["request"]["fields"]}

    def name_of(field: str, wanted: str) -> str:
        names = [str(v) for v in fields[field]["values"].values()]
        assert wanted in names, (field, names)
        return wanted

    return {
        "data_type": name_of("data_type", "heart_rate"),
        "action": name_of("action", "start"),
    }


def scripted_session(mcp: McpProc, expect_twin_tools: bool) -> None:
    """A scripted agent session, against whichever target ``mcp`` runs."""
    init = mcp.handshake()
    assert init["serverInfo"]["name"] == "moq1"
    assert init["instructions"]
    tools = mcp.request("tools/list")["result"]["tools"]
    assert len(tools) == 11

    state, err = mcp.call("get_state")
    assert not err and state["ok"] is True
    assert state["simulated"] is True
    link_up = state["link_up"]
    assert link_up is True

    # battery: the answer matches what get_state says
    battery, err = mcp.call("send_command", {"command": "battery"})
    assert not err and battery["complete"] is True
    (answer,) = battery["answers"]
    assert answer["command"] == "battery"
    if expect_twin_tools:
        assert answer["values"]["level"] == state["battery"]
        assert answer["values"]["charging"] == state["charging"]
    else:
        assert answer["values"]["level"] == state["state"]["battery"]["level"]

    # live heart rate for a couple of seconds: several answers in the packet log
    start_args = {"command": "realtime_start", "values": realtime_heart_rate_values(), "wait_s": 1}
    started, err = mcp.call("send_command", start_args)
    assert not err and started["answers"]
    time.sleep(2.5)
    log, err = mcp.call("get_packet_log", {"limit": 200})
    assert not err
    live = [r for r in log["records"] if r["command"] == "realtime_start" and r["dir"] == "notify"]
    assert len(live) >= 2, log["records"]
    assert [r["seq"] for r in log["records"]] == sorted(r["seq"] for r in log["records"])

    explained, err = mcp.call("explain_packet", {"hex": live[-1]["hex"]})
    assert not err and explained["command"] == "realtime_start"

    if not expect_twin_tools:
        for name, args in (
            ("inject_fault", {"name": "low_battery"}),
            ("set_value", {"field": "battery", "value": 5}),
            ("play_recording", {"name": None}),
        ):
            payload, err = mcp.call(name, args)
            assert err is True
            assert "only available on the twin target" in payload["error"]
        return

    # low battery fault shows up in the state
    before = state["battery"]
    fault, err = mcp.call("inject_fault", {"name": "low_battery"})
    assert not err and "low_battery" in fault["faults"]
    low, _ = mcp.call("get_state")
    assert "low_battery" in low["faults"] and low["battery"] < max(before, 6)

    # a dropped link is visible in the state and in the packet log; the packet there decodes
    seen_before = log["latest_seq"]
    mcp.call("inject_fault", {"name": "disconnect"})
    down, _ = mcp.call("get_state")
    assert down["link_up"] is False
    newer, _ = mcp.call("get_packet_log", {"since": seen_before})
    assert any(r["command"] == "disconnect" and r["dir"] == "fault" for r in newer["records"])
    raw, _ = mcp.call("get_packet_log", {"limit": 200})
    battery_reply = next(
        r for r in reversed(raw["records"]) if r["command"] == "battery" and r["dir"] == "notify"
    )
    explained, err = mcp.call("explain_packet", {"hex": battery_reply["hex"]})
    assert not err and explained["command"] == "battery"
