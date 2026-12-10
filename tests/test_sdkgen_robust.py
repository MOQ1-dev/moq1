"""SDK generator: bad specs fail cleanly, capability confidence, response vectors, TS typecheck."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from moq1 import sdkgen
from moq1.cli import main
from moq1.sdkgen.capabilities import lowest_confidence
from moq1.sdkgen.errors import SdkError
from moq1.sdkgen.vectors import VectorError
from moq1.spec import find_root

ROOT = find_root(Path(__file__).resolve().parent)
RING_SOURCE = "devices/ring/ring-test-01/device.yaml"

RING = """\
schema_version: 1
kind: device
id: ring-test-01
name: Throwaway test ring
summary: A made-up ring used only by the SDK generator tests.
extends: qc-wireless
category: ring
maker: maker-a
status: twin-only
features: [time-sync, battery]
"""

PING = """\
commands:
  - name: ping
    id: 0x77
    summary: Made-up command for tests.
    direction: app-to-device
    request:
      fields: %(fields)s
    response: {none: true, confidence: community, source: [community-client]}
    examples:
      - name: the example
        request: "%(hex)s"
    confidence: community
    source: [community-client]
"""


@pytest.fixture
def tmp_root(tmp_path: Path) -> Path:
    shutil.copytree(ROOT / "platforms", tmp_path / "platforms")
    shutil.copytree(ROOT / "devices", tmp_path / "devices")
    return tmp_path


def add_ring(root: Path, fields: str = "[]", hex_text: str = "") -> None:
    ring = root / "devices" / "ring" / "ring-test-01"
    ring.mkdir(parents=True)
    extra = PING % {"fields": fields, "hex": hex_text} if hex_text else ""
    (ring / "device.yaml").write_text(RING + extra, encoding="utf-8")


BAD_HEX = "ZZ"
BAD_CHECKSUM = "77 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00"
GOOD = "77 00 00 00 00 00 00 00 00 00 00 00 00 00 00 77"
ENUM_NO_VALUES = (
    "[{name: mode, offset: 1, type: enum, confidence: community, source: [community-client]}]"
)


def test_vector_error_is_an_sdk_error():
    assert issubclass(VectorError, SdkError)


@pytest.mark.parametrize(
    ("hex_text", "message"),
    [(BAD_HEX, "ping"), (BAD_CHECKSUM, "bad checksum")],
)
def test_a_bad_example_names_the_file_and_the_command(tmp_root: Path, hex_text, message):
    add_ring(tmp_root, hex_text=hex_text)
    with pytest.raises(SdkError) as err:
        sdkgen.build_model(tmp_root)
    text = str(err.value)
    assert RING_SOURCE in text and "ping" in text and "the example" in text
    assert message in text


def test_a_spec_the_renderer_cannot_type_names_the_file_and_the_command(tmp_root: Path):
    add_ring(tmp_root, fields=ENUM_NO_VALUES, hex_text=GOOD)
    with pytest.raises(SdkError) as err:
        sdkgen.render(tmp_root, "ts")
    assert RING_SOURCE in str(err.value) and "ping" in str(err.value) and "'mode'" in str(err.value)


def test_a_good_made_up_command_generates(tmp_root: Path):
    add_ring(tmp_root, hex_text=GOOD)
    files = sdkgen.render(tmp_root, "ts")
    assert "ping" in files["src/generated/commands.ts"]


@pytest.mark.parametrize("hex_text", [BAD_HEX, BAD_CHECKSUM])
def test_cli_reports_a_bad_spec_as_json_and_exits_2(tmp_root: Path, hex_text, capsys):
    add_ring(tmp_root, hex_text=hex_text)
    out = str(tmp_root / "out")
    code = main(["sdk", "--target", "ts", "--root", str(tmp_root), "--out", out, "--json"])
    captured = capsys.readouterr()
    assert code == 2
    payload = json.loads(captured.out)
    assert payload["ok"] is False and RING_SOURCE in payload["error"]
    assert RING_SOURCE in captured.err
    assert not (tmp_root / "out").exists()  # nothing half-written


# ------------------------------------------------------------------ confidence


def _caps():
    band = next(d for d in sdkgen.build_model(ROOT).devices if d.id == "band-qc-01")
    return band.capabilities


def test_strict_confidence_order():
    assert lowest_confidence(["vendor-doc", "community"]) == "community"
    assert lowest_confidence(["community", "vendor-doc"]) == "community"
    assert lowest_confidence(["verified", "vendor-doc"]) == "vendor-doc"
    assert lowest_confidence(["verified", "unknown", "community"]) == "unknown"


def test_hrv_history_still_lists_its_values_fields_as_unknown():
    caps = _caps()
    assert caps["hrv_history"]["available"] is True
    # the multi-packet block is now vendor-doc, but the values fields stay unknown
    assert caps["hrv_history"]["confidence"] == "vendor-doc"
    unknown = caps["hrv_history"]["unknownFields"]
    assert unknown == ["hrv_history.first_values.values", "hrv_history.values.values"]
    assert not any("start_offset" in u or "days_ago" in u for u in unknown)


def test_steps_history_lists_the_unknown_fields_it_relies_on():
    caps = _caps()
    assert caps["steps_history"]["confidence"] == "vendor-doc"
    unknown = caps["steps_history"]["unknownFields"]
    assert "steps_history.slot.calories" in unknown
    assert "steps_history.request.reserved_5" in unknown
    assert "steps_history.header.calorie_scale_flag" in unknown
    assert caps["battery"]["unknownFields"] == []
    assert caps["temperature"]["unknownFields"] == []


def test_every_capability_has_unknown_fields_in_stable_order():
    for cap in _caps().values():
        assert cap["unknownFields"] == list(dict.fromkeys(cap["unknownFields"]))


# ------------------------------------------------------------------ response vectors


def test_fixed_framing_responses_carry_the_python_encoding():
    band = next(d for d in sdkgen.build_model(ROOT).devices if d.id == "band-qc-01")
    seen = 0
    for vec in band.vectors:
        for resp in vec["responses"]:
            if vec["transport"] == "gatt-read":
                assert resp["encoded"] is None
            else:
                assert isinstance(resp["encoded"], str)
                if vec["framing"] == "fixed":
                    seen += 1
    assert seen > 5


# ------------------------------------------------------------------ the output typechecks


def test_generated_output_for_a_new_device_typechecks(tmp_root: Path, tmp_path: Path):
    tsc = ROOT / "sdk" / "ts" / "node_modules" / ".bin" / "tsc"
    if not tsc.is_file() or shutil.which("node") is None:
        pytest.skip("run `npm --prefix sdk/ts install` to enable the TypeScript check")
    add_ring(tmp_root, hex_text=GOOD)
    out = tmp_path / "out"
    sdkgen.generate(tmp_root, "ts", out)
    shutil.copytree(ROOT / "sdk" / "ts" / "src" / "runtime", out / "src" / "runtime")
    (out / "tsconfig.json").write_text(
        json.dumps(
            {
                "compilerOptions": {
                    "target": "ES2022",
                    "module": "ESNext",
                    "moduleResolution": "Bundler",
                    "lib": ["ES2022", "DOM"],
                    "types": [],
                    "strict": True,
                    "noEmit": True,
                    "skipLibCheck": True,
                    "isolatedModules": True,
                    "verbatimModuleSyntax": True,
                },
                "include": ["src"],
            }
        ),
        encoding="utf-8",
    )
    run = subprocess.run(
        [str(tsc), "-p", str(out / "tsconfig.json")],
        capture_output=True,
        text=True,
        timeout=180,
        check=False,
    )
    assert run.returncode == 0, run.stdout + run.stderr
