"""Headless rehearsal of docs/demo/script.md: walk each segment, time it, print a table.

Run: ``uv run python tools/demo_rehearsal.py [--json]``. Exit 0 if every segment passes, else 1.

What it does: checks the front-door page and ORDERING.md, starts the demo twins in this process on
free ports (nothing fixed, so a busy 4242 does not matter), checks both panels and that the values
move, starts ``moq1 mcp`` as a subprocess against the running band twin and plays the agent part
of segment 4 over JSON-RPC, and asks the ring twin its ring-only question. Everything it starts is
stopped before it exits. Bluetooth is never touched; all data is simulated.

What it cannot do: the browser clicks and the live agent build (segment 3), and the real band.
Those are marked "manual" in the output and must be rehearsed by hand.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import queue
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from websockets.asyncio.client import connect

from moq1.core.codec import CodecError
from moq1.demo import Running, discover, serve
from moq1.spec import find_root

BAND = "band-qc-01"
RING = "ring-qc-01"
SCRIPT = "docs/demo/script.md"
RPC_TIMEOUT = 15.0
RECORDING_STEP_S = 5  # the resting recording changes a value every 5 seconds

Check = tuple[bool, str]  # passed, detail


# --- the script's target times

_ROW = re.compile(r"^\|\s*(\d+)\.\s*([^|]+?)\s*\|\s*([\d:]+)\s*\|\s*([\d:]+)\s*\|\s*$")


def _seconds(text: str) -> int:
    minutes, seconds = text.split(":")
    return int(minutes) * 60 + int(seconds)


def script_targets(root: Path) -> dict[int, tuple[str, int]]:
    """Segment number -> (title, target length in seconds), read from docs/demo/script.md."""
    out: dict[int, tuple[str, int]] = {}
    for line in (root / SCRIPT).read_text("utf-8").splitlines():
        m = _ROW.match(line)
        if m:
            out[int(m.group(1))] = (m.group(2), _seconds(m.group(4)))
    return out


# --- segment checks that need no process


def check_front_door(root: Path) -> Check:
    page = root / "site" / "index.html"
    if not page.is_file():
        return False, "site/index.html is missing"
    if "[ENTER]" not in page.read_text("utf-8"):
        return False, "site/index.html has no [ENTER] link"
    return True, "site/index.html has the [ENTER] link (static check; browser not driven)"


def check_brand(root: Path) -> Check:
    schema = json.loads((root / "apps/whitelabel-web/brand.schema.json").read_text("utf-8"))
    brand = json.loads((root / "integrations/gym-chain/brand.json").read_text("utf-8"))
    errors = [e.message for e in Draft202012Validator(schema).iter_errors(brand)]
    if errors:
        return False, f"gym-chain brand.json invalid: {errors[0]}"
    return True, f"gym-chain brand valid ({brand['name']}); agent step: manual"


def check_ordering(root: Path) -> Check:
    text = (root / "ORDERING.md").read_text("utf-8").lower()
    missing = [w for w in ("1 unit", "pilot", "production") if w not in text]
    if missing:
        return False, f"ORDERING.md does not mention: {', '.join(missing)}"
    return True, "ORDERING.md mentions 1 unit, pilot and production"


# --- twins

# --- a small MCP client (newline JSON-RPC on stdin and stdout, as tests/mcp_helpers.py)


class Mcp:
    def __init__(self, url: str, root: Path):
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "moq1", "mcp", BAND, "--target", "twin", "--url", url],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            cwd=root,
        )
        self.lines: queue.Queue[bytes | None] = queue.Queue()
        threading.Thread(target=self._pump, daemon=True).start()
        self._id = 0

    def _pump(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def _send(self, obj: dict[str, Any]) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps(obj).encode() + b"\n")
        self.proc.stdin.flush()

    def request(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        self._id += 1
        self._send({"jsonrpc": "2.0", "id": self._id, "method": method, "params": params})
        deadline = time.monotonic() + RPC_TIMEOUT
        while True:
            try:
                line = self.lines.get(timeout=max(0.01, deadline - time.monotonic()))
            except queue.Empty:
                raise RuntimeError(f"no reply to {method} in {RPC_TIMEOUT}s") from None
            if line is None:
                raise RuntimeError(f"mcp server exited before the {method} reply")
            reply = json.loads(line)
            if reply.get("id") == self._id:
                return reply

    def handshake(self) -> None:
        self.request(
            "initialize",
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "demo-rehearsal", "version": "0"},
            },
        )
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def call(self, name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        reply = self.request("tools/call", {"name": name, "arguments": arguments or {}})
        result = reply["result"]
        payload = json.loads(result["content"][0]["text"])
        if result["isError"]:
            raise RuntimeError(f"{name} failed: {payload.get('error', payload)}")
        return payload

    def close(self) -> None:
        try:
            if self.proc.stdin and not self.proc.stdin.closed:
                self.proc.stdin.close()
            self.proc.wait(timeout=8)
        except (subprocess.TimeoutExpired, OSError):
            self.proc.kill()
            self.proc.wait(timeout=5)


def _agent_session(url: str, root: Path) -> Check:
    """Segment 4, the agent's part: attach, move a value, inject faults, read them back."""
    mcp = Mcp(url, root)
    try:
        mcp.handshake()
        state = mcp.call("get_state")
        if state["mode"] != "attached":
            return False, f"get_state mode is {state['mode']!r}, expected 'attached'"
        mcp.call("play_recording", {"name": None})  # stop the loop so the slider value stays
        set_hr = mcp.call("set_value", {"field": "heart_rate", "value": 150})
        if set_hr["value"] != 150:
            return False, f"set_value heart_rate gave {set_hr['value']}"
        mcp.call("inject_fault", {"name": "low_battery"})
        if "low_battery" not in mcp.call("get_state")["faults"]:
            return False, "low_battery fault not in get_state"
        mcp.call("inject_fault", {"name": "disconnect"})
        if mcp.call("get_state")["link_up"] is not False:
            return False, "link still up after the disconnect fault"
        records = mcp.call("get_packet_log", {"limit": 50})["records"]
        if not any(r["command"] == "disconnect" and r["dir"] == "fault" for r in records):
            return False, "packet log does not show the disconnect fault"
        time.sleep(1.6)  # the link comes back by itself after about a second
        mcp.call("inject_fault", {"name": "low_battery", "on": False})
        left = mcp.call("get_state")
        if left["faults"] or left["link_up"] is not True:
            return False, f"after clearing: faults {left['faults']}, link_up {left['link_up']}"
        return True, "mode attached; heart rate 150; low_battery and disconnect seen; cleared"
    except Exception as e:
        return False, f"{type(e).__name__}: {e}"
    finally:
        mcp.close()


async def _ask(r: Running, command: str, values: dict[str, Any] | None = None) -> dict[str, Any]:
    """Send one command to a twin over its own /ble socket, as an app would; return the answer."""
    codec = r.host.twin.codec
    fr = codec.framing_of(command)
    write, notify = codec.char_uuid(fr.write_ref), codec.notify_uuid(fr)  # type: ignore[arg-type]
    request = codec.encode_request(command, values).hex()
    async with connect(r.transport.ble_url, open_timeout=3) as ws:
        await ws.send(json.dumps({"op": "subscribe", "char": notify}))
        await ws.send(json.dumps({"op": "write", "char": write, "hex": request}))
        while True:
            msg = json.loads(await ws.recv())
            if msg.get("op") == "error":
                raise RuntimeError(msg.get("message", "error"))
            if msg.get("op") != "notify":
                continue
            try:
                got = codec.decode(bytes.fromhex(msg["hex"]), "response", framing=fr.name)
            except CodecError:
                continue
            if got.command == command:
                return got.values


def _http_status(url: str) -> int:
    with urllib.request.urlopen(url, timeout=3) as resp:  # noqa: S310
        return resp.status if resp.read() else 0


def _device_send_cli(root: Path) -> Check:
    """The exact command shown in segment 5 (loopback client; no Bluetooth)."""
    with tempfile.TemporaryDirectory() as tmp:
        cmd = [sys.executable, "-m", "moq1", "device", "send", "device_support", "--sim"]
        cmd += ["--device", RING, "--json", "--capture-dir", tmp]
        proc = subprocess.run(cmd, capture_output=True, text=True, cwd=root, timeout=30)
    try:
        data = json.loads(proc.stdout)
    except ValueError:
        return False, f"device send gave no JSON (exit {proc.returncode})"
    ok = proc.returncode == 0 and data.get("complete") is True and bool(data.get("answers"))
    return (
        ok,
        "moq1 device send device_support --sim --device ring-qc-01 answered" if ok else "no answer",
    )


# --- the walk

Timed = Callable[[], Awaitable[Check]]


async def rehearse(root: Path) -> list[dict[str, Any]]:
    """Run every segment once and return one row per segment (all six, in script order)."""
    targets = script_targets(root)
    rows: dict[int, dict[str, Any]] = {}

    async def timed(n: int, fn: Timed) -> None:
        start = time.monotonic()
        try:
            ok, detail = await fn()
        except Exception as e:
            ok, detail = False, f"{type(e).__name__}: {e}"
        title, target = targets.get(n, (f"segment {n}", 0))
        rows[n] = {
            "segment": n,
            "title": title,
            "target_s": target,
            "measured_s": round(time.monotonic() - start, 2),
            "ok": ok,
            "detail": detail,
        }

    async def sync(check: Callable[[], Check]) -> Check:
        return check()

    async def twins_up(running: list[Running]) -> None:
        by_id = {r.target.id: r for r in running}
        band, ring = by_id.get(BAND), by_id.get(RING)

        async def segment_2() -> Check:
            if band is None or ring is None:
                return False, f"need {BAND} and {RING}; started {sorted(by_id)}"

            def live(r: Running) -> tuple[int, ...]:
                snap = r.host.snapshot()
                return tuple(snap[k] for k in ("heart_rate", "hrv", "spo2", "steps"))

            for r in (band, ring):
                status = await asyncio.to_thread(_http_status, r.transport.panel_url)
                if status != 200:
                    return False, f"{r.target.id} panel gave HTTP {status}"
            first = {r.target.id: live(r) for r in (band, ring)}
            await asyncio.sleep(RECORDING_STEP_S + 2)  # the recording moves every 5 s
            details = []
            for r in (band, ring):
                before, after = first[r.target.id], live(r)
                if before == after:
                    return False, f"{r.target.id} values did not move: {before}"
                details.append(f"{r.target.id} panel 200, heart rate {before[0]} -> {after[0]}")
            return True, "; ".join(details)

        async def segment_4() -> Check:
            assert band is not None
            url = f"ws://127.0.0.1:{band.transport.port}"
            return await asyncio.to_thread(_agent_session, url, root)

        async def segment_5() -> Check:
            assert ring is not None
            parts = []
            asked = (
                ("device_support", None),
                ("touch_control", {"action": "read", "mode": "touch"}),
            )
            for command, request in asked:
                values = await asyncio.wait_for(_ask(ring, command, request), 5)
                parts.append(f"{command}: {len(values)} fields")
            ok, cli = await asyncio.to_thread(_device_send_cli, root)
            return ok, f"ring twin answered {', '.join(parts)}; {cli}"

        await timed(2, segment_2)
        await timed(4, segment_4)
        await timed(5, segment_5)

    await timed(1, lambda: sync(lambda: check_front_door(root)))
    await timed(3, lambda: sync(lambda: check_brand(root)))
    await timed(6, lambda: sync(lambda: check_ordering(root)))
    try:
        found = discover([], 0, root)
        await serve(found, "127.0.0.1", 1, "resting", twins_up, wait=False)
    except Exception as e:
        for n in (2, 4, 5):
            rows.setdefault(
                n,
                {
                    "segment": n,
                    "title": targets.get(n, ("", 0))[0],
                    "target_s": targets.get(n, ("", 0))[1],
                    "measured_s": 0.0,
                    "ok": False,
                    "detail": f"twins did not start: {type(e).__name__}: {e}",
                },
            )
    return [rows[n] for n in sorted(rows)]


def _clock(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def table(rows: list[dict[str, Any]]) -> str:
    wt = max(len(r["title"]) for r in rows)
    lines = [f"{'':4}  {'segment':<{wt + 3}}  {'target':>6}  {'measured':>9}  detail"]
    for r in rows:
        lines.append(
            f"{'PASS' if r['ok'] else 'FAIL'}  {r['segment']}. {r['title']:<{wt}}  "
            f"{_clock(r['target_s']):>6}  {r['measured_s']:>8.2f}s  {r['detail']}"
        )
    total = sum(r["measured_s"] for r in rows)
    passed = sum(1 for r in rows if r["ok"])
    lines.append(f"{passed} of {len(rows)} segments passed; headless total {total:.2f}s")
    lines.append("Not rehearsable headless: browser clicks, the live agent build, the real band.")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Headless rehearsal of docs/demo/script.md.")
    p.add_argument("--json", action="store_true", help="machine-readable output")
    args = p.parse_args(argv)
    rows = asyncio.run(rehearse(find_root()))
    ok = all(r["ok"] for r in rows)
    if args.json:
        total = round(sum(r["measured_s"] for r in rows), 2)
        print(json.dumps({"ok": ok, "total_s": total, "segments": rows}, indent=2))
    else:
        print(table(rows))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
