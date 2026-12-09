"""The CLI output contract (docs/cli.md): with --json, one JSON object with ``ok``; errors give
``{"ok": false, "error": ...}`` and the documented exit codes. Decode tests take their packets
from the spec's ``examples``, never from hard-coded bytes."""

from __future__ import annotations

import json
import subprocess
import sys

import pytest

from moq1 import __version__
from moq1.cli import main
from moq1.explain import parse_hex
from moq1.spec import find_root
from moq1.transports.runner import load_twin_spec

DEVICE = "band-qc-01"


def run_json(capsys, argv):
    code = main(argv)
    captured = capsys.readouterr()
    return code, json.loads(captured.out), captured.err


def _examples():
    spec = load_twin_spec(DEVICE)
    out = []
    for cmd in spec["commands"]:
        if cmd.get("transport") == "gatt-read":  # plain GATT reads are not framed packets
            continue
        for i, ex in enumerate(cmd.get("examples", [])):
            if "request" in ex:
                out.append((f"{cmd['name']}#{i}-request", cmd["name"], "request", ex["request"]))
            for j, resp in enumerate(ex.get("response", [])):
                out.append((f"{cmd['name']}#{i}-response{j}", cmd["name"], "response", resp))
    return out


EXAMPLES = _examples()


def test_version_json(capsys):
    code, out, _ = run_json(capsys, ["--version", "--json"])
    assert code == 0
    assert out == {"ok": True, "name": "moq1", "version": __version__}


def test_validate_json_both_positions(capsys):
    _, a, _ = run_json(capsys, ["--json", "validate"])
    _, b, _ = run_json(capsys, ["validate", "--json"])
    assert a["ok"] is True
    assert a == b


def test_validate_missing_file_is_usage_error(capsys):
    code, out, err = run_json(capsys, ["validate", "--json", "no/such/spec.yaml"])
    assert code == 2
    assert out["ok"] is False
    assert "no such file" in out["error"]
    assert err.startswith("moq1 validate: ")


def test_docs_check_json(capsys):
    code, out, _ = run_json(capsys, ["docs", "--check", "--json"])
    assert code == 0
    assert out["ok"] is True
    assert out["stale"] == [] and out["missing"] == [] and out["extra"] == []


def test_twin_unknown_device(capsys):
    code, out, err = run_json(capsys, ["twin", "no-such-device", "--json"])
    assert code == 2
    assert out["ok"] is False
    assert err.startswith("moq1 twin: ")


def test_device_scan_json_flag_before_subcommand_reaches_handler(monkeypatch):
    import moq1.device.cli as device_cli

    seen = {}

    def fake_run(args):
        seen["json"] = args.json
        seen["action"] = args.device_command
        return 0

    monkeypatch.setattr(device_cli, "run", fake_run)
    assert main(["--json", "device", "scan", "--sim"]) == 0
    assert seen == {"json": True, "action": "scan"}


def test_examples_exist_and_include_big_data():
    assert EXAMPLES
    spec = load_twin_spec(DEVICE)
    big = {c["name"] for c in spec["commands"] if c.get("framing") == "big_data"}
    assert big, "the spec has no big_data command"
    assert any(name in big for _, name, _, _ in EXAMPLES)


@pytest.mark.parametrize(("label", "command", "direction", "hex_"), EXAMPLES)
def test_every_spec_example_decodes_to_its_command(capsys, label, command, direction, hex_):
    code, out, _ = run_json(capsys, ["decode", "--json", *hex_.split()])
    assert code == 0, out
    assert out["ok"] is True and out["device"] == DEVICE
    assert out["hex"] == hex_.upper()
    assert out["command"] == command
    if out["direction"] != direction:  # same bytes read both ways: the other must be named
        assert out.get("also") == direction

    code, out, _ = run_json(capsys, ["decode", "--json", "--direction", direction, hex_])
    assert code == 0, out
    assert out["command"] == command and out["direction"] == direction


def test_decode_fields_carry_confidence(capsys):
    label, command, direction, hex_ = next(e for e in EXAMPLES if e[1] == "battery")
    code, out, _ = run_json(capsys, ["decode", "--json", "--direction", "response", *hex_.split()])
    assert code == 0
    assert out["fields"] and all("confidence" in f for f in out["fields"])
    assert isinstance(out["unknown_fields"], list) and isinstance(out["warnings"], list)


def test_decode_text_mode_is_a_readable_block(capsys):
    _, command, direction, hex_ = next(e for e in EXAMPLES if e[1] == "battery")
    assert main(["decode", "--direction", "response", *hex_.split()]) == 0
    text = capsys.readouterr().out
    assert text.startswith("battery (response")
    assert any(f"[{lvl}]" in text for lvl in ("verified", "vendor-doc", "community", "unknown"))
    assert hex_.upper() in text


def test_decode_text_flags_unknown_fields(capsys):
    unknown_example = None
    for _, _, direction, hex_ in EXAMPLES:
        code = main(["decode", "--json", "--direction", direction, hex_])
        out = json.loads(capsys.readouterr().out)
        if code == 0 and out["unknown_fields"]:
            unknown_example = (direction, hex_)
            break
    if unknown_example is None:
        pytest.skip("no spec example relies on an unknown field")
    direction, hex_ = unknown_example
    assert main(["decode", "--direction", direction, hex_]) == 0
    assert "relies on unknown" in capsys.readouterr().out


def test_decode_bad_hex(capsys):
    code, out, err = run_json(capsys, ["decode", "--json", "zz"])
    assert code == 2
    assert out["ok"] is False and "hex" in out["error"]
    assert err.startswith("moq1 decode: ")


def test_decode_unknown_command_byte(capsys):
    spec = load_twin_spec(DEVICE)
    used = {c["id"] for c in spec["commands"] if "id" in c}
    free = next(b for b in range(0x100) if b not in used)
    packet = bytes([free]) + bytes(14)
    packet += bytes([sum(packet) & 0xFF])
    code, out, _ = run_json(capsys, ["decode", "--json", packet.hex()])
    assert code == 2
    assert out["ok"] is False and out["error"]


def test_decode_unknown_device(capsys):
    code, out, _ = run_json(capsys, ["decode", "--json", "--device", "no-such", "00"])
    assert code == 2
    assert out["ok"] is False


def test_decode_error_text_mode_goes_to_stderr(capsys):
    assert main(["decode", "zz"]) == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "moq1 decode:" in captured.err


def test_usage_errors_under_json_are_json(capsys):
    cases = [
        ["decode", "--json", "--bogus"],
        ["decode", "--json"],
        ["--json", "decode"],
        ["--json", "bogus-command"],
    ]
    for argv in cases:
        code, out, err = run_json(capsys, argv)
        assert code == 2, argv
        assert out["ok"] is False and out["error"], argv
        assert err.strip(), argv


def test_no_command_under_json(capsys):
    code, out, err = run_json(capsys, ["--json"])
    assert code == 2
    assert out == {"ok": False, "error": "no command given"}
    assert "moq1" in err


def test_no_device_action_under_json(capsys):
    code, out, _ = run_json(capsys, ["--json", "device"])
    assert code == 2
    assert out["ok"] is False and "action" in out["error"]


def test_usage_error_without_json_stays_text(capsys):
    assert main(["decode"]) == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "usage:" in captured.err and "error:" in captured.err


def test_help_still_works_under_json(capsys):
    assert main(["decode", "--json", "--help"]) == 0
    assert "usage: moq1 decode" in capsys.readouterr().out


def test_docs_json_always_has_four_keys(monkeypatch, capsys):
    import types

    import moq1.docs as docs

    report = types.SimpleNamespace(stale=["a.md"], missing=["b.md"], extra=["c.md"], ok=False)
    monkeypatch.setattr(docs, "check", lambda root: report)
    code, out, _ = run_json(capsys, ["docs", "--check", "--json"])
    assert code == 1
    assert out == {
        "ok": False,
        "stale": ["a.md"],
        "missing": ["b.md"],
        "extra": ["c.md"],
        "written": [],
    }
    monkeypatch.setattr(docs, "write", lambda root: ["x.md"])
    code, out, _ = run_json(capsys, ["docs", "--json"])
    assert code == 0
    assert out == {"ok": True, "stale": [], "missing": [], "extra": [], "written": ["x.md"]}


def test_twin_failure_after_ready_is_a_jsonl_error_record(monkeypatch, capsys):
    import moq1.transports.runner as runner

    async def boom(spec, host, port, seed, on_ready=None, stop=None, recordings_dir=None):
        fake_host = types_ns(device_id=DEVICE, recordings=lambda: [], recording_notes=lambda: {})
        on_ready(types_ns(panel_url="http://x/", ble_url="ws://x/ble"), fake_host)
        raise RuntimeError("socket died")

    monkeypatch.setattr(runner, "run_twin", boom)
    assert main(["twin", DEVICE, "--json"]) == 3
    lines = capsys.readouterr().out.strip().splitlines()
    assert json.loads(lines[0])["type"] == "ready"
    assert json.loads(lines[1]) == {
        "ok": False,
        "type": "error",
        "error": "twin stopped: socket died",
    }
    assert len(lines) == 2


def types_ns(**kw):
    import types

    return types.SimpleNamespace(**kw)


def _spec_command(name):
    return next(c for c in load_twin_spec(DEVICE)["commands"] if c["name"] == name)


def test_request_examples_decode_as_requests_in_auto_mode(capsys):
    """Zero-code enums (realtime_start has one) must not tip a request into a response."""
    for _, command, direction, hex_ in EXAMPLES:
        if direction != "request":
            continue
        code, out, _ = run_json(capsys, ["decode", "--json", hex_])
        assert code == 0
        if command.startswith("realtime_"):
            assert out["direction"] == "request", (command, hex_)


def test_all_zero_enum_payload_decodes_as_request(capsys):
    cmd = _spec_command("realtime_start")
    packet = bytes([cmd["id"], 1]) + bytes(13)
    packet += bytes([sum(packet) & 0xFF])
    code, out, _ = run_json(capsys, ["decode", "--json", packet.hex()])
    assert code == 0
    assert out["command"] == "realtime_start" and out["direction"] == "request"


def test_response_examples_still_decode_as_responses(capsys):
    for _, command, direction, hex_ in EXAMPLES:
        if direction == "response":
            code, out, _ = run_json(capsys, ["decode", "--json", "--direction", direction, hex_])
            assert code == 0 and out["direction"] == "response" and out["command"] == command


def test_parse_hex_accepts_spaces_and_list():
    assert parse_hex(["03", "40"]) == bytes([3, 0x40])
    assert parse_hex("03 40") == bytes([3, 0x40])


def test_twin_ready_line_is_the_documented_json(capsys):
    """Run the real process: first stdout line is the ready object; then stop it."""
    proc = subprocess.Popen(
        [sys.executable, "-m", "moq1", "twin", DEVICE, "--port", "0", "--json"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        cwd=find_root(),
    )
    try:
        line = proc.stdout.readline()
        ready = json.loads(line)
    finally:
        proc.terminate()
        proc.wait(timeout=10)
    assert ready["ok"] is True
    assert ready["type"] == "ready"
    assert ready["device"] == DEVICE
    assert ready["simulated"] is True
    assert ready["panel"].startswith("http://") and ready["ble"].startswith("ws://")
