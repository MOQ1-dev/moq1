"""Validate platform and device specs: JSON Schema first, then the semantic rules.

Rules beyond the schema are listed at the bottom of ``platforms/README.md``:

1. sources exist, ``verified`` cites a ``verification`` source;
2. names and ``(id, subcommand)`` pairs are unique;
3. fields fit the payload, do not overlap, ranges fit the type;
4. every packet command has examples and every example decodes;
5. ``extends`` resolves, ``id`` and ``category`` match the folder;
6. wellness only;
7. every ``verified:`` target (device specs) resolves in the merged spec.

A device file is checked twice: the raw file against the schema (so mistakes are reported
where they were written), then the merged result (platform plus device) for completeness and
the semantic rules. Every issue is reported against the file you asked about.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError

from moq1.spec.loader import (
    DEVICE_FILE,
    PLATFORM_FILE,
    SpecError,
    find_root,
    list_devices,
    list_platforms,
    merge_spec,
    read_yaml,
    resolve_target,
)

SCHEMA_PATH = Path(__file__).with_name("device.schema.json")

# Whole-word style match so snake_case, spaced and camelCase names are all caught.
WELLNESS_FORBIDDEN = re.compile(
    r"blood[\s_\-]*(pressure|glucose|sugar)|glucose|systolic|diastolic|glycemi", re.IGNORECASE
)

_SIZES = {
    "u8": 1, "i8": 1, "bcd": 1, "bool": 1, "enum": 1, "flags": 1,
    "u16": 2, "i16": 2, "u24": 3, "u32": 4, "i32": 4,
}  # fmt: skip
_BOUNDS: dict[str, tuple[int, int]] = {
    "u8": (0, 255), "u16": (0, 65535), "u24": (0, 2**24 - 1), "u32": (0, 2**32 - 1),
    "i8": (-128, 127), "i16": (-32768, 32767), "i32": (-(2**31), 2**31 - 1),
    "bcd": (0, 99), "bool": (0, 1), "enum": (0, 255), "flags": (0, 255),
}  # fmt: skip
_SIGNED = {"i8", "i16", "i32"}
_LABEL_KEYS = ("name", "kind", "when", "topic")


@dataclass(frozen=True)
class Issue:
    """One problem in one spec file."""

    path: str
    location: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {"location": self.location, "message": self.message}

    def __str__(self) -> str:
        return f"{self.path}: {self.location}: {self.message}"


# ---------------------------------------------------------------- schema -------------------------


@lru_cache(maxsize=1)
def load_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _raw_validator() -> Draft202012Validator:
    return Draft202012Validator(load_schema())


@lru_cache(maxsize=1)
def _merged_validator() -> Draft202012Validator:
    defs = load_schema()["$defs"]
    return Draft202012Validator(
        {"$defs": defs, "allOf": [{"$ref": "#/$defs/common"}, {"$ref": "#/$defs/merged_rules"}]}
    )


def _jsonable(obj: Any) -> Any:
    """YAML allows number keys (enum values, flag bits); JSON Schema wants string keys."""
    if isinstance(obj, dict):
        return {str(k): _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_jsonable(v) for v in obj]
    return obj


def render_path(root: Any, parts: list[Any] | tuple[Any, ...]) -> str:
    """Readable location, e.g. ``commands[3] (battery).response.fields[0] (level).range``."""
    out = ""
    cur = root
    for part in parts:
        if isinstance(cur, list) and isinstance(part, int):
            out += f"[{part}]"
            cur = cur[part] if part < len(cur) else None
            label = None
            if isinstance(cur, dict):
                label = next((cur[k] for k in _LABEL_KEYS if isinstance(cur.get(k), str)), None)
            if label:
                out += f" ({label})"
        else:
            out += f".{part}" if out else str(part)
            cur = cur.get(part) if isinstance(cur, dict) else None
    return out or "(top level)"


_TYPE_NAMES = {
    "object": "a mapping", "array": "a list", "string": "text", "integer": "a whole number",
    "number": "a number", "boolean": "true or false", "null": "empty",
}  # fmt: skip


def _found(value: Any) -> str:
    if isinstance(value, bool):
        return "true/false"
    return {dict: "a mapping", list: "a list", str: "text", int: "a whole number"}.get(
        type(value), type(value).__name__
    )


def _message(err: ValidationError) -> str:
    v, schema, inst = err.validator, err.schema, err.instance
    if v in (None, "not"):
        return "this key is not allowed here for this kind of file"
    if v == "required":
        missing = [k for k in err.validator_value if k not in inst]
        hints = {
            "confidence": "'confidence' (verified, community, vendor-doc or unknown)",
            "source": "'source' (a list of keys from sources)",
        }
        return "missing required key " + ", ".join(hints.get(k, f"'{k}'") for k in missing)
    if v == "additionalProperties":
        props = schema.get("properties", {})
        pats = list(schema.get("patternProperties", {}))
        extra = [k for k in inst if k not in props and not any(re.search(p, k) for p in pats)]
        keys = ", ".join(f"'{k}'" for k in extra)
        if props:
            return f"unknown key {keys}; allowed keys: {', '.join(props)}"
        return f"key {keys} is not allowed; keys must match {' or '.join(pats)}"
    if v == "enum":
        return (
            f"{inst!r} is not allowed; expected one of: {', '.join(map(str, err.validator_value))}"
        )
    if v == "const":
        return f"{inst!r} is not allowed; expected {err.validator_value!r}"
    if v == "type":
        want = err.validator_value
        want = [want] if isinstance(want, str) else want
        return (
            f"expected {' or '.join(_TYPE_NAMES.get(t, t) for t in want)} but found {_found(inst)}"
        )
    if v == "pattern":
        return f"{inst!r} has the wrong format (expected pattern {err.validator_value})"
    if v == "minLength":
        return "must not be empty"
    if v == "minItems":
        return f"needs at least {err.validator_value} item(s)"
    if v == "maxItems":
        return f"allows at most {err.validator_value} item(s)"
    if v in ("minimum", "maximum"):
        return (
            f"{inst} is too {'small' if v == 'minimum' else 'large'}; {v} is {err.validator_value}"
        )
    if v == "uniqueItems":
        return "list must not repeat an entry"
    if v in ("anyOf", "oneOf"):
        return schema.get("description") or "does not match any allowed form"
    return err.message[:160]


def _schema_issues(validator: Draft202012Validator, data: Any) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for err in sorted(validator.iter_errors(data), key=lambda e: [str(p) for p in e.absolute_path]):
        item = (render_path(data, list(err.absolute_path)), _message(err))
        if item not in found:
            found.append(item)
    return found


# ---------------------------------------------------------------- semantic rules -----------------


def _crc16_modbus(data: bytes) -> int:
    """CRC-16/MODBUS (init 0xFFFF, reflected 0xA001, no final XOR); kept local so the spec
    package does not depend on the twin core."""
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def _hex_bytes(text: str) -> bytes:
    return bytes.fromhex("".join(text.split()))


def _field_size(f: dict[str, Any]) -> int | None:
    """Bytes a field occupies; ``None`` means it runs to the end or depends on other fields."""
    t = f["type"]
    if t in _SIZES:
        return _SIZES[t]
    if t in ("bytes", "utf8"):
        return f.get("length")
    if t == "array" and "count" in f:
        return _SIZES[f["item"]] * f["count"]
    return None


def _field_bounds(f: dict[str, Any]) -> tuple[int, int] | None:
    t = f["type"]
    if t == "array":
        t = f["item"]
    return _BOUNDS.get(t)


def show_value(f: dict[str, Any], value: Any) -> str:
    """Plain-text rendering of one decoded value (enum names, flag names, scale and unit)."""
    t = f["type"]
    if isinstance(value, bytes):
        if t == "utf8":
            return repr(value.decode("utf-8", errors="replace"))
        return " ".join(f"{b:02X}" for b in value)
    if isinstance(value, list):
        return "[" + ", ".join(str(v) for v in value) + "]"
    unit = f" {f['unit']}" if f.get("unit") else ""
    if t == "enum":
        names = {int(k): v for k, v in f.get("values", {}).items()}
        return f"{value} ({names.get(value, 'unknown')})"
    if t == "bool":
        return "true" if value else "false"
    if t == "flags":
        bits = {int(k): v for k, v in f.get("bits", {}).items()}
        on = [bits[b] for b in sorted(bits) if value >> b & 1]
        return f"0x{value:02X}" + (f" ({', '.join(on)})" if on else "")
    if "scale" in f:
        return f"{value} x {f['scale']:g} = {value * f['scale']:.6g}{unit}"
    return f"{value}{unit}"


def decode_example(
    spec: dict[str, Any], cmd: dict[str, Any], text: str, part: str
) -> tuple[str | None, list[tuple[str, str]]]:
    """Decode one example packet into ``(packet kind or None, [(field, shown value)])``.

    ``part`` is ``"request"`` or ``"response"``. Problems are not reported here (the validator
    does that); whatever decodes is returned.
    """
    ck = _Checker(spec)
    ck.collect = []
    resp = cmd.get("response") or {}
    if cmd.get("transport", "packet") == "gatt-read":
        raw = _hex_bytes(text)
        ck._decode_list([], raw, resp.get("fields", []), 0, "little", len(raw), {})
        return None, ck.collect
    fname, fr = ck._framing(cmd)
    if fr is None:
        return None, []
    if part == "request":
        fields = (cmd.get("request") or {}).get("fields", [])
        ck._check_packet([], text, cmd, fname, fr, fields)
    else:
        ck._check_packet([], text, cmd, fname, fr, None, resp)
    return ck.last_kind, ck.collect


class _Checker:
    def __init__(self, spec: dict[str, Any]):
        self.spec = spec
        self.found: list[tuple[str, str]] = []
        # Set by decode_example() to receive (field, shown value) rows while decoding.
        self.collect: list[tuple[str, str]] | None = None
        self.last_kind: str | None = None
        self._prefix = ""

    def add(self, parts: list[Any], message: str, root: Any = None) -> None:
        item = (render_path(self.spec if root is None else root, parts), message)
        if item not in self.found:
            self.found.append(item)

    # -- references and framing lookups ---------------------------------------------------------

    def _chars(self) -> dict[str, str]:
        out = {}
        for svc in self.spec.get("gatt", {}).get("services", []):
            for ch in svc.get("characteristics", []):
                out[f"{svc['name']}.{ch['name']}"] = ch["role"]
        return out

    def _framing(self, cmd: dict[str, Any]) -> tuple[str, dict[str, Any] | None]:
        name = cmd.get("framing") or self.spec.get("default_framing", "")
        return name, self.spec.get("framings", {}).get(name)

    def check_advertising(self) -> None:
        """Advertised 16-bit services identify a category: one service per category, no UUID
        twice; a device's category, when the list exists, must be in it."""
        adv = self.spec.get("advertising")
        if not isinstance(adv, dict):
            return
        seen_uuid: set[str] = set()
        seen_cat: set[str] = set()
        for i, svc in enumerate(adv.get("services") or []):
            uuid = str(svc.get("uuid", "")).lower()
            cat = svc.get("category")
            if uuid in seen_uuid:
                self.add(["advertising", "services", i, "uuid"], f"{uuid} is listed twice")
            if cat in seen_cat:
                self.add(
                    ["advertising", "services", i, "category"],
                    f"category {cat!r} has two advertised services; one identifies it",
                )
            seen_uuid.add(uuid)
            seen_cat.add(cat)
        cat = self.spec.get("category")
        if self.spec.get("kind") == "device" and seen_cat and cat not in seen_cat:
            self.add(
                ["category"],
                f"category {cat!r} has no advertised service in advertising.services "
                f"({', '.join(sorted(map(str, seen_cat)))}); add one or the device cannot be "
                "told apart by its advertisement",
            )

    def check_references(self) -> None:
        spec, chars = self.spec, self._chars()
        framings = spec.get("framings", {})
        if spec.get("default_framing") not in framings:
            self.add(
                ["default_framing"],
                f"default_framing {spec.get('default_framing')!r} is not in framings "
                f"({', '.join(framings) or 'none defined'})",
            )
        for fname, fr in framings.items():
            for key, role in (("write", "write"), ("notify", "notify")):
                ref = fr.get(key)
                if ref not in chars:
                    self.add(
                        ["framings", fname, key],
                        f"{ref!r} is not a characteristic in gatt.services (expected service.name)",
                    )
                elif chars[ref] != role:
                    self.add(
                        ["framings", fname, key],
                        f"{ref!r} has role '{chars[ref]}' but a framing's {key} "
                        f"needs role '{role}'",
                    )
            cs = fr.get("checksum") or {}
            if cs.get("algorithm") == "crc16-modbus":
                names = {h.get("name") for h in fr.get("header", [])}
                if fr.get("kind") != "length-prefixed":
                    self.add(
                        ["framings", fname, "checksum"],
                        "crc16-modbus covers the payload and needs a length-prefixed framing",
                    )
                elif cs.get("field") not in names:
                    self.add(
                        ["framings", fname, "checksum", "field"],
                        f"{cs.get('field')!r} is not a header field of framing '{fname}'",
                    )
        for section in ("commands", "notifications"):
            for i, cmd in enumerate(spec.get(section, [])):
                p = [section, i]
                if cmd.get("framing") and cmd["framing"] not in framings:
                    self.add(p + ["framing"], f"framing {cmd['framing']!r} is not in framings")
                ref = cmd.get("characteristic")
                if cmd.get("transport") == "gatt-read" and chars.get(ref) != "read":
                    self.add(p + ["characteristic"], f"{ref!r} is not a readable characteristic")
                resp = cmd.get("response") or {}
                if resp.get("none") and (resp.get("fields") or resp.get("packets")):
                    self.add(p + ["response"], "'none' contradicts the fields or packets listed")
                if resp.get("fields") and resp.get("packets"):
                    self.add(p + ["response"], "use either 'fields' or 'packets', not both")
                defaults = [
                    pk for pk in resp.get("packets", []) if pk.get("match", {}).get("default")
                ]
                if len(defaults) > 1:
                    self.add(p + ["response", "packets"], "only one packet kind may be the default")

    # -- rule 1 ---------------------------------------------------------------------------------

    def check_sources(self) -> None:
        sources = self.spec.get("sources") or {}

        def walk(obj: Any, parts: list[Any]) -> None:
            if isinstance(obj, dict):
                src = obj.get("source")
                if isinstance(src, list):
                    for i, key in enumerate(src):
                        if key not in sources:
                            self.add(
                                parts + ["source", i],
                                f"unknown source key {key!r}; sources defines: "
                                f"{', '.join(sources) or 'nothing'}",
                            )
                    if obj.get("confidence") == "verified" and not any(
                        sources.get(k, {}).get("kind") == "verification" for k in src
                    ):
                        self.add(
                            parts + ["confidence"],
                            "confidence is 'verified' but no source of kind 'verification' is "
                            "cited; add a verification source, or lower the confidence",
                        )
                for k, v in obj.items():
                    if k not in ("sources", "remove"):
                        walk(v, parts + [k])
            elif isinstance(obj, list):
                for i, v in enumerate(obj):
                    walk(v, parts + [i])

        walk(self.spec, [])

    def check_verified(self, raw: dict[str, Any]) -> None:
        """Every ``verified:`` target must name something in the merged spec."""
        for i, entry in enumerate(raw.get("verified") or []):
            target = entry.get("target") if isinstance(entry, dict) else None
            if resolve_target(self.spec, str(target)) is None:
                self.add(
                    ["verified", i],
                    f"target {target!r} does not resolve in the merged spec; grammar: "
                    "command:<name>, field:<command>.<request|response>[.<kind>].<field>, "
                    "service:<name>, char:<service>.<char>, framing:<name>, checksum:<framing>",
                    root=raw,
                )

    # -- rule 2 ---------------------------------------------------------------------------------

    def check_unique_names(self, raw: dict[str, Any]) -> None:
        for section in ("commands", "notifications"):
            seen: dict[str, int] = {}
            for i, cmd in enumerate(raw.get(section, [])):
                name = cmd.get("name")
                if name in seen:
                    self.add(
                        [section, i],
                        f"duplicate name {name!r}; also used by {section}[{seen[name]}]; "
                        "names must be unique",
                        root=raw,
                    )
                else:
                    seen[name] = i

    def check_unique_ids(self) -> None:
        seen: dict[tuple, int] = {}
        for i, cmd in enumerate(self.spec.get("commands", [])):
            if cmd.get("transport", "packet") != "packet":
                continue
            sub = cmd.get("subcommand")
            key = (
                cmd.get("framing") or self.spec.get("default_framing"),
                cmd["id"],
                (sub["offset"], sub["value"]) if sub else None,
            )
            if key in seen:
                other = self.spec["commands"][seen[key]]["name"]
                what = f"id 0x{cmd['id']:02X}" + (
                    f" with subcommand byte {sub['value']:#04x} at offset {sub['offset']}"
                    if sub
                    else ""
                )
                self.add(
                    ["commands", i],
                    f"{what} is already used by {other!r}; each (id, subcommand) must be unique "
                    "within a framing",
                )
            else:
                seen[key] = i

    # -- rule 3 ---------------------------------------------------------------------------------

    def check_fields(
        self, parts: list[Any], fields: list[dict[str, Any]], window: tuple[int, int | None] | None
    ) -> None:
        spans: list[tuple[int, int, str]] = []
        for i, f in enumerate(fields):
            p = parts + [i]
            name, t, off = f["name"], f["type"], f["offset"]
            size = _field_size(f)
            if window:
                lo, hi = window
                end = off + (size or 1)
                if off < lo or (hi is not None and end > hi):
                    where = f"bytes {lo}..{hi - 1}" if hi is not None else f"offset {lo} onwards"
                    self.add(
                        p + ["offset"],
                        f"field '{name}' covers bytes {off}..{end - 1} which is outside the "
                        f"payload ({where})",
                    )
            end_open = (
                (window[1] if window and window[1] is not None else off + 1)
                if size is None
                else off + size
            )
            spans.append((off, end_open, name))
            self._check_range_and_const(p, f)
            if t == "enum":
                for key in f.get("values", {}):
                    if not 0 <= int(key) <= 255:
                        self.add(p + ["values", key], f"enum value {key} does not fit in one byte")
            if t == "records":
                self.check_fields(p + ["fields"], f.get("fields", []), None)
        for a in range(len(spans)):
            for b in range(a + 1, len(spans)):
                (s1, e1, n1), (s2, e2, n2) = spans[a], spans[b]
                if s1 < e2 and s2 < e1:
                    self.add(
                        parts + [b],
                        f"field '{n2}' (bytes {s2}..{e2 - 1}) overlaps field '{n1}' "
                        f"(bytes {s1}..{e1 - 1})",
                    )

    def _check_range_and_const(self, p: list[Any], f: dict[str, Any]) -> None:
        bounds = _field_bounds(f)
        rng = f.get("range")
        if rng is not None:
            if bounds is None:
                self.add(p + ["range"], f"range only applies to numeric fields, not {f['type']}")
            elif rng[0] > rng[1]:
                self.add(p + ["range"], f"range {rng} has its minimum above its maximum")
            elif rng[0] < bounds[0] or rng[1] > bounds[1]:
                self.add(
                    p + ["range"],
                    f"range {rng} is wider than what type {f['type']} can hold "
                    f"({bounds[0]}..{bounds[1]})",
                )
        if "const" in f:
            c = f["const"]
            if bounds is None:
                self.add(p + ["const"], f"const only applies to numeric fields, not {f['type']}")
            elif not bounds[0] <= c <= bounds[1]:
                self.add(p + ["const"], f"const {c} does not fit type {f['type']}")
            elif rng is not None and not rng[0] <= c <= rng[1]:
                self.add(p + ["const"], f"const {c} is outside the field's range {rng}")

    def _window(self, fr: dict[str, Any] | None) -> tuple[int, int | None] | None:
        if not fr:
            return None
        if fr["kind"] == "fixed":
            pl = fr["payload"]
            return (pl["offset"], pl["offset"] + pl["length"])
        return (0, None)

    def _field_lists(self, cmd: dict[str, Any], base: list[Any]):
        req = cmd.get("request")
        if req:
            yield base + ["request", "fields"], req["fields"]
        resp = cmd.get("response") or {}
        if "fields" in resp:
            yield base + ["response", "fields"], resp["fields"]
        for k, pk in enumerate(resp.get("packets", [])):
            yield base + ["response", "packets", k, "fields"], pk["fields"]

    def check_all_fields(self) -> None:
        for fname, fr in self.spec.get("framings", {}).items():
            if fr.get("header"):
                self.check_fields(["framings", fname, "header"], fr["header"], None)
        for section in ("commands", "notifications"):
            for i, cmd in enumerate(self.spec.get(section, [])):
                _, fr = self._framing(cmd)
                if cmd.get("transport", "packet") != "packet":
                    continue
                for parts, fields in self._field_lists(cmd, [section, i]):
                    self.check_fields(parts, fields, self._window(fr))

    # -- rule 4 ---------------------------------------------------------------------------------

    def check_all_examples(self) -> None:
        for section in ("commands", "notifications"):
            for i, cmd in enumerate(self.spec.get(section, [])):
                if cmd.get("transport", "packet") != "packet":
                    continue
                p = [section, i]
                examples = cmd.get("examples") or []
                if not examples:
                    self.add(
                        p,
                        "packet command has no examples; add at least one with hex bytes "
                        "(request and, if it answers, response)",
                    )
                    continue
                fname, fr = self._framing(cmd)
                if not fr:
                    continue
                for e, ex in enumerate(examples):
                    ep = p + ["examples", e]
                    if "request" in ex:
                        fields = (cmd.get("request") or {}).get("fields", [])
                        self._check_packet(ep + ["request"], ex["request"], cmd, fname, fr, fields)
                    resp = cmd.get("response")
                    for r, text in enumerate(ex.get("response", [])):
                        rp = ep + ["response", r]
                        if not resp or resp.get("none"):
                            self.add(
                                rp,
                                "the command declares no answer, but this example lists one; "
                                "remove it or describe the response",
                            )
                            continue
                        self._check_packet(rp, text, cmd, fname, fr, None, resp)

    def _pick_kind(self, rp: list[Any], raw: bytes, resp: dict[str, Any]) -> list[dict] | None:
        packets = resp.get("packets")
        if not packets:
            return resp.get("fields", [])
        default = None
        for pk in packets:
            m = pk["match"]
            if m.get("default"):
                default = pk
            elif m["offset"] < len(raw) and raw[m["offset"]] == m["equals"]:
                self.last_kind = pk["kind"]
                return pk["fields"]
        if default:
            self.last_kind = default["kind"]
            return default["fields"]
        self.add(rp, "no packet kind matches this packet and none is marked as the default")
        return None

    def _check_packet(
        self,
        rp: list[Any],
        text: str,
        cmd: dict[str, Any],
        fname: str,
        fr: dict[str, Any],
        fields: list[dict[str, Any]] | None,
        resp: dict[str, Any] | None = None,
    ) -> None:
        raw = _hex_bytes(text)
        order = fr.get("byte_order", "little")
        cid = cmd.get("id")
        base = 0
        if fr["kind"] == "fixed":
            if len(raw) != fr["packet_length"]:
                self.add(
                    rp,
                    f"example is {len(raw)} bytes but framing '{fname}' packets are "
                    f"{fr['packet_length']} bytes",
                )
                return
            cmd_byte = raw[fr["command_offset"]]
            if cmd_byte != cid:
                self.add(
                    rp,
                    f"command byte at offset {fr['command_offset']} is 0x{cmd_byte:02X} but the "
                    f"command id is 0x{cid:02X}",
                )
        else:
            base = fr["header_length"]
            if len(raw) < base:
                self.add(rp, f"example is shorter than the {base}-byte header of '{fname}'")
                return
            if raw[0] != fr["magic"]:
                self.add(
                    rp,
                    f"first byte is 0x{raw[0]:02X} but framing '{fname}' starts with magic "
                    f"0x{fr['magic']:02X}",
                )
            hdr = {h["name"]: h for h in fr.get("header", [])}
            if "data_id" in hdr:
                got = self._read_uint(raw, hdr["data_id"], order)
                sub = cmd.get("subcommand")
                want, what = (sub["value"], "subcommand") if sub else (cid, "command id")
                if got is not None and got != want:
                    self.add(rp, f"data id is 0x{got:02X} but the {what} is 0x{want:02X}")
            lf = hdr.get(fr["length_field"])
            if lf is not None:
                got = self._read_uint(raw, lf, order)
                if got is not None and got != len(raw) - base:
                    self.add(
                        rp,
                        f"length field '{fr['length_field']}' says {got} but the payload after "
                        f"the {base}-byte header is {len(raw) - base} bytes",
                    )
        sub = cmd.get("subcommand")
        if sub and (sub["offset"] >= len(raw) or raw[sub["offset"]] != sub["value"]):
            self.add(
                rp, f"byte at offset {sub['offset']} should be the subcommand {sub['value']:#04x}"
            )
        self._check_checksum(rp, raw, fr)
        if fields is None:
            fields = self._pick_kind(rp, raw, resp or {})
            if fields is None:
                return
        self._decode_list(rp, raw, fields, base, order, len(raw), {})

    def _check_checksum(self, rp: list[Any], raw: bytes, fr: dict[str, Any]) -> None:
        cs = fr.get("checksum")
        if cs and cs["algorithm"] == "crc16-modbus":
            self._check_crc16(rp, raw, fr, cs)
            return
        if not cs or cs["algorithm"] != "sum8":
            return  # unknown algorithm: nothing to verify
        first, last = cs["covers"]
        if max(cs["offset"], last) >= len(raw):
            self.add(rp, "checksum position lies beyond the end of the example")
            return
        want = sum(raw[first : last + 1]) & 0xFF
        got = raw[cs["offset"]]
        if got != want:
            self.add(
                rp,
                f"checksum byte at offset {cs['offset']} is 0x{got:02X} but the sum8 of bytes "
                f"{first}..{last} is 0x{want:02X}",
            )

    def _check_crc16(
        self, rp: list[Any], raw: bytes, fr: dict[str, Any], cs: dict[str, Any]
    ) -> None:
        """Big-data examples: the check field must hold the CRC-16/MODBUS of the payload."""
        if fr.get("kind") != "length-prefixed":
            return
        f = next((h for h in fr.get("header", []) if h.get("name") == cs.get("field")), None)
        base = fr["header_length"]
        if f is None or len(raw) < base:
            return
        got = self._read_uint(raw, f, fr.get("byte_order", "little"))
        if got is None:
            return
        want = _crc16_modbus(raw[base:])
        if got != want:
            wire = want.to_bytes(2, "little").hex(" ").upper()
            self.add(
                rp,
                f"check field '{f['name']}' is 0x{got:04X} but the crc16-modbus of the payload "
                f"is 0x{want:04X} (wire bytes {wire})",
            )

    @staticmethod
    def _read_uint(raw: bytes, f: dict[str, Any], order: str) -> int | None:
        size = _field_size(f)
        if not size or f["offset"] + size > len(raw) or f["type"] not in _SIZES:
            return None
        return int.from_bytes(raw[f["offset"] : f["offset"] + size], f.get("endian", order))

    def _decode_list(
        self,
        rp: list[Any],
        raw: bytes,
        fields: list[dict[str, Any]],
        base: int,
        order: str,
        limit: int,
        vals: dict[str, int],
    ) -> None:
        """Decode fields at ``base`` + offset; ``vals`` collects scalar values by field name."""
        for f in fields:
            self._decode(rp, raw, f, base, order, limit, vals)

    def _decode(
        self,
        rp: list[Any],
        raw: bytes,
        f: dict[str, Any],
        base: int,
        order: str,
        limit: int,
        vals: dict[str, int],
    ) -> None:
        t, name = f["type"], f["name"]
        off = base + f["offset"]
        size = _field_size(f)
        label = f"field '{name}' (offset {f['offset']}, {t})"
        if t == "records":
            self._decode_records(rp, raw, f, off, order, limit, vals, label)
            return
        if size is None:
            if off >= limit:
                self.add(rp, f"{label} starts beyond the end of the example")
            elif t in ("bytes", "utf8"):
                self._collect(f, raw[off:limit])
            return
        if off + size > limit:
            self.add(rp, f"{label} needs {size} byte(s) but the data ends at byte {limit - 1}")
            return
        if t in ("bytes", "utf8"):
            self._collect(f, raw[off : off + size])
            return
        endian = f.get("endian", order)
        item = f["item"] if t == "array" else t
        step = _SIZES[item]
        items: list[int] = []
        for n in range(size // step):
            chunk = raw[off + n * step : off + (n + 1) * step]
            who = label if t != "array" else f"{label} item {n}"
            value, problem = self._scalar(item, chunk, endian)
            if problem:
                self.add(rp, f"{who}: {problem}")
                continue
            if t != "array":
                vals[name] = value
                self._collect(f, value)
            items.append(value)
            self._check_value(rp, who, f, value)
        if t == "array":
            self._collect(f, items)

    def _collect(self, f: dict[str, Any], value: Any) -> None:
        if self.collect is not None:
            self.collect.append((self._prefix + f["name"], show_value(f, value)))

    def _decode_records(
        self,
        rp: list[Any],
        raw: bytes,
        f: dict[str, Any],
        off: int,
        order: str,
        limit: int,
        vals: dict[str, int],
        label: str,
    ) -> None:
        end = limit
        if "length_from" in f:
            if f["length_from"] not in vals:
                self.add(rp, f"{label}: length_from '{f['length_from']}' was not decoded before it")
                return
            end = off + vals[f["length_from"]] + f.get("length_adjust", 0)
            if end > limit or end < off:
                self.add(rp, f"{label}: length_from '{f['length_from']}' gives {end - off} bytes")
                return
        count = f.get("count")
        if "count_from" in f:
            if f["count_from"] not in vals:
                self.add(rp, f"{label}: count_from '{f['count_from']}' was not decoded before it")
                return
            count = vals[f["count_from"]]
        pos, done = off, 0
        while (count is None or done < count) and pos < end:
            local: dict[str, int] = {}
            outer = self._prefix
            self._prefix = f"{outer}{f['name']}[{done}]."
            self._decode_list(rp, raw, f["fields"], pos, order, end, local)
            self._prefix = outer
            if "record_size" in f:
                size = f["record_size"]
            elif f["record_size_from"] in local:
                size = local[f["record_size_from"]] + f.get("record_size_adjust", 0)
            else:
                self.add(rp, f"{label}: record_size_from '{f['record_size_from']}' not found")
                return
            if size < 1 or pos + size > end:
                self.add(
                    rp,
                    f"{label}: record {done} is {size} byte(s) but only {end - pos} are left",
                )
                return
            pos += size
            done += 1
        if count is not None and done < count:
            self.add(rp, f"{label} expects {count} record(s) but the data holds {done}")

    @staticmethod
    def _scalar(t: str, chunk: bytes, endian: str) -> tuple[int | None, str | None]:
        if t == "bcd":
            hi, lo = chunk[0] >> 4, chunk[0] & 0x0F
            if hi > 9 or lo > 9:
                return None, f"byte 0x{chunk[0]:02X} is not valid BCD (each digit must be 0 to 9)"
            return hi * 10 + lo, None
        value = int.from_bytes(chunk, endian, signed=t in _SIGNED)
        if t == "bool" and value not in (0, 1):
            return None, f"value {value} is not a boolean (expected 0 or 1)"
        return value, None

    def _check_value(self, rp: list[Any], who: str, f: dict[str, Any], value: int) -> None:
        if "const" in f and value != f["const"]:
            self.add(rp, f"{who}: value {value} but the spec says it is always {f['const']}")
        if f["type"] == "enum" and str(value) not in {str(k) for k in f["values"]}:
            known = ", ".join(f"{k}={v}" for k, v in f["values"].items())
            self.add(rp, f"{who}: value {value} is not in values ({known})")
        rng = f.get("range")
        if rng and not rng[0] <= value <= rng[1]:
            self.add(rp, f"{who}: value {value} is outside the range {rng[0]}..{rng[1]}")

    # -- rule 6 ---------------------------------------------------------------------------------

    def check_wellness(self) -> None:
        def bad(parts: list[Any], text: Any) -> None:
            if isinstance(text, str) and WELLNESS_FORBIDDEN.search(text):
                self.add(
                    parts,
                    f"{text!r} names a blood pressure or blood glucose measurement; this project "
                    "is wellness only and does not allow it",
                )

        def walk(obj: Any, parts: list[Any]) -> None:
            if isinstance(obj, dict):
                for k, v in obj.items():
                    if k in ("sources", "remove"):
                        continue
                    if k == "name" or (k == "kind" and "match" in obj):
                        bad(parts + [k], v)
                    elif k in ("values", "bits") and isinstance(v, dict):
                        for key, label in v.items():
                            bad(parts + [k, key], label)
                    walk(v, parts + [k])
            elif isinstance(obj, list):
                for i, v in enumerate(obj):
                    walk(v, parts + [i])

        walk(self.spec, [])
        for i, feat in enumerate(self.spec.get("features", [])):
            bad(["features", i], feat)


# ---------------------------------------------------------------- driver -----------------------


def _guess_root(path: Path) -> Path:
    resolved = path.resolve()
    depth = {PLATFORM_FILE: 2, DEVICE_FILE: 3}.get(resolved.name)
    if depth is not None and len(resolved.parents) > depth:
        cand = resolved.parents[depth]
        if (cand / "platforms").is_dir():
            return cand
    return find_root(resolved.parent)


def _validate_file(path: Path, root: Path | None, cache: dict[Path, list[Issue]]) -> list[Issue]:
    key = path.resolve()
    if key in cache:
        return cache[key]
    pairs = _validate_pairs(path, root, cache)
    cache[key] = [Issue(str(path), loc, msg) for loc, msg in pairs]
    return cache[key]


def _validate_pairs(
    path: Path, root: Path | None, cache: dict[Path, list[Issue]]
) -> list[tuple[str, str]]:
    try:
        data = read_yaml(path)
    except SpecError as e:
        text = str(e)
        prefix = f"{path}: "
        return [("(file)", text[len(prefix) :] if text.startswith(prefix) else text)]

    pairs: list[tuple[str, str]] = []
    pairs += _schema_issues(_raw_validator(), _jsonable(data))
    pairs += _folder_issues(path, data)
    if pairs:
        return pairs  # fix the file's own mistakes before looking deeper

    spec = data
    if data["kind"] == "device":
        try:
            root = root or _guess_root(path)
        except SpecError as e:
            return [("extends", str(e))]
        parent = data["extends"]
        ppath = root / "platforms" / parent / PLATFORM_FILE
        if not ppath.is_file():
            known = sorted(p.parent.name for p in list_platforms(root))
            return [
                (
                    "extends",
                    f"unknown platform {parent!r}; expected the id of a platform folder "
                    f"({', '.join(known) or 'none found'} under {root / 'platforms'})",
                )
            ]
        parent_issues = _validate_file(ppath, root, cache)
        if parent_issues:
            return [
                (
                    "extends",
                    f"platform {parent!r} has {len(parent_issues)} issue(s) of its own "
                    f"(first: {parent_issues[0].location}: {parent_issues[0].message}); "
                    f"fix {ppath} first",
                )
            ]
        spec = merge_spec(read_yaml(ppath), data)
        merged = _schema_issues(_merged_validator(), _jsonable(spec))
        if merged:
            return [(f"after merging with {parent}: {loc}", msg) for loc, msg in merged]

    checker = _Checker(spec)
    checker.check_unique_names(data)
    checker.check_sources()
    checker.check_verified(data)
    checker.check_references()
    checker.check_advertising()
    checker.check_unique_ids()
    checker.check_all_fields()
    checker.check_all_examples()
    checker.check_wellness()
    return checker.found


def _folder_issues(path: Path, data: dict[str, Any]) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    resolved = path.resolve()
    expected_kind = {PLATFORM_FILE: "platform", DEVICE_FILE: "device"}.get(resolved.name)
    if expected_kind and data.get("kind") != expected_kind:
        out.append(("kind", f"file {resolved.name} must have kind: {expected_kind}"))
    if not expected_kind:
        return out
    folder = resolved.parent.name
    if isinstance(data.get("id"), str) and data["id"] != folder:
        out.append(("id", f"id {data['id']!r} does not match its folder name {folder!r}"))
    if expected_kind == "device" and isinstance(data.get("category"), str):
        cat = resolved.parent.parent.name
        if data["category"] != cat:
            out.append(
                (
                    "category",
                    f"category {data['category']!r} does not match its parent folder {cat!r}",
                )
            )
    return out


def validate_path(path: str | Path, root: Path | None = None) -> list[Issue]:
    """Validate one platform or device file; an empty list means it is clean."""
    return list(_validate_file(Path(path), root, {}))


def validate_all(root: Path | None = None) -> dict[Path, list[Issue]]:
    """Validate every platforms/*/platform.yaml and devices/*/*/device.yaml under ``root``."""
    root = root or find_root()
    cache: dict[Path, list[Issue]] = {}
    files = list_platforms(root) + list_devices(root)
    return {p: list(_validate_file(p, root, cache)) for p in files}
