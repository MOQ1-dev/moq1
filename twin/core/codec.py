"""Spec-driven packet codec.

Everything here is derived from the spec dict: command ids, field offsets, consts, packet-kind
match values, checksum rules, characteristic UUIDs. Framing is pluggable: ``fixed`` is
implemented; ``length-prefixed`` has its interface and raises ``NotImplementedError`` until the
big-data spec is merged (implemented in the codec and the transports).

Field values (what handlers and callers see):
- ints for u8..i32 (times ``scale`` when the field has one), bcd (decimal value), u8 enums
  that are not in ``values``;
- ``bool`` for ``bool``;
- the enum NAME (``str``) for ``enum`` when the byte is in ``values``, else the raw int;
- ``set[str]`` of bit names for ``flags`` (an unnamed set bit shows as ``bitN``);
- ``bytes`` / ``str`` / ``list`` / ``list[dict]`` for bytes / utf8 / array / records.
"""

from __future__ import annotations

import logging
import re
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

log = logging.getLogger("moq1.codec")

# Off only inside ``Codec.encode_request(..., check_ranges=False)``: a probe that must send an
# out-of-range value on purpose (to see how the band answers a request the spec forbids).
_CHECK_RANGES: ContextVar[bool] = ContextVar("moq1_check_ranges", default=True)

INT_TYPES: dict[str, tuple[int, bool]] = {
    "u8": (1, False),
    "u16": (2, False),
    "u24": (3, False),
    "u32": (4, False),
    "i8": (1, True),
    "i16": (2, True),
    "i32": (4, True),
}
ONE_BYTE_TYPES = ("bcd", "bool", "enum", "flags")


class CodecError(ValueError):
    """A packet or value cannot be encoded or decoded against the spec."""


class FramingError(CodecError):
    """Wrong length or bad checksum."""


class UnknownCommand(CodecError):
    """No command in the spec matches the command byte (and subcommand)."""


# ----------------------------------------------------------------------------- checksum


def crc16_modbus(data: bytes) -> int:
    """CRC-16/MODBUS: initial value 0xFFFF, reflected polynomial 0xA001, no final XOR."""
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def checksum(data: bytes, algorithm: str, covers: tuple[int, int] = (0, 0)) -> int | None:
    """Checksum of the covered bytes (inclusive range); ``None`` if the algorithm is unknown.

    ``crc16-modbus`` covers all of ``data`` (the caller passes the payload) and ignores
    ``covers``."""
    first, last = covers
    if algorithm == "sum8":
        return sum(data[first : last + 1]) & 0xFF
    if algorithm == "crc16-modbus":
        return crc16_modbus(data)
    return None


# ----------------------------------------------------------------------------- framings


class Framing:
    """Interface every framing implements."""

    kind = "abstract"

    def __init__(self, name: str, spec: dict[str, Any]):
        self.name = name
        self.spec = spec
        self.write_ref: str | None = spec.get("write")
        self.notify_ref: str | None = spec.get("notify")
        self.byte_order: str = spec.get("byte_order", "little")

    def blank(self, command_id: int) -> bytearray:
        raise NotImplementedError

    def seal(self, buf: bytearray) -> bytes:
        raise NotImplementedError

    def check(self, data: bytes) -> None:
        raise NotImplementedError

    def command_of(self, data: bytes) -> int:
        raise NotImplementedError

    def payload_limit(self) -> int | None:
        """Highest usable byte index + 1 for fields, or None when unbounded."""
        return None

    def end_of_payload(self, data: bytes) -> int:
        return len(data)

    def body(self, data: bytes) -> bytes:
        """The part field offsets count from (the whole packet for fixed framing)."""
        return data

    def unknown_fields(self) -> list[str]:
        return []


class FixedFraming(Framing):
    """Fixed-size packets: command byte, payload, checksum, zero padding."""

    kind = "fixed"

    def __init__(self, name: str, spec: dict[str, Any]):
        super().__init__(name, spec)
        self.length: int = spec["packet_length"]
        self.command_offset: int = spec.get("command_offset", 0)
        payload = spec.get("payload", {})
        self.payload_offset: int = payload.get("offset", 1)
        self.payload_length: int = payload.get("length", self.length - 2)
        self.padding: int = spec.get("padding", 0)
        cs = spec.get("checksum") or {}
        self.checksum_algorithm: str = cs.get("algorithm", "unknown")
        self.checksum_offset: int | None = cs.get("offset")
        covers = cs.get("covers")
        if not isinstance(covers, list):
            covers = [0, 0]
        self.checksum_covers: tuple[int, int] = (covers[0], covers[1])
        self.checksum_known = (
            self.checksum_algorithm != "unknown" and self.checksum_offset is not None
        )

    def blank(self, command_id: int) -> bytearray:
        buf = bytearray([self.padding]) * self.length
        buf[self.command_offset] = command_id
        return buf

    def compute_checksum(self, data: bytes) -> int | None:
        return checksum(data, self.checksum_algorithm, self.checksum_covers)

    def seal(self, buf: bytearray) -> bytes:
        if self.checksum_known:
            value = self.compute_checksum(bytes(buf))
            if value is not None:
                buf[self.checksum_offset] = value  # type: ignore[index]
        return bytes(buf)

    def check(self, data: bytes) -> None:
        if len(data) != self.length:
            raise FramingError(f"wrong length: {len(data)} bytes, expected {self.length}")
        if self.checksum_known:
            expected = self.compute_checksum(data)
            actual = data[self.checksum_offset]  # type: ignore[index]
            if expected != actual:
                raise FramingError(f"bad checksum: got {actual:#04x}, expected {expected:#04x}")

    def command_of(self, data: bytes) -> int:
        return data[self.command_offset]

    def payload_limit(self) -> int:
        return self.payload_offset + self.payload_length

    def end_of_payload(self, data: bytes) -> int:
        return self.payload_limit()


class Reassembler:
    """Joins notification/write chunks into complete length-prefixed messages."""

    MAX_PAYLOAD = 4096  # a declared length above this is treated as garbage and resynced

    def __init__(self, framing: LengthPrefixedFraming, max_payload: int | None = None):
        self.framing = framing
        self.max_payload = max_payload or self.MAX_PAYLOAD
        self.buf = bytearray()
        self.dropped = 0  # headers rejected for an absurd declared length

    def reset(self) -> None:
        self.buf.clear()

    @property
    def pending(self) -> int:
        return len(self.buf)

    def feed(self, chunk: bytes) -> list[bytes]:
        """Append a chunk; return every message that is now complete (bytes before a magic
        byte are dropped)."""
        fr = self.framing
        self.buf += chunk
        out: list[bytes] = []
        while True:
            while self.buf and self.buf[0] != fr.magic:
                del self.buf[0]
            if len(self.buf) < fr.header_length:
                break
            declared = fr.payload_length(bytes(self.buf))
            if declared > self.max_payload:
                self.dropped += 1
                log.warning(
                    "dropping a header declaring %d payload bytes (cap %d)",
                    declared,
                    self.max_payload,
                )
                del self.buf[0]  # resync on the next magic byte
                continue
            total = fr.header_length + declared
            if len(self.buf) < total:
                break
            out.append(bytes(self.buf[:total]))
            del self.buf[:total]
        return out


class LengthPrefixedFraming(Framing):
    """Variable-size messages split over several notifications (big-data channel).

    Layout from the spec: ``header`` (a list of fields: magic, data id, length, check, ...),
    ``header_length`` bytes long, then the payload. Command field offsets count from the start
    of the payload. The command id is the magic byte; a ``subcommand`` offset counts from the
    start of the whole message (the header's data id). When the spec's checksum is
    ``crc16-modbus`` the named header field holds the CRC of the payload; when the algorithm is
    ``unknown`` the check field is written as zero. A wrong check is never rejected on decode
    (``check_warning`` reports it): the vendor app does not verify it either.
    """

    kind = "length-prefixed"

    def __init__(self, name: str, spec: dict[str, Any]):
        super().__init__(name, spec)
        self.magic: int = spec["magic"]
        self.header: list[dict[str, Any]] = spec.get("header", [])
        self.length_field: str = spec.get("length_field", "length")
        self.header_length: int = spec.get("header_length", 0)
        self._hf = {f["name"]: f for f in self.header}
        cs = spec.get("checksum") or {}
        self.checksum_algorithm: str = cs.get("algorithm", "unknown")
        self.checksum_field: str | None = cs.get("field")
        self.checksum_known = (
            self.checksum_algorithm != "unknown"
            and self.checksum_field in self._hf
            and checksum(b"", self.checksum_algorithm) is not None
        )

    def check_warning(self, data: bytes) -> str | None:
        """Describe a check field that differs from the CRC of the payload, else ``None``."""
        if not self.checksum_known:
            return None
        f = self._hf[self.checksum_field]  # type: ignore[index]
        got = int(_decode_scalar(f["type"], f, data, f["offset"], self.byte_order))
        want = checksum(data[self.header_length :], self.checksum_algorithm)
        if got == want:
            return None
        return (
            f"{self.checksum_field}={got:#06x} differs from {self.checksum_algorithm} "
            f"{want:#06x} of the payload (accepted)"
        )

    def _field(self, name: str) -> dict[str, Any]:
        return self._hf[name]

    def payload_length(self, data: bytes) -> int:
        f = self._field(self.length_field)
        return int(_decode_scalar(f["type"], f, data, f["offset"], self.byte_order))

    def reassembler(self, max_payload: int | None = None) -> Reassembler:
        return Reassembler(self, max_payload)

    def blank(self, command_id: int) -> bytearray:
        return bytearray()  # the payload; ``frame`` adds the header

    def frame(self, command_id: int, data_id: int, payload: bytes) -> bytes:
        hdr = bytearray(self.header_length)
        values = {"magic": command_id, "data_id": data_id, self.length_field: len(payload)}
        if self.checksum_known:
            values[self.checksum_field] = checksum(  # type: ignore[index]
                bytes(payload), self.checksum_algorithm
            )
        elif "check" in self._hf:
            values["check"] = 0  # algorithm unknown in the spec: written as zero
        _encode_fields_into(
            [f for f in self.header if f["name"] in values], values, hdr, self.byte_order, 0, None
        )
        return bytes(hdr) + bytes(payload)

    def seal(self, buf: bytearray) -> bytes:
        raise NotImplementedError("use frame(command_id, data_id, payload) for length-prefixed")

    def check(self, data: bytes) -> None:
        if len(data) < self.header_length:
            raise FramingError(
                f"wrong length: {len(data)} bytes, header needs {self.header_length}"
            )
        if data[0] != self.magic:
            raise FramingError(f"bad magic: {data[0]:#04x}")
        want = self.header_length + self.payload_length(data)
        if len(data) != want:
            raise FramingError(f"wrong length: {len(data)} bytes, header says {want}")

    def command_of(self, data: bytes) -> int:
        return data[0]

    def body(self, data: bytes) -> bytes:
        return data[self.header_length :]

    def unknown_fields(self) -> list[str]:
        """Header fields (and the check) that are ``confidence: unknown``: every message relies
        on them."""
        return [f"{self.name}.{f['name']}" for f in self.header if f.get("confidence") == "unknown"]


def make_framing(name: str, spec: dict[str, Any]) -> Framing:
    kind = spec.get("kind")
    if kind == "fixed":
        return FixedFraming(name, spec)
    if kind == "length-prefixed":
        return LengthPrefixedFraming(name, spec)
    raise CodecError(f"framing {name!r}: unknown kind {kind!r}")


# ----------------------------------------------------------------------------- field codec


def _enum_map(f: dict[str, Any]) -> dict[int, str]:
    return {int(k): str(v) for k, v in (f.get("values") or {}).items()}


def _flag_map(f: dict[str, Any]) -> dict[int, str]:
    return {int(k): str(v) for k, v in (f.get("bits") or {}).items()}


def scalar_size(t: str) -> int:
    if t in INT_TYPES:
        return INT_TYPES[t][0]
    if t in ONE_BYTE_TYPES:
        return 1
    raise CodecError(f"type {t!r} is not a scalar type")


def _order(f: dict[str, Any], default: str) -> str:
    return f.get("endian", default)


def _decode_scalar(t: str, f: dict[str, Any], data: bytes, off: int, order: str) -> Any:
    size = scalar_size(t)
    if off + size > len(data):
        raise CodecError(f"field {f.get('name')!r} at {off} runs past the end of the packet")
    chunk = data[off : off + size]
    if t in INT_TYPES:
        return int.from_bytes(chunk, order, signed=INT_TYPES[t][1])  # type: ignore[arg-type]
    b = chunk[0]
    if t == "bcd":
        hi, lo = b >> 4, b & 0x0F
        if hi > 9 or lo > 9:
            raise CodecError(f"field {f.get('name')!r}: {b:#04x} is not valid BCD")
        return hi * 10 + lo
    if t == "bool":
        return b != 0
    if t == "enum":
        return _enum_map(f).get(b, b)
    if t == "flags":
        bits = _flag_map(f)
        return {bits.get(i, f"bit{i}") for i in range(8) if b & (1 << i)}
    raise CodecError(f"unsupported scalar type {t!r}")


def _encode_scalar(t: str, f: dict[str, Any], value: Any, order: str) -> bytes:
    name = f.get("name")
    size = scalar_size(t)
    if t in INT_TYPES:
        signed = INT_TYPES[t][1]
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise CodecError(f"field {name!r}: expected a number, got {value!r}")
        try:
            return int(value).to_bytes(size, order, signed=signed)  # type: ignore[arg-type]
        except OverflowError as e:
            raise CodecError(f"field {name!r}: {value} does not fit {t}") from e
    if t == "bcd":
        if not isinstance(value, int) or not 0 <= value <= 99:
            raise CodecError(f"field {name!r}: {value!r} is not a BCD value (0-99)")
        return bytes([((value // 10) << 4) | (value % 10)])
    if t == "bool":
        return bytes([1 if value else 0])
    if t == "enum":
        if isinstance(value, str):
            rev = {v: k for k, v in _enum_map(f).items()}
            if value not in rev:
                raise CodecError(f"field {name!r}: {value!r} is not one of {sorted(rev)}")
            return bytes([rev[value]])
        if isinstance(value, int) and 0 <= value <= 255:
            return bytes([value])
        raise CodecError(f"field {name!r}: bad enum value {value!r}")
    if t == "flags":
        rev = {v: k for k, v in _flag_map(f).items()}
        b = 0
        for n in value:
            if n in rev:
                b |= 1 << rev[n]
            elif isinstance(n, str) and n.startswith("bit") and n[3:].isdigit():
                b |= 1 << int(n[3:])
            else:
                raise CodecError(f"field {name!r}: unknown flag {n!r}")
        return bytes([b])
    raise CodecError(f"unsupported scalar type {t!r}")


def _check_range(f: dict[str, Any], value: Any) -> None:
    if not _CHECK_RANGES.get():
        return
    rng = f.get("range")
    is_number = isinstance(value, int | float) and not isinstance(value, bool)
    if rng and is_number and not rng[0] <= value <= rng[1]:
        raise CodecError(f"field {f['name']!r}: {value} outside range {rng}")


def decode_fields(
    fields: list[dict[str, Any]],
    data: bytes,
    order: str,
    end: int,
    base: int = 0,
    lenient: bool = False,
) -> dict[str, Any]:
    """Decode every field of a layout from ``data`` (offsets relative to ``base``)."""
    out: dict[str, Any] = {}
    for f in fields:
        if lenient and base + f["offset"] >= len(data):
            continue  # a short request: the missing field is left out
        out[f["name"]] = _decode_field(f, data, order, end, base, out)
    return out


def _decode_field(
    f: dict[str, Any], data: bytes, order: str, end: int, base: int, ctx: dict[str, Any]
) -> Any:
    t = f["type"]
    off = base + f["offset"]
    order = _order(f, order)
    if t in INT_TYPES or t in ONE_BYTE_TYPES:
        value = _decode_scalar(t, f, data, off, order)
        if "scale" in f and t in INT_TYPES:
            value = value * f["scale"]
        return value
    if t in ("bytes", "utf8"):
        length = f.get("length", end - off)
        if off + length > len(data):
            raise CodecError(f"field {f['name']!r} runs past the end of the packet")
        raw = bytes(data[off : off + length])
        if t == "bytes":
            return raw
        return raw.rstrip(b"\x00").decode("utf-8", errors="replace")
    if t == "array":
        count = f["count"] if "count" in f else ctx[f["count_from"]]
        item = f["item"]
        size = scalar_size(item)
        return [_decode_scalar(item, f, data, off + i * size, order) for i in range(int(count))]
    if t == "records":
        return _decode_records(f, data, order, end, off, ctx)
    raise CodecError(f"field {f['name']!r}: unknown type {t!r}")


def _record_count(f: dict[str, Any], ctx: dict[str, Any], size: int | None, room: int) -> int:
    """Number of records: ``count``, ``count_from``, ``length_from`` (+adjust) or to the end."""
    if "count" in f:
        return int(f["count"])
    if "count_from" in f:
        return int(ctx[f["count_from"]])
    if "length_from" in f:
        room = int(ctx[f["length_from"]]) + int(f.get("length_adjust", 0))
    return max(0, room // size) if size else 0


def _decode_records(
    f: dict[str, Any], data: bytes, order: str, end: int, off: int, ctx: dict[str, Any]
) -> list[dict[str, Any]]:
    """Repeating group. Size per record: ``record_size``, or ``record_size_from`` (a field of the
    record itself, or of the enclosing layout) plus ``record_size_adjust``."""
    fixed = int(f["record_size"]) if "record_size" in f else None
    n = _record_count(f, ctx, fixed, end - off)
    out: list[dict[str, Any]] = []
    pos = off
    for _ in range(n):
        if fixed is not None:
            size = fixed
        else:
            src = f["record_size_from"]
            sub = next((x for x in f["fields"] if x["name"] == src), None)
            raw = _decode_field(sub, data, order, end, pos, {}) if sub else ctx[src]
            size = int(raw) + int(f.get("record_size_adjust", 0))
        out.append(decode_fields(f["fields"], data, order, end, pos))
        pos += size
    return out


def _encode_records(
    f: dict[str, Any], value: list[dict[str, Any]], order: str, ctx: dict[str, Any]
) -> bytes:
    out = bytearray()
    pos = 0
    for rec in value:
        if "record_size" in f:
            size = int(f["record_size"])
        else:
            src = f["record_size_from"]
            size = int(rec.get(src, ctx.get(src, 0))) + int(f.get("record_size_adjust", 0))
        if len(out) < pos + size:
            out.extend(bytes(pos + size - len(out)))
        _encode_fields_into(f["fields"], rec, out, order, pos, None)
        pos += size
    return bytes(out)


def _field_bytes(f: dict[str, Any], value: Any, order: str, ctx: dict[str, Any]) -> bytes:
    t = f["type"]
    order = _order(f, order)
    _check_range(f, value)
    if t in INT_TYPES or t in ONE_BYTE_TYPES:
        if "scale" in f and t in INT_TYPES:
            value = round(value / f["scale"])
        return _encode_scalar(t, f, value, order)
    if t == "bytes":
        raw = bytes(value)
    elif t == "utf8":
        raw = str(value).encode("utf-8")
    elif t == "array":
        count = f["count"] if "count" in f else ctx.get(f["count_from"], len(value))
        if len(value) != int(count):
            raise CodecError(f"field {f['name']!r}: needs {count} items, got {len(value)}")
        return b"".join(_encode_scalar(f["item"], f, v, order) for v in value)
    elif t == "records":
        return _encode_records(f, value, order, ctx)
    else:
        raise CodecError(f"field {f['name']!r}: unknown type {t!r}")
    if "length" in f:
        if len(raw) > f["length"]:
            raise CodecError(f"field {f['name']!r}: {len(raw)} bytes exceed length {f['length']}")
        raw = raw.ljust(f["length"], b"\x00")
    return raw


def _encode_fields_into(
    fields: list[dict[str, Any]],
    values: dict[str, Any],
    buf: bytearray,
    order: str,
    base: int,
    limit: int | None,
) -> None:
    names = {f["name"] for f in fields}
    extra = set(values) - names
    if extra:
        raise CodecError(f"unknown field(s) {sorted(extra)}; layout has {sorted(names)}")
    ctx = dict(values)
    for f in fields:  # fill count fields of arrays/records from the data when absent
        src = f.get("count_from")
        if src and src not in ctx and f["name"] in values:
            ctx[src] = len(values[f["name"]])
    for f in fields:
        name = f["name"]
        if name in values:
            v = values[name]
        elif "const" in f:
            v = f["const"]
        elif name in ctx:
            v = ctx[name]
        else:
            continue
        raw = _field_bytes(f, v, order, ctx)
        off = base + f["offset"]
        if limit is not None and off + len(raw) > limit:
            raise CodecError(
                f"field {name!r} does not fit in the payload (ends at {off + len(raw)})"
            )
        if off + len(raw) > len(buf):
            buf.extend(bytes(off + len(raw) - len(buf)))
        buf[off : off + len(raw)] = raw


# ----------------------------------------------------------------------------- results


@dataclass
class Decoded:
    """A decoded packet."""

    command: str
    kind: str  # "request", "response" or the packet kind name of a multi-packet answer
    values: dict[str, Any]
    unknown_fields: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    raw: bytes = b""

    def summary(self) -> str:
        parts = []
        for k, v in self.values.items():
            if isinstance(v, set):
                v = "{" + ",".join(sorted(v)) + "}"
            elif isinstance(v, list) and len(v) > 4:
                v = f"[{len(v)} items]"
            parts.append(f"{k}={v}")
        return f"{self.command} {self.kind} " + " ".join(parts)


@dataclass
class Char:
    ref: str  # "service.characteristic"
    service: str
    name: str
    uuid: str
    role: str


# ----------------------------------------------------------------------------- codec


class Codec:
    """Encode and decode packets for one merged spec."""

    def __init__(self, spec: dict[str, Any]):
        self.spec = spec
        self.default_framing: str = spec.get("default_framing", "")
        self.framings = {n: make_framing(n, f) for n, f in (spec.get("framings") or {}).items()}
        self.commands = {c["name"]: c for c in spec.get("commands") or []}
        self.notifications = {n["name"]: n for n in spec.get("notifications") or []}
        self.chars: dict[str, Char] = {}
        for svc in (spec.get("gatt") or {}).get("services") or []:
            for ch in svc.get("characteristics") or []:
                ref = f"{svc['name']}.{ch['name']}"
                self.chars[ref] = Char(ref, svc["name"], ch["name"], ch["uuid"].lower(), ch["role"])
        self._by_id: dict[tuple[str, int], list[dict[str, Any]]] = {}
        for c in self.commands.values():
            if c.get("transport", "packet") == "packet":
                self._by_id.setdefault((self._framing_name(c), c["id"]), []).append(c)
        self._notif_by_id: dict[tuple[str, int], list[dict[str, Any]]] = {}
        for n in self.notifications.values():
            self._notif_by_id.setdefault((self._framing_name(n), n["id"]), []).append(n)

    # --- lookups

    def _framing_name(self, cmd: dict[str, Any]) -> str:
        return cmd.get("framing", self.default_framing)

    def framing_of(self, cmd_name: str) -> Framing:
        return self.framings[self._framing_name(self.command(cmd_name))]

    def command(self, name: str) -> dict[str, Any]:
        if name in self.commands:
            return self.commands[name]
        if name in self.notifications:
            return self.notifications[name]
        raise KeyError(f"no command or notification {name!r} in the spec")

    def char_uuid(self, ref: str) -> str:
        return self.chars[ref].uuid

    def char_by_uuid(self, uuid: str) -> Char | None:
        uuid = uuid.lower()
        return next((c for c in self.chars.values() if c.uuid == uuid), None)

    def framing_for_write(self, uuid: str) -> Framing | None:
        ch = self.char_by_uuid(uuid)
        if ch is None:
            return None
        return next((f for f in self.framings.values() if f.write_ref == ch.ref), None)

    def notify_uuid(self, framing: Framing) -> str:
        if not framing.notify_ref:
            raise CodecError(f"framing {framing.name!r} has no notify characteristic")
        return self.char_uuid(framing.notify_ref)

    def field_spec(
        self, command: str, section: str, name: str, kind: str | None = None
    ) -> dict[str, Any]:
        """Field spec by name; ``section`` is request or response, ``kind`` a packet kind."""
        fields, _, _ = self._layout(self.command(command), section, kind)
        for f in fields:
            if f["name"] == name:
                return f
        raise KeyError(f"{command}.{section}{'.' + kind if kind else ''} has no field {name!r}")

    def enum_code(
        self, command: str, section: str, name: str, value: str, kind: str | None = None
    ) -> int:
        """Byte value of an enum name, from the spec (for u8 fields that echo an enum)."""
        for k, v in _enum_map(self.field_spec(command, section, name, kind)).items():
            if v == value:
                return k
        raise KeyError(f"{command}.{name} has no enum value {value!r}")

    def edge_case_value(self, command: str, when: str) -> int | None:
        """The ``value`` of a command's edge case whose ``when`` matches, or None."""
        for case in self.command(command).get("edge_cases") or []:
            if case.get("when") == when and "value" in case:
                return int(case["value"])
        return None

    def edge_case_values(self, command: str, when_prefix: str) -> dict[int, tuple[str, str]]:
        """Every edge case of ``command`` whose ``when`` starts with ``when_prefix`` and that has a
        ``value``: value -> (snake-case key of the ``when`` text, confidence)."""
        out: dict[int, tuple[str, str]] = {}
        for case in self.command(command).get("edge_cases") or []:
            if str(case.get("when", "")).startswith(when_prefix) and "value" in case:
                key = re.sub(r"[^a-z0-9]+", "_", case["when"].lower()).strip("_")
                out[int(case["value"])] = (key, case.get("confidence", "unknown"))
        return out

    def array_count(self, command: str, kind: str, name: str) -> int:
        return int(self.field_spec(command, "response", name, kind)["count"])

    # --- layouts

    def _layout(
        self, cmd: dict[str, Any], section: str, kind: str | None = None, data: bytes | None = None
    ) -> tuple[list[dict[str, Any]], str, dict[str, Any] | None]:
        """Return ``(fields, kind name, packet kind spec or None)``."""
        if section == "request":
            return (cmd.get("request") or {}).get("fields", []), "request", None
        block = cmd.get("response") or {}  # notifications use the same response shape
        if block.get("none"):
            raise CodecError(f"{cmd['name']} has no answer packet")
        packets = block.get("packets")
        if not packets:
            return block.get("fields", []), "response", None
        if kind is not None:
            for p in packets:
                if p["kind"] == kind:
                    return p.get("fields", []), kind, p
            raise CodecError(f"{cmd['name']}: no packet kind {kind!r}")
        if data is None:
            raise CodecError(f"{cmd['name']}: a packet kind is needed")
        default = None
        for p in packets:
            m = p.get("match") or {}
            if m.get("default"):
                default = p
            elif "offset" in m and len(data) > m["offset"] and data[m["offset"]] == m["equals"]:
                return p.get("fields", []), p["kind"], p
        if default is None:
            raise CodecError(f"{cmd['name']}: packet matches no kind")
        return default.get("fields", []), default["kind"], default

    def unknown_fields(self, cmd: dict[str, Any], section: str, kind: str | None) -> list[str]:
        """Names of ``confidence: unknown`` things a packet of this layout relies on."""
        out: list[str] = []
        name = cmd["name"]
        if cmd.get("confidence") == "unknown":
            out.append(name)
        if section == "request":
            fields: list[dict[str, Any]] = (cmd.get("request") or {}).get("fields", [])
            label = "request"
            kspec = None
        else:
            block = cmd.get("response") or {}
            if block.get("none"):
                if block.get("confidence") == "unknown":
                    out.append(f"{name}.response")
                return out
            if block.get("packets") and kind is None:
                return out
            fields, label, kspec = self._layout(cmd, "response", kind)
            if kspec is None and block.get("confidence") == "unknown":
                out.append(f"{name}.response")
        if kspec and kspec.get("confidence") == "unknown":
            out.append(f"{name}.{label}")
        out += [f"{name}.{label}.{f['name']}" for f in fields if f.get("confidence") == "unknown"]
        return out

    # --- encode

    def _build(
        self,
        cmd: dict[str, Any],
        fields: list[dict[str, Any]],
        values: dict[str, Any],
        match: dict[str, Any] | None,
        command_id: int | None = None,
    ) -> bytes:
        fr = self.framings[self._framing_name(cmd)]
        sub = cmd.get("subcommand")
        cid = cmd["id"] if command_id is None else command_id
        if isinstance(fr, LengthPrefixedFraming):
            payload = fr.blank(cid)
            _encode_fields_into(fields, values, payload, fr.byte_order, 0, None)
            return fr.frame(cid, sub["value"] if sub else 0, bytes(payload))
        buf = fr.blank(cid)
        if sub:
            buf[sub["offset"]] = sub["value"]
        if match and "offset" in match:
            buf[match["offset"]] = match["equals"]
        _encode_fields_into(fields, values, buf, fr.byte_order, 0, fr.payload_limit())
        return fr.seal(buf)

    def encode_request(
        self,
        name: str,
        values: dict[str, Any] | None = None,
        *,
        command_id: int | None = None,
        check_ranges: bool = True,
    ) -> bytes:
        """Encode a request. ``command_id`` sends another id than the spec's (an alternative the
        spec records as an edge case); ``check_ranges=False`` allows an out-of-range value. Both
        exist only for probes that test what the band does with them."""
        cmd = self.command(name)
        fields, _, _ = self._layout(cmd, "request")
        token = _CHECK_RANGES.set(check_ranges)
        try:
            return self._build(cmd, fields, values or {}, None, command_id)
        finally:
            _CHECK_RANGES.reset(token)

    def encode_response(
        self, name: str, values: dict[str, Any] | None = None, kind: str | None = None
    ) -> bytes:
        cmd = self.command(name)
        fields, _, kspec = self._layout(cmd, "response", kind)
        return self._build(cmd, fields, values or {}, (kspec or {}).get("match"))

    # --- decode

    def decode(
        self, data: bytes, direction: str = "request", framing: str | None = None
    ) -> Decoded:
        """Decode a packet. ``direction`` is ``request`` (app to device) or ``response``.

        Raises ``FramingError`` (length, checksum), ``UnknownCommand`` or ``CodecError``.
        A const that differs from the spec is accepted and reported in ``warnings``.
        """
        fr = self.framings[framing or self.default_framing]
        data = bytes(data)
        fr.check(data)
        cid = fr.command_of(data)
        cmd = self._find(fr.name, cid, data, direction)
        section = "request" if direction == "request" else "response"
        fields, kind, _ = self._layout(cmd, section, None, data)
        body = fr.body(data)
        values = decode_fields(
            fields,
            body,
            fr.byte_order,
            fr.end_of_payload(body),
            lenient=direction == "request" and fr.kind == "length-prefixed",
        )
        warnings = []
        if isinstance(fr, LengthPrefixedFraming):
            note = fr.check_warning(data)
            if note:
                warnings.append(note)
        for f in fields:
            if "const" in f and f["name"] in values and values[f["name"]] != f["const"]:
                got = values.get(f["name"])
                warnings.append(f"{f['name']}={got!r} differs from const {f['const']!r} (accepted)")
        return Decoded(
            command=cmd["name"],
            kind=kind,
            values=values,
            unknown_fields=fr.unknown_fields()
            + self.unknown_fields(cmd, section, kind if kind != "response" else None),
            warnings=warnings,
            raw=data,
        )

    def _find(self, framing: str, cid: int, data: bytes, direction: str) -> dict[str, Any]:
        pools = [self._by_id.get((framing, cid), [])]
        if direction != "request":
            pools.append(self._notif_by_id.get((framing, cid), []))
        for pool in pools:
            exact = [
                c
                for c in pool
                if c.get("subcommand")
                and len(data) > c["subcommand"]["offset"]
                and data[c["subcommand"]["offset"]] == c["subcommand"]["value"]
            ]
            plain = [c for c in pool if not c.get("subcommand")]
            if exact or plain:
                return (exact or plain)[0]
        raise UnknownCommand(f"unknown command byte {cid:#04x}")
