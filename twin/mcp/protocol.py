"""MCP over stdio, hand-rolled: JSON-RPC 2.0, one JSON message per line, stdlib only.

Transport-agnostic: ``McpServer.serve`` takes an async ``read_line`` and a sync ``write_line``,
so tests can drive it in-process and ``moq1.mcp.cli`` plugs in stdin and stdout. Nothing here
prints; logs go to stderr through ``logging``.

Supported methods: ``initialize``, ``notifications/initialized`` (no reply), ``ping``,
``tools/list`` and ``tools/call``. Tool failures are ``isError`` results, not JSON-RPC errors.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

from moq1.cliutil import to_jsonable

log = logging.getLogger("moq1.mcp")

SUPPORTED_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
LATEST_VERSION = SUPPORTED_VERSIONS[0]

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603


class McpError(Exception):
    """A JSON-RPC error to send back for the current request."""

    def __init__(self, code: int, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class UnknownTool(McpError):
    def __init__(self, name: str):
        super().__init__(INVALID_PARAMS, f"unknown tool {name!r}")


class InvalidParams(McpError):
    def __init__(self, message: str):
        super().__init__(INVALID_PARAMS, message)


class ToolProvider(Protocol):
    def list_tools(self) -> list[dict[str, Any]]: ...

    async def call_tool(self, name: str, arguments: Any) -> tuple[dict[str, Any], bool]:
        """Returns ``(structured result, is_error)``; raises ``UnknownTool`` / ``InvalidParams``."""
        ...


def _error(msg_id: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": message}}


def _no_constants(name: str) -> Any:
    raise ValueError(f"{name} is not allowed in JSON")


class McpServer:
    def __init__(
        self,
        provider: ToolProvider,
        instructions: str,
        server_name: str = "moq1",
        version: str = "0",
    ):
        self.provider = provider
        self.instructions = instructions
        self.server_name = server_name
        self.version = version

    # --- one message

    async def handle_line(self, line: str) -> str | None:
        """One incoming line; returns the line to send back, or None (notification, no reply)."""
        try:
            msg = json.loads(line, parse_constant=_no_constants)
        except ValueError as e:
            return self._dumps(_error(None, PARSE_ERROR, f"parse error: {e}"))
        reply = await self.handle(msg)
        if reply is None:
            return None
        try:
            return self._dumps(reply)
        except (ValueError, TypeError) as e:  # NaN, Infinity or a value JSON cannot hold
            log.error("cannot encode a reply: %s", e)
            return self._dumps(
                _error(reply.get("id"), INTERNAL_ERROR, f"internal error: cannot encode reply: {e}")
            )

    @staticmethod
    def _dumps(obj: dict[str, Any]) -> str:
        return json.dumps(
            to_jsonable(obj), separators=(",", ":"), ensure_ascii=False, allow_nan=False
        )

    async def handle(self, msg: Any) -> dict[str, Any] | None:
        if not isinstance(msg, dict):
            return _error(None, INVALID_REQUEST, "a message must be a JSON object")
        is_request = "id" in msg
        msg_id = msg.get("id")
        method = msg.get("method")
        if not isinstance(method, str):
            if "result" in msg or "error" in msg:
                return None  # a response to something we never sent; ignore
            return _error(msg_id, INVALID_REQUEST, "missing method") if is_request else None
        params = msg.get("params")
        try:
            result = await self._dispatch(method, params, is_request)
        except McpError as e:
            return _error(msg_id, e.code, e.message) if is_request else None
        except Exception as e:
            log.exception("internal error handling %s", method)
            if not is_request:
                return None
            return _error(msg_id, INTERNAL_ERROR, f"internal error: {type(e).__name__}: {e}")
        if not is_request:
            return None
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    async def _dispatch(self, method: str, params: Any, is_request: bool) -> dict[str, Any]:
        if params is not None and not isinstance(params, dict):
            raise InvalidParams("params must be an object")
        params = params or {}
        if method == "initialize":
            return self._initialize(params)
        if method == "ping":
            return {}
        if method.startswith("notifications/"):
            return {}  # never replied to when sent as a notification
        if method == "tools/list":
            return {"tools": self.provider.list_tools()}
        if method == "tools/call":
            name = params.get("name")
            if not isinstance(name, str):
                raise InvalidParams("tools/call needs a tool name")
            result, is_error = await self.provider.call_tool(name, params.get("arguments"))
            text = self._dumps(result)
            return {
                "content": [{"type": "text", "text": text}],
                "structuredContent": to_jsonable(result),
                "isError": is_error,
            }
        raise McpError(METHOD_NOT_FOUND, f"method not found: {method}")

    def _initialize(self, params: dict[str, Any]) -> dict[str, Any]:
        asked = params.get("protocolVersion")
        version = asked if asked in SUPPORTED_VERSIONS else LATEST_VERSION
        return {
            "protocolVersion": version,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": self.server_name, "version": self.version},
            "instructions": self.instructions,
        }

    # --- the loop

    async def serve(
        self,
        read_line: Callable[[], Awaitable[str | None]],
        write_line: Callable[[str], None],
    ) -> None:
        """Read lines until ``read_line`` returns None (end of input), answering each. Requests
        run as tasks so a slow tool call does not block ``ping``; pending ones finish first."""
        pending: set[asyncio.Task] = set()

        async def respond(line: str) -> None:
            out = await self.handle_line(line)
            if out is not None:
                write_line(out)

        while True:
            line = await read_line()
            if line is None:
                break
            if not line.strip():
                continue
            task = asyncio.get_running_loop().create_task(respond(line))
            pending.add(task)
            task.add_done_callback(pending.discard)
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
