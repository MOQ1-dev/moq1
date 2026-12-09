"""A new device spec works in the white-label web app with zero app changes.

Runs `npm run test:fake-device` in apps/whitelabel-web: it adds a made-up device to a temp copy of
the specs, generates the SDK data for it and runs the app's resolver tests against that data.
Skipped when npm or uv is missing, or `npm install` has not been run in the app.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from moq1.spec import find_root

ROOT = find_root(Path(__file__).resolve().parent)
APP = ROOT / "apps" / "whitelabel-web"


@pytest.mark.skipif(shutil.which("npm") is None, reason="npm is not on PATH")
@pytest.mark.skipif(shutil.which("uv") is None, reason="uv is not on PATH")
@pytest.mark.skipif(
    not (APP / "node_modules" / "vitest").exists(),
    reason="apps/whitelabel-web has no node_modules (run npm install there)",
)
def test_a_new_device_spec_works_in_the_app_with_no_app_change():
    npm = shutil.which("npm")
    assert npm is not None
    result = subprocess.run(
        [npm, "--prefix", str(APP), "run", "test:fake-device"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "a new device spec worked with no app change" in result.stdout
