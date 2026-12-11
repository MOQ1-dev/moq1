"""end-to-end check: the white-label app in the android emulator finds the twin, shows heart rate.

run it from the repository root, with the emulator already booted (see docs/android-emulator.md)
and the app built (``gradle -p apps/whitelabel-android assembleDebug``):

    uv run --extra android python apps/whitelabel-android/emulator_check.py
    uv run --extra android python apps/whitelabel-android/emulator_check.py --json

what it does:

1. checks that ``adb`` sees a booted emulator;
2. starts ``moq1 twin <device> --android --port 0 --json`` once per ``--device`` (each twin on
   netsim with its own BLE address, simulated data);
3. installs the debug APK with runtime permissions granted (``adb install -r -g``) and starts it;
4. when a twin is not of the app's kind (the picker lists a band by default), taps "list every
   nearby device"; reads the screen (``uiautomator dump``) until the device picker lists every
   twin by its advertised name, checks the app has not connected to any of them by itself, and
   taps the one named by ``--pick`` (default: the last ``--device``);
5. waits for the app's log lines (tag ``MOQ1App``): ``connected source=REAL_DEVICE simulated=false
   name=<the tapped twin>`` (the app linked to the device that was tapped, over BLE, and a protocol
   client reads from it), then ``heart_rate bpm=``;
6. sets the tapped twin's heart rate to a new value through its ``/control`` socket and waits
   until the app shows it, which proves the values stream live from that twin.

a line that says ``simulated=true`` fails step 5 on purpose, so the app's offline demo (made-up
values) is never reported as a pass. exit code 0 when every step passed, 1 when one failed, 2 when
the setup is missing (no adb, no booted emulator, no APK). nothing here touches a real band: it is
the twin on a virtual radio. the two twins of the stand check are
``--device band-qc-01 --device ring-qc-01``. the app talks the protocol of the device named in its
own config (``assets/moq1.app.json``, band-qc-01 by default); band and ring share the platform's
commands, so the live heart rate works on either.
"""

from __future__ import annotations

import argparse
import asyncio
import html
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
# the picker lists the config's device category by default (assets/moq1.app.json: band-qc-01) and
# has this button (strings.xml, picker_show_all) to list every device of the family
APP_KIND = "band"
SHOW_ALL = "list every nearby device"

CONNECTED = re.compile(
    r"connected source=(?P<source>\w+) simulated=(?P<simulated>true|false)(?: name=(?P<name>.*))?$"
)
HEART = re.compile(r"heart_rate bpm=(?P<bpm>\d+)")
PICKED = re.compile(r"picked name=(?P<name>.*) address=(?P<address>\S+)$")
# one node of `uiautomator dump`: its text and its bounds on screen
NODE = re.compile(r'text="(?P<text>[^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')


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


def screen_texts() -> dict[str, tuple[int, int]]:
    """every text on screen with the centre of its bounds (the last one wins on duplicates)."""
    raw = adb("exec-out", "uiautomator", "dump", "/dev/tty", timeout=30)
    found: dict[str, tuple[int, int]] = {}
    for m in NODE.finditer(raw):
        x1, y1, x2, y2 = (int(v) for v in m.groups()[1:])
        found[html.unescape(m.group("text"))] = ((x1 + x2) // 2, (y1 + y2) // 2)
    return found


def wait_for_picker(names: list[str], timeout: float) -> dict[str, tuple[int, int]] | None:
    """the picker's rows once every name is listed; None when they do not all show in time."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        texts = screen_texts()
        if all(n in texts for n in names):
            return texts
        time.sleep(1)
    return None


def run(devices: list[str], pick: str, apk: Path, timeout: float) -> list[dict]:
    steps: list[dict] = []

    def step(name: str, ok: bool, detail: str) -> bool:
        steps.append({"step": name, "ok": ok, "detail": detail})
        return ok

    check_emulator()
    if not apk.is_file():
        raise SetupError(
            f"{apk} not found: build it with gradle -p apps/whitelabel-android assembleDebug"
        )
    twins: list[subprocess.Popen[str]] = []
    try:
        readies: dict[str, dict] = {}
        for device in devices:
            twin, ready = start_twin(device)
            twins.append(twin)
            readies[device] = ready
            android = ready.get("android") or {}
            step("twin", True, f"advertising {android.get('name')!r} at {android.get('address')}")
        names = {d: str((r.get("android") or {}).get("name") or d) for d, r in readies.items()}
        adb("install", "-r", "-g", str(apk), timeout=180)
        adb("shell", "am", "force-stop", PACKAGE)
        adb("logcat", "-c")
        adb("shell", "am", "start", "-W", "-n", ACTIVITY)

        # the picker lists the app's own kind (the config's device category: a band by default);
        # twins of another kind show only after the "list every nearby device" button
        if any(not d.startswith(APP_KIND) for d in devices):
            toggle = wait_for_picker([SHOW_ALL], timeout)
            if toggle is None:
                step("picker", False, f"no {SHOW_ALL!r} button within {timeout:.0f} s")
                return steps
            adb("shell", "input", "tap", *(str(v) for v in toggle[SHOW_ALL]))
            step("show all", True, f"tapped {SHOW_ALL!r}: the app's kind is {APP_KIND}")
        rows = wait_for_picker(list(names.values()), timeout)
        if not step(
            "picker",
            rows is not None,
            f"the picker lists {', '.join(names.values())}"
            if rows
            else f"the picker did not list {', '.join(names.values())} within {timeout:.0f} s",
        ):
            return steps
        assert rows is not None
        # the list refreshes every second; let it settle (and give a wrong auto-connect time to
        # show), then check nothing connected and tap
        time.sleep(2)
        early = [m.group(0) for m in map(CONNECTED.search, app_lines()) if m]
        early = [line for line in early if "REAL_DEVICE" in line]
        if not step(
            "no auto-connect",
            not early,
            "nothing connected before the tap" if not early else f"connected by itself: {early}",
        ):
            return steps
        # a tap the app did not take (no "picked" line) is tried again on a fresh read of the
        # screen, at most three times
        picked = None
        for _ in range(3):
            rows = wait_for_picker([names[pick]], timeout) or rows
            x, y = rows[names[pick]]
            adb("shell", "input", "tap", str(x), str(y))
            picked = wait_for(PICKED, 5)
            if picked:
                break
        if not step(
            "tap",
            picked is not None,
            f"tapped {names[pick]!r} at {x},{y}: {picked.group(0)}"
            if picked
            else f"tapped {names[pick]!r} three times, the app picked nothing",
        ):
            return steps
        if picked.group("name") != names[pick]:
            step("tap", False, f"the app picked {picked.group('name')!r}, not {names[pick]!r}")
            return steps

        connected = wait_for(CONNECTED, timeout, check=lambda m: m.group("source") == "REAL_DEVICE")
        if connected is None:
            return _not_connected(steps, timeout)
        if connected.group("name") != names[pick]:
            step("connected", False, f"linked to {connected.group('name')!r}, not {names[pick]!r}")
            return steps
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

        control = readies[pick]["ble"].rsplit("/", 1)[0] + "/control"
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
        for twin in twins:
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
    p.add_argument(
        "--device",
        action="append",
        help="twin device id; repeat for several twins at once (default band-qc-01)",
    )
    p.add_argument("--pick", help="which twin to tap in the picker (default: the last --device)")
    p.add_argument("--apk", type=Path, default=DEFAULT_APK, help="debug APK to install")
    p.add_argument("--timeout", type=float, default=45, help="seconds to wait for each step")
    p.add_argument("--json", action="store_true", help="machine-readable output")
    args = p.parse_args(argv)
    devices = args.device or ["band-qc-01"]
    if len(set(devices)) != len(devices):
        p.error("each --device once: two twins of the same device would share one BLE address")
    pick = args.pick or devices[-1]
    if pick not in devices:
        p.error(f"--pick {pick} is not one of the --device values")
    try:
        steps = run(devices, pick, args.apk, args.timeout)
    except SetupError as e:
        if args.json:
            print(json.dumps({"ok": False, "setup": False, "error": str(e)}))
        else:
            print(f"setup: {e}", file=sys.stderr)
        return 2
    ok = bool(steps) and all(s["ok"] for s in steps) and steps[-1]["step"] == "live"
    if args.json:
        print(
            json.dumps(
                {"ok": ok, "devices": devices, "picked": pick, "simulated": True, "steps": steps}
            )
        )
    else:
        for s in steps:
            print(f"{'ok  ' if s['ok'] else 'FAIL'} {s['step']}: {s['detail']}")
        print("passed" if ok else "failed")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
