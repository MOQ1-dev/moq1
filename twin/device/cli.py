"""``moq1 device ...`` handlers. The parser lives in ``moq1.cli``; output rules in docs/cli.md."""

from __future__ import annotations

import argparse
import asyncio
import math
import sys
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any

from moq1.cliutil import (
    EXIT_CHECK_FAILED,
    EXIT_DEVICE,
    EXIT_OK,
    EXIT_USAGE,
    emit,
    emit_line,
    fail,
    wants_json,
)
from moq1.device.ble import BleClient, BleError, Found
from moq1.device.session import DEFAULT_CONNECT_TIMEOUT, DeviceSession, Result
from moq1.spec import SpecError, find_root
from moq1.transports.runner import load_twin_spec
from moq1.untrusted import text_field_names, untrusted, wrap_result

REQUEST_WAIT = 5.0  # longest `connect` waits for one answer


def run(args: argparse.Namespace) -> int:
    action = args.device_command
    prog = f"moq1 device {action}"
    handler = {
        "scan": _scan,
        "connect": _connect,
        "send": _send,
        "record": _record,
        "verify": _verify,
    }[action]
    if action == "verify" and getattr(args, "target", None):
        args.device = args.target  # `moq1 device verify band-qc-01`
    try:
        spec = load_twin_spec(args.device)
    except SpecError as e:
        return fail(args, prog, str(e), EXIT_USAGE)
    # a streaming command reports an error after its first line as one more JSON Lines record
    kind = lambda: "error" if getattr(args, "streamed", False) else None  # noqa: E731
    try:
        return asyncio.run(handler(args, spec, prog))
    except BleError as e:
        return fail(args, prog, str(e), EXIT_DEVICE, type=kind(), detail=e.detail)
    except TimeoutError as e:
        return fail(args, prog, f"timed out: {e}", EXIT_DEVICE, type=kind())
    except (ValueError, OSError) as e:  # unknown command, bad field values, bad hex, bad dir
        return fail(args, prog, str(e), EXIT_USAGE, type=kind())


def make_client(args: argparse.Namespace, spec: dict[str, Any]) -> BleClient:
    if getattr(args, "sim", False):
        from moq1.device.loopback import LoopbackBleClient

        return LoopbackBleClient(spec, name=getattr(args, "name", None))
    from moq1.device.bleak_client import BleakBleClient

    # the "found already connected to this mac" line goes to stderr in text mode only
    return BleakBleClient(notice=(lambda _line: None) if wants_json(args) else None)


def _session(args: argparse.Namespace, spec: dict[str, Any]) -> DeviceSession:
    capture_dir = Path(args.capture_dir) if getattr(args, "capture_dir", None) else None
    return DeviceSession(make_client(args, spec), spec, capture_dir)


async def _open(session: DeviceSession, args: argparse.Namespace) -> Found:
    """Scan fresh, pick the device (``--address``, ``--name`` or the one match), connect."""
    return await session.connect(
        args.address,
        args.timeout,
        getattr(args, "name", None),
        connect_timeout=getattr(args, "connect_timeout", DEFAULT_CONNECT_TIMEOUT),
    )


def shown_name(found: Found) -> Any:
    """The name of a device for ``--json``: the friendly name of a device of the family, never
    its advertised name; for a device outside the family the advertised name, marked untrusted."""
    return found.label if found.matches else untrusted(found.name, "device")


def _display(path: Path | None) -> str | None:
    if path is None:
        return None
    try:
        return path.resolve().relative_to(find_root().resolve()).as_posix()
    except (ValueError, SpecError):
        return str(path)


async def _scan(args: argparse.Namespace, spec: dict[str, Any], prog: str) -> int:
    session = _session(args, spec)
    found = await session.scan(args.timeout, all_devices=args.all)
    # by default only the kind of the chosen spec (a band for the default device, a ring for
    # --device ring-qc-01); --all lists everything seen. a match whose advertisement names no
    # category stays listed, as connect would take it too (same rule as DeviceSession.select)
    kind = None if args.all else session.spec.get("category")
    if kind:
        found = [f for f in found if f.matches and f.category in (None, kind)]
    if not found:
        what = "devices" if args.all else f"{kind} devices" if kind else "devices that match"
        hint = "" if args.all else " (try --all; see docs/real-device.md)"
        return fail(args, prog, f"no {what} found{hint}", EXIT_DEVICE)
    lines = [
        f"{'*' if f.matches else ' '} {f.address}  {f.rssi}  {f.label or '(no name)'}"
        + (f"  [{f.category or 'category unknown'}]" if f.matches else "")
        for f in found
    ]
    emit(
        args,
        {
            "simulated": session.simulated,
            "service_uuid": session.service_uuid,
            "category_filter": kind,
            "devices": [
                # category and matched_by are words from the spec's rules, not device text; a
                # device of the family shows its friendly name (ours), anything else its
                # advertised name, marked as untrusted
                {**f.to_dict(), "name": shown_name(f)}
                for f in found
            ],
        },
        f"{len(found)} device(s); * matches the spec's advertising rules (band or ring)\n"
        + "\n".join(lines),
    )
    return EXIT_OK


async def _connect(args: argparse.Namespace, spec: dict[str, Any], prog: str) -> int:
    notes: list[str] = []
    wait = min(args.timeout, REQUEST_WAIT)
    async with _session(args, spec) as session:
        found = await _open(session, args)
        for command, key in (("firmware_version", "firmware"), ("hardware_version", "hardware")):
            if command not in session.codec.commands:
                notes.append(f"the spec has no {command} command; skipped")
                continue
            await session.request(command, wait=wait)
            if key not in session.state:
                notes.append(f"no {key} version read")
        battery = None
        if "battery" in session.codec.commands:
            res = await session.request("battery", wait=wait)
            if res.complete:
                battery = session.state.get("battery")
            else:
                notes.append("no battery answer within the wait")
        else:
            notes.append("the spec has no battery command; skipped")
        firmware, hardware = session.state.get("firmware"), session.state.get("hardware")
        payload = {
            "simulated": session.simulated,
            "address": found.address,
            "name": shown_name(found),
            "firmware": untrusted(firmware, "device"),
            "hardware": untrusted(hardware, "device"),
            "battery": battery,
            "capture": _display(session.capture_path),
        }
    if notes:
        payload["notes"] = notes
    text = [
        f"connected to {found.label or found.address}{' (simulated)' if session.simulated else ''}",
        f"  firmware: {firmware}",
        f"  hardware: {hardware}",
        f"  battery:  {battery}",
        *[f"  note: {n}" for n in notes],
        f"  capture:  {payload['capture']}",
    ]
    emit(args, payload, "\n".join(text))
    return EXIT_OK


def parse_value(text: str) -> Any:
    """``12`` and ``0x0C`` are numbers, ``true``/``false`` booleans, anything else a string."""
    low = text.lower()
    if low in ("true", "false"):
        return low == "true"
    for convert in (int, lambda t: int(t, 0), float):
        try:
            value = convert(text)
        except ValueError:
            continue
        if isinstance(value, float) and not math.isfinite(value):
            break
        return value
    return text


def parse_fields(items: list[str]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    for item in items:
        name, sep, text = item.partition("=")
        if not sep or not name:
            raise ValueError(f"bad field {item!r}; use FIELD=VALUE")
        values[name] = parse_value(text)
    return values


async def _send(args: argparse.Namespace, spec: dict[str, Any], prog: str) -> int:
    command = args.send_command
    if args.hex is not None and command:
        raise ValueError("give a COMMAND or --hex, not both")
    if args.hex is None and not command:
        raise ValueError("give a COMMAND (e.g. battery) or --hex HEX")
    raw = None
    if args.hex is not None:
        try:
            raw = bytes.fromhex(args.hex)
        except ValueError as e:
            raise ValueError(f"bad hex {args.hex!r}: {e}") from e
        if not raw:
            raise ValueError("--hex is empty")
    values = parse_fields(args.fields)
    async with _session(args, spec) as session:
        if command:
            session._known(command)  # fail on a bad name before connecting
        await _open(session, args)
        if raw is not None:
            result = await session.send_raw(raw, wait=args.wait)
        else:
            result = await session.request(command, values, wait=args.wait)
    payload = {
        "simulated": session.simulated,
        **wrap_result(result.to_dict(), text_field_names(spec)),
        "capture": _display(session.capture_path),
    }
    emit(args, payload, _send_text(result, payload["capture"]))
    return EXIT_OK


async def _record(args: argparse.Namespace, spec: dict[str, Any], prog: str) -> int:
    from moq1.device.record import RecordState, record

    minutes = getattr(args, "minutes", None)
    if minutes is not None:
        if not (minutes > 0 and math.isfinite(minutes)):
            raise ValueError("--minutes must be a number above 0")
        seconds = minutes * 60
    else:
        if not (args.duration > 0 and math.isfinite(args.duration)):
            raise ValueError("--duration must be a number of seconds above 0")
        seconds = args.duration
    if args.out:
        out = Path(args.out)
    else:
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        sim = "-sim" if getattr(args, "sim", False) else ""
        out = (
            find_root()
            / "captures"
            / "recordings"
            / f"{stamp}-{spec.get('id', 'device')}{sim}.jsonl"
        )
        n = 1
        while out.exists():
            out = out.with_name(f"{stamp}-{spec.get('id', 'device')}{sim}-{n}.jsonl")
            n += 1
    state = RecordState(out)

    def on_sample(sample: dict[str, Any]) -> None:
        args.streamed = True
        text = (
            f"t={sample['t']:>5.0f}s  heart rate {sample['heart_rate']}  steps {sample['steps']}  "
            f"calories {sample['calories']}  distance {sample['distance']} m"
        )
        emit_line(
            args, {"ok": True, "type": "sample", **sample}, text if sample["t"] % 5 == 0 else None
        )

    async with _session(args, spec) as session:
        state.simulated = session.simulated
        await _open(session, args)
        if not wants_json(args):
            print(f"recording {seconds:g} s to {_display(out)} (Ctrl-C stops early)", flush=True)
        try:
            await record(session, out, seconds, state, on_sample)
        except asyncio.CancelledError:  # Ctrl-C: the stop was sent; keep what was recorded
            state.interrupted = True
    notes = list(state.notes)
    if state.samples == 0:
        notes.append("no heart-rate reading arrived, so no sample was written; is the band worn?")
    payload = {
        "ok": True,
        "type": "summary",
        "simulated": state.simulated,
        "path": _display(out),
        "samples": state.samples,
        "duration_s": state.duration_s,
        "capture": _display(session.capture_path),
    }
    if state.interrupted:
        payload["interrupted"] = True
    if notes:
        payload["notes"] = notes
    text = [f"recorded {state.samples} sample(s) over {state.duration_s:g} s to {payload['path']}"]
    text += [f"  note: {n}" for n in notes]
    text.append(f"  capture: {payload['capture']}")
    emit_line(args, payload, "\n".join(text))
    return EXIT_OK


async def _verify(args: argparse.Namespace, spec: dict[str, Any], prog: str) -> int:
    from moq1 import docs, sdkgen
    from moq1.device import verify_report as vr
    from moq1.device.probes import Prober, ProbeResult
    from moq1.device.verify import Verifier
    from moq1.spec import device_path

    root = find_root()
    device = spec.get("id", args.device)
    try:
        device_file = device_path(device, root)
    except SpecError as e:
        return fail(args, prog, f"{e}; verify needs a device id from this repository", EXIT_USAGE)
    probes: list[ProbeResult] | None = None
    async with _session(args, spec) as session:
        await _open(session, args)
        simulated = session.simulated
        verifier = Verifier(session)
        results = await verifier.run()
        if not getattr(args, "no_probes", False):
            probes = await Prober(session, verifier.heard, _person(args)).run()
        capture = _display(session.capture_path)
    now = datetime.now()
    report = vr.build_report(device, results, simulated, args.dry_run, now, probes)
    proven = vr.upgraded_targets(results)
    write = not simulated and not args.dry_run and bool(proven)
    upgraded = proven if write else []
    directory = Path(args.report_dir) if args.report_dir else device_file.parent / "verification"
    md = vr.write_report(report, upgraded, directory, now)
    report_rel = _display(md)
    if write:
        try:
            vr.write_verified_block(device_file, proven, report["date"], report_rel, root)
            docs.write(root)
            # the generated SDK embeds confidence too; keep `moq1 sdk --check` green
            for target in sdkgen.TARGETS:
                if sdkgen.core.default_out(root, target).is_dir():
                    sdkgen.generate(root, target)
        except (vr.VerifyWriteError, docs.DocsError, SpecError, sdkgen.SdkError) as e:
            return fail(args, prog, str(e), EXIT_USAGE)
    payload: dict[str, Any] = {
        "ok": report["ok"],
        "simulated": simulated,
        "dry_run": args.dry_run,
        "device": device,
        "report": report_rel,
        "results": [r.to_dict() for r in results],
        "upgraded": upgraded,
        "conflicts": report["conflicts"],
        "capture": capture,
    }
    if not write:
        payload["would_upgrade"] = proven
    if probes is not None:  # the report's (redacted in a real run) form, without packets
        payload["probes"] = [
            {k: v for k, v in p.items() if k != "evidence"} for p in report["probes"]
        ]
    # the terminal (never committed) also shows the probes' body figures; JSON is the report form
    figures = {p.question: p.figures for p in probes or [] if p.figures}
    emit(args, payload, _verify_text(payload, results, figures))
    return EXIT_OK if report["ok"] else EXIT_CHECK_FAILED


def _person(args: argparse.Namespace) -> Callable[[str], str] | None:
    """Asks a person a question on the terminal, or None when nobody can be asked: JSON output,
    a simulated run or a stdin that is not a terminal. (Tests replace this function.)"""
    if wants_json(args) or getattr(args, "sim", False) or not sys.stdin.isatty():
        return None
    return lambda prompt: input(f"{prompt} ")


def _verify_text(
    payload: dict[str, Any], results: list[Any], figures: dict[str, str] | None = None
) -> str:
    lines = []
    if payload["simulated"]:
        lines.append("SIMULATED: a practice run against the twin; nothing is upgraded")
    elif payload["dry_run"]:
        lines.append("dry run: the report is written, device.yaml is not changed")
    for r in results:
        lines.append(f"  {r.status:<10} {r.check:<20} {r.detail}")
        for c in r.conflicts:
            lines.append(f"      spec says: {c['spec']}")
            lines.append(f"      band sent: {c['band']}")
    if payload.get("probes"):
        lines.append("open questions (probes only report; device.yaml is not edited):")
        for p in payload["probes"]:
            lines.append(f"  {p['status']:<13} {p['question']:<22} {p['answer'] or '-'}")
            if (figures or {}).get(p["question"]):
                where = "" if payload["simulated"] else "; not in the report"
                lines.append(f"  {'':<13} {'':<22} ({figures[p['question']]}{where})")
    n_up, n_would = len(payload["upgraded"]), len(payload.get("would_upgrade", []))
    lines.append(
        f"{n_up} spec item(s) upgraded to verified"
        if not payload.get("would_upgrade") and not payload["simulated"] and not payload["dry_run"]
        else f"{n_would} spec item(s) would be upgraded on a real run"
    )
    lines.append(f"report: {payload['report']}")
    return "\n".join(lines)


def _send_text(result: Result, capture: str | None) -> str:
    lines = []
    if result.request_hex:
        lines.append(f"sent {result.command or 'raw'}: {result.request_hex}")
    for a in result.answers:
        lines.append(f"  <- {a.summary() or a.hex}")
        if a.unknown_fields:
            lines.append(f"     relies on unknown spec items: {', '.join(a.unknown_fields)}")
    if result.unknown_fields:
        lines.append(f"  request relies on unknown spec items: {', '.join(result.unknown_fields)}")
    if not result.answers:
        lines.append("  (no answer)" if result.complete else "  (no answer within the wait)")
    elif not result.complete:
        lines.append("  (answer incomplete within the wait)")
    lines.append(f"capture: {capture}")
    return "\n".join(lines)
