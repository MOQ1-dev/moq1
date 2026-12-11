"""What the MCP tools talk to: the twin (embedded or attached to a running one) or a real device.

All three targets answer the same async methods, so ``moq1.mcp.tools`` does not care which one
it has. Protocol bytes only ever come from the spec through ``Codec``.

Answer collection (``send_command``): the request is written, then notifications are decoded and
matched to the command by name until the answer is complete or ``wait_s`` runs out. Complete
means: no answer expected (``response.none``); one answer for a single-packet command, a stream
(the first answer; more keep coming, see ``get_packet_log``) or a GATT read; or, for a
multi-packet answer, every packet assembled with ``moq1.core.assembler.Assembler``.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import sys
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass
from typing import Any

from moq1.cliutil import to_jsonable
from moq1.core.assembler import Assembler, AssemblyError
from moq1.core.codec import Codec, CodecError, LengthPrefixedFraming, decode_fields
from moq1.docs.render import answer_shape
from moq1.explain import ExplainError, parse_hex
from moq1.untrusted import recording_listing, text_field_names, untrusted, wrap_values

log = logging.getLogger("moq1.mcp")

MAX_WAIT_S = 30.0


class TargetError(Exception):
    """A tool call cannot be done (bad input, link down, not available on this target)."""


# ----------------------------------------------------------------------------- requests


@dataclass
class Plan:
    """What one ``send_command`` will do, worked out from the spec."""

    command: str | None  # None for raw hex that does not decode as a known request
    data: bytes | None  # packet to write; None for a GATT read
    char: str | None  # characteristic to write (or read) as a lower-case uuid
    read_ref: str | None = None  # ``service.characteristic`` of a GATT read


def make_plan(
    codec: Codec, command: str | None, values: dict[str, Any] | None, hex_text: str | None
) -> Plan:
    if (command is None) == (hex_text is None):
        raise TargetError("give exactly one of command or hex")
    if command is not None:
        cmd = codec.commands.get(command)
        if cmd is None:
            raise TargetError(f"unknown command {command!r}; call list_commands for the names")
        if cmd.get("transport") == "gatt-read":
            ref = cmd["characteristic"]
            if values:
                raise TargetError(f"{command} is a GATT read and takes no values")
            return Plan(command, None, codec.char_uuid(ref), ref)
        try:
            data = codec.encode_request(command, values or {})
        except (CodecError, KeyError, TypeError, ValueError) as e:
            raise TargetError(f"cannot encode {command}: {e.args[0] if e.args else e}") from e
        ref = codec.framing_of(command).write_ref
        return Plan(command, data, codec.char_uuid(ref) if ref else None)
    try:
        data = parse_hex(hex_text or "")
    except ExplainError as e:
        raise TargetError(str(e)) from e
    ref = codec.framings[codec.default_framing].write_ref
    char = codec.char_uuid(ref) if ref else None
    name: str | None = None
    try:
        decoded = codec.decode(data, "request")
        if decoded.command in codec.commands:
            name = decoded.command
    except (CodecError, KeyError):
        pass  # not a known request: sent as is, any answer is returned
    return Plan(name, data, char)


def read_answer(codec: Codec, command: str, data: bytes, char: str) -> dict[str, Any]:
    """Decode the bytes of a GATT read with the command's response fields."""
    cmd = codec.command(command)
    fields = (cmd.get("response") or {}).get("fields", [])
    try:
        values = decode_fields(fields, data, "little", len(data))
        note = None
    except CodecError as e:
        values, note = {}, str(e)
    return {
        "command": command,
        "kind": "response",
        "values": to_jsonable(values),
        "hex": data.hex(" ").upper(),
        "unknown_fields": codec.unknown_fields(cmd, "response", None),
        "char": char,
        "note": note,
    }


# ----------------------------------------------------------------------------- collection


class Collector:
    """Decodes notifications and decides when the answer to one request is complete."""

    def __init__(self, codec: Codec, command: str | None):
        self.codec = codec
        self.command = command
        self.shape = answer_shape(codec.command(command)) if command else "unknown"
        self.answers: list[dict[str, Any]] = []
        self.other: list[dict[str, Any]] = []
        self.complete = self.shape == "none"
        self.error: str | None = None
        self.changed = asyncio.Event()
        self._assembler: Assembler | None = None
        self._reassemblers: dict[str, Any] = {}

    def _framing_of_char(self, char: str):
        for fr in self.codec.framings.values():
            if fr.notify_ref and self.codec.char_uuid(fr.notify_ref) == char:
                return fr
        return None

    def feed(self, char_uuid: str, data: bytes) -> None:
        char = char_uuid.lower()
        fr = self._framing_of_char(char)
        if fr is None:
            self.other.append(
                {
                    "command": None,
                    "hex": data.hex(" ").upper(),
                    "char": char,
                    "note": "not a notify characteristic of any framing in the spec",
                }
            )
        else:
            if isinstance(fr, LengthPrefixedFraming):
                asm = self._reassemblers.setdefault(fr.name, fr.reassembler())
                messages = asm.feed(bytes(data))
            else:
                messages = [bytes(data)]
            for msg in messages:
                self._one(msg, fr.name, char)
        self.changed.set()

    def _one(self, msg: bytes, framing: str, char: str) -> None:
        entry: dict[str, Any] = {"hex": msg.hex(" ").upper(), "char": char}
        try:
            d = self.codec.decode(msg, "response", framing=framing)
        except CodecError as e:
            entry.update(command=None, kind=None, values={}, unknown_fields=[], note=str(e))
            (self.answers if self.command is None else self.other).append(entry)
            self._check_unmatched()
            return
        entry.update(
            command=d.command,
            kind=d.kind,
            values=to_jsonable(d.values),
            unknown_fields=list(d.unknown_fields),
            note="; ".join(d.warnings) or None,
        )
        if self.command is not None and d.command != self.command:
            self.other.append(entry)
            return
        self.answers.append(entry)
        self._check_complete(msg, framing, entry)

    def _check_unmatched(self) -> None:
        if self.command is None:
            self.complete = True

    def _check_complete(self, msg: bytes, framing: str, entry: dict[str, Any]) -> None:
        if self.complete:
            return
        if self.shape == "multi-packet":
            try:
                if self._assembler is None:
                    self._assembler = Assembler(self.codec, self.command or "", framing)
                self.complete = self._assembler.feed(msg)
            except (AssemblyError, CodecError) as e:
                entry["note"] = f"assembly: {e}"
                self._assembler = None
        else:  # single, single (by kind), stream, read, or raw hex: the first answer will do
            self.complete = True

    async def wait(self, wait_s: float) -> None:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + wait_s
        while not self.complete and self.error is None:
            remaining = deadline - loop.time()
            if remaining <= 0:
                break
            self.changed.clear()
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self.changed.wait(), remaining)

    def result(self, plan: Plan, link_up: bool | None) -> dict[str, Any]:
        out: dict[str, Any] = {
            "command": plan.command,
            "request_hex": plan.data.hex(" ").upper() if plan.data else None,
            "answer_shape": self.shape,
            "complete": self.complete,
            "answers": self.answers,
        }
        if self.other:
            out["other_notifications"] = self.other
        if link_up is not None:
            out["link_up"] = link_up
        unknown = sorted({u for a in self.answers for u in a.get("unknown_fields") or []})
        if unknown:
            out["unknown_fields"] = unknown
        if self.shape == "stream" and self.answers:
            out["note"] = "stream: the device keeps answering; read more with get_packet_log"
        elif not self.complete:
            out["note"] = "no complete answer before wait_s ran out" + (
                "; the link is down" if link_up is False else ""
            )
        return out


# ----------------------------------------------------------------------------- log records


def _twin_record(rec: dict[str, Any], seq: int) -> dict[str, Any]:
    direction = {"in": "write", "out": "notify"}.get(rec.get("direction", ""), rec.get("direction"))
    return {
        "seq": seq,
        "t": rec.get("ts"),
        "dir": direction,
        "char": rec.get("char_uuid"),
        "hex": rec.get("hex"),
        "command": rec.get("command"),
        "kind": rec.get("kind"),
        "summary": rec.get("summary"),
        "unknown_fields": rec.get("unknown_fields") or [],
        "note": rec.get("note"),
    }


def _slice(records: list[dict[str, Any]], limit: int, since: int) -> dict[str, Any]:
    latest = records[-1]["seq"] if records else since
    picked = [r for r in records if r["seq"] > since][-limit:]
    return {"records": picked, "returned": len(picked), "latest_seq": latest}


# ----------------------------------------------------------------------------- targets


class Target(ABC):
    kind = "twin"
    simulated = True
    mode = ""

    async def start(self) -> None:  # noqa: B027 - optional hook
        """Connect or start serving; raises ``TargetError``."""

    async def close(self) -> None:  # noqa: B027 - optional hook
        """Release everything."""

    @abstractmethod
    def describe(self) -> str:
        """One sentence for the server instructions: what is behind this server."""

    @abstractmethod
    async def get_state(self) -> dict[str, Any]: ...

    @abstractmethod
    async def set_value(self, field: str, value: Any) -> dict[str, Any]: ...

    @abstractmethod
    async def inject_fault(self, name: str, on: bool, params: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def play_recording(
        self, name: str | None, speed: float, loop: bool
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def send_command(
        self, command: str | None, values: dict[str, Any], hex_text: str | None, wait_s: float
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def get_packet_log(self, limit: int, since: int) -> dict[str, Any]: ...


def _flat(snapshot: dict[str, Any], notes: dict[str, str] | None = None) -> dict[str, Any]:
    """A twin snapshot for the agent: strings that come from the device or from a recording
    file (firmware, hardware, recording names and notes) are marked untrusted. ``notes`` maps
    a recording name to its optional header note (not part of the snapshot)."""
    notes = notes or {}
    out = {k: v for k, v in snapshot.items() if k != "type"}
    if "recordings" in out:
        out["recordings"] = recording_listing(list(out["recordings"]), notes)
    rec = out.get("recording")
    if isinstance(rec, dict):
        out["recording"] = {
            **rec,
            "name": untrusted(rec.get("name"), "recording"),
            "note": untrusted(notes.get(rec.get("name")), "recording"),
        }
    for key in ("firmware", "hardware"):
        if isinstance(out.get(key), str):
            out[key] = untrusted(out[key], "device")
    return out


class LocalTwinTarget(Target):
    """A twin inside this process. Unless ``port`` is None it is also served on 127.0.0.1, so the
    panel and apps see the same twin the agent drives."""

    mode = "embedded"

    def __init__(
        self,
        spec: dict[str, Any],
        seed: int = 1,
        port: int | None = 4242,
        recordings_dir: Any = None,
    ):
        self.spec = spec
        self.seed = seed
        self.port = port
        self.recordings_dir = recordings_dir
        self.host: Any = None
        self.transport: Any = None
        self.serve_note = ""
        self._lock = asyncio.Lock()

    async def start(self) -> None:
        from moq1.transports.runner import build
        from moq1.transports.websocket import WebSocketTransport

        self.host = build(self.spec, self.seed, self.recordings_dir)
        self.host.start_loop()
        if self.port is None:
            self.serve_note = "not served over WebSocket (--no-serve)"
            return
        transport = WebSocketTransport("127.0.0.1", self.port)
        try:
            await transport.start(self.host)
        except OSError as e:
            self.serve_note = f"port {self.port} is busy ({e.strerror or e}); embedded only"
            print(f"moq1 mcp: {self.serve_note}", file=sys.stderr, flush=True)
            return
        self.transport = transport
        print(f"moq1 mcp: twin panel at {transport.panel_url}", file=sys.stderr, flush=True)

    async def close(self) -> None:
        if self.transport is not None:
            await self.transport.stop()
        if self.host is not None:
            await self.host.stop_loop()

    def describe(self) -> str:
        where = (
            f"served at {self.transport.panel_url} (the panel and apps see the same twin)"
            if self.transport is not None
            else f"embedded in this server, {self.serve_note}"
        )
        return f"a simulated twin started by this server, {where}"

    def _guard(self):
        from moq1.transports.base import HostError

        return _Guard((HostError, KeyError, ValueError))

    async def get_state(self) -> dict[str, Any]:
        out = {"mode": self.mode, **_flat(self.host.snapshot(), self.host.recording_notes())}
        if self.transport is not None:
            out["panel"] = self.transport.panel_url
        return out

    async def set_value(self, field: str, value: Any) -> dict[str, Any]:
        with self._guard():
            self.host.set_field(field, value)
        return {"field": field, "value": self.host.snapshot().get(field)}

    async def inject_fault(self, name: str, on: bool, params: dict[str, Any]) -> dict[str, Any]:
        with self._guard():
            self.host.fault(name, on, params)
        snap = self.host.snapshot()
        return {"fault": name, "on": on, "faults": snap["faults"], "link_up": snap["link_up"]}

    async def play_recording(self, name: str | None, speed: float, loop: bool) -> dict[str, Any]:
        with self._guard():
            self.host.play(name, speed=speed, loop=loop)
        flat = _flat(self.host.snapshot(), self.host.recording_notes())
        return {"recording": flat["recording"], "recordings": flat["recordings"]}

    async def send_command(
        self, command: str | None, values: dict[str, Any], hex_text: str | None, wait_s: float
    ) -> dict[str, Any]:
        codec = self.host.twin.codec
        async with self._lock:
            plan = make_plan(codec, command, values, hex_text)
            col = Collector(codec, plan.command)

            def listener(out: Any) -> None:
                col.feed(out.char_uuid, out.data)

            self.host.add_notify_listener(listener)
            try:
                if plan.read_ref:
                    with self._guard():
                        data = self.host.read(plan.char)
                    col.answers.append(read_answer(codec, plan.command or "", data, plan.char))
                    col.complete = True
                else:
                    with self._guard():
                        self.host.write(plan.char, plan.data)
                    await col.wait(wait_s)
            finally:
                self.host.remove_notify_listener(listener)
            return col.result(plan, self.host.twin.link_up)

    async def get_packet_log(self, limit: int, since: int) -> dict[str, Any]:
        log_ = self.host.twin.log
        recs = log_.records
        first = log_.total - len(recs) + 1
        rows = [_twin_record(r.to_dict(), first + i) for i, r in enumerate(recs)]
        out = _slice(rows, limit, since)
        out["latest_seq"] = log_.total
        return out


class _Guard:
    """``with _Guard(errors):`` turns those exceptions into ``TargetError``."""

    def __init__(self, errors: tuple[type[BaseException], ...]):
        self.errors = errors

    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type, exc, tb) -> bool:
        if exc is not None and isinstance(exc, self.errors):
            raise TargetError(str(exc.args[0]) if exc.args else str(exc)) from exc
        return False


class RemoteTwinTarget(Target):
    """A twin already running as ``moq1 twin``: /control for state, /ble for commands."""

    mode = "attached"
    LOG_KEEP = 1000
    CONTROL_ERROR_WAIT = 0.3

    def __init__(self, spec: dict[str, Any], url: str):
        self.spec = spec
        self.codec = Codec(spec)
        self.url = url.rstrip("/")
        self.snapshot: dict[str, Any] = {}
        self.recording_notes: dict[str, str] = {}
        self._log: deque[dict[str, Any]] = deque(maxlen=self.LOG_KEEP)
        self._log_total = 0
        self._ctl: Any = None
        self._ctl_task: asyncio.Task | None = None
        self._errors: asyncio.Queue[str] = asyncio.Queue()
        self._ble: Any = None
        self._ble_task: asyncio.Task | None = None
        self._ble_link_up: bool | None = None
        self._collector: Collector | None = None
        self._read_waiter: asyncio.Future | None = None
        self._lock = asyncio.Lock()

    # --- control channel

    async def start(self) -> None:
        await self._open_control()

    async def _open_control(self) -> None:
        from websockets.asyncio.client import connect

        try:
            self._ctl = await connect(
                f"{self.url}/control", open_timeout=2, ping_interval=None, max_size=None
            )
        except Exception as e:
            raise TargetError(f"cannot reach the twin at {self.url}: {e}") from e
        self._log.clear()
        self.snapshot = {}
        self.recording_notes = {}
        ready = asyncio.Event()
        self._ctl_task = asyncio.get_running_loop().create_task(self._read_control(ready))
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(ready.wait(), 2.0)
        if not self.snapshot:
            raise TargetError(f"the twin at {self.url} sent no state")

    async def _read_control(self, ready: asyncio.Event) -> None:
        try:
            async for message in self._ctl:
                try:
                    msg = json.loads(message)
                except ValueError:
                    continue
                kind = msg.get("type")
                if kind == "state":
                    self.snapshot = msg
                    ready.set()
                elif kind == "recording_notes":
                    notes = msg.get("notes")
                    self.recording_notes = notes if isinstance(notes, dict) else {}
                elif kind == "log":
                    self._log_total += 1
                    self._log.append(_twin_record(msg.get("record") or {}, self._log_total))
                elif kind == "error":
                    self._errors.put_nowait(str(msg.get("message", "error")))
        except Exception as e:
            log.info("control channel ended: %s", e)

    async def _ensure_control(self) -> None:
        if self._ctl_task is None or self._ctl_task.done():
            await self._open_control()

    async def _control(self, msg: dict[str, Any]) -> None:
        await self._ensure_control()
        while not self._errors.empty():
            self._errors.get_nowait()
        try:
            await self._ctl.send(json.dumps(msg))
        except Exception as e:
            raise TargetError(f"control channel closed: {e}") from e
        try:
            err = await asyncio.wait_for(self._errors.get(), self.CONTROL_ERROR_WAIT)
        except TimeoutError:
            return
        raise TargetError(err)

    async def close(self) -> None:
        for task in (self._ctl_task, self._ble_task):
            if task is not None:
                task.cancel()
        for ws in (self._ctl, self._ble):
            if ws is not None:
                with contextlib.suppress(Exception):
                    await ws.close()

    def describe(self) -> str:
        return f"a simulated twin already running at {self.url} (attached; shared with its panel)"

    async def get_state(self) -> dict[str, Any]:
        await self._ensure_control()
        return {"mode": self.mode, "url": self.url, **_flat(self.snapshot, self.recording_notes)}

    async def set_value(self, field: str, value: Any) -> dict[str, Any]:
        await self._control({"type": "set", "field": field, "value": value})
        return {"field": field, "value": self.snapshot.get(field)}

    async def inject_fault(self, name: str, on: bool, params: dict[str, Any]) -> dict[str, Any]:
        await self._control({"type": "fault", "name": name, "on": on, "params": params})
        return {
            "fault": name,
            "on": on,
            "faults": self.snapshot.get("faults", []),
            "link_up": self.snapshot.get("link_up"),
        }

    async def play_recording(self, name: str | None, speed: float, loop: bool) -> dict[str, Any]:
        await self._control({"type": "recording", "name": name, "speed": speed, "loop": loop})
        flat = _flat(self.snapshot, self.recording_notes)
        return {"recording": flat.get("recording"), "recordings": flat.get("recordings", [])}

    async def get_packet_log(self, limit: int, since: int) -> dict[str, Any]:
        await self._ensure_control()
        return _slice(list(self._log), limit, since)

    # --- /ble

    async def _ensure_ble(self) -> None:
        if self._ble_task is not None and not self._ble_task.done():
            return
        from websockets.asyncio.client import connect

        try:
            ws = await connect(f"{self.url}/ble", open_timeout=2, ping_interval=None, max_size=None)
        except Exception as e:
            raise TargetError(f"cannot open {self.url}/ble: {e}") from e
        self._ble = ws
        self._ble_link_up = None
        notify = {
            self.codec.char_uuid(fr.notify_ref)
            for fr in self.codec.framings.values()
            if fr.notify_ref
        }
        for char in sorted(notify):
            await ws.send(json.dumps({"op": "subscribe", "char": char}))
        self._ble_task = asyncio.get_running_loop().create_task(self._read_ble(ws))

    async def _read_ble(self, ws: Any) -> None:
        try:
            async for message in ws:
                if isinstance(message, bytes):
                    continue
                try:
                    msg = json.loads(message)
                except ValueError:
                    continue
                op = msg.get("op")
                if op == "notify" and self._collector is not None:
                    with contextlib.suppress(KeyError, ValueError):
                        self._collector.feed(msg["char"], bytes.fromhex(msg["hex"]))
                elif op == "link":
                    self._ble_link_up = bool(msg.get("up"))
                    if self._collector is not None:
                        self._collector.changed.set()
                elif op == "read" and self._read_waiter and not self._read_waiter.done():
                    self._read_waiter.set_result(bytes.fromhex(msg["hex"]))
                elif op == "error":
                    if self._read_waiter and not self._read_waiter.done():
                        self._read_waiter.set_exception(TargetError(str(msg.get("message"))))
                    if self._collector is not None:
                        self._collector.error = str(msg.get("message", "error"))
                        self._collector.changed.set()
        except Exception as e:
            log.info("/ble ended: %s", e)
        finally:
            if self._collector is not None:
                self._collector.changed.set()

    async def send_command(
        self, command: str | None, values: dict[str, Any], hex_text: str | None, wait_s: float
    ) -> dict[str, Any]:
        async with self._lock:
            plan = make_plan(self.codec, command, values, hex_text)
            await self._ensure_ble()
            if plan.read_ref:
                return await self._read(plan)
            col = Collector(self.codec, plan.command)
            self._collector = col
            try:
                payload = json.dumps(
                    {"op": "write", "char": plan.char, "hex": (plan.data or b"").hex(" ")}
                )
                try:
                    await self._ble.send(payload)
                except Exception:  # the twin closed /ble after a link drop: reconnect once
                    await self._ensure_ble()
                    await self._ble.send(payload)
                await col.wait(wait_s)
            finally:
                self._collector = None
            if col.error:
                raise TargetError(col.error)
            return col.result(plan, self._link_state())

    def _link_state(self) -> bool | None:
        if self._ble_task is not None and self._ble_task.done():
            return False
        return self._ble_link_up if self._ble_link_up is not None else self.snapshot.get("link_up")

    async def _read(self, plan: Plan) -> dict[str, Any]:
        self._read_waiter = asyncio.get_running_loop().create_future()
        try:
            await self._ble.send(json.dumps({"op": "read", "char": plan.char}))
            data = await asyncio.wait_for(self._read_waiter, 3.0)
        except TimeoutError as e:
            raise TargetError("no answer to the read") from e
        finally:
            self._read_waiter = None
        col = Collector(self.codec, plan.command)
        col.answers.append(read_answer(self.codec, plan.command or "", data, plan.char or ""))
        col.complete = True
        return col.result(plan, self._link_state())


class RealTarget(Target):
    """A real device over Bluetooth LE, or the loopback client with ``sim``. The session and
    clients are in ``moq1.device`` (imported here only when needed)."""

    kind = "real"
    simulated = False
    mode = "ble"

    def __init__(
        self,
        spec: dict[str, Any],
        address: str | None,
        sim: bool,
        capture_dir=None,
        name: str | None = None,
    ):
        self.spec = spec
        self.codec = Codec(spec)
        self.text_names = text_field_names(spec) | {"firmware", "hardware"}
        self.name_shown: Any = None
        self.sim_name = name  # loopback only: the advertised name to inject
        self.address = address
        self.sim = sim
        self.capture_dir = capture_dir
        self.client: Any = None
        self.session: Any = None
        self.notes: list[str] = []
        self.mode = "loopback" if sim else "ble"
        self._lock = asyncio.Lock()

    async def start(self) -> None:
        from moq1.device.ble import BleError
        from moq1.device.session import DEFAULT_CONNECT_TIMEOUT, DeviceSession

        if self.sim:
            from moq1.device.loopback import LoopbackBleClient

            self.client = LoopbackBleClient(self.spec, name=self.sim_name)
        else:
            from moq1.device.bleak_client import BleakBleClient

            self.client = BleakBleClient()
        self.simulated = bool(self.client.simulated)
        self.session = DeviceSession(self.client, self.spec, self.capture_dir)
        try:
            found = await self.session.connect(
                self.address, name=self.sim_name, connect_timeout=DEFAULT_CONNECT_TIMEOUT
            )
        except (BleError, ValueError) as e:
            raise TargetError(f"cannot connect: {e}") from e
        self.address = found.address
        # a device of the family shows its friendly name (stand name map), never its advertised
        # name; anything else its advertised name, marked as untrusted
        self.name_shown = found.label if found.matches else untrusted(found.name, "device")
        await self._initial_reads()

    async def _initial_reads(self, wait: float = 2.0) -> None:
        """Like ``moq1 device connect``: read firmware, hardware and battery so the first
        ``get_state`` already shows them. A command the spec lacks is skipped with a note."""
        from moq1.device.ble import BleError

        for command in ("firmware_version", "hardware_version", "battery"):
            if command not in self.codec.commands:
                self.notes.append(f"the spec has no {command} command; skipped")
                continue
            try:
                res = await self.session.request(command, {}, wait=wait)
            except (BleError, ValueError, KeyError) as e:
                self.notes.append(f"{command} failed: {e}")
                continue
            if not res.complete:
                self.notes.append(f"no {command} answer within {wait:g} s")

    async def close(self) -> None:
        if self.session is not None:
            with contextlib.suppress(Exception):
                await self.session.disconnect()

    def describe(self) -> str:
        if self.simulated:
            return "the loopback client (a simulated twin, no Bluetooth) on the real-device path"
        return f"a real device over Bluetooth LE at {self.address}"

    async def get_state(self) -> dict[str, Any]:
        connected = bool(self.session.client.is_connected)
        out: dict[str, Any] = {
            "mode": self.mode,
            "connected": connected,
            "link_up": connected,
            "address": self.address,
            "name": self.name_shown,
            "state": wrap_values(to_jsonable(self.session.state), self.text_names),
        }
        if self.notes:
            out["notes"] = list(self.notes)
        return out

    def _twin_only(self) -> TargetError:
        return TargetError("only available on the twin target")

    async def set_value(self, field: str, value: Any) -> dict[str, Any]:
        raise self._twin_only()

    async def inject_fault(self, name: str, on: bool, params: dict[str, Any]) -> dict[str, Any]:
        raise self._twin_only()

    async def play_recording(self, name: str | None, speed: float, loop: bool) -> dict[str, Any]:
        raise self._twin_only()

    async def send_command(
        self, command: str | None, values: dict[str, Any], hex_text: str | None, wait_s: float
    ) -> dict[str, Any]:
        from moq1.device.ble import BleError

        async with self._lock:
            plan = make_plan(self.codec, command, values, hex_text)
            try:
                if hex_text is None and plan.command is not None:
                    res = await self.session.request(plan.command, values or {}, wait=wait_s)
                else:
                    res = await self.session.send_raw(plan.data or b"", plan.char, wait=wait_s)
            except (BleError, ValueError, KeyError) as e:
                raise TargetError(f"{e.args[0] if e.args else e}") from e
            out: dict[str, Any] = res.to_dict()
            out["answer_shape"] = (
                answer_shape(self.codec.command(plan.command)) if plan.command else "unknown"
            )
            out["link_up"] = bool(self.session.client.is_connected)
            unknown = sorted({u for a in res.answers for u in a.unknown_fields})
            if unknown:
                out["unknown_fields"] = unknown
            if not res.complete:
                out["note"] = "no complete answer before wait_s ran out"
            return out

    async def get_packet_log(self, limit: int, since: int) -> dict[str, Any]:
        rows = []
        for i, rec in enumerate(self.session.log):
            row = {"seq": i + 1, **to_jsonable(rec)}
            if row.get("type") == "event":  # keep the same keys as packet records
                row.update(dir="event", command=row.get("event"), summary=row.get("detail"))
            row.setdefault("command", None)
            row.setdefault("dir", None)
            rows.append(row)
        return _slice(rows, limit, since)
