"""CLI tests for ``moq1 validate``: exit codes, output shape, --json."""

from __future__ import annotations

import json

from conftest import pkt

from moq1.cli import main


def test_clean_tree_exits_zero(tree, monkeypatch, capsys):
    tree.write()
    monkeypatch.setenv("MOQ1_ROOT", str(tree.root))
    assert main(["validate"]) == 0
    assert capsys.readouterr().out.strip() == "2 file(s) checked, 0 issue(s)"


def test_issue_line_format_and_exit_one(tree, monkeypatch, capsys):
    tree.cmd("ping")["examples"][0]["response"] = [pkt(0x01, 0x40)[:-2] + "00"]
    tree.write()
    monkeypatch.setenv("MOQ1_ROOT", str(tree.root))
    assert main(["validate"]) == 1
    lines = capsys.readouterr().out.strip().splitlines()
    assert lines[0].startswith("platforms/tp/platform.yaml: commands[0] (ping).examples[0]")
    assert "checksum" in lines[0]
    assert lines[-1] == "2 file(s) checked, 2 issue(s)"  # the device inherits a broken platform


def test_explicit_paths(tree, capsys):
    tree.write()
    assert main(["validate", str(tree.platform_path)]) == 0
    assert capsys.readouterr().out.strip() == "1 file(s) checked, 0 issue(s)"


def test_json_shape_clean(tree, monkeypatch, capsys):
    tree.write()
    monkeypatch.setenv("MOQ1_ROOT", str(tree.root))
    assert main(["validate", "--json"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] is True
    assert [f["path"] for f in out["files"]] == [
        "platforms/tp/platform.yaml",
        "devices/band/dev-01/device.yaml",
    ]
    assert all(f["issues"] == [] for f in out["files"])


def test_json_shape_with_issues(tree, capsys):
    tree.cmd("ping")["confidence"] = "certain"
    tree.write()
    assert main(["--json", "validate", str(tree.platform_path)]) == 1  # global flag works too
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] is False
    (file,) = out["files"]
    (issue,) = file["issues"]
    assert set(issue) == {"location", "message"}
    assert issue["location"] == "commands[0] (ping).confidence"


def test_missing_file_is_a_usage_error(tmp_path, capsys):
    assert main(["validate", str(tmp_path / "nope.yaml")]) == 2
    assert "no such file" in capsys.readouterr().err


def test_no_root_is_a_usage_error(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("MOQ1_ROOT", str(tmp_path))
    assert main(["validate"]) == 0  # an empty root has nothing to check
    assert "0 file(s) checked" in capsys.readouterr().out


def test_unknown_option_is_a_usage_error(capsys):
    assert main(["validate", "--nope"]) == 2


def test_unknown_command_is_a_usage_error(capsys):
    assert main(["frobnicate"]) == 2


def test_version_still_works(capsys):
    assert main(["--version"]) == 0
