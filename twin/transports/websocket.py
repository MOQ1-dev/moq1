"""WebSocket transport: the panel, GATT-over-WebSocket (/ble) and the control channel.

See ``twin/transports/README.md`` for the wire format. One server serves all three paths.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from http import HTTPStatus
from importlib import resources
from typing import Any

from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosedError
from websockets.http11 import Request, Response

from moq1.core.engine import Outgoing
from moq1.transports.base import HostError, Transport, TwinHost, dumps

log = logging.getLogger("moq1.websocket")
_CLOSE = object()


def panel_html() -> str:
    return resources.files("moq1.panel").joinpath("index.html").read_text(encoding="utf-8")


class _Sender:
    """An ordered outgoing queue for one connection."""

    def __init__(self, ws: ServerConnection):
        self.ws = ws
        self.queue: asyncio.Queue[Any] = asyncio.Queue()
        self.task = asyncio.get_running_loop().create_task(self._run())

    def push(self, item: Any) -> None:
        self.queue.put_nowait(item)

    def close(self, reason: str = "") -> None:
        self.queue.put_nowait((_CLOSE, reason))

    async def _run(self) -> None:
        with contextlib.suppress(Exception):
            while True:
                item = await self.queue.get()
                if isinstance(item, tuple) and item and item[0] is _CLOSE:
                    await self.ws.close(1001, item[1].encode()[:120].decode(errors="ignore"))
                    return
                await self.ws.send(item)

    async def stop(self) -> None:
        self.task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await self.task


class WebSocketTransport(Transport):
    name = "websocket"

    def __init__(self, host: str = "127.0.0.1", port: int = 4242):
        self.bind_host = host
        self.port = port
        self.host: TwinHost | None = None
        self._server: Server | None = None
        self._sessions: set[_Sender] = set()

    # --- urls

    @property
    def panel_url(self) -> str:
        return f"http://{self.bind_host}:{self.port}/"

    @property
    def ble_url(self) -> str:
        return f"ws://{self.bind_host}:{self.port}/ble"

    @property
    def control_url(self) -> str:
        return f"ws://{self.bind_host}:{self.port}/control"

    # --- lifecycle

    async def start(self, host: TwinHost) -> None:
        self.host = host
        self._server = await serve(
            self._handler,
            self.bind_host,
            self.port,
            process_request=self._process_request,
            ping_interval=None,
        )
        self.port = next(iter(self._server.sockets)).getsockname()[1]

    async def stop(self) -> None:
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None
        for s in list(self._sessions):
            await s.stop()

    # --- http

    def _process_request(self, connection: ServerConnection, request: Request) -> Response | None:
        path = request.path.split("?", 1)[0]
        upgrade = request.headers.get("Upgrade", "").lower() == "websocket"
        # Guard against other web pages driving the twin (cross-site WebSocket hijacking) and
        # DNS rebinding: only loopback host names, and browsers' Origin must be the panel itself.
        if not self._host_ok(request.headers.get("Host", "")) or not self._origin_ok(
            request.headers.get("Origin")
        ):
            return _http(403, "Forbidden", b"forbidden\n", "text/plain; charset=utf-8")
        if path in ("/ble", "/control") and upgrade:
            return None
        if path == "/" and not upgrade:
            body = panel_html().encode("utf-8")
            return _http(200, "OK", body, "text/html; charset=utf-8")
        return _http(404, "Not Found", b"not found\n", "text/plain; charset=utf-8")

    def _allowed_hosts(self) -> set[str]:
        return {"localhost", "127.0.0.1", "[::1]", self.bind_host.lower()}

    def _host_ok(self, host_header: str) -> bool:
        name = host_header.rsplit(":", 1)[0] if not host_header.endswith("]") else host_header
        return name.lower() in self._allowed_hosts()

    def _origin_ok(self, origin: str | None) -> bool:
        """No Origin (not a browser) is fine; otherwise it must be this server's own page."""
        if origin is None:
            return True
        return any(origin.lower() == f"http://{h}:{self.port}" for h in self._allowed_hosts())

    async def _handler(self, ws: ServerConnection) -> None:
        path = ws.request.path.split("?", 1)[0] if ws.request else ""
        if path == "/ble":
            await self._ble(ws)
        elif path == "/control":
            await self._control(ws)
        else:
            await ws.close(1008, "unknown path")

    # --- /ble

    async def _ble(self, ws: ServerConnection) -> None:
        host = self.host
        assert host is not None
        sender = _Sender(ws)
        self._sessions.add(sender)
        subscribed: set[str] = set()
        binary = {"on": False}
        uart_notify = host.twin.codec.notify_uuid(
            host.twin.codec.framings[host.twin.codec.default_framing]
        )

        def on_notify(out: Outgoing) -> None:
            if binary["on"] and out.char_uuid == uart_notify:
                sender.push(out.data)
            elif out.char_uuid in subscribed:
                sender.push(
                    dumps({"op": "notify", "char": out.char_uuid, "hex": out.data.hex(" ").upper()})
                )

        def on_link(up: bool, reason: str) -> None:
            sender.push(dumps({"op": "link", "up": up, "reason": reason}))
            if not up:
                sender.close(reason or "link dropped")

        host.add_notify_listener(on_notify)
        host.add_link_listener(on_link)
        try:
            sender.push(dumps({"op": "link", "up": host.twin.link_up, "reason": ""}))
            async for message in ws:
                try:
                    if isinstance(message, bytes):
                        binary["on"] = True
                        host.write(host.uart_write_uuid(), message)
                    else:
                        self._ble_op(host, _loads(message), sender, subscribed)
                except Exception as e:  # one bad message must not end the connection
                    if not isinstance(e, HostError | KeyError | ValueError | TypeError):
                        log.exception("unexpected error on /ble")
                    sender.push(dumps({"op": "error", "message": str(e) or type(e).__name__}))
        except ConnectionClosedError:
            _log_abrupt_close("/ble")
        finally:
            host.remove_notify_listener(on_notify)
            host.remove_link_listener(on_link)
            self._sessions.discard(sender)
            await sender.stop()

    @staticmethod
    def _ble_op(host: TwinHost, msg: dict[str, Any], sender: _Sender, subscribed: set[str]) -> None:
        op = msg.get("op")
        raw_char = msg.get("char", "")
        if not isinstance(raw_char, str):
            raise ValueError("char must be a characteristic UUID string")
        char = raw_char.lower()
        if op == "write":
            if not isinstance(msg.get("hex"), str):
                raise ValueError("write needs a hex string")
            host.write(char, bytes.fromhex(msg["hex"]))
        elif op == "read":
            data = host.read(char)
            sender.push(dumps({"op": "read", "char": char, "hex": data.hex(" ").upper()}))
        elif op == "subscribe":
            if host.twin.codec.char_by_uuid(char) is None:
                raise ValueError(f"unknown characteristic {char!r}")
            subscribed.add(char)
            sender.push(dumps({"op": "subscribed", "char": char}))
        else:
            raise ValueError(f"unknown op {op!r}")

    # --- /control

    async def _control(self, ws: ServerConnection) -> None:
        host = self.host
        assert host is not None
        sender = _Sender(ws)
        self._sessions.add(sender)

        def callback(event: dict[str, Any]) -> None:
            sender.push(dumps(event))

        host.subscribe(callback)
        try:
            sender.push(dumps(host.snapshot()))
            notes = host.recording_notes()
            if notes:
                sender.push(dumps({"type": "recording_notes", "notes": notes}))
            for rec in host.twin.log.records[-100:]:
                sender.push(dumps({"type": "log", "record": rec.to_dict()}))
            async for message in ws:
                try:
                    if isinstance(message, bytes):
                        raise HostError("control messages are JSON text")
                    host.handle_control(_loads(message))
                except Exception as e:  # one bad message must not end the connection
                    if not isinstance(e, HostError | KeyError | ValueError | TypeError):
                        log.exception("unexpected error on /control")
                    sender.push(dumps({"type": "error", "message": str(e) or type(e).__name__}))
        except ConnectionClosedError:
            _log_abrupt_close("/control")
        finally:
            host.unsubscribe(callback)
            self._sessions.discard(sender)
            await sender.stop()


def _log_abrupt_close(path: str) -> None:
    """A client that exits without a close frame (an MCP client killed, a closed laptop) is
    normal for a local twin: one line, not a traceback that reads like a crash."""
    log.info("%s: client went away without a close frame", path)


def _no_constants(name: str) -> Any:
    raise ValueError(f"{name} is not allowed in JSON here")


def _loads(text: str) -> dict[str, Any]:
    """Parse a JSON object; NaN and Infinity are refused."""
    msg = json.loads(text, parse_constant=_no_constants)
    if not isinstance(msg, dict):
        raise ValueError("a message must be a JSON object")
    return msg


def _http(status: int, reason: str, body: bytes, content_type: str) -> Response:
    headers = Headers(
        [
            ("Content-Type", content_type),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
            ("Connection", "close"),
        ]
    )
    return Response(int(HTTPStatus(status)), reason, headers, body)
