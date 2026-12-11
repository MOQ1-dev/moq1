"""``moq1 demo``: every demo twin at once, with the next steps printed (docs/demo/script.md).

One twin and panel per device spec found under ``devices/`` (the band on the base port, further
devices on the next ports, band first). Settings are chosen for a stage: a fixed seed, no faults
and the ``resting`` recording on a loop so the values move. Everything is simulated and
Bluetooth is never touched. ``--check`` is the night-before check: start everything, prove each
twin answers, print a table, stop. Output rules: docs/cli.md.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import signal
import socket
import urllib.request
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from websockets.asyncio.client import connect

from moq1.cliutil import EXIT_CHECK_FAILED, EXIT_DEVICE, EXIT_USAGE, add_json_flag, emit_line, fail
from moq1.core.codec import CodecError
from moq1.spec import SpecError, find_root
from moq1.spec.loader import list_devices
from moq1.transports.base import HostError, TwinHost
from moq1.transports.runner import build, load_twin_spec
from moq1.transports.websocket import WebSocketTransport

BASE_PORT = 4242
DEFAULT_RECORDING = "resting"
FIRST_CATEGORY = "band"
PROG = "moq1 demo"
MCP_COMMAND = "uvx --from . moq1 mcp band-qc-01 --target twin"
APP_COMMAND = "npm --prefix apps/whitelabel-web run dev"
APP_URL = "http://localhost:5173/?brand=gym-chain"
AGENT_PROMPT = "Build me a white-label workout app for a gym chain on this band."


class DemoError(Exception):
    """The demo cannot start (bad device id, port busy)."""


@dataclass
class Target:
    """One device to serve: its category, id, spec file and port."""

    category: str
    id: str
    path: Path
    port: int


@dataclass
class Running:
    target: Target
    host: TwinHost
    transport: WebSocketTransport
    recording: str | None

    def info(self) -> dict[str, Any]:
        t = self.transport
        return {
            "device": self.target.id,
            "category": self.target.category,
            "port": t.port,
            "panel": t.panel_url,
            "ble": t.ble_url,
            "control": t.control_url,
            "recording": self.recording,
            "simulated": True,
        }


# --- arguments


def add_arguments(sub: Any) -> None:
    p = sub.add_parser(
        "demo",
        help="run every demo twin and panel at once and print what to show next",
        description=(
            "Start a twin with its panel for each device spec in the repository (or the ids "
            "given): the band on the base port, the others on the next ports, band first. Data "
            "is simulated; the seed is fixed, no faults are on and the resting recording loops "
            "so the values move. Prints the demo steps, then runs until Ctrl-C. --check starts "
            "everything, proves each twin answers, prints a table and stops (exit 0 or 1)."
        ),
    )
    p.add_argument("devices", nargs="*", metavar="DEVICE", help="device ids (default: all)")
    p.add_argument("--host", default="127.0.0.1", help="bind address (default 127.0.0.1)")
    p.add_argument(
        "--port", type=int, default=BASE_PORT, help=f"first port (default {BASE_PORT}; 0 = any)"
    )
    p.add_argument("--seed", type=int, default=1, help="seed (default 1, fixed for the stage)")
    p.add_argument(
        "--recording",
        default=DEFAULT_RECORDING,
        help=f"recording to loop (default {DEFAULT_RECORDING}; skipped if a device has none)",
    )
    p.add_argument("--no-recording", action="store_true", help="values stay still")
    p.add_argument("--check", action="store_true", help="prove every twin answers, then stop")
    add_json_flag(p)


# --- devices and steps


def _order(t: Target) -> tuple[bool, str, str]:
    return (t.category != FIRST_CATEGORY, t.category, t.id)


def discover(ids: list[str], base_port: int, root: Path | None = None) -> list[Target]:
    """The devices to serve, band first, with consecutive ports from ``base_port``."""
    root = root or find_root()
    found = {
        p.parent.name: Target(p.parent.parent.name, p.parent.name, p, 0) for p in list_devices(root)
    }
    if ids:
        missing = [i for i in dict.fromkeys(ids) if i not in found]
        if missing:
            raise DemoError(f"unknown device id {missing[0]!r}; known: {', '.join(sorted(found))}")
        chosen = [found[i] for i in dict.fromkeys(ids)]
    else:
        chosen = list(found.values())
    if not chosen:
        raise DemoError("no device specs found under devices/")
    chosen.sort(key=_order)
    if base_port < 0:
        raise DemoError(f"port {base_port} is out of range (use 0 for any free port)")
    for n, t in enumerate(chosen):
        t.port = 0 if base_port == 0 else base_port + n
        if t.port > 65535:
            raise DemoError(f"port {t.port} is out of range for {t.id}")
    return chosen


def build_steps(infos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The numbered steps to show next, mirroring docs/demo/script.md."""
    first = infos[0]
    steps: list[dict[str, Any]] = [
        {
            "title": "Front door",
            "do": [
                "Open site/index.html (moq1.dev) and press ENTER: the github org page opens "
                "(the Manual's README, with its chapters).",
            ],
        },
        {
            "title": f"The twin and its panel ({first['device']})",
            "url": first["panel"],
            "do": [f"Open {first['panel']} : live values move; no Bluetooth, no internet."],
        },
        {
            "title": "Ask your agent for the app",
            "url": APP_URL,
            "do": [
                f'Say: "{AGENT_PROMPT}"',
                f"Pre-built fallback: {APP_COMMAND} , then open {APP_URL}",
            ],
        },
        {
            "title": "Slider, then faults over MCP",
            "do": [
                f"Move the heart-rate slider on {first['panel']} : the app reacts.",
                f"Agent MCP server (attaches to the running twin): {MCP_COMMAND}",
                'Agent calls inject_fault {"name": "low_battery"}: the app shows low battery.',
                'Agent calls inject_fault {"name": "disconnect"}: the app reconnects.',
            ],
        },
    ]
    for other in infos[1:]:
        steps.append(
            {
                "title": f"A second device on the same platform ({other['device']})",
                "url": other["panel"],
                "do": [
                    f"Open devices/{other['category']}/{other['device']}/README.md "
                    f"and its twin panel {other['panel']}",
                    f"Ask the simulated {other['device']} a question: uv run moq1 device send "
                    f"device_support --sim --device {other['device']} --json",
                ],
            }
        )
    steps.append(
        {
            "title": "Ordering",
            "do": ["Open ORDERING.md: 1 unit, pilot, production."],
        }
    )
    return [{"n": n, **s} for n, s in enumerate(steps, 1)]


# --- serving


def port_free(host: str, port: int) -> bool:
    if port == 0:
        return True
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((host, port))
        except OSError:
            return False
    return True


async def serve(
    targets: list[Target],
    host: str,
    seed: int,
    recording: str | None,
    on_ready: Callable[[list[Running]], Awaitable[None]],
    stop: asyncio.Event | None = None,
    wait: bool = True,
) -> None:
    """Start every twin, await ``on_ready``, then (with ``wait``) run until ``stop`` is set."""
    stop = stop or asyncio.Event()
    loop = asyncio.get_running_loop()
    async with contextlib.AsyncExitStack() as stack:
        for sig in (signal.SIGINT, signal.SIGTERM):
            with contextlib.suppress(NotImplementedError, RuntimeError):
                loop.add_signal_handler(sig, stop.set)
                stack.callback(loop.remove_signal_handler, sig)
        running: list[Running] = []
        for t in targets:
            twin_host = build(load_twin_spec(str(t.path)), seed)
            transport = WebSocketTransport(host, t.port)
            await stack.enter_async_context(twin_host.running())
            try:
                await transport.start(twin_host)
            except OSError as e:
                raise DemoError(f"cannot listen on {host}:{t.port} for {t.id}: {e}") from e
            stack.push_async_callback(transport.stop)
            played = None
            if recording and recording in twin_host.recordings():
                try:
                    twin_host.play(recording, loop=True)
                    played = recording
                except HostError:
                    played = None
            running.append(Running(t, twin_host, transport, played))
        await on_ready(running)
        if wait:
            await stop.wait()


# --- check


def _row(device: str, check: str, ok: bool, detail: str) -> dict[str, Any]:
    return {"device": device, "check": check, "ok": ok, "detail": detail}


async def _panel(r: Running) -> dict[str, Any]:
    def get() -> int:
        with urllib.request.urlopen(r.transport.panel_url, timeout=3) as resp:  # noqa: S310
            body = resp.read()
            return resp.status if body else 0

    try:
        status = await asyncio.to_thread(get)
    except Exception as e:
        return _row(r.target.id, "panel", False, f"{type(e).__name__}: {e}")
    return _row(r.target.id, "panel", status == 200, f"HTTP {status} at {r.transport.panel_url}")


async def _battery(r: Running) -> dict[str, Any]:
    """Ask for the battery over the twin's own /ble socket, as an app would."""
    codec = r.host.twin.codec
    try:
        fr = codec.framing_of("battery")
        write, notify = codec.char_uuid(fr.write_ref), codec.notify_uuid(fr)  # type: ignore[arg-type]
        request = codec.encode_request("battery").hex()

        async def ask() -> dict[str, Any]:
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
                    if got.command == "battery":
                        return got.values

        values = await asyncio.wait_for(ask(), 3)
    except Exception as e:
        return _row(r.target.id, "battery over /ble", False, f"{type(e).__name__}: {e}")
    return _row(r.target.id, "battery over /ble", True, f"level {values.get('level')} (simulated)")


def _live(r: Running) -> dict[str, Any]:
    snap = r.host.snapshot()
    ok = snap["heart_rate"] > 0 and snap["link_up"] and not snap["faults"]
    return _row(
        r.target.id,
        "live values",
        ok,
        f"recording {r.recording}, heart rate {snap['heart_rate']}, no faults"
        if ok
        else f"heart rate {snap['heart_rate']}, link_up {snap['link_up']}, faults {snap['faults']}",
    )


async def run_checks(running: list[Running]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for r in running:
        rows.append(await _panel(r))
        rows.append(await _battery(r))
        if r.recording:
            rows.append(_live(r))
        else:
            rows.append(_row(r.target.id, "live values", True, "no recording; values still"))
    return rows


def _table(rows: list[dict[str, Any]]) -> str:
    wd = max(len(r["device"]) for r in rows)
    wc = max(len(r["check"]) for r in rows)
    lines = [
        f"{'PASS' if r['ok'] else 'FAIL'}  {r['device']:<{wd}}  {r['check']:<{wc}}  {r['detail']}"
        for r in rows
    ]
    failed = sum(1 for r in rows if not r["ok"])
    lines.append(f"{len(rows) - failed} of {len(rows)} checks passed")
    return "\n".join(lines)


# --- command


def run(args: argparse.Namespace) -> int:
    try:
        targets = discover(list(args.devices), args.port)
    except (DemoError, SpecError) as e:
        return fail(args, PROG, str(e), EXIT_USAGE)
    recording = None if args.no_recording else args.recording
    return _check(args, targets, recording) if args.check else _serve(args, targets, recording)


def _check(args: argparse.Namespace, targets: list[Target], recording: str | None) -> int:
    rows: list[dict[str, Any]] = []
    free: list[Target] = []
    for t in targets:
        if port_free(args.host, t.port):
            if t.port:
                rows.append(_row(t.id, "port free", True, f"{args.host}:{t.port}"))
            free.append(t)
        else:
            rows.append(_row(t.id, "port free", False, f"{args.host}:{t.port} is in use"))

    async def on_ready(running: list[Running]) -> None:
        rows.extend(await run_checks(running))

    try:
        asyncio.run(serve(free, args.host, args.seed, recording, on_ready, wait=False))
    except DemoError as e:
        rows.append(_row("-", "start", False, str(e)))
    ok = all(r["ok"] for r in rows)
    if args.json:
        print(json.dumps({"ok": ok, "checks": rows}, indent=2), flush=True)
    else:
        print(_table(rows), flush=True)
    return 0 if ok else EXIT_CHECK_FAILED


def _serve(args: argparse.Namespace, targets: list[Target], recording: str | None) -> int:
    started = False

    async def on_ready(running: list[Running]) -> None:
        nonlocal started
        started = True
        infos = [r.info() for r in running]
        steps = build_steps(infos)
        if args.json:
            emit_line(args, {"ok": True, "type": "ready", "devices": infos, "steps": steps})
            return
        print(f"MOQ1 demo: {len(infos)} twin(s) running (simulated data; few verified on hardware)")
        for i in infos:
            print(
                f"  {i['device']}: panel {i['panel']}  ble {i['ble']}  recording {i['recording']}"
            )
        print("\nWhat to show next (docs/demo/script.md):")
        for s in steps:
            print(f"  {s['n']}. {s['title']}")
            for line in s["do"]:
                print(f"       {line}")
        print("\npress Ctrl-C to stop", flush=True)

    try:
        asyncio.run(serve(targets, args.host, args.seed, recording, on_ready))
    except KeyboardInterrupt:
        pass
    except DemoError as e:
        return fail(args, PROG, str(e), EXIT_USAGE, type="error" if started else None)
    except Exception as e:
        if not started:
            raise
        return fail(args, PROG, f"demo stopped: {e}", EXIT_DEVICE, type="error")
    return 0
