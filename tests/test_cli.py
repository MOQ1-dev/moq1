import json
import shutil
import subprocess
import sys

import pytest

from moq1 import __version__
from moq1.cli import main


def test_version_text(capsys):
    assert main(["--version"]) == 0
    assert capsys.readouterr().out.strip() == f"moq1 {__version__}"


def test_version_json(capsys):
    assert main(["--version", "--json"]) == 0
    assert json.loads(capsys.readouterr().out) == {
        "ok": True,
        "name": "moq1",
        "version": __version__,
    }


def test_no_args_prints_help_and_fails(capsys):
    assert main([]) == 2
    assert "usage: moq1" in capsys.readouterr().err


def test_python_dash_m():
    out = subprocess.run(
        [sys.executable, "-m", "moq1", "--version"], capture_output=True, text=True, check=True
    )
    assert out.stdout.strip() == f"moq1 {__version__}"


@pytest.mark.skipif(shutil.which("moq1") is None, reason="console script not on PATH")
def test_console_script():
    out = subprocess.run(["moq1", "--version"], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == f"moq1 {__version__}"
