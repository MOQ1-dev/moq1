"""Run a twin with the WebSocket transport (used by ``moq1 twin``)."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal
from collections.abc import Callable
from pathlib import Path
from typing import Any

from moq1.core import Twin
from moq1.core.state import DeviceState
from moq1.spec import load_device, load_spec
from moq1.transports.base import Transport, TwinHost
from moq1.transports.websocket import WebSocketTransport

log = logging.getLogger("moq1.runner")


def load_twin_spec(device: str) -> dict[str, Any]:
    """A device id (``band-qc-01``) or a path to a spec file."""
    path = Path(device)
    if path.suffix in (".yaml", ".yml") or path.is_file():
        return load_spec(path)
    return load_device(device)


def build(spec: dict[str, Any], seed: int = 0, recordings_dir: Path | None = None) -> TwinHost:
    twin = Twin(spec, state=DeviceState.seeded(seed=seed))
    return TwinHost(twin, seed=seed, recordings_dir=recordings_dir)


async def run_twin(
    spec: dict[str, Any],
    host: str = "127.0.0.1",
    port: int = 4242,
    seed: int = 0,
    on_ready: Callable[[WebSocketTransport, TwinHost], None] | None = None,
    stop: asyncio.Event | None = None,
    recordings_dir: Path | None = None,
    extra_transports: list[Transport] | None = None,
) -> None:
    """Serve until ``stop`` is set (or Ctrl-C when no event is given). ``extra_transports`` are
    started after the websocket transport and stopped in reverse order."""
    twin_host = build(spec, seed, recordings_dir)
    transport = WebSocketTransport(host, port)
    stop = stop or asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        with contextlib.suppress(NotImplementedError, RuntimeError):
            loop.add_signal_handler(sig, stop.set)
    async with twin_host.running():
        await transport.start(twin_host)
        running: list[Transport] = [transport]
        try:
            for extra in extra_transports or []:
                running.append(extra)  # stop it too if its start fails half way
                await extra.start(twin_host)
            if on_ready:
                on_ready(transport, twin_host)
            await stop.wait()
        finally:
            for t in reversed(running):
                try:
                    await t.stop()
                except Exception:  # one failing stop must not skip the others
                    log.exception("stopping the %s transport failed", t.name)
