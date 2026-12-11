"""The open-question probes of ``moq1 device verify``, tested only against the loopback twin.

Nothing here touches Bluetooth. As in test_device_record_verify.py, a "real" run is the loopback
client with its ``simulated`` flag off, on a COPY of the repository specs (``MOQ1_ROOT``).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import shutil
from pathlib import Path

import pytest

from moq1.cli import main
from moq1.core import Codec
from moq1.core.codec import CodecError
from moq1.core.engine import Outgoing, Twin
from moq1.device import probes as probes_mod
from moq1.device import verify as verify_mod
from moq1.device.loopback import LoopbackBleClient
from moq1.device.probes import (
    PROMPT_BLINK,
    PROMPT_OFF,
    PROMPT_ON,
    SIM_PREFIX,
    Prober,
    calories_decision,
    hrv_decision,
    spo2_decision,
)
from moq1.device.session import DeviceSession
from moq1.device.verify_report import MARKER
from moq1.spec import load_device

ROOT = Path(__file__).resolve().parent.parent
QUESTIONS = (
    "blink_byte",
    "hrv_unit",
    "spo2_order",
    "calories_scale",
    "steps_reserved_byte",
    "realtime_error_codes",
    "keepalive_response",
    "error_flag",
)


@pytest.fixture(autouse=True)
def fast_twin(monkeypatch):
    """Shorter waits so the suite stays quick; the logic under test is the same."""
    monkeypatch.setattr(Twin, "stream_interval", 0.2)
    monkeypatch.setattr(verify_mod, "STOP_SETTLE_S", 0.1)
    monkeypatch.setattr(verify_mod, "STOP_WINDOW_S", 0.5)
    monkeypatch.setattr(verify_mod, "HR_WINDOW_S", 2.0)
    monkeypatch.setattr(probes_mod, "HISTORY_WAIT", 0.8)
    monkeypatch.setattr(probes_mod, "BLINK_WAIT_S", 0.1)
    monkeypatch.setattr(probes_mod, "ERROR_CODE_WINDOW_S", 2.0)
    monkeypatch.setattr(probes_mod, "KEEPALIVE_WATCH_S", 0.4)
    monkeypatch.setattr(probes_mod, "ERROR_FLAG_WAIT_S", 0.4)


@pytest.fixture
def repo(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "repo"
    for name in ("platforms", "devices"):
        shutil.copytree(ROOT / name, root / name, ignore=shutil.ignore_patterns("verification"))
    for name in ("llms.txt", "CATALOG.md"):
        shutil.copy(ROOT / name, root / name)
    for path in (root / "devices").glob("*/*/device.yaml"):
        text = path.read_text()  # start from the spec as written by hand, no verified block
        if MARKER in text:
            path.write_text(text[: text.index(MARKER)].rstrip("\n") + "\n")
    monkeypatch.setenv("MOQ1_ROOT", str(root))
    return root


@pytest.fixture
def real(monkeypatch):
    monkeypatch.setattr(LoopbackBleClient, "simulated", False)


def verify(capsys, tmp_path, device="band-qc-01", *extra):
    code = main(
        [
            "device",
            "verify",
            device,
            "--sim",
            "--json",
            "--capture-dir",
            str(tmp_path / "cap"),
            *extra,
        ]
    )
    out = capsys.readouterr().out
    return code, json.loads(out)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def by_question(payload) -> dict[str, dict]:
    return {p["question"]: p for p in payload["probes"]}


class Person:
    """A stand-in for the person at the terminal: records prompts, answers the light question."""

    def __init__(self, flash=("y", "n")):
        self.prompts: list[str] = []
        self.flash = list(flash)

    def __call__(self, prompt: str) -> str:
        self.prompts.append(prompt)
        return self.flash.pop(0) if "light flash" in prompt else ""


def with_person(monkeypatch, person):
    monkeypatch.setattr("moq1.device.cli._person", lambda args: person)


def twin_with(monkeypatch, client_factory):
    monkeypatch.setattr("moq1.device.cli.make_client", lambda args, spec: client_factory(spec))


def worn_off(spec):
    client = LoopbackBleClient(spec)
    client.host.set_field("worn", False)
    return client


def command_id(name: str) -> int:
    return next(c["id"] for c in load_device("band-qc-01")["commands"] if c["name"] == name)


# ----------------------------------------------------------------------------- codec overrides


def test_codec_command_id_and_range_overrides():
    codec = Codec(load_device("band-qc-01"))
    spec_blink = codec.encode_request("blink")
    alt = codec.edge_case_value("blink", "command byte 0x0F")
    assert alt == 0x0F and spec_blink[0] == command_id("blink")
    other = codec.encode_request("blink", command_id=alt)
    assert other[0] == 0x0F and other[1:15] == spec_blink[1:15]
    assert other[15] == sum(other[:15]) & 0xFF  # sealed with the framing's checksum
    with pytest.raises(CodecError):
        codec.encode_request("steps_history", {"day_offset": 30})
    far = codec.encode_request("steps_history", {"day_offset": 30}, check_ranges=False)
    assert far[1] == 30
    with pytest.raises(CodecError):  # the override does not leak into the next call
        codec.encode_request("steps_history", {"day_offset": 30})


# ----------------------------------------------------------------------------- decision rules


def test_hrv_decision():
    assert hrv_decision([0, 0])[0] == "unsettled"
    assert "wear the band" in hrv_decision([])[1]
    status, answer, _, figures = hrv_decision([0, 40, 50, 60])
    assert status == "likely" and "milliseconds as read" in answer
    # body numbers stay out of the answer: only the fixed plausibility band is quoted
    assert answer == "raw values look like milliseconds as read (median within 10-150)"
    assert "median raw value 50" in figures
    status, answer, change, figures = hrv_decision([0, 200, 220, 240])
    assert status == "likely" and "not plausible milliseconds" in answer
    assert "divide-by-10" in answer and change and "220" in figures and "220" not in answer


def test_spo2_decision():
    assert spo2_decision([])[0] == "unsettled"
    assert spo2_decision([(97, 97), (96, 96)])[0] == "unsettled"
    status, answer, change, _ = spo2_decision([(95, 98), (94, 97), (96, 96)])
    assert status == "settled" and answer.startswith("(min, max), as the spec says")
    assert change is None
    status, answer, change, _ = spo2_decision([(98, 95), (97, 94)])
    assert status == "settled" and answer.startswith("(max, min), as the vendor parser reads it")
    assert change == "swap min and max offsets in spo2_history hours"
    status, answer, _, _ = spo2_decision([(95, 98), (98, 95), (97, 94)])
    assert status == "unsettled" and "1 pairs rise, 2 fall" in answer


def test_calories_decision():
    status, answer, _, figures = calories_decision(200, 499, 0)
    assert status == "unsettled" and "walk a few hundred steps" in answer
    assert "499" not in answer and "499 steps" in figures
    status, answer, _, _ = calories_decision(40, 1000, 0)  # 0.04 per step
    assert status == "likely" and answer.startswith("kcal as read") and "flag was 0" in answer
    status, answer, _, _ = calories_decision(450, 1000, 1)  # 0.45 per step
    assert status == "likely" and "units of 0.1 kcal" in answer and "flag was 1" in answer
    status, answer, _, _ = calories_decision(45000, 1000, 0)  # 45 per step
    assert status == "likely" and "small calories" in answer
    assert calories_decision(5000, 1000, 0)[0] == "unsettled"  # 5 per step: in a gap
    status, answer, change, _ = calories_decision(0, 1000, None)  # zero is not "kcal"
    assert status == "unsettled" and "all zero" in answer and change is None
    _, answer, _, figures = calories_decision(40, 1000, 0, 400)
    assert "live report raw calories 400 next to slot sum 40" in figures
    assert "400" not in answer and "1000" not in answer


# ----------------------------------------------------------------------------- verify --sim


def test_sim_verify_runs_all_probes_and_says_so(repo, tmp_path, capsys):
    path = repo / "devices/band/band-qc-01/device.yaml"
    before = sha(path)
    code, payload = verify(capsys, tmp_path)
    assert code == 0 and payload["ok"] is True and payload["upgraded"] == []
    probes = by_question(payload)
    assert tuple(probes) == QUESTIONS
    for p in probes.values():
        assert p["status"] == "simulated" and p["answer"].startswith(SIM_PREFIX)
        assert p["spec_change"] is None and p["asks"] and p["how"]
        assert "stopped early" not in p["answer"]
        assert "evidence" not in p
    assert probes["hrv_unit"]["conflict"] == "C08" and probes["blink_byte"]["conflict"] is None
    assert sha(path) == before  # probes never edit device.yaml
    md = (repo / payload["report"]).read_text()
    assert "## open questions" in md and "| blink_byte |" in md and "twin's own behaviour" in md
    data = json.loads((repo / payload["report"]).with_suffix(".json").read_text())
    assert [p["question"] for p in data["probes"]] == list(QUESTIONS)
    assert data["probes"][0]["evidence"]  # the blink packets that were sent


def test_sim_probes_send_the_spec_bytes(repo, tmp_path, capsys):
    code, payload = verify(capsys, tmp_path)
    capture = [json.loads(ln) for ln in Path(payload["capture"]).read_text().splitlines()]
    writes = [c["hex"] for c in capture if c.get("type") == "packet" and c.get("dir") == "write"]
    codec = Codec(load_device("band-qc-01"))
    assert codec.encode_request("blink", command_id=0x0F).hex(" ").upper() in writes
    far = codec.encode_request("steps_history", {"day_offset": 30}, check_ranges=False)
    assert far.hex(" ").upper() in writes
    vendor_byte = codec.encode_request("steps_history", {"day_offset": 0, "reserved_5": 0})
    assert vendor_byte.hex(" ").upper() in writes


def test_no_probes_flag(repo, tmp_path, capsys):
    code, payload = verify(capsys, tmp_path, "band-qc-01", "--no-probes")
    assert code == 0 and "probes" not in payload
    md = (repo / payload["report"]).read_text()
    assert "open questions" not in md
    assert "probes" not in json.loads((repo / payload["report"]).with_suffix(".json").read_text())


def test_ring_runs_every_probe_without_crashing(repo, tmp_path, capsys):
    code, payload = verify(capsys, tmp_path, "ring-qc-01")
    assert code == 0
    probes = by_question(payload)
    assert tuple(probes) == QUESTIONS
    assert all("stopped early" not in (p["answer"] or "") for p in probes.values())


def test_missing_command_is_unsettled_not_a_crash(tmp_path):
    spec = load_device("band-qc-01")
    spec["commands"] = [c for c in spec["commands"] if c["name"] not in ("blink", "hrv_history")]
    session = DeviceSession(LoopbackBleClient(spec), spec, tmp_path)

    async def body():
        async with session:
            await session.connect(None, 1)
            return await Prober(session).run()

    results = {p.question: p for p in asyncio.run(asyncio.wait_for(body(), 60))}
    assert results["blink_byte"].status == "unsettled"
    assert results["blink_byte"].answer == "the spec has no blink command"
    assert results["hrv_unit"].answer == "the spec has no hrv_history command"
    assert results["spo2_order"].status == "simulated"  # the rest still ran


# ----------------------------------------------------------------------------- verify, real mode


def test_real_run_with_a_person_settles_what_the_twin_can_show(
    repo, real, midday, tmp_path, capsys, monkeypatch
):
    path = repo / "devices/band/band-qc-01/device.yaml"
    original = path.read_text()
    person = Person(flash=("y", "n"))
    with_person(monkeypatch, person)
    twin_with(monkeypatch, worn_off)
    code, payload = verify(capsys, tmp_path)
    assert code == 0 and payload["simulated"] is False
    probes = by_question(payload)
    assert probes["blink_byte"]["status"] == "settled"
    assert "only 0x10 works" in probes["blink_byte"]["answer"]  # the twin ignores 0x0F
    assert "0x0F" in probes["blink_byte"]["spec_change"] or "0x0F" in probes["blink_byte"]["answer"]
    assert len([p for p in person.prompts if PROMPT_BLINK in p]) == 2
    asked = [p for p in person.prompts if "light flash" not in p]
    assert asked == [PROMPT_OFF, PROMPT_ON]
    codes = probes["realtime_error_codes"]
    assert codes["status"] == "settled" and codes["answer"].startswith("1 means not worn")
    assert probes["keepalive_response"]["status"] == "settled"
    assert "no answer to a keep-alive" in probes["keepalive_response"]["answer"]
    assert probes["spo2_order"]["status"] == "settled"
    assert probes["spo2_order"]["answer"].startswith("(min, max), as the spec says")
    reserved = probes["steps_reserved_byte"]
    assert reserved["status"] == "settled" and "ignores byte 5" in reserved["answer"]
    # pinned to midday, the twin has HRV and step slots for "today"
    assert probes["hrv_unit"]["status"] == "likely"
    assert probes["calories_scale"]["status"] == "likely"
    assert probes["error_flag"]["status"] == "unsettled"
    assert "never appeared" in probes["error_flag"]["answer"]
    assert not any(p["status"] == "simulated" for p in probes.values())
    # probes never touch the spec: only the verified block (if any) is added after the marker
    text = path.read_text()
    assert text.startswith(original) and text.count(MARKER) <= 1
    md = (repo / payload["report"]).read_text()
    assert "## open questions" in md and "SIMULATED" not in md


def test_real_run_without_a_person_needs_one(repo, real, tmp_path, capsys):
    code, payload = verify(capsys, tmp_path)  # --sim given, so no person is asked
    assert code == 0
    probes = by_question(payload)
    for name in ("blink_byte", "realtime_error_codes"):
        assert probes[name]["status"] == "needs-person" and probes[name]["answer"] is None
        assert "moq1 device send" in probes[name]["how"]
    assert "--hex 0f00" in probes["blink_byte"]["how"]
    assert "realtime_stop" in probes["realtime_error_codes"]["how"]
    # nothing was sent for them: no blink, no start in the probe window
    capture = [json.loads(ln) for ln in Path(payload["capture"]).read_text().splitlines()]
    assert not [c for c in capture if c.get("command") == "blink" and c.get("dir") == "write"]
    assert probes["spo2_order"]["status"] == "settled"  # the rest does not need a person


def test_real_report_redacts_probe_health_data(repo, real, midday, tmp_path, capsys, monkeypatch):
    # midday: the twin's "today" holds HRV readings, so the hrv probe has figures to redact
    steps = command_id("steps_history")
    flag = Codec(load_device("band-qc-01")).framings["packet16"].spec["error_flag"]["mask"]

    class Flagging(LoopbackBleClient):
        """Sets the error flag on the answers to an out-of-range steps request only."""

        armed = False

        async def write(self, char_uuid, data, response=False):
            self.armed = data[0] == steps and data[1] > 29
            await super().write(char_uuid, data, response)

        async def start_notify(self, char_uuid, callback):
            def wrapped(uuid, data):
                if self.armed and len(data) == 16 and data[0] == steps:
                    b = bytearray(data)
                    b[0] |= flag
                    b[-1] = sum(b[:-1]) & 0xFF
                    data = bytes(b)
                callback(uuid, data)

            await super().start_notify(char_uuid, wrapped)

    twin_with(monkeypatch, Flagging)
    code, payload = verify(capsys, tmp_path)
    probe = by_question(payload)["error_flag"]
    assert code == 0 and probe["status"] == "settled"
    assert (
        "steps_history" in probe["answer"] and probe["spec_change"] == "document the error payload"
    )
    assert "(redacted: health data)" in probe["answer"]
    md = (repo / payload["report"]).read_text()
    js = (repo / payload["report"]).with_suffix(".json").read_text()
    capture = [json.loads(ln) for ln in Path(payload["capture"]).read_text().splitlines()]
    health = {
        c["hex"]
        for c in capture
        if c.get("type") == "packet"
        and verify_mod.is_health(c.get("command"))
        and c.get("dir") == "notify"
    }
    flagged = {c["hex"] for c in capture if c.get("type") == "packet" and c["hex"].startswith("C3")}
    assert health and flagged
    # A fragment of a byte or two (the twin's data depends on the time of day, so a big-data
    # notify can end in one byte such as "06") would match inside ids like "C06" in the report.
    # Compare only packets of at least 4 bytes: those are the ones that could carry readings.
    for h in {h for h in health | flagged if len(h) >= 8}:
        assert h not in md and h not in js
    # body figures (the twin stores HRV) are redacted in the real report and its JSON payload
    hrv = by_question(payload)["hrv_unit"]
    assert hrv["figures"] == "(redacted: health data)"
    assert "median raw value" not in md and "median raw value" not in js


def test_keepalive_answer_is_noticed_whether_or_not_it_decodes(tmp_path):
    spec = load_device("band-qc-01")
    codec = Codec(spec)
    kid = codec.commands["realtime_keepalive"]["id"]
    notify = codec.notify_uuid(codec.framings["packet16"])

    class Answering(LoopbackBleClient):
        async def write(self, char_uuid, data, response=False):
            await super().write(char_uuid, data, response)
            if data[0] == kid:  # a reply with the keep-alive's own command byte
                reply = bytes([kid, 72] + [0] * 13)
                reply += bytes([sum(reply) & 0xFF])
                for fn in list(self._listeners):
                    fn(Outgoing(notify, reply))

    client = Answering(spec)
    client.simulated = False
    session = DeviceSession(client, spec, tmp_path)

    async def body():
        async with session:
            await session.connect(None, 1)
            return await Prober(session).keepalive_response()

    result = asyncio.run(asyncio.wait_for(body(), 60))
    assert result.status == "settled" and "the band answers a keep-alive" in result.answer
    assert "heart rate at byte 1" in result.spec_change


def test_steps_byte_only_one_value_answers(tmp_path):
    spec = load_device("band-qc-01")
    steps = command_id("steps_history")

    class Strict(LoopbackBleClient):
        """Drops step requests whose byte 5 is not the vendor's 0x00."""

        async def write(self, char_uuid, data, response=False):
            if data[0] == steps and data[5] != 0x00:
                return
            await super().write(char_uuid, data, response)

    client = Strict(spec)
    client.simulated = False
    session = DeviceSession(client, spec, tmp_path)

    async def body():
        async with session:
            await session.connect(None, 1)
            return await Prober(session).steps_reserved_byte()

    result = asyncio.run(asyncio.wait_for(body(), 120))
    assert result.status == "settled" and result.answer == "only byte 5 = 0x00 gets an answer"
    assert "reserved_5" in result.spec_change
