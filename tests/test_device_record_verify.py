"""``moq1 device record`` and ``moq1 device verify``, tested only against the loopback twin.

Nothing here touches Bluetooth. A "real" verify run is simulated by switching the loopback
client's ``simulated`` flag off, on a COPY of the repository specs (``MOQ1_ROOT``), so the real
``device.yaml`` is never written.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import shutil
from pathlib import Path

import pytest
import yaml

from moq1.cli import main
from moq1.core.engine import Twin
from moq1.core.recordings import RecordingError, load_recording, parse_recording
from moq1.device import cli as cli_mod
from moq1.device import verify as verify_mod
from moq1.device.examples import request_values
from moq1.device.loopback import LoopbackBleClient
from moq1.device.record import RecordState, record
from moq1.device.session import DeviceSession
from moq1.device.verify_report import MARKER, _redact, merged_text
from moq1.docs import check as docs_check
from moq1.docs import write as docs_write
from moq1.docs.render import protocol_confidences
from moq1.spec import load_device, load_spec, merge_spec, read_yaml, resolve_target
from moq1.spec.validate import validate_path

ROOT = Path(__file__).resolve().parent.parent
DEVICE_YAML = ROOT / "devices" / "band" / "band-qc-01" / "device.yaml"
FIVE = ("battery", "set_time", "realtime_heart_rate", "steps", "firmware_version")


@pytest.fixture(autouse=True)
def fast_twin(monkeypatch):
    """Shorter waits so the suite stays quick; the logic under test is the same."""
    monkeypatch.setattr(Twin, "stream_interval", 0.2)
    monkeypatch.setattr(verify_mod, "STOP_SETTLE_S", 0.1)
    monkeypatch.setattr(verify_mod, "STOP_WINDOW_S", 0.5)


@pytest.fixture
def repo(tmp_path, monkeypatch) -> Path:
    """A copy of the specs (no verification folder) that the commands treat as the repo."""
    root = tmp_path / "repo"
    for name in ("platforms", "devices"):
        shutil.copytree(ROOT / name, root / name, ignore=shutil.ignore_patterns("verification"))
    for name in ("llms.txt", "CATALOG.md"):
        shutil.copy(ROOT / name, root / name)
    strip_verified(root)
    monkeypatch.setenv("MOQ1_ROOT", str(root))
    return root


def strip_verified(root: Path) -> None:
    """Drop the committed verified blocks: the tests start from the spec as written by hand.

    The generated docs of the copy are rewritten to match, so `moq1 docs --check` starts green.
    """
    for path in (root / "devices").glob("*/*/device.yaml"):
        text = path.read_text()
        if MARKER in text:
            path.write_text(text[: text.index(MARKER)].rstrip("\n") + "\n")
    docs_write(root)


def cli(capsys, *argv):
    code = main(list(argv))
    out = capsys.readouterr()
    return code, out.out, out.err


def lines(text: str) -> list[dict]:
    return [json.loads(ln) for ln in text.splitlines() if ln.strip()]


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def count_verified(obj) -> int:
    if isinstance(obj, dict):
        return (obj.get("confidence") == "verified") + sum(count_verified(v) for v in obj.values())
    if isinstance(obj, list):
        return sum(count_verified(v) for v in obj)
    return 0


def battery_command_id() -> int:
    return next(c["id"] for c in load_device("band-qc-01")["commands"] if c["name"] == "battery")


def twin_with(monkeypatch, **fields):
    """Make ``--sim`` runs use a twin whose state starts with ``fields`` set."""

    def factory(args, spec):
        client = LoopbackBleClient(spec)
        for k, v in fields.items():
            client.host.set_field(k, v)
        return client

    monkeypatch.setattr("moq1.device.cli.make_client", factory)


# ----------------------------------------------------------------------------- record


def test_record_sim_writes_a_loadable_recording(tmp_path, monkeypatch, capsys):
    twin_with(monkeypatch, heart_rate=88)
    out = tmp_path / "session.jsonl"
    code, stdout, _ = cli(
        capsys, "device", "record", "--sim", "--json", "--duration", "3", "--out", str(out),
        "--capture-dir", str(tmp_path / "cap"),
    )  # fmt: skip
    assert code == 0
    rec = load_recording(out)  # the twin's own loader accepts it
    assert rec.header["synthetic"] is False and rec.header["simulated"] is True
    assert rec.header["device"] == "band-qc-01" and rec.header["interval_s"] == 1
    assert rec.header["session"].startswith("live-")
    with_hr = [s for s in rec.samples if s["heart_rate"] == 88]  # the twin's value
    assert len(with_hr) >= 2
    assert all(s["worn"] is True and s["steps"] >= 0 for s in rec.samples)
    records = lines(stdout)
    assert [r["type"] for r in records[:-1]] == ["sample"] * (len(records) - 1)
    assert all(r["ok"] is True for r in records)
    summary = records[-1]
    assert summary["type"] == "summary" and summary["simulated"] is True
    assert summary["samples"] == len(rec.samples) and summary["path"] == str(out)
    capture = [json.loads(ln) for ln in Path(summary["capture"]).read_text().splitlines()]
    stops = [c for c in capture if c.get("command") == "realtime_stop" and c.get("dir") == "write"]
    assert len(stops) == 1  # the live measurement was stopped
    starts = [c for c in capture if c.get("command") == "realtime_start" and c["dir"] == "write"]
    assert starts and capture.index(starts[0]) < capture.index(stops[0])
    # recording never changes the device: no set_time was sent
    assert not [c for c in capture if c.get("command") == "set_time"]


def test_record_default_path_is_under_captures(repo, tmp_path, capsys):
    code, stdout, _ = cli(
        capsys, "device", "record", "--sim", "--json", "--duration", "1",
        "--capture-dir", str(tmp_path / "cap"),
    )  # fmt: skip
    assert code == 0
    path = lines(stdout)[-1]["path"]
    assert path.startswith("captures/recordings/") and path.endswith("-band-qc-01-sim.jsonl")
    assert (repo / path).is_file()


def test_record_minutes_is_duration_in_minutes(tmp_path, capsys):
    code, stdout, _ = cli(
        capsys, "device", "record", "--sim", "--json", "--minutes", "0.05",
        "--out", str(tmp_path / "m.jsonl"), "--capture-dir", str(tmp_path),
    )  # fmt: skip
    assert code == 0
    assert lines(stdout)[-1]["duration_s"] == 3.0  # 0.05 minutes == --duration 3


def test_record_minutes_rejects_bad_values(tmp_path, capsys):
    for bad in ("0", "-1"):
        code, out, _ = cli(
            capsys, "device", "record", "--sim", "--json", "--minutes", bad,
            "--out", str(tmp_path / "m.jsonl"), "--capture-dir", str(tmp_path),
        )  # fmt: skip
        assert code == 2 and json.loads(out)["ok"] is False
        assert "--minutes must be a number above 0" in json.loads(out)["error"]
    code, _, err = cli(  # not together with --duration
        capsys, "device", "record", "--sim", "--minutes", "1", "--duration", "5"
    )
    assert code == 2 and "not allowed with" in err


def test_record_text_mode(tmp_path, capsys):
    code, out, _ = cli(
        capsys, "device", "record", "--sim", "--duration", "1", "--out", str(tmp_path / "r.jsonl"),
        "--capture-dir", str(tmp_path),
    )  # fmt: skip
    assert code == 0
    assert "recorded 1 sample(s)" in out and "r.jsonl" in out


def test_record_not_worn_writes_no_samples(tmp_path, monkeypatch, capsys):
    twin_with(monkeypatch, worn=False)
    out = tmp_path / "r.jsonl"
    code, stdout, _ = cli(
        capsys, "device", "record", "--sim", "--json", "--duration", "2", "--out", str(out),
        "--capture-dir", str(tmp_path),
    )  # fmt: skip
    summary = lines(stdout)[-1]
    assert code == 0 and summary["samples"] == 0
    assert any("worn" in n for n in summary["notes"])
    assert load_recording(out).samples == []  # a header only is still a valid recording


def test_record_steps_follow_live_activity(tmp_path, monkeypatch):
    """Samples hold the change since the start; live-activity reports move them."""
    client = LoopbackBleClient(load_device("band-qc-01"))
    session = DeviceSession(client, load_device("band-qc-01"), tmp_path)
    start_steps = client.host.twin.state.steps
    seen: list[dict] = []

    def on_sample(s):
        seen.append(s)
        if len(seen) == 1:
            client.host.set_field("steps", start_steps + 40)

    async def body():
        async with session:
            await session.connect(None, 1)
            await record(
                session, tmp_path / "r.jsonl", 4, RecordState(tmp_path / "r.jsonl"), on_sample
            )

    asyncio.run(asyncio.wait_for(body(), 30))
    assert seen[0]["steps"] == 0
    assert seen[-1]["steps"] == 40 and seen[-1]["distance"] == 0
    for key in ("steps", "calories", "distance"):  # cumulative: never goes down, even when
        values = [s[key] for s in seen]  # live reports take over from the history baseline
        assert values == sorted(values), key


def test_record_ctrl_c_still_sends_the_stop(tmp_path):
    spec = load_device("band-qc-01")
    session = DeviceSession(LoopbackBleClient(spec), spec, tmp_path)
    state = RecordState(tmp_path / "r.jsonl")

    async def body():
        async with session:
            await session.connect(None, 1)
            task = asyncio.ensure_future(record(session, state.path, 30, state))
            await asyncio.sleep(1.5)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task

    asyncio.run(asyncio.wait_for(body(), 30))
    assert state.interrupted and state.samples >= 1
    writes = [r for r in session.log if r.get("dir") == "write" and r["command"] == "realtime_stop"]
    assert len(writes) == 1
    assert load_recording(state.path).samples  # what was recorded so far is kept


def test_recording_loader_accepts_the_simulated_flag_only():
    header = {
        "type": "header", "device": "d", "synthetic": False, "session": "s", "interval_s": 1,
        "seed": None, "simulated": True,
    }  # fmt: skip
    assert parse_recording(json.dumps(header)).header["simulated"] is True
    with pytest.raises(RecordingError):
        parse_recording(json.dumps({**header, "extra": 1}))
    del header["seed"]
    with pytest.raises(RecordingError):
        parse_recording(json.dumps(header))


def test_request_values_come_from_spec_examples(spec):
    from moq1.core import Codec

    codec = Codec(spec)
    read = request_values(codec, "heart_rate_settings", lambda v: v["action"] != "write")
    assert read is not None and read["action"] == "read"
    assert request_values(codec, "heart_rate_settings", lambda v: False) is None
    assert request_values(codec, "realtime_start", lambda v: v["data_type"] == "heart_rate")


# ----------------------------------------------------------------------------- verify: sim


def test_verify_sim_report_and_no_upgrade(repo, tmp_path, capsys):
    before = sha(repo / "devices/band/band-qc-01/device.yaml")
    code, stdout, _ = cli(
        capsys, "device", "verify", "band-qc-01", "--sim", "--json",
        "--capture-dir", str(tmp_path / "cap"),
    )  # fmt: skip
    assert code == 0
    payload = json.loads(stdout)
    assert payload["ok"] is True and payload["simulated"] is True
    assert payload["upgraded"] == [] and payload["would_upgrade"] and payload["conflicts"] == []
    status = {r["check"]: r["status"] for r in payload["results"]}
    assert all(status[c] == "verified" for c in FIVE)
    assert status["reboot"] == "skipped"  # drops the link
    assert all(status[c] == "skipped" for c in ("blink", "find_device", "realtime_keepalive"))
    # nothing written to the spec, nothing upgraded in the merged spec
    assert sha(repo / "devices/band/band-qc-01/device.yaml") == before
    assert "verified" not in protocol_confidences(load_device("band-qc-01"))
    report_dir = repo / "devices/band/band-qc-01/verification"
    assert payload["report"] == "devices/band/band-qc-01/verification/simulated.md"
    md = (report_dir / "simulated.md").read_text()
    assert md.startswith("# verification report: band-qc-01") and "**SIMULATED.**" in md
    data = json.loads((report_dir / "simulated.json").read_text())
    assert data["simulated"] is True and data["upgraded"] == []
    assert data["address"].startswith("simulated twin")
    assert docs_check(repo).ok  # generated docs untouched


def test_verify_dry_run_changes_nothing(repo, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(LoopbackBleClient, "simulated", False)
    before = sha(repo / "devices/band/band-qc-01/device.yaml")
    code, stdout, _ = cli(
        capsys, "device", "verify", "--device", "band-qc-01", "--sim", "--dry-run", "--json",
        "--capture-dir", str(tmp_path / "cap"), "--report-dir", str(tmp_path / "rep"),
    )  # fmt: skip
    payload = json.loads(stdout)
    assert code == 0 and payload["simulated"] is False and payload["dry_run"] is True
    assert payload["upgraded"] == [] and payload["would_upgrade"]
    assert sha(repo / "devices/band/band-qc-01/device.yaml") == before
    assert list((tmp_path / "rep").glob("2*.md")) and list((tmp_path / "rep").glob("2*.json"))
    assert "dry run" in next((tmp_path / "rep").glob("2*.md")).read_text()


def test_verify_usage_and_device_errors(repo, tmp_path, capsys):
    code, out, err = cli(capsys, "device", "verify", "nope-01", "--sim", "--json")
    assert code == 2 and json.loads(out)["ok"] is False and "nope-01" in err
    code, out, _ = cli(
        capsys, "device", "verify", "band-qc-01", "--sim", "--json", "--address", "elsewhere",
        "--capture-dir", str(tmp_path),
    )  # fmt: skip
    assert code == 3 and json.loads(out)["ok"] is False  # cannot reach the device


# ----------------------------------------------------------------------------- verify: real mode


@pytest.fixture
def real(monkeypatch):
    monkeypatch.setattr(LoopbackBleClient, "simulated", False)


def run_real(capsys, tmp_path, *extra):
    return cli(
        capsys, "device", "verify", "band-qc-01", "--sim", "--json",
        "--capture-dir", str(tmp_path / "cap"), *extra,
    )  # fmt: skip


def verified_block(root: Path) -> list[dict]:
    return read_yaml(root / "devices/band/band-qc-01/device.yaml")["verified"]


def unknown_field_targets(spec: dict) -> set[str]:
    """Every ``field:`` target whose confidence is ``unknown`` in a merged spec."""
    out: set[str] = set()
    for cmd in spec.get("commands", []):
        for section in ("request", "response"):
            body = cmd.get(section) or {}
            parts = [(None, body)] + [(p["kind"], p) for p in body.get("packets") or []]
            for kind, part in parts:
                for f in (part or {}).get("fields", []) or []:
                    if f.get("confidence") == "unknown":
                        mid = f".{kind}" if kind else ""
                        out.add(f"field:{cmd['name']}.{section}{mid}.{f['name']}")
    return out


def test_real_run_upgrades_exactly_the_proven_targets(repo, real, tmp_path, capsys):
    path = repo / "devices/band/band-qc-01/device.yaml"
    original = path.read_text()
    before = load_device("band-qc-01")
    code, stdout, _ = run_real(capsys, tmp_path)
    payload = json.loads(stdout)
    assert code == 0 and payload["simulated"] is False and payload["upgraded"]
    assert "would_upgrade" not in payload
    # every byte above the marker is unchanged; the block is last
    text = path.read_text()
    assert text.startswith(original) and text.count(MARKER) == 1
    assert text[len(original) :].lstrip("\n").startswith(MARKER)
    assert text.splitlines()[-1].strip().startswith("report:")
    block = verified_block(repo)
    assert sorted(e["target"] for e in block) == sorted(payload["upgraded"])
    today = cli_mod.datetime.now().strftime("%Y-%m-%d")  # the clock the report date comes from
    assert {e["date"] for e in block} == {today}
    report_md = repo / block[0]["report"]
    assert report_md.is_file() and report_md.with_suffix(".json").is_file()
    # merged spec: exactly those nodes are verified, each with a verification source
    spec = load_device("band-qc-01")
    # the platform's advertising section was already verified before the run (hardware day)
    assert count_verified(spec) - count_verified(before) == len(block)
    key = f"verification-{today}"
    assert spec["sources"][key]["kind"] == "verification" and spec["sources"][key]["url"]
    for e in block:
        node = resolve_target(spec, e["target"])
        assert node["confidence"] == "verified" and key in node["source"]
    assert not validate_path(path, repo)  # `moq1 validate` passes
    assert docs_check(repo).ok  # generated docs were regenerated
    assert (
        "Nothing in this spec is verified"
        not in (repo / "devices/band/band-qc-01/protocol.md").read_text()
    )
    # unknown-confidence items are never upgraded (whichever fields the spec marks unknown today)
    targets = set(payload["upgraded"])
    unknown = unknown_field_targets(before)
    assert unknown, "the spec should still have at least one unknown field to guard"
    assert not unknown & targets
    assert {"command:battery", "checksum:packet16", "command:realtime_stop"} <= targets


def test_real_run_regenerates_the_sdk(repo, real, tmp_path, capsys):
    """The generated SDK embeds confidence, so a real run must leave `moq1 sdk --check` green."""
    from moq1 import sdkgen

    shutil.copytree(
        ROOT / "sdk", repo / "sdk", ignore=shutil.ignore_patterns("node_modules", "dist")
    )
    sdkgen.generate(repo)  # the copy's spec has no verified block: match the SDK to it
    assert sdkgen.check(repo).ok  # fresh before the run
    assert "verification-" not in (repo / "sdk/ts/src/generated/specs.ts").read_text()
    code, stdout, _ = run_real(capsys, tmp_path, "--no-probes")
    assert code == 0 and json.loads(stdout)["upgraded"]
    assert sdkgen.check(repo).ok  # and still fresh after confidence changed
    assert "verification-" in (repo / "sdk/ts/src/generated/specs.ts").read_text()


def test_record_rejects_infinite_minutes(tmp_path, capsys):
    code, out, _ = cli(
        capsys, "device", "record", "--sim", "--json", "--minutes", "inf",
        "--out", str(tmp_path / "x.jsonl"), "--capture-dir", str(tmp_path / "cap"),
    )  # fmt: skip
    assert code == 2 and json.loads(out)["ok"] is False


def test_second_real_run_merges_entries(repo, real, tmp_path, capsys, monkeypatch):
    assert run_real(capsys, tmp_path)[0] == 0
    first = {e["target"]: e for e in verified_block(repo)}

    # the second run: the battery answer arrives with a broken checksum (a conflict)
    battery_id = battery_command_id()

    class Corrupting(LoopbackBleClient):
        async def start_notify(self, char_uuid, callback):
            def wrapped(uuid, data):
                # 16-byte answers only: a big-data fragment can also start with 0x03
                if len(data) == 16 and data[0] == battery_id:
                    data = bytes(data[:-1]) + bytes([(data[-1] + 1) & 0xFF])
                callback(uuid, data)

            await super().start_notify(char_uuid, wrapped)

    monkeypatch.setattr("moq1.device.cli.make_client", lambda args, spec: Corrupting(spec))
    code, stdout, _ = run_real(capsys, tmp_path, "--report-dir", str(tmp_path / "rep2"))
    payload = json.loads(stdout)
    assert code == 1 and payload["ok"] is False
    battery = next(r for r in payload["results"] if r["check"] == "battery")
    assert battery["status"] == "conflict" and battery["targets"] == []
    assert "checksum" in battery["conflicts"][0]["band"]
    assert "sum8" in battery["conflicts"][0]["spec"]  # what the spec says is shown too
    after = {e["target"]: e for e in verified_block(repo)}
    assert set(first) <= set(after)  # entries of the first run are kept
    assert "command:battery" in after and "command:battery" not in payload["upgraded"]
    assert not validate_path(repo / "devices/band/band-qc-01/device.yaml", repo)
    assert (repo / "devices/band/band-qc-01/device.yaml").read_text().count(MARKER) == 1


def test_out_of_range_battery_is_a_conflict(repo, real, tmp_path, capsys, monkeypatch):
    battery_id = battery_command_id()

    class OutOfRange(LoopbackBleClient):
        async def start_notify(self, char_uuid, callback):
            def wrapped(uuid, data):
                # 16-byte answers only: a big-data fragment can also start with 0x03
                if len(data) == 16 and data[0] == battery_id:
                    b = bytearray(data)
                    b[1] = 200  # level above the spec's 0..100
                    b[-1] = sum(b[:-1]) & 0xFF  # keep the checksum valid
                    data = bytes(b)
                callback(uuid, data)

            await super().start_notify(char_uuid, wrapped)

    monkeypatch.setattr("moq1.device.cli.make_client", lambda args, spec: OutOfRange(spec))
    code, stdout, _ = run_real(capsys, tmp_path)
    payload = json.loads(stdout)
    battery = next(r for r in payload["results"] if r["check"] == "battery")
    assert code == 1 and battery["status"] == "conflict"
    assert "0..100" in battery["conflicts"][0]["spec"]
    assert "command:battery" not in [e["target"] for e in verified_block(repo)]
    assert "command:set_time" in [e["target"] for e in verified_block(repo)]


def test_low_battery_level_is_inconclusive(repo, real, tmp_path, capsys, monkeypatch):
    def factory(args, spec):
        client = LoopbackBleClient(spec)
        client.host.set_field("battery", 5)
        return client

    monkeypatch.setattr("moq1.device.cli.make_client", factory)
    code, stdout, _ = run_real(capsys, tmp_path)
    payload = json.loads(stdout)
    battery = next(r for r in payload["results"] if r["check"] == "battery")
    assert code == 0 and battery["status"] == "verified"
    assert "field:battery.response.level" not in battery["targets"]
    assert "field:battery.response.charging" in battery["targets"]
    assert "0-8" in battery["inconclusive"][0]
    assert "field:battery.response.level" not in [e["target"] for e in verified_block(repo)]


def test_implausible_heart_rate_is_a_conflict(repo, real, tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(verify_mod, "HR_WINDOW_S", 3.0)
    twin_with(monkeypatch, heart_rate=20)  # below the plausible 30..220
    code, stdout, _ = run_real(capsys, tmp_path)
    payload = json.loads(stdout)
    hr = next(r for r in payload["results"] if r["check"] == "realtime_heart_rate")
    assert code == 1 and hr["status"] == "conflict"
    assert "no plausible heart rate" in hr["conflicts"][0]["band"]
    assert "30..220" in hr["conflicts"][0]["spec"]
    assert "command:realtime_start" not in payload["upgraded"]
    # a real report keeps health values out, also in the conflict text
    md = (repo / payload["report"]).read_text()
    assert "(redacted: health data)" in md


def test_not_worn_heart_rate_is_no_answer_and_not_upgraded(
    repo, real, tmp_path, capsys, monkeypatch
):
    monkeypatch.setattr(verify_mod, "HR_WINDOW_S", 2.0)
    twin_with(monkeypatch, worn=False)
    code, stdout, _ = run_real(capsys, tmp_path)
    payload = json.loads(stdout)
    status = {r["check"]: r["status"] for r in payload["results"]}
    assert code == 0 and status["realtime_heart_rate"] == "no-answer"
    assert status["realtime_stop"] == "skipped"
    assert "command:realtime_start" not in payload["upgraded"]


def test_real_report_redacts_health_data(repo, real, tmp_path, capsys):
    code, stdout, _ = run_real(capsys, tmp_path)
    assert code == 0
    payload = json.loads(stdout)
    md = (repo / payload["report"]).read_text()
    js = (repo / payload["report"]).with_suffix(".json").read_text()
    assert "(redacted: health data)" in md and "real band" in md and "SIM-" not in md
    assert "SIMULATED" not in md and "battery 85%" in md  # battery may be shown
    capture = Path(payload["capture"])
    health = [
        json.loads(ln)
        for ln in capture.read_text().splitlines()
        if '"realtime_start"' in ln or '"steps_history"' in ln or '"hrv_history"' in ln
    ]
    health_hex = {c["hex"] for c in health if c.get("dir") == "notify"}
    assert health_hex
    for h in health_hex:
        assert h not in md and h not in js
    assert json.loads(js)["simulated"] is False


def test_redact_hides_values_in_conflicts():
    row = {
        "command": "steps_history", "status": "conflict", "detail": "x",
        "evidence": [{"hex": "43 FF", "summary": "steps_history response steps=9"}],
        "conflicts": [{"spec": "within 0..95", "band": "slot was outside that range (43 AA)"}],
    }  # fmt: skip
    out = _redact(row)
    assert out["evidence"][0]["hex"] == "(redacted: health data)"
    assert "steps=9" not in json.dumps(out) and "43 AA" not in json.dumps(out)
    battery = {"command": "battery", "evidence": [{"hex": "03 55"}], "conflicts": []}
    assert _redact(battery) == battery


@pytest.mark.parametrize("device", ["band-qc-01", "ring-qc-01"])
def test_health_commands_fail_closed(device):
    """Only the listed safe commands escape redaction; every health command is redacted."""
    spec = load_device(device)
    names = {c["name"] for c in spec["commands"]} | {
        n["name"] for n in spec.get("notifications", [])
    }
    assert not verify_mod.NOT_HEALTH_COMMANDS - names - {"device_support", "touch_control"}
    for health in ("realtime_start", "realtime_keepalive", "device_report", "steps_history"):
        assert verify_mod.is_health(health)
    for name in names:
        if name.endswith("_history"):
            assert verify_mod.is_health(name), name  # temperature_history included
    assert verify_mod.is_health("some_future_command")  # unknown commands are redacted
    assert not verify_mod.is_health(None)


def test_redact_is_per_packet_not_per_check():
    """A stray health packet inside a non-health check is still redacted."""
    row = {
        "command": "battery",
        "status": "conflict",
        "detail": "conflict: 69 01 00 48 (cannot decode: bad checksum)",
        "evidence": [
            {"dir": "write", "command": "battery", "hex": "03 00"},
            {"dir": "notify", "command": "realtime_start", "hex": "69 01 00 48", "summary": "hr 7"},
            {"dir": "notify", "command": "device_report", "hex": "73 12 00 04"},
            {"dir": "notify", "hex": "69 01 00 48", "note": "cannot decode: bad checksum"},
        ],
        "conflicts": [{"spec": "sum8", "band": "69 01 00 48 (cannot decode: bad checksum)"}],
    }  # fmt: skip
    out = _redact(row)
    assert out["evidence"][0]["hex"] == "03 00"  # the battery request stays visible
    assert all(e["hex"] == "(redacted: health data)" for e in out["evidence"][1:])
    dumped = json.dumps(out)
    assert "69 01" not in dumped and "73 12" not in dumped and "hr 7" not in dumped
    assert "bad checksum" in out["conflicts"][0]["band"]  # the reason stays


# ----------------------------------------------------------------------------- verified: block


def test_merged_text_keeps_the_head_and_is_idempotent():
    head = "# a comment\nid: x  # keep\n"
    once = merged_text(head, ["command:a", "command:b"], "2026-12-08", "r1.md", [])
    assert once.startswith(head + "\n" + MARKER + "\nverified:\n")
    existing = yaml.safe_load(once)["verified"]
    assert merged_text(once, ["command:a", "command:b"], "2026-12-08", "r1.md", existing) == once
    # no trailing newline in the original: one is added, nothing else changes
    assert merged_text("a: 1", ["command:a"], "2026-12-08", "r.md", []).startswith(
        "a: 1\n\n" + MARKER
    )


def test_newest_date_wins_per_target():
    once = merged_text("a: 1\n", ["command:a", "command:b"], "2026-12-01", "old.md", [])
    existing = yaml.safe_load(once)["verified"]
    twice = merged_text(once, ["command:a"], "2026-12-09", "new.md", existing)
    entries = {e["target"]: e for e in yaml.safe_load(twice)["verified"]}
    assert (
        entries["command:a"]["date"] == "2026-12-09" and entries["command:a"]["report"] == "new.md"
    )
    assert entries["command:b"]["report"] == "old.md"  # not in the new run: kept
    older = merged_text(twice, ["command:a"], "2026-12-02", "mid.md", list(entries.values()))
    assert yaml.safe_load(older)["verified"][0]["date"] == "2026-12-09"  # an older run never wins


# ----------------------------------------------------------------------------- loader + validator


def device_with(entries):
    platform = read_yaml(ROOT / "platforms/qc-wireless/platform.yaml")
    device = read_yaml(DEVICE_YAML)
    device["verified"] = entries
    return merge_spec(platform, device)


def test_loader_applies_each_target_kind():
    entries = [
        {"target": t, "date": "2026-12-08", "report": "r.md"}
        for t in (
            "command:battery",
            "field:battery.response.level",
            "field:steps_history.response.slot.steps",
            "service:uart",
            "char:uart.write",
            "framing:packet16",
            "checksum:packet16",
            "field:device_report.response.live_activity.steps",
        )
    ]
    spec = device_with(entries)
    # the platform's advertising section is verified on its own (hardware day): not a record entry
    assert count_verified(spec) - count_verified(device_with([])) == len(entries)
    for e in entries:
        node = resolve_target(spec, e["target"])
        assert node["confidence"] == "verified" and node["source"][-1] == "verification-2026-12-08"
    src = spec["sources"]["verification-2026-12-08"]
    assert src["kind"] == "verification" and src["url"] == "r.md"
    assert "2026-12-08" in src["title"]


def test_second_report_on_one_date_gets_its_own_source():
    spec = device_with(
        [
            {"target": "command:battery", "date": "2026-12-08", "report": "a.md"},
            {"target": "command:set_time", "date": "2026-12-08", "report": "b.md"},
        ]
    )
    assert spec["sources"]["verification-2026-12-08"]["url"] == "a.md"
    assert spec["sources"]["verification-2026-12-08-2"]["url"] == "b.md"


@pytest.mark.parametrize(
    "target",
    [
        "command:nope",
        "field:battery.response.nope",
        "field:steps_history.response.slot.nope",
        "field:steps_history.response.steps",  # a multi-packet answer needs the kind
        "field:battery.request.level",
        "char:uart.nope",
        "service:nope",
        "framing:nope",
        "checksum:nope",
        "field:battery.response",
    ],
)
def test_unknown_target_is_a_validate_issue(repo, target):
    path = repo / "devices/band/band-qc-01/device.yaml"
    path.write_text(
        path.read_text()
        + f'\n{MARKER}\nverified:\n  - target: "{target}"\n'
        + '    date: "2026-12-08"\n    report: "r.md"\n'
    )
    issues = validate_path(path, repo)
    assert (
        issues and "does not resolve" in issues[0].message and issues[0].location == "verified[0]"
    )


def test_bad_verified_entries_are_schema_issues(repo):
    path = repo / "devices/band/band-qc-01/device.yaml"
    base = path.read_text()
    for body in (
        '  - target: "Command:Battery"\n    date: "2026-12-08"\n    report: "r.md"\n',  # pattern
        '  - target: "command:battery"\n    date: "yesterday"\n    report: "r.md"\n',
        '  - target: "command:battery"\n    date: "2026-12-08"\n',  # report missing
        '  - target: "command:battery"\n    date: "2026-12-08"\n    report: "r.md"\n    x: 1\n',
    ):
        path.write_text(base + "\nverified:\n" + body)
        assert validate_path(path, repo), body
    path.write_text(base)
    assert not validate_path(path, repo)


def test_platforms_cannot_carry_verified(repo):
    path = repo / "platforms/qc-wireless/platform.yaml"
    path.write_text(
        path.read_text()
        + '\nverified:\n  - {target: "command:battery", date: "2026-12-08", report: "r.md"}\n'
    )
    assert validate_path(path, repo)


def test_repo_device_yaml_carries_the_hardware_day_block():
    # the 2026-12-11 verify runs on a real band and ring landed their blocks, last in the file
    for path, count in (
        (DEVICE_YAML, 34),
        (ROOT / "devices" / "ring" / "ring-qc-01" / "device.yaml", 20),
    ):
        text = path.read_text()
        assert text.count(MARKER) == 1
        block = read_yaml(path)["verified"]
        assert len(block) == count
        assert {e["date"] for e in block} == {"2026-12-11"}
        report = ROOT / block[0]["report"]
        assert report.is_file() and report.with_suffix(".json").is_file()
        assert "verified" in protocol_confidences(load_spec(path))
        assert not validate_path(path, ROOT)
    # set_time, blink and live heart rate were not proven: they stay below verified
    band = load_device("band-qc-01")
    by_name = {c["name"]: c for c in band["commands"]}
    for name in ("set_time", "blink", "realtime_start"):
        assert by_name[name]["confidence"] != "verified"
