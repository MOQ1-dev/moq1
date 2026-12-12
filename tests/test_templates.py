"""studio templates (apps/templates/<id>/) agree with the studio code, specs, docs and prompts."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from moq1.spec.validate import WELLNESS_FORBIDDEN

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "apps" / "templates"
TEMPLATES_TS = ROOT / "apps" / "playground" / "src" / "studio" / "templates.ts"
STATE_TS = ROOT / "apps" / "playground" / "src" / "studio" / "state.ts"
SCHEMA = ROOT / "apps" / "whitelabel-web" / "brand.schema.json"

LANGS = {"en", "pt-BR", "es", "fr"}
SPEEDS = {1, 10, 60}
DEVICES = {"band-qc-01", "ring-qc-01"}


def _ts_array(text: str, pattern: str) -> list[str]:
    match = re.search(pattern, text, re.DOTALL)
    assert match, f"array not found with {pattern!r}"
    return re.findall(r'"([^"]+)"', match.group(1))


ORDER = _ts_array(TEMPLATES_TS.read_text(encoding="utf-8"), r"TEMPLATE_ORDER\s*=\s*\[(.*?)\]")
MODULE_IDS = _ts_array(STATE_TS.read_text(encoding="utf-8"), r"MODULE_IDS\s*=\s*\[(.*?)\]")


def _load(template: str, name: str) -> dict:
    return json.loads((TEMPLATES / template / name).read_text(encoding="utf-8"))


def _recording_path(device: str, recording: str) -> Path:
    for category in (ROOT / "devices").iterdir():
        if (category / device).is_dir():
            return category / device / "recordings" / f"{recording}.jsonl"
    raise AssertionError(f"no device folder for {device}")


def test_eight_templates_in_the_picker_order():
    assert len(ORDER) == 8
    assert len(set(ORDER)) == 8
    folders = sorted(p.name for p in TEMPLATES.iterdir() if p.is_dir())
    assert folders == sorted(ORDER)


@pytest.mark.parametrize("tid", ORDER)
def test_template_files(tid):
    assert (TEMPLATES / tid / "template.json").is_file()
    assert (TEMPLATES / tid / "brand.json").is_file()
    t = _load(tid, "template.json")
    b = _load(tid, "brand.json")
    assert t["id"] == tid
    for key in ("title", "summary", "appName"):
        assert set(t[key]) == LANGS, key
        assert all(isinstance(v, str) and v.strip() for v in t[key].values()), key
    assert b["name"] == t["appName"]["en"]
    # the app's own Today screen comes first, then the template's modules
    assert b["features"] == ["today", *t["modules"]]
    assert len(set(t["modules"])) == len(t["modules"])
    assert set(t["modules"]) <= set(MODULE_IDS)
    assert set(t["keyWidgets"]) <= set(t["modules"])
    assert t["devices"] and set(t["devices"]) <= DEVICES
    assert isinstance(t["minors"], bool)
    assert t["minors"] is (tid == "school")


@pytest.mark.parametrize("tid", ORDER)
def test_samples_point_at_real_recordings(tid):
    t = _load(tid, "template.json")
    assert set(t["samples"]) == set(t["devices"])
    for device, sample in t["samples"].items():
        assert set(sample) == {"recording", "speed"}
        assert sample["speed"] in SPEEDS
        assert _recording_path(device, sample["recording"]).is_file(), (device, sample)


@pytest.mark.parametrize("tid", ORDER)
def test_brand_follows_the_schema(tid):
    brand = _load(tid, "brand.json")
    try:
        import jsonschema
    except ImportError:  # pragma: no cover
        schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
        assert set(brand) <= set(schema["properties"])
        for key in ("corners", "font", "theme"):
            if key in brand:
                assert brand[key] in schema["properties"][key]["enum"]
        return
    jsonschema.validate(brand, json.loads(SCHEMA.read_text(encoding="utf-8")))


@pytest.mark.parametrize("tid", ORDER)
def test_docs_page_and_prompt_exist_and_are_linked(tid):
    page = ROOT / "docs" / "templates" / f"{tid}.md"
    prompt = ROOT / "prompts" / "templates" / f"{tid}.md"
    assert page.is_file()
    assert prompt.is_file()
    index = (ROOT / "docs" / "templates" / "README.md").read_text(encoding="utf-8")
    assert f"]({tid}.md)" in index
    assert f"https://moq1.dev/playground/#studio&t={tid}" in index
    assert f"https://moq1.dev/playground/#studio&t={tid}" in page.read_text(encoding="utf-8")
    prompts_index = (ROOT / "prompts" / "README.md").read_text(encoding="utf-8")
    assert f"(templates/{tid}.md)" in prompts_index
    for translation in ("pt-BR", "es", "fr"):
        text = (ROOT / "prompts" / f"README.{translation}.md").read_text(encoding="utf-8")
        assert f"(templates/{tid}.md)" in text, translation


# phrases that deny a medical purpose; they are allowed, anything else with these stems is not
_NEGATIONS = re.compile(
    r"no\s+diagnos[ie]s|no\s+medical\s+claims|not\s+a\s+medical\s+alarm|never\s+diagnose|not\s+medical\s+advice|"
    r"sem\s+diagnóstico|sin\s+diagnóstico|sans\s+diagnostic|aucun\s+diagnostic",
    re.IGNORECASE,
)
_MEDICAL = re.compile(r"diagnos|disease|therap|\bcure\b|treatment", re.IGNORECASE)


def _template_texts() -> list[Path]:
    files: list[Path] = []
    for tid in ORDER:
        files += [TEMPLATES / tid / "template.json", TEMPLATES / tid / "brand.json"]
        files += [
            ROOT / "docs" / "templates" / f"{tid}.md",
            ROOT / "prompts" / "templates" / f"{tid}.md",
        ]
    files += [ROOT / "docs" / "templates" / "README.md", TEMPLATES / "README.md"]
    return files


@pytest.mark.parametrize("path", _template_texts(), ids=lambda p: str(p.relative_to(ROOT)))
def test_wellness_only_wording(path):
    text = path.read_text(encoding="utf-8")
    assert not WELLNESS_FORBIDDEN.search(text)
    assert not _MEDICAL.search(_NEGATIONS.sub("", text))
