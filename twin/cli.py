"""Command-line entry point: ``moq1``.

Subcommands: ``twin``, ``demo``, ``device`` (scan, connect, send, record, verify), ``decode``,
``docs``, ``sdk``, ``validate``, ``mcp``, ``compliance``, ``app``. Every one supports ``--json``;
the output contract (shapes, exit codes) is in ``docs/cli.md`` and the helpers in
``moq1.cliutil``.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from pathlib import Path

from moq1 import __version__
from moq1.cliutil import EXIT_DEVICE, EXIT_USAGE, add_json_flag, emit, fail
from moq1.spec import SpecError, find_root
from moq1.spec.validate import Issue, validate_all, validate_path


class UsageError(Exception):
    """A command-line usage error, raised instead of exiting so ``--json`` can report it."""

    def __init__(self, prog: str, message: str, usage: str) -> None:
        super().__init__(message)
        self.prog = prog
        self.message = message
        self.usage = usage


class _Parser(argparse.ArgumentParser):
    # Subparsers are created with type(parent), so this covers every level.
    def error(self, message: str):  # type: ignore[override]
        raise UsageError(self.prog, message, self.format_usage())


def build_parser() -> argparse.ArgumentParser:
    parser = _Parser(
        prog="moq1",
        description="MOQ1 device twin, protocol tools and real-device bridge.",
    )
    parser.add_argument("--version", action="store_true", help="print the version and exit")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    sub = parser.add_subparsers(dest="command", metavar="COMMAND")

    val = sub.add_parser(
        "validate",
        help="check platform and device specs (schema and semantic rules)",
        description=(
            "Validate spec files. With no PATH, checks every platforms/*/platform.yaml and "
            "devices/*/*/device.yaml. Exit 0 when clean, 1 when there are issues, 2 on bad usage."
        ),
    )
    val.add_argument("paths", nargs="*", metavar="PATH", help="spec file(s) to check")
    val.add_argument(
        "--json", action="store_true", default=argparse.SUPPRESS, help="machine-readable output"
    )
    docs = sub.add_parser(
        "docs",
        help="generate protocol docs from the specs (or --check they are up to date)",
        description=(
            "Write protocol.md, protocol.txt, commands/*.md, the llms.txt block and CATALOG.md. "
            "With --check, write nothing and exit 1 if any generated file is stale, missing or "
            "extra."
        ),
    )
    docs.add_argument("--check", action="store_true", help="do not write; fail if out of date")
    docs.add_argument(
        "--json", action="store_true", default=argparse.SUPPRESS, help="machine-readable output"
    )
    _add_sdk(sub)
    twin = sub.add_parser(
        "twin",
        help="run the device twin with the WebSocket transport and the control panel",
        description=(
            "Start the twin for a device id (e.g. band-qc-01) or a spec file. Prints the panel "
            "URL and the /ble URL, then runs until Ctrl-C. The data is simulated."
        ),
    )
    twin.add_argument("device", help="device id or path to a spec file")
    twin.add_argument("--host", default="127.0.0.1", help="bind address (default 127.0.0.1)")
    twin.add_argument("--port", type=int, default=4242, help="port (default 4242; 0 = any)")
    twin.add_argument("--seed", type=int, default=1, help="seed for the generated history")
    twin.add_argument(
        "--recordings",
        metavar="DIR",
        help="folder of *.jsonl recordings to offer (default: the device's own recordings)",
    )
    twin.add_argument(
        "--android",
        action="store_true",
        help=(
            "also serve the twin as a BLE peripheral to the android emulator through netsim "
            "(needs the android extra and a running emulator)"
        ),
    )
    twin.add_argument(
        "--netsim",
        metavar="SPEC",
        default="android-netsim",
        help="bumble transport spec for --android (default android-netsim)",
    )
    twin.add_argument(
        "--json", action="store_true", default=argparse.SUPPRESS, help="machine-readable output"
    )
    from moq1.demo import add_arguments as add_demo

    add_demo(sub)
    from moq1.appcli import add_arguments as add_app

    add_app(sub)
    _add_decode(sub)
    _add_device(sub)
    _add_mcp(sub)
    comp = sub.add_parser(
        "compliance",
        help="privacy and health-data checklist for where your users are (not legal advice)",
        description=(
            "Print the checklist for a region id (us-wa, us-ca and us-other include the "
            "federal us regimes), for 'all', or for 'unknown' (strictest defaults, for when "
            "nobody can say where users are). --list prints the ids. not legal advice. "
            "exit 2 for an id that is not listed."
        ),
    )
    comp.add_argument("region", nargs="?", default=None, help="region id, all, or unknown")
    comp.add_argument("--list", action="store_true", help="list the region ids")
    add_json_flag(comp)
    sc = sub.add_parser(
        "scores",
        help="daily recovery, effort and rest scores (0-100) of the twin's seeded history",
        description=(
            "Score every day of the twin's seeded history (a week with a hard workout "
            "yesterday and a short night after it) with the scores in docs/scores.md. "
            "estimates, not medical."
        ),
    )
    sc.add_argument("--seed", type=int, default=1, help="history seed (default 1)")
    sc.add_argument("--age", type=int, default=None, help="wearer's age (default: the twin's)")
    sc.add_argument("--sex", choices=["male", "female", "other"], default=None)
    sc.add_argument("--hr-max", type=int, default=None, help="measured maximum heart rate")
    sc.add_argument("--resting-hr", type=int, default=None, help="known resting heart rate")
    add_json_flag(sc)
    return parser


DEFAULT_DEVICE = "band-qc-01"


def _add_sdk(sub) -> None:
    from moq1.sdkgen import TARGETS

    sdk = sub.add_parser(
        "sdk",
        help="generate the device SDK from the specs (or --check it is up to date)",
        description=(
            "Write the SDK data files (specs, device registry, capabilities, command types, "
            "conformance vectors) for a target language. With --check, write nothing and exit 1 "
            "if any generated file is stale, missing or extra."
        ),
    )
    sdk.add_argument(
        "--target",
        choices=sorted(TARGETS),
        help="one target (default: every target, in the folder sdk/)",
    )
    sdk.add_argument("--root", help="folder holding platforms/ and devices/ (default: this repo)")
    sdk.add_argument(
        "--out", help="output folder (needs --target; default: the target's folder in the repo)"
    )
    sdk.add_argument("--check", action="store_true", help="do not write; fail if out of date")
    add_json_flag(sdk)


def _sdk(args: argparse.Namespace) -> int:
    from moq1 import sdkgen

    prog = "moq1 sdk"
    if args.out and not args.target:
        return fail(args, prog, "--out needs --target (one target, one folder)", EXIT_USAGE)
    names = [args.target] if args.target else list(sdkgen.TARGETS)
    try:
        if args.root:
            root = Path(args.root)
            if not root.is_dir():
                return fail(args, prog, f"{args.root}: no such folder", EXIT_USAGE)
        else:
            root = find_root()
        root = root.resolve()
        outs = {
            n: Path(args.out).resolve() if args.out else sdkgen.core.default_out(root, n)
            for n in names
        }
        # one target: paths are relative to its folder; all targets: relative to their common
        # parent (sdk/), so every path says which target it belongs to
        base = Path(os.path.commonpath([str(o) for o in outs.values()]))
        if args.target:
            base = outs[args.target]
        stale: list[str] = []
        missing: list[str] = []
        extra: list[str] = []
        written: list[str] = []
        for n in names:
            prefix = outs[n].relative_to(base).as_posix()
            prefix = "" if prefix == "." else prefix + "/"
            if args.check:
                report = sdkgen.check(root, n, outs[n])
                stale += [prefix + r for r in report.stale]
                missing += [prefix + r for r in report.missing]
                extra += [prefix + r for r in report.extra]
            else:
                written += [prefix + r for r in sdkgen.generate(root, n, outs[n])]
    except (SpecError, sdkgen.SdkError) as e:
        return fail(args, prog, str(e), EXIT_USAGE)

    ok = not (stale or missing or extra)
    label = args.target or "all"
    shown = _display(base, root)
    payload = {
        "ok": ok,
        "target": label,
        "out": shown,
        "stale": sorted(stale),
        "missing": sorted(missing),
        "extra": sorted(extra),
        "written": sorted(written),
    }
    if args.check:
        lines = [
            f"{kind}: {shown}/{rel}"
            for kind, items in (("stale", stale), ("missing", missing), ("extra", extra))
            for rel in sorted(items)
        ]
        bad = len(stale) + len(missing) + len(extra)
        again = f"moq1 sdk --target {args.target}" if args.target else "moq1 sdk"
        lines.append(
            f"generated SDK ({label}) is up to date"
            if ok
            else f"{bad} generated file(s) out of date; run: {again}"
        )
    else:
        lines = [f"wrote {shown}/{rel}" for rel in sorted(written)]
        lines.append(f"{len(written)} file(s) written")
    emit(args, payload, "\n".join(lines))
    return 0 if ok else 1


def _add_decode(sub) -> None:
    dec = sub.add_parser(
        "decode",
        help="decode a packet (hex) using the device spec",
        description=(
            "Decode one packet: command, fields, values and the confidence of everything relied "
            "on. Spaces in the hex are allowed. Exit 0 when decoded, 2 when it cannot be."
        ),
    )
    dec.add_argument("hex", nargs="+", help="packet bytes as hex, e.g. 03 40 00 ... 43")
    dec.add_argument("--device", default=DEFAULT_DEVICE, help="device id or spec file")
    dec.add_argument(
        "--direction",
        choices=("auto", "request", "response"),
        default="auto",
        help="request = app to device, response = device to app (default: try both)",
    )
    dec.add_argument("--framing", help="framing name (default: the spec's default framing)")
    add_json_flag(dec)


def _device_common(p: argparse.ArgumentParser, address: bool = True) -> None:
    p.add_argument(
        "--sim",
        action="store_true",
        help="use the loopback client (the twin) instead of Bluetooth; nothing touches the radio",
    )
    p.add_argument("--device", default=DEFAULT_DEVICE, help="device id or spec file")
    p.add_argument(
        "--name",
        help="pick the device by its friendly name ('moq1 ring 1' or 'ring 1', the form on the "
        "sticker) or the 4 hex characters (any case); with --sim it also sets the twin's "
        "advertised name",
    )
    if address:
        p.add_argument(
            "--address",
            help="pick the device with this address or macOS UUID; it must be seen in the "
            "scan made first (default: the one device that matches this device id)",
        )
    p.add_argument(
        "--timeout", type=float, default=10.0, help="seconds to scan for the device (default 10)"
    )
    p.add_argument(
        "--connect-timeout",
        type=float,
        default=45.0,
        help="seconds to wait for the connection itself (default 45; a real ring took about "
        "30 s to connect from a mac); the loopback ignores it",
    )
    p.add_argument(
        "--capture-dir", help="where packet logs go (default: captures/ in the repo root)"
    )
    add_json_flag(p)


def _add_device(sub) -> None:
    dev = sub.add_parser(
        "device",
        help="talk to a real device over Bluetooth LE (or the twin with --sim)",
        description=(
            "Real-device bridge: scan, connect, send, record, verify. Every packet is logged "
            "with timestamps under captures/. --sim runs the same code against the twin."
        ),
    )
    dsub = dev.add_subparsers(dest="device_command", metavar="ACTION")

    scan = dsub.add_parser(
        "scan",
        help="find devices of the chosen device's kind (band or ring) that are nearby",
    )
    _device_common(scan, address=False)
    scan.add_argument(
        "--all",
        action="store_true",
        help="list every device seen, not only those of the chosen device's kind "
        "(by default `--device ring-qc-01` lists rings only, the default device lists bands only)",
    )

    con = dsub.add_parser(
        "connect", help="connect, read firmware, hardware and battery, disconnect"
    )
    _device_common(con)

    send = dsub.add_parser("send", help="send one spec command and print the decoded answers")
    _device_common(send)
    # dest differs from the top-level subcommand dest ("command"), which a same-named positional
    # would overwrite
    send.add_argument(
        "send_command",
        metavar="COMMAND",
        nargs="?",
        help="spec command name, e.g. battery",
    )
    send.add_argument("fields", nargs="*", metavar="FIELD=VALUE", help="request field values")
    send.add_argument("--hex", help="raw packet to write instead of a command name")
    send.add_argument(
        "--wait", type=float, default=2.0, help="seconds to collect answers (default 2)"
    )
    send.add_argument(
        "--yes",
        action="store_true",
        help="confirm a command that changes the device (factory_reset, reboot); without it "
        "such a command is refused",
    )

    settings = dsub.add_parser(
        "settings",
        help="read and change what the device measures by itself, goals and profile",
        description=(
            "Read every settings command of the device (heart rate, SpO2, stress, HRV, goals, "
            "profile; menstruation only with --include-sensitive) or change one. Each answer "
            "shows its confidence and says 'unverified' below verified. Writes to a real device "
            "print a note that they are still to be checked on a real device."
        ),
    )
    ssub = settings.add_subparsers(dest="settings_action", metavar="ACTION")
    sget = ssub.add_parser("get", help="read the settings the device's spec has")
    _device_common(sget)
    sget.add_argument(
        "--include-sensitive",
        action="store_true",
        help="also read the menstrual cycle settings (sensitive personal data)",
    )
    sset = ssub.add_parser(
        "set",
        help="change one setting: heart_rate, spo2, stress or hrv on|off, goals or profile",
    )
    _device_common(sset)
    sset.add_argument(
        "measure",
        metavar="MEASURE",
        help="heart_rate, spo2, stress, hrv, goals or profile",
    )
    sset.add_argument(
        "state", nargs="?", choices=["on", "off"], help="on or off (heart_rate, spo2, stress, hrv)"
    )
    sset.add_argument(
        "--interval", type=int, metavar="MIN", help="minutes between automatic measurements"
    )
    sset.add_argument(
        "--any-interval",
        action="store_true",
        help="allow an interval that is not in the measure's list of choices",
    )
    sset.add_argument("--steps", type=int, help="goals: daily steps")
    sset.add_argument("--calories-kcal", type=int, help="goals: daily calories in kcal")
    sset.add_argument("--distance-m", type=int, help="goals: daily distance in metres")
    sset.add_argument("--exercise-min", type=int, help="goals: daily exercise minutes")
    sset.add_argument("--sleep-min", type=int, help="goals: daily sleep minutes")
    sset.add_argument("--time-format", choices=["24h", "12h"], help="profile: time format")
    sset.add_argument("--units", choices=["metric", "imperial"], help="profile: units")
    sset.add_argument("--sex", choices=["male", "female", "other"], help="profile: sex")
    sset.add_argument("--age", type=int, help="profile: age in years")
    sset.add_argument("--height-cm", type=int, help="profile: height in cm")
    sset.add_argument("--weight-kg", type=int, help="profile: weight in kg")

    rec = dsub.add_parser("record", help="record a sensor session to JSONL")
    _device_common(rec)
    length = rec.add_mutually_exclusive_group()
    length.add_argument("--duration", type=float, default=60.0, help="seconds (default 60)")
    length.add_argument(
        "--minutes", type=float, default=None, help="minutes instead of --duration (5 = 300 s)"
    )
    rec.add_argument("--out", help="output file (default: captures/recordings/...)")

    ver = dsub.add_parser(
        "verify", help="run spec commands against the device and report what holds"
    )
    _device_common(ver)
    ver.add_argument("target", nargs="?", default=None, metavar="DEVICE", help="device id")
    ver.add_argument("--report-dir", help="default: devices/<category>/<id>/verification/")
    ver.add_argument(
        "--dry-run",
        action="store_true",
        help="write the report but do not upgrade any confidence in device.yaml",
    )
    ver.add_argument(
        "--no-probes",
        action="store_true",
        help="skip the open-question probes that run after the checks",
    )


def _add_mcp(sub) -> None:
    mcp = sub.add_parser(
        "mcp",
        help="run the MCP server (stdio) for a device, target twin or real",
        description=(
            "Model Context Protocol server over stdio. Target is chosen at start: twin "
            "(attach to a running `moq1 twin`, else start one) or real (Bluetooth, or the "
            "loopback with --sim). See docs/agents/mcp.md."
        ),
    )
    mcp.add_argument("device", nargs="?", default=DEFAULT_DEVICE, help="device id or spec file")
    mcp.add_argument("--target", choices=("twin", "real"), default="twin")
    mcp.add_argument("--sim", action="store_true", help="target real: use the loopback client")
    mcp.add_argument(
        "--address", help="target real: Bluetooth address or macOS UUID, seen in a fresh scan"
    )
    mcp.add_argument(
        "--name",
        help="target real: pick the device by its friendly name ('moq1 ring 1' or 'ring 1', the "
        "form on the sticker) or the 4 hex characters; with --sim it sets the twin's "
        "advertised name",
    )
    mcp.add_argument(
        "--recordings",
        metavar="DIR",
        help="target twin (embedded): folder of *.jsonl recordings to offer",
    )
    mcp.add_argument(
        "--url", default="ws://127.0.0.1:4242", help="target twin: running twin to attach to"
    )
    mcp.add_argument(
        "--port", type=int, default=4242, help="target twin: port to serve if none is running"
    )
    mcp.add_argument(
        "--no-serve", action="store_true", help="target twin: never start a server, embed only"
    )
    add_json_flag(mcp)


def _twin(args: argparse.Namespace) -> int:
    import asyncio

    from moq1.transports import bumble_netsim
    from moq1.transports.bumble_netsim import BumbleMissingError, NetsimUnavailableError
    from moq1.transports.runner import load_twin_spec, run_twin
    from moq1.untrusted import recording_listing

    try:
        spec = load_twin_spec(args.device)
    except SpecError as e:
        return fail(args, "moq1 twin", str(e), EXIT_USAGE)

    recordings = Path(args.recordings) if getattr(args, "recordings", None) else None
    if recordings is not None and not recordings.is_dir():
        return fail(args, "moq1 twin", f"{args.recordings}: no such folder", EXIT_USAGE)
    started = False
    android = None
    if getattr(args, "android", False):
        try:
            bumble_netsim.check_available()
        except bumble_netsim.BumbleMissingError as e:
            return fail(args, "moq1 twin", str(e), EXIT_USAGE)
        android = bumble_netsim.BumbleNetsimTransport(args.netsim)

    def ready(transport, host) -> None:
        nonlocal started
        started = True
        if args.json:
            payload = {
                "ok": True,
                "type": "ready",
                "device": host.device_id,
                "panel": transport.panel_url,
                "ble": transport.ble_url,
                "simulated": True,
                "recordings": recording_listing(host.recordings(), host.recording_notes()),
                "android": (
                    {
                        "transport": android.transport_spec,
                        "name": android.advertised_name,
                        "address": android.address,
                        "service": android.service_uuid,
                    }
                    if android
                    else None
                ),
            }
            print(json.dumps(payload), flush=True)
        else:
            print(f"twin {host.device_id} (simulated data; few commands are verified on hardware)")
            print(f"  panel: {transport.panel_url}")
            print(f"  ble:   {transport.ble_url}")
            if android:
                print(
                    f'  android: advertising "{android.advertised_name}" on netsim '
                    f"(service {android.service_uuid})"
                )
            print("press Ctrl-C to stop", flush=True)

    extra = {"extra_transports": [android]} if android else {}
    try:
        asyncio.run(
            run_twin(
                spec,
                args.host,
                args.port,
                args.seed,
                on_ready=ready,
                recordings_dir=recordings,
                **extra,
            )
        )
    except KeyboardInterrupt:
        pass
    except BumbleMissingError as e:
        return fail(args, "moq1 twin", str(e), EXIT_USAGE)
    except NetsimUnavailableError as e:
        return fail(args, "moq1 twin", str(e), EXIT_DEVICE)
    except OSError as e:
        message = f"cannot listen on {args.host}:{args.port}: {e}"
        return fail(args, "moq1 twin", message, EXIT_USAGE, type="error" if started else None)
    except Exception as e:  # after the ready line, a failure is one more JSON Lines record
        if not started:
            raise
        return fail(args, "moq1 twin", f"twin stopped: {e}", EXIT_DEVICE, type="error")
    return 0


def _docs(args: argparse.Namespace) -> int:
    from moq1 import docs

    try:
        root = find_root()
        if args.check:
            report = docs.check(root)
            stale = sorted(report.stale + report.missing + report.extra)
            if args.json:
                payload = {
                    "ok": report.ok,
                    "stale": sorted(report.stale),
                    "missing": sorted(report.missing),
                    "extra": sorted(report.extra),
                    "written": [],
                }
                print(json.dumps(payload, indent=2))
            else:
                for label, items in (
                    ("stale", report.stale),
                    ("missing", report.missing),
                    ("extra", report.extra),
                ):
                    for rel in sorted(items):
                        print(f"{label}: {rel}")
                print(
                    "generated docs are up to date"
                    if report.ok
                    else f"{len(stale)} generated file(s) out of date; run: moq1 docs"
                )
            return 0 if report.ok else 1
        written = docs.write(root)
    except (SpecError, docs.DocsError) as e:
        return fail(args, "moq1 docs", str(e), EXIT_USAGE)
    if args.json:
        payload = {
            "ok": True,
            "stale": [],
            "missing": [],
            "extra": [],
            "written": sorted(written),
        }
        print(json.dumps(payload, indent=2))
    else:
        for rel in sorted(written):
            print(f"wrote {rel}")
        print(f"{len(written)} file(s) written")
    return 0


def _display(path: Path, root: Path | None) -> str:
    if root is not None:
        try:
            return path.resolve().relative_to(root.resolve()).as_posix()
        except ValueError:
            pass
    return str(path)


def _validate(args: argparse.Namespace) -> int:
    results: list[tuple[str, list[Issue]]] = []
    try:
        if args.paths:
            for raw in args.paths:
                p = Path(raw)
                if not p.is_file():
                    return fail(args, "moq1 validate", f"{raw}: no such file", EXIT_USAGE)
                results.append((str(p), validate_path(p)))
        else:
            root = find_root()
            results = [(_display(p, root), issues) for p, issues in validate_all(root).items()]
    except SpecError as e:
        return fail(args, "moq1 validate", str(e), EXIT_USAGE)

    total = sum(len(issues) for _, issues in results)
    if args.json:
        payload = {
            "ok": total == 0,
            "files": [
                {"path": name, "issues": [i.to_dict() for i in issues]} for name, issues in results
            ],
        }
        print(json.dumps(payload, indent=2))
    else:
        for name, issues in results:
            for i in issues:
                print(f"{name}: {i.location}: {i.message}")
        print(f"{len(results)} file(s) checked, {total} issue(s)")
    return 1 if total else 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    try:
        args = parser.parse_args(argv)
    except UsageError as e:
        if "--json" in (sys.argv[1:] if argv is None else argv):
            return fail(argparse.Namespace(json=True), "moq1", e.message, EXIT_USAGE)
        print(e.usage, end="", file=sys.stderr)
        print(f"{e.prog}: error: {e.message}", file=sys.stderr)
        return EXIT_USAGE
    except SystemExit as e:  # --help
        return e.code if isinstance(e.code, int) else 2

    if args.version:
        if args.json:
            print(json.dumps({"ok": True, "name": "moq1", "version": __version__}))
        else:
            print(f"moq1 {__version__}")
        return 0

    if args.command == "validate":
        return _validate(args)
    if args.command == "docs":
        return _docs(args)
    if args.command == "sdk":
        return _sdk(args)
    if args.command == "twin":
        return _twin(args)
    if args.command == "demo":
        from moq1.demo import run as run_demo

        return run_demo(args)
    if args.command == "app":
        from moq1.appcli import run as run_app

        return run_app(args)
    if args.command == "decode":
        return _decode(args)
    if args.command == "device":
        from moq1.device.cli import run as run_device

        if not getattr(args, "device_command", None):
            if args.json:
                return fail(args, "moq1 device", "no action given", EXIT_USAGE)
            parser.parse_args(["device", "--help"])  # prints device help and exits 0
        return run_device(args)
    if args.command == "mcp":
        from moq1.mcp.cli import run as run_mcp

        return run_mcp(args)
    if args.command == "compliance":
        return _compliance(args)
    if args.command == "scores":
        return _scores(args)

    if args.json:
        return fail(args, "moq1", "no command given", EXIT_USAGE)
    parser.print_help(sys.stderr)
    return 2


def _compliance(args: argparse.Namespace) -> int:
    """Compliance checklist for one region. JSON shape: docs/cli.md."""
    from moq1 import compliance

    prog = "moq1 compliance"
    try:
        if args.list:
            data = compliance.load()
            rows = [
                {"id": r["id"], "name": r["name"], "regimes": [g["id"] for g in r["regimes"]]}
                for r in data["regions"]
            ]
            lines = [f"{r['id']}: {r['name']} ({', '.join(r['regimes'])})" for r in rows]
            lines += ["all: every region", "unknown: strictest defaults", ""]
            lines.append(data["disclaimer"])
            payload = {
                "regions": rows,
                "extra": ["all", "unknown"],
                "disclaimer": data["disclaimer"],
            }
            emit(args, payload, "\n".join(lines))
            return 0
        if args.region is None:
            return fail(args, prog, "give a region id or --list", EXIT_USAGE)
        result = compliance.checklist(args.region)
    except compliance.ComplianceError as e:
        return fail(args, prog, str(e), EXIT_USAGE)
    emit(args, result, compliance.to_text(result))
    return 0


def _scores(args: argparse.Namespace) -> int:
    """Daily scores of the twin's seeded history. JSON shape: docs/cli.md."""
    from moq1.analytics import SCORE_STRINGS, daily_scores
    from moq1.analytics.from_history import days_from_state, profile_from_state
    from moq1.core.state import DeviceState

    for flag, value in (
        ("--age", args.age),
        ("--hr-max", args.hr_max),
        ("--resting-hr", args.resting_hr),
    ):
        if value is not None and value <= 0:
            return fail(args, "moq1 scores", f"{flag} must be above 0", EXIT_USAGE)
    if args.hr_max and args.resting_hr and args.hr_max <= args.resting_hr:
        return fail(args, "moq1 scores", "--hr-max must be above --resting-hr", EXIT_USAGE)
    state = DeviceState.seeded(seed=args.seed)
    days = days_from_state(state)
    profile = profile_from_state(state)
    for key, value in (
        ("age", args.age), ("sex", args.sex), ("hr_max", args.hr_max),
        ("resting_hr", args.resting_hr),
    ):  # fmt: skip
        if value is not None:
            profile[key] = value
    rows = [daily_scores(days, profile, i) for i in range(len(days))]
    en = SCORE_STRINGS["en"]
    payload = {
        "seed": args.seed,
        "profile": profile,
        "days": rows,
        "disclaimer": f"{en['estimate']}: {en['disclaimer']}",
    }
    lines = [f"{'date':<12}{'recovery':<30}{'effort':<30}{'rest':<30}"]
    for row in rows:
        cells = []
        for name in ("recovery", "effort", "rest"):
            s = row[name]
            cells.append(
                f"{s['value']} ({s['tier']})" if s["value"] is not None else en["not_possible"]
            )
        lines.append(f"{row['date']:<12}" + "".join(f"{c:<30}" for c in cells))
    lines += ["", payload["disclaimer"], "how they are made: docs/scores.md"]
    emit(args, payload, "\n".join(lines))
    return 0


def _decode_text(device: str, out: dict) -> str:
    head = f"{out['command']} ({out['direction']}, {out['kind']}) on {device}"
    lines = [f"{head}, framing {out['framing']}"]
    if out.get("summary"):
        lines.append(f"  {out['summary']}")
    lines.append(f"  command confidence: {out['command_confidence']}")
    if out.get("also"):
        lines.append(f"  also decodes as: {out['also']}")
    unknown = set(out["unknown_fields"])
    for f in out["fields"]:
        unit = f" {f['unit']}" if f.get("unit") else ""
        note = "  (relies on unknown)" if f["name"] in unknown else ""
        lines.append(f"  {f['name']} = {f['value']}{unit}  [{f['confidence']}]{note}")
    for name in out["unknown_fields"]:
        if name not in {f["name"] for f in out["fields"]}:
            lines.append(f"  {name}: relies on unknown")
    for w in out["warnings"]:
        lines.append(f"  warning: {w}")
    lines.append(f"  hex: {out['hex']}")
    return "\n".join(lines)


def _decode(args: argparse.Namespace) -> int:
    """Decode one packet with the device spec. JSON shape: docs/cli.md."""
    from moq1.explain import ExplainError, explain_packet, parse_hex
    from moq1.transports.runner import load_twin_spec
    from moq1.untrusted import text_field_names, wrap_explained

    prog = "moq1 decode"
    try:
        spec = load_twin_spec(args.device)
        data = parse_hex(args.hex)
        out = explain_packet(spec, data, args.direction, args.framing)
    except (ExplainError, SpecError) as e:
        return fail(args, prog, str(e), EXIT_USAGE)
    device = spec.get("id", args.device)
    shown = wrap_explained(out, text_field_names(spec))
    emit(args, {"device": device, **shown}, _decode_text(device, out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
