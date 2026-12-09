#!/usr/bin/env python3
"""Run the README quickstart commands for real (standard library only, Python >= 3.11).

Reads the block between ``<!-- quickstart:start -->`` and ``<!-- quickstart:end -->`` in
README.md. The ``git clone`` line is skipped (CI already has the checkout) and ``cd moq1`` is
dropped; the rest run from the repo root without a shell. A command containing `` twin `` is
long-running: it is started with ``--json --port 0``, its first stdout line (the ready object)
is read, the panel URL is fetched and must answer HTTP 200, then it is stopped. Any other
command runs with ``--json`` appended and must exit 0 with ``"ok": true``.

    python3 tools/quickstart_check.py          # run the quickstart
    python3 tools/quickstart_check.py --list   # print the commands that would run
"""

from __future__ import annotations

import json
import queue
import shlex
import subprocess
import sys
import threading
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
START = "<!-- quickstart:start -->"
END = "<!-- quickstart:end -->"
TIMEOUT = 300  # first run builds the package, which can take a while
READY_TIMEOUT = 60  # seconds to wait for the twin's ready line


class QuickstartError(Exception):
    pass


def extract_commands(readme_text: str) -> list[str]:
    """Commands of the quickstart block that must run in the checkout (clone line removed)."""
    if START not in readme_text or END not in readme_text:
        raise QuickstartError(f"README has no {START} ... {END} block")
    block = readme_text.split(START, 1)[1].split(END, 1)[0]
    commands: list[str] = []
    in_fence = False
    for raw in block.splitlines():
        line = raw.strip()
        if line.startswith("```"):
            in_fence = not in_fence
            continue
        if not in_fence or not line or line.startswith("#"):
            continue
        parts = [p.strip() for p in line.split("&&")]
        parts = [p for p in parts if p and not p.startswith("git clone") and p != "cd moq1"]
        commands.extend(parts)
    if not commands:
        raise QuickstartError("the quickstart block has no commands to run")
    if not any(" twin " in f" {c} " for c in commands):
        raise QuickstartError(
            "the quickstart block has no twin command (the check proves it starts)"
        )
    return commands


def _stop(proc: subprocess.Popen) -> None:
    proc.terminate()
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


def run_twin(argv: list[str]) -> None:
    argv = [*argv, "--json", "--port", "0"]
    print(f"$ {shlex.join(argv)}", flush=True)
    proc = subprocess.Popen(
        argv, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
    )
    try:
        assert proc.stdout is not None
        lines: queue.Queue[str] = queue.Queue()
        threading.Thread(target=lambda: lines.put(proc.stdout.readline()), daemon=True).start()
        try:
            line = lines.get(timeout=READY_TIMEOUT)
        except queue.Empty:
            raise QuickstartError(
                f"twin printed no ready line within {READY_TIMEOUT} s: {shlex.join(argv)}"
            ) from None
        if not line:
            err = proc.stderr.read() if proc.stderr else ""
            raise QuickstartError(f"twin exited before it was ready: {err.strip()}")
        try:
            ready = json.loads(line)
        except json.JSONDecodeError as e:
            raise QuickstartError(f"first twin line is not JSON: {line!r}") from e
        if ready.get("ok") is not True or ready.get("type") != "ready":
            raise QuickstartError(f"twin did not report ready: {line.strip()}")
        url = ready["panel"]
        with urllib.request.urlopen(url, timeout=30) as resp:  # noqa: S310 (local URL)
            if resp.status != 200:
                raise QuickstartError(f"panel {url} answered HTTP {resp.status}")
        print(f"  ready, panel {url} answered 200", flush=True)
    finally:
        _stop(proc)


def run_plain(argv: list[str]) -> None:
    argv = [*argv, "--json"]
    print(f"$ {shlex.join(argv)}", flush=True)
    done = subprocess.run(
        argv, cwd=ROOT, capture_output=True, text=True, timeout=TIMEOUT, check=False
    )
    if done.returncode != 0:
        raise QuickstartError(
            f"exit {done.returncode}: {shlex.join(argv)}\n{done.stdout}{done.stderr}"
        )
    try:
        payload = json.loads(done.stdout)
    except json.JSONDecodeError as e:
        raise QuickstartError(f"output is not one JSON object: {done.stdout!r}") from e
    if payload.get("ok") is not True:
        raise QuickstartError(f"ok is not true: {done.stdout}")
    print("  ok", flush=True)


def main(argv: list[str]) -> int:
    try:
        commands = extract_commands((ROOT / "README.md").read_text(encoding="utf-8"))
        if "--list" in argv:
            print("\n".join(commands))
            return 0
        for cmd in commands:
            parts = shlex.split(cmd)
            if " twin " in f" {cmd} ":
                run_twin(parts)
            else:
                run_plain(parts)
    except QuickstartError as e:
        print(f"quickstart check FAILED: {e}", file=sys.stderr)
        return 1
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"quickstart check FAILED: {e}", file=sys.stderr)
        return 1
    print("quickstart check passed")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
