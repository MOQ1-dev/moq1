"""end-to-end check: the white-label app in the android emulator finds the twin, shows heart rate.

run it from the repository root, with the emulator already booted (see docs/android-emulator.md)
and the app built (``gradle -p apps/whitelabel-android assembleDebug``):

    uv run --extra android python apps/whitelabel-android/emulator_check.py
    uv run --extra android python apps/whitelabel-android/emulator_check.py --json

what it does:

1. checks that ``adb`` sees a booted emulator;
2. starts ``moq1 twin <device> --android --port 0 --json`` (the twin on netsim, simulated data);
3. installs the debug APK with runtime permissions granted (``adb install -r -g``) and starts it;
4. waits for the app's log lines (tag ``MOQ1App``): ``connected source=REAL_DEVICE simulated=false``
   (the app found the twin over BLE and a protocol client reads from it), then ``heart_rate bpm=``;
5. sets the twin's heart rate to a new value through the twin's ``/control`` socket and waits
   until the app shows it, which proves the values stream live from the twin.

a line that says ``simulated=true`` fails step 4 on purpose, so the app's offline demo (made-up
values) is never reported as a pass. exit code 0 when every step passed, 1 when one failed, 2 when
the setup is missing (no adb, no booted emulator, no APK). nothing here touches a real band: it is
the twin on a virtual radio. ``--device`` picks which twin to start; the app talks the protocol of
the device named in its own config (``assets/moq1.app.json``, band-qc-01 by default), so for the
ring use an app built for it and pass ``--apk`` as well.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_APK = HERE / "app" / "build" / "outputs" / "apk" / "debug" / "app-debug.apk"
PACKAGE = "dev.moq1.whitelabel"
ACTIVITY = f"{PACKAGE}/.MainActivity"
TAG = "MOQ1App"
NEW_BPM = 128

CONNECTED = re.compile(r"connected source=(?P<source>\w+) simulated=(?P<simulated>true|false)")
HEART = re.compile(r"heart_rate bpm=(?P<bpm>\d+)")


class SetupError(Exception):
    """the machine is not ready (no adb, no booted emulator, no APK)."""


def adb(*args: str, timeout: float = 60) -> str:
    out = subprocess.run(
        ["adb", *args], capture_output=True, text=True, timeout=timeout, check=False
    )
    if out.returncode != 0:
        raise RuntimeError(f"adb {' '.join(args)} failed: {out.stderr.strip() or out.stdout}")
    return out.stdout


def check_emulator() -> None:
    if shutil.which("adb") is None:
        raise SetupError("adb not found: add the android SDK platform-tools to PATH")
    try:
        booted = adb("shell", "getprop", "sys.boot_completed", timeout=15).strip()
    except (RuntimeError, subprocess.TimeoutExpired) as e:
        raise SetupError(f"no emulator reachable over adb ({e}); start it first") from e
    if booted != "1":
        raise SetupError("the emulator is still booting; wait until it has finished")


def start_twin(device: str) -> tuple[subprocess.Popen[str], dict]:
    cmd = [sys.executable, "-m", "moq1", "twin", device, "--android", "--port", "0", "--json"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    assert proc.stdout is not None
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        line = line.strip()
        if not line.startswith("{"):
            continue
        ready = json.loads(line)
        if not ready.get("ok"):
            proc.terminate()
            raise SetupError(f"the twin did not start: {ready.get('error') or ready}")
        return proc, ready
    proc.terminate()
    raise SetupError("the twin printed no ready line (is the android extra installed?)")


async def _set_heart_rate(control_url: str, bpm: int) -> None:
    import websockets

    async with websockets.connect(control_url) as ws:
        await ws.send(json.dumps({"type": "set", "field": "heart_rate", "value": bpm}))
        await asyncio.sleep(0.5)


LOG_LINE = re.compile(rf"\b{TAG}\s*: (?P<text>.*)$")


def app_lines() -> list[str]:
    """the app's log messages, oldest first (logcat pads a short tag, so "MOQ1App :" is normal)."""
    raw = adb("logcat", "-d", "-s", f"{TAG}:V", timeout=30)
    return [m.group("text") for m in map(LOG_LINE.search, raw.splitlines()) if m]


def wait_for(pattern: re.Pattern[str], timeout: float, check=lambda m: True) -> re.Match | None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for line in app_lines():
            m = pattern.search(line)
            if m and check(m):
                return m
        time.sleep(1)
    return None


def run(device: str, apk: Path, timeout: float) -> list[dict]:
    steps: list[dict] = []

    def step(name: str, ok: bool, detail: str) -> bool:
        steps.append({"step": name, "ok": ok, "detail": detail})
        return ok

    check_emulator()
    if not apk.is_file():
        raise SetupError(
            f"{apk} not found: build it with gradle -p apps/whitelabel-android assembleDebug"
        )
    twin, ready = start_twin(device)
    try:
        android = ready.get("android") or {}
        step("twin", True, f"advertising {android.get('name')!r} at {android.get('address')}")
        adb("install", "-r", "-g", str(apk), timeout=180)
        adb("shell", "am", "force-stop", PACKAGE)
        adb("logcat", "-c")
        adb("shell", "am", "start", "-W", "-n", ACTIVITY)

        connected = wait_for(CONNECTED, timeout, check=lambda m: m.group("source") == "REAL_DEVICE")
        if connected is None:
            return _not_connected(steps, timeout)
        if connected.group("simulated") == "true":
            step(
                "connected",
                False,
                "linked over BLE, but the app reports simulated values: it is not reading "
                "from the twin",
            )
            return steps
        step("connected", True, connected.group(0))
        heart = wait_for(HEART, timeout)
        if not step("heart_rate", heart is not None, heart.group(0) if heart else "no stream"):
            return steps

        control = ready["ble"].rsplit("/", 1)[0] + "/control"
        started = time.monotonic()
        asyncio.run(_set_heart_rate(control, NEW_BPM))
        live = wait_for(HEART, timeout, check=lambda m: int(m.group("bpm")) == NEW_BPM)
        took = time.monotonic() - started
        step(
            "live",
            live is not None,
            f"twin set to {NEW_BPM} bpm, app showed it after {took:.1f} s"
            if live
            else f"twin set to {NEW_BPM} bpm, app never showed it",
        )
        return steps
    finally:
        twin.terminate()
        try:
            twin.wait(timeout=10)
        except subprocess.TimeoutExpired:
            twin.kill()


def _not_connected(steps: list[dict], timeout: float) -> list[dict]:
    seen = [line for line in app_lines() if line.startswith(("connected", "no real device"))]
    steps.append(
        {
            "step": "connected",
            "ok": False,
            "detail": f"no real-device link within {timeout:.0f} s; the app logged: "
            + (", ".join(seen) or "nothing"),
        }
    )
    return steps


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--device", default="band-qc-01", help="twin device id (default band-qc-01)")
    p.add_argument("--apk", type=Path, default=DEFAULT_APK, help="debug APK to install")
    p.add_argument("--timeout", type=float, default=45, help="seconds to wait for each step")
    p.add_argument("--json", action="store_true", help="machine-readable output")
    args = p.parse_args(argv)
    try:
        steps = run(args.device, args.apk, args.timeout)
    except SetupError as e:
        if args.json:
            print(json.dumps({"ok": False, "setup": False, "error": str(e)}))
        else:
            print(f"setup: {e}", file=sys.stderr)
        return 2
    ok = bool(steps) and all(s["ok"] for s in steps) and steps[-1]["step"] == "live"
    if args.json:
        print(json.dumps({"ok": ok, "device": args.device, "simulated": True, "steps": steps}))
    else:
        for s in steps:
            print(f"{'ok  ' if s['ok'] else 'FAIL'} {s['step']}: {s['detail']}")
        print("passed" if ok else "failed")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
