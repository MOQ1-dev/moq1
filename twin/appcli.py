"""``moq1 app``: validate a ``moq1.app.json`` and turn it into a runnable app.

``moq1 app validate <file>`` checks a config; ``moq1 app new --from <file>`` generates a web app
under ``apps/<slug>`` and, unless ``--no-run`` or ``--json``, starts the twin and the dev server;
with ``--platform android`` it generates the android project and prints the steps, starting nothing.
JSON shapes: ``docs/cli.md``. The config format: ``schemas/moq1.app.schema.json``.
"""

from __future__ import annotations

import argparse
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from moq1 import appconfig
from moq1.appconfig import AppConfigError
from moq1.cliutil import EXIT_USAGE, add_json_flag, emit, fail
from moq1.spec import SpecError, find_root

TWIN_HOST = "127.0.0.1"
TWIN_PORT = 4242
DEV_PORT = 5173
EXIT_INTERRUPTED = 130
REAL_DEVICE_HINT = (
    "real device: press 'connect real device' in the top bar (chrome or edge). "
    "on an android phone, see docs/agents/studio.md"
)
PLANNED = {
    "ios": "the native ios app is planned after android",
}
ADB_FORWARD = "adb reverse tcp:4242 tcp:4242"
ANDROID_DOC = "docs/agents/android.md"


def add_arguments(sub) -> None:
    app = sub.add_parser(
        "app",
        help="check a moq1.app.json and turn it into a runnable app",
        description=(
            "Work with the config file the studio of /playground/ writes (moq1.app.json). "
            "validate checks a file; new generates a web app from it under apps/<name> and "
            "runs it against the twin. Nothing leaves this machine."
        ),
    )
    asub = app.add_subparsers(dest="app_command", metavar="ACTION")
    val = asub.add_parser(
        "validate",
        help="check a config file against the schema and the device specs",
        description="Exit 0 when the file is valid, 2 when it is not (the errors are printed).",
    )
    val.add_argument("file", help="the moq1.app.json to check")
    add_json_flag(val)
    new = asub.add_parser(
        "new",
        help="generate an app from a config file",
        description=(
            "Validate the file, then for the web platform copy the white-label app to apps/<name>"
            " with the config's brand, install it, start the twin and the dev server and wait. "
            "with --no-run or --json it only generates the app and prints the commands to run "
            "it. for android it copies the white-label android app to apps/<name> (name, "
            "application id and config set, gradle wrapper made when gradle is installed) and "
            "prints the steps for you and for your agent; it never starts anything (see "
            f"{ANDROID_DOC}). ios is planned: the command says so and writes nothing."
        ),
    )
    new.add_argument("--from", dest="source", required=True, metavar="FILE", help="the config file")
    new.add_argument(
        "--platform", choices=("web", "android", "ios"), help="default: the config's platform"
    )
    new.add_argument("--out", metavar="DIR", help="default: apps/<name from the config>")
    new.add_argument(
        "--force",
        action="store_true",
        help=(
            "rebuild an app that moq1 made before: replaces everything in it except "
            "node_modules and a public/logo.svg you changed (web), or .gradle, .idea, .kotlin "
            "and local.properties (android)"
        ),
    )
    new.add_argument(
        "--no-run",
        action="store_true",
        help=(
            "web: only generate the app and print the commands to run it; install and run "
            "nothing (android never runs anything)"
        ),
    )
    new.add_argument(
        "--json",
        action="store_true",
        default=argparse.SUPPRESS,
        help=(
            "machine-readable output; like --no-run it only generates the app and prints the "
            "commands to run it (see docs/cli.md)"
        ),
    )


def _unreadable(args: argparse.Namespace, prog: str, file: str, message: str) -> int:
    """A file that cannot be read gets the same shape as an invalid one."""
    print(f"{prog}: {message}", file=sys.stderr, flush=True)
    emit(
        args,
        {
            "ok": False,
            "file": file,
            "errors": [message],
            "notes": [],
            "resolved": None,
            "studio_link": None,
        },
    )
    return EXIT_USAGE


def _check(args: argparse.Namespace, prog: str, file: str) -> tuple[dict[str, Any], int | None]:
    """Load and validate; returns (config, None) or ({}, exit code) after reporting."""
    try:
        config = appconfig.load(file)
        errors = appconfig.validate(config)
    except (AppConfigError, SpecError) as e:
        return {}, _unreadable(args, prog, file, str(e))
    if errors:
        for line in errors:
            print(f"{file}: {line}", file=sys.stderr if args.json else sys.stdout, flush=True)
        emit(
            args,
            {
                "ok": False,
                "file": file,
                "errors": errors,
                "notes": [],
                "resolved": None,
                "studio_link": None,
            },
        )
        return {}, EXIT_USAGE
    return config, None


def _validate(args: argparse.Namespace) -> int:
    prog = "moq1 app validate"
    config, code = _check(args, prog, args.file)
    if code is not None:
        return code
    resolved = appconfig.resolve(config)
    link = appconfig.studio_link(config)
    found = appconfig.notes(config)
    lines = [f"{args.file}: valid"]
    lines += [f"  name: {resolved['name']}", f"  modules: {', '.join(resolved['modules']) or '-'}"]
    lines += [f"  note: {n}" for n in found]
    lines.append(f"  studio: {link}")
    emit(
        args,
        {
            "file": args.file,
            "errors": [],
            "notes": found,
            "resolved": resolved,
            "studio_link": link,
        },
        "\n".join(lines),
    )
    return 0


def _run_commands(out: Path, root: Path, device: str, major: int | None = None) -> list[str]:
    try:
        rel = out.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        rel = str(out)
    return [
        f"uv run moq1 twin {device}",
        appconfig.install_line(rel, major),
        f"npm --prefix {rel} run dev",
    ]


def npm_major(npm: str) -> int | None:
    """The major version of ``npm``, or None when it cannot be told."""
    try:
        done = subprocess.run([npm, "--version"], capture_output=True, text=True, timeout=30)
        return int(done.stdout.strip().split(".")[0])
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


_ASK = object()  # install_command: the caller did not say which npm major it is


def install_command(npm: str, out: Path, major: Any = _ASK) -> list[str]:
    """`npm ci` for the app. the lock files are made with npm 10, and npm 11 refuses `npm ci` on
    them (it reports the project itself as missing from the lock file), so another major
    version installs through npm 10 fetched by npx (without npx, plain `npm ci` is tried and
    its own error is shown). `major` is the npm major when the caller already asked (None: not
    known); left out, it is asked here."""
    npx = shutil.which("npx")
    if major is _ASK:
        major = npm_major(npm)
    if major in (10, None) or npx is None:
        return [npm, "ci", "--prefix", str(out)]
    print("the local npm is not npm 10: installing with npm 10 fetched by npx", flush=True)
    return [npx, "--yes", "npm@10", "ci", "--prefix", str(out)]


def _listening(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=0.5):
            return True
    except OSError:
        return False


def _stop(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)


def launch(out: Path, device: str, lang: str, major: Any = _ASK) -> int:
    """Install the app's packages if needed, start the twin (or reuse one on 127.0.0.1:4242) and
    the dev server, print the address and wait; Ctrl-C stops what this started. ``major`` is the
    npm major the caller found (see ``install_command``). Tests replace this function: it starts
    servers."""
    npm = shutil.which("npm")
    if npm is None:
        print(
            "moq1 app new: npm was not found. install node 22 with npm 10 (https://nodejs.org), "
            f"then run: npm --prefix {out} ci && npm --prefix {out} run dev",
            file=sys.stderr,
            flush=True,
        )
        return 1
    twin: subprocess.Popen | None = None
    dev: subprocess.Popen | None = None
    try:
        if not (out / "node_modules").is_dir():
            print(f"installing packages in {out} (npm ci)", flush=True)
            # run() stops its child when interrupted, then the interrupt is handled below
            if subprocess.run(install_command(npm, out, major)).returncode != 0:
                print("moq1 app new: npm ci failed", file=sys.stderr, flush=True)
                return 1
        if _listening(TWIN_HOST, TWIN_PORT):
            print(
                f"a twin is already listening on {TWIN_HOST}:{TWIN_PORT}; using it. this app "
                f"expects {device}: if that twin runs another device, the app shows that one",
                flush=True,
            )
        else:
            twin = subprocess.Popen([sys.executable, "-m", "moq1", "twin", device])
            deadline = time.monotonic() + 20
            while not _listening(TWIN_HOST, TWIN_PORT):
                if twin.poll() is not None or time.monotonic() > deadline:
                    print("moq1 app new: the twin did not start", file=sys.stderr, flush=True)
                    return 1
                time.sleep(0.2)
        dev = subprocess.Popen([npm, "--prefix", str(out), "run", "dev"])
        print(
            f"\nyour app: http://localhost:{DEV_PORT}/?lang={lang}\n"
            "(vite prints the address it really uses; the data is simulated)\n"
            f"{REAL_DEVICE_HINT}\n"
            "press Ctrl-C to stop",
            flush=True,
        )
        dev.wait()
    except KeyboardInterrupt:
        print("\nstopped", flush=True)
    finally:
        _stop(dev)
        _stop(twin)
    return 0


def _android_steps(rel: str, device: str, wrapper: str) -> list[dict[str, str]]:
    tool = f"{rel}/gradlew" if wrapper == "gradlew" else "gradle"
    build = f"{tool} -p {rel} installDebug"
    return [
        {
            "who": "human",
            "text": "install android studio (https://developer.android.com/studio): about "
            "15 to 30 minutes of download. only you can do this",
        },
        {
            "who": "human",
            "text": "on the phone (android 12 or newer): turn on developer options and USB "
            "debugging, plug it into the computer and accept the USB debugging prompt. or "
            f"start an emulator instead ({ANDROID_DOC} and docs/android-emulator.md)",
        },
        {
            "who": "human",
            "text": f"in android studio: file > open, choose the folder {rel}, and wait for "
            "the gradle sync to finish",
        },
        {
            "who": "human",
            "text": "pick the phone (or the emulator) in the device list and press run; allow "
            'bluetooth ("nearby devices") when the app asks',
        },
        {
            "who": "agent",
            "text": "to try the app on the twin inside the emulator, start the twin as a "
            "bluetooth peripheral",
            "command": f"uv run --extra android moq1 twin {device} --android",
        },
        {
            "who": "agent",
            "text": "to try it on a phone with no real device, start the twin and forward its "
            "port over USB",
            "command": f"uv run moq1 twin {device}",
        },
        {"who": "agent", "text": "forward the twin's port to the phone", "command": ADB_FORWARD},
        {
            "who": "agent",
            "text": "command line alternative to the run button (a connected phone or emulator)",
            "command": build,
        },
    ]


def _new_android(
    args: argparse.Namespace,
    prog: str,
    config: dict[str, Any],
    resolved: dict[str, Any],
    link: str,
) -> int:
    """Generate the android app. Never launches anything: the rest needs a person and a phone."""
    try:
        repo = find_root().resolve()
        root = appconfig.app_root()
        out = Path(args.out).resolve() if args.out else root / "apps" / appconfig.slug_of(config)
        summary = appconfig.generate_android_app(
            config,
            root=root,
            source=repo / "apps" / "whitelabel-android",
            out=out,
            force=args.force,
        )
    except (AppConfigError, SpecError, OSError) as e:
        return fail(args, prog, str(e), EXIT_USAGE)
    out = Path(summary["out"])
    try:
        rel = out.relative_to(root.resolve()).as_posix()
    except ValueError:
        rel = str(out)
    device = resolved["device"]
    steps = _android_steps(rel, device, summary["wrapper"])
    run = [c["command"] for c in steps if c["who"] == "agent" and "command" in c]
    payload = {
        "platform": "android",
        "out": summary["out"],
        "application_id": summary["application_id"],
        "name": summary["name"],
        "preview_only": summary["preview_only"],
        "studio_link": link,
        "wrapper": summary["wrapper"],
        "wrapper_note": summary["wrapper_note"],
        "steps": steps,
        "run": run,
    }
    lines = [f"wrote {out} ({summary['application_id']}); it starts nothing"]
    if summary["preview_only"]:
        lines.append("preview only (not in the app): " + ", ".join(summary["preview_only"]))
    wrapper_line = f"gradle wrapper: {summary['wrapper']}"
    if summary["wrapper_note"]:
        wrapper_line += f" ({summary['wrapper_note']})"
    lines.append(wrapper_line)
    lines.append("what to do next:")
    for i, s in enumerate(steps, 1):
        who = "you" if s["who"] == "human" else "agent"
        lines.append(f"  {i}. [{who}] {s['text']}")
        if "command" in s:
            lines.append(f"       {s['command']}")
    lines.append(f"details and troubleshooting: {ANDROID_DOC}")
    lines.append("everything the app shows on the twin is simulated;")
    lines.append("only a few commands are verified on a real device so far")
    lines.append("(to be checked on the real device)")
    emit(args, payload, "\n".join(lines))
    return 0


def _new(args: argparse.Namespace) -> int:
    prog = "moq1 app new"
    config, code = _check(args, prog, args.source)
    if code is not None:
        return code
    platform = args.platform or config["platform"]
    resolved = appconfig.resolve(config)
    link = appconfig.studio_link(config)
    if platform == "android":
        return _new_android(args, prog, config, resolved, link)
    if platform != "web":
        note = (
            f"{PLANNED[platform]}, on the same design tokens. today use --platform web or "
            "--platform android, or look at the app in the studio preview: " + link
        )
        emit(
            args,
            {"platform": platform, "status": "planned", "note": note, "studio_link": link},
            note,
        )
        return 0

    try:
        repo = find_root().resolve()
        root = appconfig.app_root()
        out = Path(args.out).resolve() if args.out else root / "apps" / appconfig.slug_of(config)
        npm = shutil.which("npm")
        major = npm_major(npm) if npm else None
        summary = appconfig.generate_web_app(
            config,
            root=root,
            source=repo / "apps" / "whitelabel-web",
            out=out,
            force=args.force,
            npm_major=major,
        )
    except (AppConfigError, SpecError, OSError) as e:
        return fail(args, prog, str(e), EXIT_USAGE)
    out = Path(summary["out"])
    commands = _run_commands(out, root, resolved["device"], major)
    payload = {
        "platform": "web",
        "out": summary["out"],
        "package": summary["package"],
        "brand": summary["brand"],
        "preview_only": summary["preview_only"],
        "studio_link": link,
        "run": commands,
    }
    if args.json or args.no_run:
        lines = [f"wrote {out} ({summary['package']})"]
        if summary["preview_only"]:
            lines.append("preview only (not in the app): " + ", ".join(summary["preview_only"]))
        lines += ["to run it:", *(f"  {c}" for c in commands)]
        lines.append(f"open http://localhost:{DEV_PORT}/?lang={resolved['language']}")
        lines.append(REAL_DEVICE_HINT)
        emit(args, payload, "\n".join(lines))
        return 0
    print(f"wrote {out} ({summary['package']})", flush=True)
    if summary["preview_only"]:
        print("preview only (not in the app): " + ", ".join(summary["preview_only"]), flush=True)
    return launch(out, resolved["device"], resolved["language"], major)


def run(args: argparse.Namespace) -> int:
    action = getattr(args, "app_command", None)
    if action == "validate":
        return _validate(args)
    if action == "new":
        try:
            return _new(args)
        except KeyboardInterrupt:  # Ctrl-C anywhere in the run: no traceback
            print("\nmoq1 app new: interrupted", file=sys.stderr, flush=True)
            return EXIT_INTERRUPTED
    return fail(args, "moq1 app", "give an action: validate or new", EXIT_USAGE)
