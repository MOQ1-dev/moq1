"""tools/twin_vectors.py: the golden vectors of the TypeScript twin are what the Python twin
produces today, the generator is deterministic and covers every device spec, and its --check mode
reports missing, stale and extra files."""

from __future__ import annotations

import importlib.util
import json
from datetime import datetime
from pathlib import Path

import pytest

from moq1.core.codec import Codec
from moq1.spec import list_devices, load_spec

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "twin_vectors.py"


@pytest.fixture(scope="module")
def tv():
    spec = importlib.util.spec_from_file_location("twin_vectors", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def generated(tv):
    return tv.build_all()


def test_committed_vectors_are_current(tv, generated):
    on_disk = {str(p.relative_to(tv.OUT)): p for p in tv.OUT.rglob("*.json")}
    assert set(on_disk) == set(generated)
    stale = [rel for rel, text in generated.items() if on_disk[rel].read_text("utf-8") != text]
    assert stale == [], "run: uv run python tools/twin_vectors.py"


def test_every_device_spec_has_vectors(generated):
    for path in list_devices(ROOT):
        device = path.parent.name
        names = {k.split("/", 1)[1] for k in generated if k.startswith(f"{device}/")}
        assert {"clock.json", "live.json", "fuzz.json", "garbage.json", "reads.json"} <= names
        assert any(n.startswith("history-morning-seed1") for n in names)
        rec_dir = path.parent / "recordings"
        for rec in rec_dir.glob("*.jsonl") if rec_dir.is_dir() else []:
            assert f"recording-{rec.stem}.json" in names


def test_vectors_stay_small(generated):
    total = sum(len(t.encode("utf-8")) for t in generated.values())
    assert total < 2_000_000


def test_every_vector_is_one_timeline(tv, generated):
    for rel, text in generated.items():
        vec = json.loads(text)
        if rel in ("random.json", "round.json"):
            assert vec["format"] == tv.FORMAT
            continue
        assert vec["format"] == tv.FORMAT
        assert len(vec["steps"]) == len(vec["expected"]), rel
        times = [s["t"] for s in vec["steps"]]
        assert times == sorted(times), rel
        assert all(round(t * 1000) / 1000 == t for t in times), rel  # whole milliseconds
        assert all(len(row) == len(vec["log_columns"]) for row in vec["log"]), rel
        used = [s["h"] for s in vec["steps"] if "h" in s]
        used += [h for e in vec["expected"] for _, h in e.get("out", [])]
        used += [row[3] for row in vec["log"]]
        assert all(0 <= h < len(vec["hexes"]) for h in used), rel
        assert len(set(vec["hexes"])) == len(vec["hexes"]), rel  # each packet text once
        assert vec["base"] == datetime.fromisoformat(vec["base"]).isoformat(), rel


def test_generation_is_deterministic(tv):
    path = next(p for p in list_devices(ROOT) if p.parent.name == "band-qc-01")
    spec = load_spec(path, ROOT)
    codec = Codec(spec)
    assert codec.commands  # the spec the scenarios are built from
    first = tv.make_vector(
        "band-qc-01", "reads", 0, tv.BASES["morning"], spec, path.parent, tv.sc_reads
    )
    second = tv.make_vector(
        "band-qc-01", "reads", 0, tv.BASES["morning"], spec, path.parent, tv.sc_reads
    )
    assert tv.render(first) == tv.render(second)
    assert tv.random_vectors() == tv.random_vectors()
    assert tv.round_vectors() == tv.round_vectors()


def test_python_semantics_vectors_hold_python_results(tv):
    rounds = tv.round_vectors()["cases"]
    assert len(rounds) > 500
    assert [33.25, 1, 33.2] in rounds
    assert [0.15, 1, 0.1] in rounds
    assert [2.675, 2, 2.67] in rounds
    seeds = tv.random_vectors()["seeds"]
    assert [s["seed"] for s in seeds] == [0, 1, 7, 12345, 2**40 + 3]
    assert all(len(s["random"]) == 30 for s in seeds)


def test_hex_table_gives_each_text_one_index(tv):
    table = tv.HexTable()
    assert [table.index(x) for x in ("01", "02", "01", "03", "02")] == [0, 1, 0, 2, 1]
    assert table.items == ["01", "02", "03"]


def test_render_puts_each_step_on_its_own_line(tv):
    text = tv.render({"format": 1, "steps": [{"t": 0.05, "op": "pump"}, {"t": 0.1, "op": "pump"}]})
    assert text.splitlines() == [
        "{",
        '"format":1,',
        '"steps":[',
        '{"t":0.05,"op":"pump"},',
        '{"t":0.1,"op":"pump"}',
        "]",
        "}",
    ]


def test_check_mode_reports_missing_stale_and_extra(tv, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(tv, "OUT", tmp_path)
    monkeypatch.setattr(tv, "build_all", lambda: {"a/one.json": "1\n", "two.json": "2\n"})
    assert tv.main(["--check"]) == 1
    assert "missing: a/one.json" in capsys.readouterr().err
    assert tv.main([]) == 0  # writes
    assert (tmp_path / "a" / "one.json").read_text() == "1\n"
    assert tv.main(["--check"]) == 0
    (tmp_path / "two.json").write_text("changed\n")
    (tmp_path / "extra.json").write_text("x\n")
    assert tv.main(["--check"]) == 1
    err = capsys.readouterr().err
    assert "differs: two.json" in err
    assert "extra: extra.json" in err
    assert tv.main([]) == 0  # writing removes the extra file and restores the stale one
    assert not (tmp_path / "extra.json").exists()
    assert (tmp_path / "two.json").read_text() == "2\n"


def test_the_rig_records_what_the_python_twin_does(tv):
    path = next(p for p in list_devices(ROOT) if p.parent.name == "band-qc-01")
    spec = load_spec(path, ROOT)
    codec = Codec(spec)
    base = datetime.fromisoformat(tv.BASES["morning"])
    rig = tv.Rig(spec, path.parent / "recordings", 0, base)
    request = tv.hexs(codec.encode_request("battery"))
    result = rig.run({"t": 0.5, "op": "write", "char": "uart.write", "hex": request}, snap=True)
    assert result["out"][0][0] == "uart.notify"
    answer = codec.decode(bytes.fromhex(result["out"][0][1]), "response")
    assert answer.command == "battery"
    assert answer.values["level"] == rig.host.twin.state.battery
    assert [e[0] for e in result["ev"]] == ["log", "state"]
    assert result["ev"][0][1] == 2  # the request and the answer
    assert result["snapshot"]["type"] == "state"  # the first snapshot is whole
    again = rig.run({"t": 1.0, "op": "pump"}, snap=True)
    assert again["snapshot"] == {}  # nothing changed
    bad = rig.run({"t": 1.5, "op": "set", "field": "nope", "value": 1}, snap=False)
    assert bad["error"].startswith("HostError: cannot set 'nope'")


def test_clock_and_fuzz_do_not_read_the_real_clock_or_zone(tv, monkeypatch):
    """The scenarios that move the device clock run on the injected clock only."""
    import time
    from datetime import datetime as real_datetime

    import moq1.core.state as state_module

    def boom(*_a, **_k):
        raise AssertionError("the real clock or time zone was read")

    class NoNow(real_datetime):
        now = today = utcnow = fromtimestamp = classmethod(boom)

    path = next(p for p in list_devices(ROOT) if p.parent.name == "band-qc-01")
    spec = load_spec(path, ROOT)
    base = tv.BASES["morning"]
    when = real_datetime.fromisoformat(base)
    fuzz_rng = __import__("random").Random("guard")
    with monkeypatch.context() as m:
        m.setattr(state_module, "datetime", NoNow)
        for name in ("time", "monotonic", "localtime", "gmtime", "mktime", "strftime"):
            m.setattr(time, name, boom)
        clock = tv.make_vector(
            "band-qc-01", "clock", 1, base, spec, path.parent, lambda sc: tv.sc_clock(sc, when)
        )
        fuzz = tv.make_vector(
            "band-qc-01",
            "fuzz",
            11,
            base,
            spec,
            path.parent,
            lambda sc: tv.sc_fuzz(sc, fuzz_rng, ["resting"], when.date(), 60),
        )
    assert clock["log"] and fuzz["log"]
