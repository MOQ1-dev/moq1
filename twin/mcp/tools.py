"""The eleven MCP tools: definitions (JSON Schema) and dispatch onto a target.

Every successful result has ``ok: true``, ``target`` and ``simulated``; a failure is the same
shape with ``ok: false`` and ``error``, returned as an ``isError`` result (never a JSON-RPC error).
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from moq1 import appconfig
from moq1.appconfig import AppConfigError
from moq1.cliutil import changing_by_first_byte, to_jsonable
from moq1.core.codec import Codec
from moq1.docs.render import answer_shape, id_text
from moq1.explain import ExplainError, explain_packet, parse_hex
from moq1.mcp.protocol import InvalidParams, UnknownTool
from moq1.mcp.targets import MAX_WAIT_S, Target, TargetError
from moq1.spec import SpecError, device_path, find_root
from moq1.transports.base import FAULTS, SETTABLE
from moq1.untrusted import (
    NOTICE,
    text_commands,
    text_field_names,
    untrusted,
    wrap_explained,
    wrap_result,
)

log = logging.getLogger("moq1.mcp")

Handler = Callable[["Toolbox", dict[str, Any]], Awaitable[dict[str, Any]]]


class ArgError(ValueError):
    """The tool arguments do not match the input schema."""


# ----------------------------------------------------------------------------- validation


def _type_ok(value: Any, kind: str) -> bool:
    if kind == "string":
        return isinstance(value, str)
    if kind == "boolean":
        return isinstance(value, bool)
    if kind == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if kind == "number":
        return isinstance(value, int | float) and not isinstance(value, bool)
    if kind == "object":
        return isinstance(value, dict)
    if kind == "null":
        return value is None
    return False


def validate_args(schema: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    """Check ``args`` against a small subset of JSON Schema (the one the tools use) and fill in
    defaults. Raises ``ArgError`` with a message an agent can act on."""
    props: dict[str, Any] = schema.get("properties", {})
    extra = sorted(set(args) - set(props))
    if extra:
        raise ArgError(f"unknown argument(s) {extra}; accepted: {sorted(props)}")
    out: dict[str, Any] = {}
    for name in schema.get("required", []):
        if name not in args:
            raise ArgError(f"missing required argument {name!r}")
    for name, spec in props.items():
        if name not in args:
            if "default" in spec:
                out[name] = spec["default"]
            continue
        value = args[name]
        kinds = spec["type"] if isinstance(spec.get("type"), list) else [spec.get("type")]
        if kinds != [None] and not any(_type_ok(value, k) for k in kinds):
            raise ArgError(f"{name} must be of type {'/'.join(kinds)}, got {value!r}")
        if "enum" in spec and value not in spec["enum"]:
            raise ArgError(f"{name} must be one of {spec['enum']}, got {value!r}")
        if isinstance(value, int | float) and not isinstance(value, bool):
            if "minimum" in spec and value < spec["minimum"]:
                raise ArgError(f"{name} must be at least {spec['minimum']}")
            if "maximum" in spec and value > spec["maximum"]:
                raise ArgError(f"{name} must be at most {spec['maximum']}")
            if "exclusiveMinimum" in spec and value <= spec["exclusiveMinimum"]:
                raise ArgError(f"{name} must be greater than {spec['exclusiveMinimum']}")
        out[name] = value
    return out


# ----------------------------------------------------------------------------- tool table


@dataclass
class Tool:
    name: str
    description: str
    schema: dict[str, Any]
    handler: Handler
    twin_only: bool = False

    def listing(self) -> dict[str, Any]:
        return {"name": self.name, "description": self.description, "inputSchema": self.schema}


def _obj(props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    schema: dict[str, Any] = {"type": "object", "properties": props, "additionalProperties": False}
    if required:
        schema["required"] = required
    return schema


async def _get_state(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    return await box.target.get_state()


async def _set_value(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    return await box.target.set_value(args["field"], args["value"])


async def _inject_fault(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    return await box.target.inject_fault(args["name"], args["on"], args["params"])


async def _play_recording(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    return await box.target.play_recording(args.get("name"), args["speed"], args["loop"])


def _changing_command(box: Toolbox, args: dict[str, Any]) -> str | None:
    """The command a send would run when the spec marks it ``changes_device``, else None."""
    name = args.get("command")
    if name is None and args.get("hex"):
        try:
            raw = parse_hex(args["hex"])
        except ExplainError:  # bad hex: the send itself reports it
            return None
        try:
            name = box.codec.decode(raw, "request").command
        except Exception:  # not decodable: fall back to the command byte
            return changing_by_first_byte(box.codec.commands, raw)
    cmd = box.codec.commands.get(name or "")
    return name if cmd and cmd.get("changes_device") else None


async def _send_command(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    guarded = _changing_command(box, args)
    if guarded and not args.get("confirm"):
        raise TargetError(f"this changes the device ({guarded}): pass confirm: true to send it")
    result = await box.target.send_command(
        args.get("command"), args["values"], args.get("hex"), min(args["wait_s"], MAX_WAIT_S)
    )
    return wrap_result(result, box.text_names)


async def _get_packet_log(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    out = await box.target.get_packet_log(args["limit"], args["since"])
    rows = [
        {**r, "summary": untrusted(r["summary"], "device")}
        if r.get("command") in box.text_commands and r.get("summary")
        else r
        for r in out["records"]
    ]
    return {**out, "records": rows}


async def _explain_packet(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    try:
        data = parse_hex(args["hex"])
        return wrap_explained(explain_packet(box.spec, data, args["direction"]), box.text_names)
    except ExplainError as e:
        raise TargetError(str(e)) from e


def _request_fields(cmd: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for f in (cmd.get("request") or {}).get("fields", []):
        item: dict[str, Any] = {"name": f["name"], "type": f["type"]}
        if f.get("values"):
            item["values"] = [str(v) for v in f["values"].values()]
        for key in ("range", "unit", "const"):
            if key in f:
                item[key] = f[key]
        item["confidence"] = f.get("confidence", "unknown")
        out.append(item)
    return out


async def _list_commands(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    rows = []
    for kind, pool in (("command", box.codec.commands), ("notification", box.codec.notifications)):
        for name, cmd in pool.items():
            rows.append(
                {
                    "name": name,
                    "kind": kind,
                    "id": id_text(cmd),
                    "summary": cmd.get("summary", ""),
                    "confidence": cmd.get("confidence", "unknown"),
                    "answer": answer_shape(cmd),
                    "request_fields": _request_fields(cmd) if kind == "command" else [],
                }
            )
    return {"device": box.spec.get("id"), "commands": rows}


async def _get_command_doc(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    name = args["name"]
    entry = box.codec.commands.get(name) or box.codec.notifications.get(name)
    if entry is None:
        raise TargetError(f"unknown command or notification {name!r}; call list_commands")
    try:
        doc = device_path(str(box.spec.get("id"))).parent / "commands" / f"{name}.md"
        if doc.is_file():
            return {"name": name, "source": "generated doc", "text": doc.read_text("utf-8")}
    except SpecError:
        pass
    text = yaml.safe_dump(to_jsonable(entry), sort_keys=False, allow_unicode=True)
    return {"name": name, "source": "spec entry", "text": text}


async def _compliance_checklist(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    from moq1 import compliance

    try:
        return compliance.checklist(args["region"])
    except compliance.ComplianceError as e:
        raise TargetError(str(e)) from e


class ToolError(TargetError):
    """A failure that also carries extra result keys (for example a list of errors)."""

    def __init__(self, message: str, **extra: Any):
        super().__init__(message)
        self.extra = extra


def _recording_names(state: dict[str, Any]) -> list[str]:
    names = []
    for item in state.get("recordings") or []:
        name = item.get("name") if isinstance(item, dict) else item
        if isinstance(name, dict):  # marked untrusted: the value is the file name
            name = name.get("value")
        if isinstance(name, str):
            names.append(name)
    return names


def _readable_config_path(path: str) -> Path:
    """The file an agent asked for, only when it is a .json file inside the folder the server
    runs in or the repo (symlinks are resolved first). A tool argument must not be a way to read
    any file on the machine, and schema errors quote the values they reject."""
    resolved = Path(path).resolve()
    if resolved.suffix.lower() != ".json":
        raise AppConfigError(f"{path}: must be a .json file")
    here = [find_root().resolve()]
    cwd = Path.cwd().resolve()
    if cwd not in (
        Path(cwd.anchor),
        Path.home().resolve(),
    ):  # never the whole disk or a home folder
        here.append(cwd)
    inside = [base for base in here if resolved.is_relative_to(base)]
    if not inside:
        raise AppConfigError(f"{path}: must be inside the repo or the folder the server runs in")
    # judged below the repo or working folder, so a checkout that itself lives in a hidden folder
    # still works; captures hold real-band recordings and node_modules holds other people's files
    # compared without case: on a case-insensitive disk "Captures" is the same folder
    parts = {part.casefold() for base in inside for part in resolved.relative_to(base).parts[:-1]}
    parts |= {resolved.name.casefold()} if resolved.name.startswith(".") else set()
    if "captures" in parts or "node_modules" in parts or any(p.startswith(".") for p in parts):
        raise AppConfigError(
            f"{path}: files under captures/, node_modules/ or a hidden folder are not read"
        )
    return resolved


async def _studio_config(box: Toolbox, args: dict[str, Any]) -> dict[str, Any]:
    path, given = args.get("path"), args.get("config")
    if (path is None) == (given is None):
        raise ToolError("give exactly one of path (a .json file) or config (an object)")
    try:
        base = appconfig.check_base_url(args["base_url"])
        config = appconfig.load(_readable_config_path(path)) if path is not None else given
        errors = appconfig.validate(config)
    except (AppConfigError, SpecError) as e:
        raise ToolError(str(e), errors=[str(e)]) from e
    if errors:
        raise ToolError("invalid config: " + "; ".join(errors), errors=errors)

    resolved = appconfig.resolve(config)
    notes = appconfig.notes(config)
    session_device = str(box.spec.get("id"))
    if resolved["device"] != session_device:
        notes.append(
            f"the twin runs {session_device} but the config is for {resolved['device']}: restart "
            f"`moq1 mcp {resolved['device']} --target twin` to see the app on its own device"
        )
    applied = None
    if args["play_sample"]:
        if box.target.kind != "twin":
            notes.append("the target is a real device: no sample recording was played")
        else:
            applied = await _apply_sample(box, resolved, session_device, notes)

    brand = appconfig.to_brand(resolved)
    out_config = {**config}
    if "name" in out_config:
        out_config["name"] = untrusted(str(out_config["name"]), "config")
    return {
        "config": out_config,
        "resolved": {**resolved, "name": untrusted(resolved["name"], "config")},
        "studio_link": untrusted(appconfig.studio_link(config, base), "config"),
        "brand": {**brand, "name": untrusted(brand["name"], "config")},
        "preview_only": appconfig.preview_only(resolved),
        "applied": applied,
        "notes": notes,
    }


async def _apply_sample(
    box: Toolbox, resolved: dict[str, Any], device: str, notes: list[str]
) -> dict[str, Any] | None:
    """Play the template's sample for the session's device in a loop, else ``resting``."""
    sample = appconfig.sample_for(resolved, device)
    available = _recording_names(await box.target.get_state())
    if sample is None or sample["recording"] not in available:
        wanted = sample["recording"] if sample else None
        if wanted:
            notes.append(f"the twin has no recording {wanted!r}; using resting")
        sample = {"recording": "resting", "speed": 1}
    if sample["recording"] not in available:
        notes.append("the twin has no recording to play")
        return None
    try:
        await box.target.play_recording(sample["recording"], float(sample["speed"]), True)
    except TargetError as e:
        notes.append(f"could not play the sample: {e}")
        return None
    return {"recording": sample["recording"], "speed": sample["speed"]}


def _compliance_ids() -> str:
    """Region ids for the tool description; a broken checklist must not break tool listing."""
    from moq1 import compliance

    try:
        return ", ".join(compliance.region_ids())
    except compliance.ComplianceError:
        return "see docs/compliance/checklist.yaml"


def build_tools() -> list[Tool]:
    return [
        Tool(
            "get_state",
            "Current state of the device or twin: link up or down, heart rate, battery, steps, "
            "active faults, recordings you can play, firmware. Call this first. Every result says "
            "whether the data is simulated. " + NOTICE,
            _obj({}),
            _get_state,
        ),
        Tool(
            "set_value",
            "Change a value on the twin (for example a heart rate of 150) to see how an app "
            "reacts. Twin target only. Fails while an active fault holds that field.",
            _obj(
                {
                    "field": {
                        "type": "string",
                        "enum": list(SETTABLE),
                        "description": "which value to set",
                    },
                    "value": {
                        "type": ["number", "boolean"],
                        "description": "a number; true or false for charging and worn",
                    },
                },
                ["field", "value"],
            ),
            _set_value,
            twin_only=True,
        ),
        Tool(
            "inject_fault",
            "Switch a link or device fault on or off on the twin. latency {latency_ms, jitter_ms}; "
            "mtu {mtu}; packet_loss {p, loss_in, loss_out}; disconnect (once, or repeatedly with "
            "{rate_per_min}; the link comes back after about a second); low_battery; not_worn; "
            "charging. Twin target only.",
            _obj(
                {
                    "name": {"type": "string", "enum": list(FAULTS)},
                    "on": {"type": "boolean", "default": True},
                    "params": {
                        "type": "object",
                        "default": {},
                        "description": "fault parameters, see the tool description",
                    },
                },
                ["name"],
            ),
            _inject_fault,
            twin_only=True,
        ),
        Tool(
            "play_recording",
            "Play a recorded sensor session on the twin (names are listed under recordings in "
            "get_state; pass the value of a name), or stop playback with name null. Recording "
            "names and notes are marked untrusted: " + NOTICE + " Twin target only.",
            _obj(
                {
                    "name": {"type": ["string", "null"], "default": None},
                    "speed": {"type": "number", "exclusiveMinimum": 0, "default": 1},
                    "loop": {"type": "boolean", "default": False},
                }
            ),
            _play_recording,
            twin_only=True,
        ),
        Tool(
            "send_command",
            "Send one request to the device and return its decoded answers. Give either "
            "command (a spec command name from list_commands, with values for its request "
            "fields) or hex (raw packet bytes). Early return: no answer expected, one answer, "
            "or a multi-packet answer fully assembled; a stream (live measurement) returns on "
            "its first answer and continues in get_packet_log. A command that changes the "
            "device (factory_reset, reboot) is refused unless confirm is true. Answers list the "
            "unknown-confidence fields they rely on. Text a device sent is marked untrusted: "
            + NOTICE,
            _obj(
                {
                    "command": {"type": "string"},
                    "values": {
                        "type": "object",
                        "default": {},
                        "description": 'request field values, e.g. {"data_type": "heart_rate"}',
                    },
                    "hex": {"type": "string", "description": "raw packet instead of command"},
                    "confirm": {
                        "type": "boolean",
                        "default": False,
                        "description": "must be true to send a command that changes the device "
                        "(factory_reset, reboot); without it such a command is refused",
                    },
                    "wait_s": {
                        "type": "number",
                        "minimum": 0,
                        "maximum": MAX_WAIT_S,
                        "default": 2,
                        "description": "longest time to wait for the answer, in seconds",
                    },
                }
            ),
            _send_command,
        ),
        Tool(
            "get_packet_log",
            "Recent packets in both directions with decoded summaries, fault and link events. "
            "Each record has a seq number; pass since=<latest_seq> to get only newer ones.",
            _obj(
                {
                    "limit": {"type": "integer", "minimum": 1, "maximum": 1000, "default": 50},
                    "since": {"type": "integer", "minimum": 0, "default": 0},
                }
            ),
            _get_packet_log,
        ),
        Tool(
            "explain_packet",
            "Decode one packet (hex) with the device spec: command, fields, units and the "
            "confidence of everything relied on. Same decoder as `moq1 decode`.",
            _obj(
                {
                    "hex": {"type": "string"},
                    "direction": {
                        "type": "string",
                        "enum": ["auto", "request", "response"],
                        "default": "auto",
                    },
                },
                ["hex"],
            ),
            _explain_packet,
        ),
        Tool(
            "list_commands",
            "Every command and notification in the spec: name, id, summary, confidence, answer "
            "shape (none, single, single (by kind), multi-packet, stream, read) and request "
            "fields with their allowed values.",
            _obj({}),
            _list_commands,
        ),
        Tool(
            "get_command_doc",
            "The full documentation of one command or notification: layout, fields, confidence, "
            "sources, examples and edge cases.",
            _obj({"name": {"type": "string"}}, ["name"]),
            _get_command_doc,
        ),
        Tool(
            "compliance_checklist",
            "Privacy and health-data checklist for where the builder's users are: consent, "
            "notices, data location, deletion, breach, per region. Not legal advice; the "
            f"result carries the disclaimer. Region is one of: {_compliance_ids()}, all, or "
            "unknown, which gives the strictest defaults when nobody can say where users "
            "are. us-wa, us-ca and us-other also include the federal us regimes. Ask the "
            "builder where their users are.",
            _obj(
                {
                    "region": {
                        "type": "string",
                        "description": "region id, or unknown for the strictest defaults",
                    }
                },
                ["region"],
            ),
            _compliance_checklist,
        ),
        Tool(
            "studio_config",
            "Read a moq1.app.json (the config the studio of /playground/ writes: template, "
            "modules, look, device, countries, platform), validate it, play its template's "
            "sample recording on the twin (looped) and return the studio link, so you can show "
            "the builder the app in /playground/. Give exactly one of path (a .json file, at "
            "most 64 KB) or config (the object itself). The result has the config as given, the "
            "resolved config (every key left out filled from the template), the link, the "
            "brand.json the web app would get, the modules that are preview only, what was "
            "applied to the twin and notes. The app name comes from a config someone wrote and "
            "is marked untrusted, and so is the whole studio_link (it carries the name "
            "URL-encoded; the brand tagline is left empty; error "
            "messages may quote values from the file, shortened): " + NOTICE + " Format: "
            "schemas/moq1.app.schema.json.",
            _obj(
                {
                    "path": {"type": "string", "description": "a moq1.app.json file"},
                    "config": {"type": "object", "description": "the config, as an object"},
                    "base_url": {
                        "type": "string",
                        "default": appconfig.DEFAULT_BASE,
                        "description": "where the studio is: https, or http://localhost:<port>",
                    },
                    "play_sample": {
                        "type": "boolean",
                        "default": True,
                        "description": "play the template's sample recording on the twin",
                    },
                }
            ),
            _studio_config,
        ),
    ]


class Toolbox:
    """Implements ``moq1.mcp.protocol.ToolProvider`` over one target and one spec."""

    def __init__(self, target: Target, spec: dict[str, Any]):
        self.target = target
        self.spec = spec
        self.codec = Codec(spec)
        self.text_names = text_field_names(spec)
        self.text_commands = text_commands(spec)
        self._tools = {t.name: t for t in build_tools()}

    def list_tools(self) -> list[dict[str, Any]]:
        return [t.listing() for t in self._tools.values()]

    def _base(self) -> dict[str, Any]:
        return {"target": self.target.kind, "simulated": self.target.simulated}

    async def call_tool(self, name: str, arguments: Any) -> tuple[dict[str, Any], bool]:
        tool = self._tools.get(name)
        if tool is None:
            raise UnknownTool(name)
        if arguments is None:
            arguments = {}
        if not isinstance(arguments, dict):
            raise InvalidParams("arguments must be an object")
        try:
            args = validate_args(tool.schema, arguments)
            if tool.twin_only and self.target.kind != "twin":
                raise TargetError(f"{name} is only available on the twin target")
            result = await tool.handler(self, args)
        except (ArgError, TargetError) as e:
            extra = getattr(e, "extra", {})
            return {"ok": False, **self._base(), "error": str(e), **extra}, True
        except Exception as e:
            log.exception("tool %s failed", name)
            return {
                "ok": False,
                **self._base(),
                "error": f"internal error in {name}: {type(e).__name__}: {e}",
            }, True
        return {"ok": True, **self._base(), **result}, False
