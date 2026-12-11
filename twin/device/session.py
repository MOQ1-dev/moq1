"""A protocol session over any ``BleClient``: encode, write, collect and decode answers, log.

Pinned interface. The MCP real target and the record and verify tools build on these names;
change them only together with their callers.

Nothing here knows a protocol byte: requests come from ``Codec.encode_request``, answers are
decoded with ``Codec.decode`` and assembled with ``moq1.core.assembler`` (multi-packet) or the
framing's reassembler (length-prefixed big data), characteristic UUIDs come from the spec.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from moq1 import __version__
from moq1.cliutil import to_jsonable
from moq1.core.assembler import Assembler, AssemblyError
from moq1.core.codec import Codec, Framing, LengthPrefixedFraming, decode_fields
from moq1.device.ble import BleClient, BleError, Found
from moq1.spec import advertising, find_root, names

log = logging.getLogger("moq1.device")

LOG_LIMIT = 5000
# a real ring took about 30 s to connect from a mac; the loopback ignores it
DEFAULT_CONNECT_TIMEOUT = 45.0
# state keys that mirror the answer of a GATT-read command, by spec command name
STATE_ALIASES = {"firmware_version": "firmware", "hardware_version": "hardware"}


def _hex(data: bytes) -> str:
    return bytes(data).hex(" ").upper()


def _listing(devices: list[Found]) -> str:
    """Address, category and rssi only: no device-supplied text, so it is safe in any output."""
    return "; ".join(
        f"{f.address} / {f.category or 'category unknown'} / rssi {f.rssi}" for f in devices
    )


def _names(devices: list[Found]) -> str:
    """The names for a person at a terminal (text mode only, see ``BleError.detail``): the
    friendly names of the stand name map, or for a device outside the family its advertised
    name; quoted, escaped and shortened, never as running text."""
    return "; ".join(
        f"{f.address}: {repr(f.label[:40]) if f.label else '(no name)'}" for f in devices
    )


@dataclass
class Answer:
    """One decoded notification (or GATT read) from the device."""

    command: str | None  # None when it does not decode; see ``note``
    kind: str | None
    values: dict[str, Any]
    hex: str
    char: str
    unknown_fields: list[str] = field(default_factory=list)
    note: str | None = None
    mono: float = 0.0  # seconds since the session started

    def summary(self) -> str:
        if self.command is None:
            return ""
        parts = []
        for k, v in self.values.items():
            if isinstance(v, set):
                v = "{" + ",".join(sorted(v)) + "}"
            elif isinstance(v, list) and len(v) > 4:
                v = f"[{len(v)} items]"
            parts.append(f"{k}={v}")
        return f"{self.command} {self.kind} {' '.join(parts)}".rstrip()

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "command": self.command,
            "kind": self.kind,
            "values": to_jsonable(self.values),
            "hex": self.hex,
            "unknown_fields": list(self.unknown_fields),
            "char": self.char,
            "mono": round(self.mono, 3),
        }
        if self.note:
            out["note"] = self.note
        return out


@dataclass
class Result:
    """What a request produced: the request bytes and the answers that belong to it."""

    command: str | None
    request_hex: str
    answers: list[Answer]
    complete: bool  # single answer received, multi-packet assembled, or no answer expected
    assembled: dict[str, Any] | None = None  # merged values of a multi-packet answer
    # unknown-confidence spec items the request itself relies on (added; defaulted)
    unknown_fields: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "command": self.command,
            "request_hex": self.request_hex,
            "answers": [a.to_dict() for a in self.answers],
            "complete": self.complete,
        }
        if self.assembled is not None:
            out["assembled"] = to_jsonable(self.assembled)
        if self.unknown_fields:
            out["request_unknown_fields"] = list(self.unknown_fields)
        return out


def _now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


class Capture:
    """Appends every packet and event to a JSONL file (format: docs/cli.md, "Capture format")."""

    def __init__(self, path: Path, device: str, address: str | None, simulated: bool):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._t0 = time.monotonic()
        self._fh = open(self.path, "a", encoding="utf-8")  # noqa: SIM115 - closed in close()
        self.header = {
            "type": "session",
            "device": device,
            "address": address,
            "simulated": simulated,
            "started": _now_iso(),
            "moq1": __version__,
        }
        self._write(self.header)

    def mono(self) -> float:
        return round(time.monotonic() - self._t0, 3)

    def _write(self, record: dict[str, Any]) -> None:
        if self._fh is None or self._fh.closed:
            return
        self._fh.write(json.dumps(to_jsonable(record)) + "\n")
        self._fh.flush()

    def packet(self, direction: str, char: str, data: bytes, decoded: Answer | None) -> dict:
        mono = self.mono()
        rec: dict[str, Any] = {
            "type": "packet",
            "t": _now_iso(),
            "mono": mono,
            "dir": direction,
            "char": char,
            "hex": _hex(data),
            "command": decoded.command if decoded else None,
            "kind": decoded.kind if decoded else None,
            "summary": decoded.summary() if decoded else "",
        }
        if decoded is not None:
            decoded.mono = mono
            if decoded.note:
                rec["note"] = decoded.note
            if decoded.unknown_fields:
                rec["unknown_fields"] = list(decoded.unknown_fields)
        self._write(rec)
        return rec

    def event(self, name: str, **detail: Any) -> dict:
        rec = {
            "type": "event",
            "t": _now_iso(),
            "mono": self.mono(),
            "event": name,
            "detail": detail,
        }
        self._write(rec)
        return rec

    def close(self) -> None:
        if self._fh is not None and not self._fh.closed:
            self._fh.close()


class _Pending:
    """The answers one request is waiting for."""

    def __init__(self, command: str | None, mode: str, assembler: Assembler | None = None) -> None:
        self.command = command  # None: collect every decoded notification
        self.mode = mode  # "first", "multi" or "all"
        self.assembler = assembler
        self.answers: list[Answer] = []
        self.complete = False
        self.assembled: dict[str, Any] | None = None
        self.event = asyncio.Event()

    def offer(self, answer: Answer, message: bytes) -> None:
        if self.command is not None and answer.command != self.command:
            return
        self.answers.append(answer)
        if self.mode == "first":
            self.complete = True
            self.event.set()
        elif self.mode == "multi" and self.assembler is not None:
            try:
                done = self.assembler.feed(message)
            except AssemblyError as e:
                answer.note = f"{answer.note}; assembly: {e}" if answer.note else f"assembly: {e}"
                return
            if done:
                self.assembled = self.assembler.result().merged
                self.complete = True
                self.event.set()


class DeviceSession:
    """One connection to one device described by a merged spec."""

    def __init__(
        self,
        client: BleClient,
        spec: dict[str, Any],
        capture_dir: Path | None = None,  # None: captures/ under the repo root
    ):
        self.client = client
        self.spec = spec
        self.codec = Codec(spec)
        self.device_id: str = spec.get("id", "unknown")
        self.simulated = client.simulated
        self.capture_dir = Path(capture_dir) if capture_dir is not None else None
        self.capture_path: Path | None = None
        self.log: list[dict[str, Any]] = []
        self.state: dict[str, Any] = {"connected": False}
        self._capture: Capture | None = None
        self._callbacks: list[Callable[[Answer], None]] = []
        self._pending: _Pending | None = None
        self._lock = asyncio.Lock()
        self._reassemblers: dict[str, Any] = {}
        self._notify_framings: dict[str, list[Framing]] = {}
        for fr in self.codec.framings.values():
            if fr.notify_ref:
                self._notify_framings.setdefault(self.codec.notify_uuid(fr), []).append(fr)
        self.service_uuid = self._main_service_uuid()

    # --- spec helpers

    def _main_service_uuid(self) -> str | None:
        """The service of the default framing's write characteristic (what the band advertises)."""
        ref = self.codec.framings[self.codec.default_framing].write_ref
        if not ref or ref not in self.codec.chars:
            return None
        service = self.codec.chars[ref].service
        for svc in (self.spec.get("gatt") or {}).get("services") or []:
            if svc["name"] == service:
                return str(svc["uuid"]).lower()
        return None

    def _known(self, command: str) -> dict[str, Any]:
        if command not in self.codec.commands:
            known = ", ".join(sorted(self.codec.commands))
            raise ValueError(f"unknown command {command!r}; known commands: {known}")
        return self.codec.commands[command]

    # --- recording

    def _keep(self, rec: dict[str, Any]) -> dict[str, Any]:
        self.log.append(rec)
        if len(self.log) > LOG_LIMIT:
            del self.log[: len(self.log) - LOG_LIMIT]
        return rec

    def _packet(self, direction: str, char: str, data: bytes, decoded: Answer | None) -> None:
        if self._capture is not None:
            self._keep(self._capture.packet(direction, char, data, decoded))

    def _event(self, name: str, **detail: Any) -> None:
        if self._capture is not None:
            self._keep(self._capture.event(name, **detail))

    def _open_capture(self, address: str | None) -> None:
        if self._capture is not None:
            self._capture.close()
        directory = self.capture_dir or (find_root() / "captures")
        stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
        base = f"{stamp}-{self.device_id}{'-sim' if self.simulated else ''}"
        path = directory / f"{base}.jsonl"
        n = 1
        while path.exists():
            path = directory / f"{base}-{n}.jsonl"
            n += 1
        self._capture = Capture(path, self.device_id, address, self.simulated)
        self.capture_path = path
        self._keep(self._capture.header)

    # --- connection

    async def scan(self, timeout: float = 5.0, all_devices: bool = False) -> list[Found]:
        """Scan, then mark every advertisement against the spec's discovery rules: ``matches``,
        ``matched_by`` and ``category`` (band or ring) come from ``advertising.classify``."""
        found = await self.client.scan(timeout, self.service_uuid)
        for f in found:
            self._classify(f)
        mine = self.spec.get("category")
        if not any(f.matches and f.category in (None, mine) for f in found):
            # nothing advertising fits this session (a ring nearby does not count for a band): a
            # band the host already holds connected does not advertise
            held = await self.client.find_held(self.service_uuid)
            for f in held:
                self._classify(f)
            found = [*found, *held]
        return found if all_devices else [f for f in found if f.matches]

    def _classify(self, f: Found) -> None:
        hit = advertising.classify(self.spec, f.service_uuids, f.manufacturer_data)
        f.matches = hit is not None
        f.matched_by = list(hit.by) if hit else []
        f.category = hit.category if hit else None

    async def find(
        self, timeout: float, address: str | None = None, name: str | None = None
    ) -> Found:
        """The device ``--address`` or ``--name`` names, in ONE scan that stops at the first
        sighting (``BleClient.find``); ``connect`` then goes through it at once. It is quick and
        needs no selection scan, because the selector already says which device."""
        listed = names.listed_category(name) if address is None else None
        mine = self.spec.get("category")
        if listed is not None and mine is not None and listed != mine:
            # a ring's friendly name with the band's spec (the default) would talk band to a ring
            raise BleError(
                f"{name.strip()!r} is a {listed}, but this session uses the {mine} spec: "
                f"add --device {listed}-qc-01"
            )

        def wanted(f: Found) -> bool:
            if address is not None:
                return f.address.lower() == address.lower()
            self._classify(f)
            if f.matches:  # the advertised name, the friendly name or the 4-hex suffix
                return names.selects(name, f.name, f.category)
            return (f.name or "").lower() == (name or "").lower()

        found = await self.client.find(wanted, timeout, self.service_uuid)
        if found is None:
            found = next(
                (f for f in await self.client.find_held(self.service_uuid) if wanted(f)), None
            )
        if found is None:
            if address is not None:
                raise BleError(
                    f"address {address} was not seen in the scan just made (on macOS the "
                    "identifier changes between scans). Use --name with a friendly name such as "
                    "'moq1 ring 1', or scan again (docs/real-device.md)."
                )
            raise BleError(
                f"no device named {name!r} was seen in the scan just made. Check the name "
                "with `moq1 device scan` (docs/real-device.md)."
            )
        self._classify(found)
        return found

    def select(self, scanned: list[Found]) -> Found:
        """Pick the one device of a scan that fits this session's device (the category of the
        spec; a match with no category in its advertisement counts). Several: an error."""
        mine = self.spec.get("category")
        candidates = [f for f in scanned if f.matches and f.category in (None, mine)]
        if not candidates:
            what = f"a {mine}" if mine else "a device of this platform"
            raise BleError(
                f"no device that looks like {what} was found (manufacturer data or the 16-bit "
                "service from the spec's advertising section). Is it charged, close, and not "
                "connected to a phone app? Try `moq1 device scan --all` to see everything nearby "
                "(docs/real-device.md)."
            )
        if len(candidates) > 1:
            example = f"moq1 {mine or 'band'} 1"
            raise BleError(
                f"{len(candidates)} devices could be the {mine or 'device'}: "
                + _listing(candidates)
                + f". Pick one with --name (a friendly name such as '{example}') "
                "or --address; "
                "`moq1 device scan --json` shows the names.",
                detail="names: " + _names(candidates),
            )
        return candidates[0]

    async def connect(
        self,
        address: str | None = None,
        timeout: float = 10.0,
        name: str | None = None,
        connect_timeout: float | None = None,
    ) -> Found:
        """Scan fresh, pick a device, connect through that scan's device, subscribe to every
        notify characteristic in the spec. With ``address`` or ``name``: one scan that finds that
        device (``find``). Without: a selection scan that must see every match, see ``select``.

        ``timeout`` is the scan time; ``connect_timeout`` (default: the same) is the connect
        itself, which on a real ring took about 30 s from a mac."""
        if address is not None and name is not None:
            raise ValueError("give --address or --name, not both")
        if connect_timeout is None:
            connect_timeout = timeout
        selector = address is not None or name is not None
        if selector:
            target = await self.find(timeout, address, name)
        else:
            target = self.select(await self.scan(timeout, all_devices=True))
        self._open_capture(target.address)
        self.client.on_disconnect(self._on_disconnect)
        self._reassemblers.clear()
        try:
            await self.client.connect(target, connect_timeout)
            for ch in self.codec.chars.values():
                if ch.role == "notify":
                    await self.client.start_notify(ch.uuid, self._on_notify)
        except Exception as e:
            self._event("connect_failed", address=target.address, error=str(e))
            try:
                await self.client.disconnect()
            except Exception:
                log.debug("disconnect after a failed connect also failed", exc_info=True)
            raise
        self.state["connected"] = True
        self._event("connected", address=target.address)
        return target

    async def disconnect(self) -> None:
        if self.state.get("connected"):
            self.state["connected"] = False
            self._event("disconnected", reason="requested")
        self._reassemblers.clear()
        await self.client.disconnect()

    def _on_disconnect(self, reason: str) -> None:
        self.state["connected"] = False
        self._reassemblers.clear()
        self._event("disconnected", reason=reason)
        if self._pending is not None:
            self._pending.event.set()  # stop waiting; the result is incomplete

    def _need_connected(self) -> None:
        if not self.state.get("connected") or not self.client.is_connected:
            raise BleError("not connected")

    # --- incoming

    def on_answer(self, callback: Callable[[Answer], None]) -> None:
        """Called for every decoded notification, including streams and device reports."""
        self._callbacks.append(callback)

    def _framing_for(self, char: str, data: bytes) -> Framing | None:
        candidates = self._notify_framings.get(char, [])
        if len(candidates) > 1:
            for fr in candidates:
                try:
                    fr.check(data)
                except Exception:
                    continue
                return fr
        return candidates[0] if candidates else None

    def _decode(self, message: bytes, char: str, fr: Framing) -> Answer:
        try:
            d = self.codec.decode(message, "response", framing=fr.name)
        except Exception as e:  # undecodable packets are captured, never raised
            return Answer(None, None, {}, _hex(message), char, note=f"cannot decode: {e}")
        return Answer(
            d.command,
            d.kind,
            d.values,
            _hex(message),
            char,
            unknown_fields=list(d.unknown_fields),
            note="; ".join(d.warnings) or None,
        )

    def _on_notify(self, char: str, data: bytes) -> None:
        char, data = char.lower(), bytes(data)
        fr = self._framing_for(char, data)
        if fr is None:
            note = "notification on a characteristic no framing in the spec uses"
            self._deliver(Answer(None, None, {}, _hex(data), char, note=note), data, data)
        elif isinstance(fr, LengthPrefixedFraming):
            ra = self._reassemblers.setdefault(fr.name, fr.reassembler())
            messages = ra.feed(data)
            if not messages:
                note = (
                    f"buffered: {ra.pending} byte(s) of a longer {fr.name} message"
                    if ra.pending
                    else "no magic byte in this chunk"
                )
                self._deliver(Answer(None, None, {}, _hex(data), char, note=note), data, data)
            for i, msg in enumerate(messages):
                ans = self._decode(msg, char, fr)
                if i == 0 and msg != data:
                    done = f"message of {len(msg)} bytes completed"
                    ans.note = f"{ans.note}; {done}" if ans.note else done
                self._deliver(ans, data if i == 0 else msg, msg)
        else:
            self._deliver(self._decode(data, char, fr), data, data)

    def _deliver(self, answer: Answer, wire: bytes, message: bytes, direction: str = "notify"):
        """Capture one packet; if it decoded: store it, offer it to the request, notify."""
        decoded = answer.command is not None
        if decoded and self._pending is not None:
            self._pending.offer(answer, message)
        self._packet(direction, answer.char, wire, answer)
        if not decoded:
            return
        self.state[answer.command] = answer.values
        for cb in list(self._callbacks):
            try:
                cb(answer)
            except Exception:
                log.exception("on_answer callback failed")

    # --- requests

    async def request(
        self,
        command: str,
        values: dict[str, Any] | None = None,
        wait: float = 2.0,
        *,
        command_id: int | None = None,
        check_ranges: bool = True,
    ) -> Result:
        """Encode ``command`` from the spec, write it, return its answers (early when complete).

        ``command_id`` and ``check_ranges`` are for probes (see ``Codec.encode_request``)."""
        cmd = self._known(command)
        self._need_connected()
        async with self._lock:
            if cmd.get("transport") == "gatt-read":
                return await self._read_command(cmd)
            data = self.codec.encode_request(
                command, values, command_id=command_id, check_ranges=check_ranges
            )
            fr = self.codec.framing_of(command)
            char = self.codec.char_uuid(fr.write_ref)  # type: ignore[arg-type]
            resp = cmd.get("response") or {}
            req_answer = self._request_answer(data, char, fr)
            result = Result(
                command, _hex(data), [], False, unknown_fields=req_answer.unknown_fields
            )
            pending: _Pending | None = None
            if not resp.get("none"):
                pending = self._make_pending(command, resp, fr)
                self._pending = pending
            try:
                self._packet("write", char, data, req_answer)
                await self._write(char, data)
                if pending is None:
                    result.complete = True  # no answer expected
                    return result
                await self._wait(pending, wait)
            finally:
                self._pending = None
            result.answers = pending.answers
            result.assembled = pending.assembled
            result.complete = pending.complete or (pending.mode == "all" and bool(pending.answers))
            if not result.complete and not self.state.get("connected"):
                raise BleError("link lost during request")
            if pending.assembled is not None:
                self.state[command] = pending.assembled
            return result

    async def _write(self, char: str, data: bytes) -> None:
        try:
            await self.client.write(char, data)
        except Exception as e:
            self._event("write_failed", char=char, hex=_hex(data), error=str(e))
            raise

    def _make_pending(self, command: str, resp: dict[str, Any], fr: Framing) -> _Pending:
        if resp.get("multi_packet") and resp.get("packets"):
            try:
                return _Pending(command, "multi", Assembler(self.codec, command, fr.name))
            except AssemblyError as e:
                log.warning("%s: cannot assemble (%s); collecting every answer instead", command, e)
                return _Pending(command, "all")
        if resp.get("stream"):
            return _Pending(command, "all")  # keeps coming: collect for the whole wait
        return _Pending(command, "first")

    def _request_answer(self, data: bytes, char: str, fr: Framing | None) -> Answer:
        try:
            d = self.codec.decode(data, "request", framing=fr.name if fr else None)
        except Exception as e:
            return Answer(None, None, {}, _hex(data), char, note=f"request not decoded: {e}")
        return Answer(
            d.command,
            d.kind,
            d.values,
            _hex(data),
            char,
            unknown_fields=list(d.unknown_fields),
            note="; ".join(d.warnings) or None,
        )

    async def _wait(self, pending: _Pending, wait: float) -> None:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(pending.event.wait(), max(wait, 0.0))

    async def _read_command(self, cmd: dict[str, Any]) -> Result:
        """A ``transport: gatt-read`` command: read its characteristic, decode the spec fields."""
        name = cmd["name"]
        uuid = self.codec.char_uuid(cmd["characteristic"])
        data = await self.client.read(uuid)
        fields = (cmd.get("response") or {}).get("fields", [])
        order = self.codec.framings[self.codec.default_framing].byte_order
        unknown = self.codec.unknown_fields(cmd, "response", None)
        try:
            values = decode_fields(fields, data, order, len(data))
            answer = Answer(name, "response", values, _hex(data), uuid, unknown_fields=unknown)
        except Exception as e:
            answer = Answer(None, None, {}, _hex(data), uuid, note=f"cannot decode read: {e}")
        self._packet("read", uuid, data, answer)
        if answer.command is not None:
            self.state[name] = answer.values
            alias = STATE_ALIASES.get(name)
            if alias and answer.values:
                self.state[alias] = next(iter(answer.values.values()))
            for cb in list(self._callbacks):
                try:
                    cb(answer)
                except Exception:
                    log.exception("on_answer callback failed")
        return Result(name, "", [answer], answer.command is not None)

    async def send_raw(
        self, data: bytes, char_uuid: str | None = None, wait: float = 2.0
    ) -> Result:
        """Write raw bytes (default: the default framing's write characteristic)."""
        self._need_connected()
        data = bytes(data)
        if char_uuid is None:
            ref = self.codec.framings[self.codec.default_framing].write_ref
            char_uuid = self.codec.char_uuid(ref)  # type: ignore[arg-type]
        char_uuid = char_uuid.lower()
        async with self._lock:
            req_answer = self._request_answer(
                data, char_uuid, self.codec.framing_for_write(char_uuid)
            )
            pending = _Pending(None, "all")
            self._pending = pending
            try:
                self._packet("write", char_uuid, data, req_answer)
                await self._write(char_uuid, data)
                await self._wait(pending, wait)
            finally:
                self._pending = None
        return Result(
            req_answer.command,
            _hex(data),
            pending.answers,
            bool(pending.answers),
            unknown_fields=req_answer.unknown_fields,
        )

    async def read_char(self, ref: str) -> bytes:
        """GATT read by spec reference ``service.characteristic``."""
        self._need_connected()
        if ref not in self.codec.chars:
            raise ValueError(
                f"unknown characteristic {ref!r}; known: {', '.join(sorted(self.codec.chars))}"
            )
        uuid = self.codec.char_uuid(ref)
        data = await self.client.read(uuid)
        self._packet(
            "read", uuid, data, Answer(None, None, {}, _hex(data), uuid, note=f"read of {ref}")
        )
        return data

    async def __aenter__(self) -> DeviceSession:
        return self

    async def __aexit__(self, *exc: object) -> None:
        try:
            await self.disconnect()
        except BleError:
            log.debug("disconnect failed while closing the session", exc_info=True)
        finally:
            if self._capture is not None:
                self._capture.close()
