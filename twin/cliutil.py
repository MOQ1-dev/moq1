"""Shared output rules for every ``moq1`` command (see docs/cli.md).

- Text by default, for people. With ``--json``: exactly one JSON object on stdout (streaming
  commands print JSON Lines, one object per line, each with a ``type`` key).
- Every JSON object has ``ok`` (bool). Errors: ``{"ok": false, "error": "<message>"}`` on stdout
  with ``--json``; the message also goes to stderr as ``moq1 <command>: <message>``.
- Exit codes: 0 ok, 1 a check failed (validate issues, stale docs, verify conflicts),
  2 bad usage or input, 3 device or connection problem (not found, Bluetooth off, timeout).
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any

EXIT_OK = 0
EXIT_CHECK_FAILED = 1
EXIT_USAGE = 2
EXIT_DEVICE = 3


def to_jsonable(value: Any) -> Any:
    """Make decoded values JSON-safe: sets become sorted lists, bytes become hex."""
    if isinstance(value, dict):
        return {str(k): to_jsonable(v) for k, v in value.items()}
    if isinstance(value, set | frozenset):
        return sorted(to_jsonable(v) for v in value)
    if isinstance(value, list | tuple):
        return [to_jsonable(v) for v in value]
    if isinstance(value, bytes | bytearray):
        return bytes(value).hex(" ").upper()
    return value


def dumps(payload: dict[str, Any], pretty: bool = True) -> str:
    return json.dumps(to_jsonable(payload), indent=2 if pretty else None, sort_keys=False)


def wants_json(args: argparse.Namespace) -> bool:
    return bool(getattr(args, "json", False))


def emit(args: argparse.Namespace, payload: dict[str, Any], text: str | None = None) -> None:
    """Print a result: JSON (with ``ok`` defaulting to True) or the given text."""
    if wants_json(args):
        print(dumps({"ok": True, **payload}), flush=True)
    elif text is not None:
        print(text, flush=True)


def emit_line(args: argparse.Namespace, payload: dict[str, Any], text: str | None = None) -> None:
    """One JSON Lines record (streaming commands) or one text line."""
    if wants_json(args):
        print(dumps(payload, pretty=False), flush=True)
    elif text is not None:
        print(text, flush=True)


def fail(
    args: argparse.Namespace,
    prog: str,
    message: str,
    code: int = EXIT_USAGE,
    type: str | None = None,
    detail: str | None = None,
) -> int:
    """Report an error per the contract above and return the exit code.

    Streaming commands pass ``type="error"``: the record is then one compact JSON Lines object
    ``{"ok": false, "type": "error", "error": ...}``.

    ``detail`` is for the person at the terminal only (stderr); it may hold device-supplied text
    and never goes into the JSON.
    """
    print(f"{prog}: {message}", file=sys.stderr, flush=True)
    if detail:
        print(f"  {detail}", file=sys.stderr, flush=True)
    if wants_json(args):
        if type:
            print(dumps({"ok": False, "type": type, "error": message}, pretty=False), flush=True)
        else:
            print(dumps({"ok": False, "error": message}), flush=True)
    return code


def add_json_flag(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--json",
        action="store_true",
        default=argparse.SUPPRESS,
        help="machine-readable output (see docs/cli.md)",
    )


def changing_by_first_byte(commands: Any, raw: bytes) -> str | None:
    """Fallback guard for a raw packet that does not decode (bad checksum, wrong length): match
    its command byte, with the error flag (0x80) masked off, against every command the spec
    marks ``changes_device``. Returns that command's name, else None."""
    if not raw:
        return None
    first = raw[0] & 0x7F
    for cmd in commands.values():
        cid = cmd.get("id")
        if cmd.get("changes_device") and isinstance(cid, int) and cid & 0x7F == first:
            return cmd["name"]
    return None
