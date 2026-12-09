"""Conformance vectors: every example of a merged spec, decoded by the Python codec.

The TypeScript (and any later) runtime must decode the same bytes to the same field values and
encode the same field values to the same bytes. Values come from ``moq1.core.codec`` (the twin's
own codec), so Python and the generated SDKs are tested against one reference.
"""

from __future__ import annotations

from typing import Any

from moq1.cliutil import to_jsonable
from moq1.core.codec import Codec, CodecError, decode_fields
from moq1.sdkgen.errors import SdkError


class VectorError(SdkError):
    """A spec example cannot be decoded by the Python codec."""


def _raw(text: str) -> bytes:
    return bytes.fromhex("".join(text.split()))


def _hex(raw: bytes) -> str:
    return raw.hex(" ").upper()


def build_vectors(spec: dict[str, Any]) -> list[dict[str, Any]]:
    codec = Codec(spec)
    out: list[dict[str, Any]] = []
    for section in ("commands", "notifications"):
        for cmd in spec.get(section, []):
            for ex in cmd.get("examples") or []:
                try:
                    out.append(_vector(spec, codec, section, cmd, ex))
                except (CodecError, ValueError, KeyError, IndexError, TypeError) as e:
                    detail = f"missing {e} in the spec" if isinstance(e, KeyError) else str(e)
                    raise VectorError(
                        f"{section[:-1]} {cmd.get('name')!r}: example {ex.get('name')!r}: {detail}"
                    ) from e
    return out


def _vector(
    spec: dict[str, Any], codec: Codec, section: str, cmd: dict[str, Any], ex: dict[str, Any]
) -> dict[str, Any]:
    transport = cmd.get("transport", "packet")
    framing_name = cmd.get("framing", spec.get("default_framing", ""))
    framing = spec.get("framings", {}).get(framing_name, {}).get("kind")
    vec: dict[str, Any] = {
        "device": spec["id"],
        "command": cmd["name"],
        "section": section,
        "example": ex["name"],
        "transport": transport,
        "framing": framing if transport == "packet" else None,
        "framingName": framing_name if transport == "packet" else None,
        "request": None,
        "responses": [],
    }
    if "request" in ex:
        raw = _raw(ex["request"])
        decoded = codec.decode(raw, "request", framing_name)
        encoded = codec.encode_request(cmd["name"], decoded.values)
        vec["request"] = {
            "hex": _hex(raw),
            "fields": to_jsonable(decoded.values),
            "warnings": list(decoded.warnings),
            "encoded": _hex(encoded),
        }
    for text in ex.get("response", []):
        raw = _raw(text)
        if transport == "gatt-read":
            fields = (cmd.get("response") or {}).get("fields", [])
            values = decode_fields(fields, raw, "little", len(raw))
            vec["responses"].append(
                {
                    "hex": _hex(raw),
                    "kind": None,
                    "fields": to_jsonable(values),
                    "warnings": [],
                    "encoded": None,
                }
            )
            continue
        decoded = codec.decode(raw, "response", framing_name)
        kind = None if decoded.kind == "response" else decoded.kind
        encoded = codec.encode_response(cmd["name"], decoded.values, kind)
        vec["responses"].append(
            {
                "hex": _hex(raw),
                "kind": decoded.kind,
                "fields": to_jsonable(decoded.values),
                "warnings": list(decoded.warnings),
                "encoded": _hex(encoded),
            }
        )
    return vec
