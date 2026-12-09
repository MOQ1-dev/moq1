"""Explain one packet with a spec: command, fields, units, confidence. Used by ``moq1 decode``
and the MCP ``explain_packet`` tool, so both always agree.

Direction ``auto`` tries both ways. Many requests and answers share a command byte, so when
both decode, the reading that explains more non-zero raw values wins (enum names are mapped
back to their codes, so a zero-code enum does not count; a tie goes to the request)
and the other is named in ``also``.
"""

from __future__ import annotations

from typing import Any

from moq1.cliutil import to_jsonable
from moq1.core.codec import Codec, CodecError, Decoded, LengthPrefixedFraming


class ExplainError(ValueError):
    """The packet cannot be decoded with this spec (bad hex, framing, unknown command)."""


def parse_hex(text: str | list[str]) -> bytes:
    raw = "".join(text if isinstance(text, list) else [text])
    raw = raw.replace(" ", "").replace(":", "").replace("-", "")
    if raw.lower().startswith("0x"):
        raw = raw[2:]
    try:
        data = bytes.fromhex(raw)
    except ValueError as e:
        raise ExplainError(f"not valid hex: {e}") from e
    if not data:
        raise ExplainError("no bytes given")
    return data


def _weight(codec: Codec, d: Decoded, section: str) -> int:
    """Count fields whose raw value is not zero. Enums are decoded to names, so map a name back
    to its code (an enum whose zero code has a name must not count); flags are sets (empty is
    zero)."""
    kind = None if d.kind in ("request", "response") else d.kind

    def nonzero(name: str, v: Any) -> bool:
        if isinstance(v, str) and v:
            try:
                return codec.enum_code(d.command, section, name, v, kind) != 0
            except (KeyError, CodecError):
                return True  # a non-enum string (text) counts when it is not empty
        return v not in (0, False, None, "", [], {}, set(), frozenset())

    return sum(1 for n, v in d.values.items() if nonzero(n, v))


def _framings_to_try(codec: Codec, data: bytes, framing: str | None) -> list[str]:
    if framing:
        if framing not in codec.framings:
            raise ExplainError(f"unknown framing {framing!r}; known: {', '.join(codec.framings)}")
        return [framing]
    names = [codec.default_framing]
    for name, fr in codec.framings.items():  # a length-prefixed message starts with its magic
        is_other_prefixed = name != codec.default_framing and isinstance(fr, LengthPrefixedFraming)
        if is_other_prefixed and data[:1] == bytes([fr.magic]):
            names.insert(0, name)
    return names


def _fields(codec: Codec, d: Decoded, section: str) -> list[dict[str, Any]]:
    out = []
    kind = None if d.kind in ("request", "response") else d.kind
    for name, value in d.values.items():
        entry: dict[str, Any] = {"name": name, "value": to_jsonable(value)}
        try:
            f = codec.field_spec(d.command, section, name, kind)
        except (KeyError, CodecError):
            f = {}
        for key in ("unit", "range", "description"):
            if key in f:
                entry[key] = f[key]
        entry["confidence"] = f.get("confidence", "unknown")
        out.append(entry)
    return out


def explain_packet(
    spec: dict[str, Any], data: bytes, direction: str = "auto", framing: str | None = None
) -> dict[str, Any]:
    """Decode ``data``; raises ``ExplainError``. Returns the ``moq1 decode --json`` shape
    without ``ok`` and ``device`` (see docs/cli.md)."""
    if direction not in ("auto", "request", "response"):
        raise ExplainError(f"direction must be auto, request or response, not {direction!r}")
    codec = Codec(spec)
    directions = ["request", "response"] if direction == "auto" else [direction]
    errors: list[str] = []
    for fname in _framings_to_try(codec, data, framing):
        found: list[tuple[str, Decoded]] = []
        for dirn in directions:
            try:
                found.append((dirn, codec.decode(data, dirn, framing=fname)))
            except CodecError as e:
                errors.append(f"{fname}/{dirn}: {e}")
        if not found:
            continue
        best_dir, best = found[0]
        also = None
        if len(found) == 2:
            (d1, p1), (d2, p2) = found
            if _weight(codec, p2, d2) > _weight(codec, p1, d1):
                best_dir, best, also = d2, p2, d1
            else:
                also = d2
        section = "request" if best_dir == "request" else "response"
        cmd = codec.command(best.command)
        out: dict[str, Any] = {
            "direction": best_dir,
            "framing": fname,
            "command": best.command,
            "kind": best.kind,
            "summary": cmd.get("summary", ""),
            "command_confidence": cmd.get("confidence", "unknown"),
            "values": to_jsonable(best.values),
            "fields": _fields(codec, best, section),
            "unknown_fields": list(best.unknown_fields),
            "warnings": list(best.warnings),
            "hex": data.hex(" ").upper(),
        }
        if also:
            out["also"] = also
        return out
    raise ExplainError("; ".join(errors) or "cannot decode")
