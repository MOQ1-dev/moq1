"""Compliance checklist: schema, pages, CLI and MCP tool. Not legal advice, not a test of law."""

from __future__ import annotations

import copy
import json
import re

import pytest
import yaml
from test_mcp_protocol import tool

from moq1 import compliance
from moq1.cli import main
from moq1.spec import find_root

ROOT = find_root()
DOCS = ROOT / "docs" / "compliance"
DISCLAIMER = "not legal advice; MOQ1 is not responsible for the builder's compliance."
PAGES = sorted(p for p in DOCS.glob("*.md") if p.name != "README.md")


def run(capsys, *argv: str) -> tuple[int, dict]:
    code = main([*argv, "--json"])
    return code, json.loads(capsys.readouterr().out)


def raw() -> dict:
    return yaml.safe_load((DOCS / "checklist.yaml").read_text(encoding="utf-8"))


# --- schema


def test_real_checklist_validates():
    assert compliance.validate_checklist(raw(), ROOT) == []
    assert compliance.validate_file(ROOT) == []


def test_bare_yaml_dates_are_accepted():
    data = raw()
    data["last_checked"] = "2026-12-09"
    text = yaml.safe_dump(data).replace("last_checked: '2026-12-09'", "last_checked: 2026-12-09")
    assert compliance.validate_checklist(yaml.safe_load(text), ROOT) == []


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: d.update(disclaimer="legal advice"),
        lambda d: d.update(regions=[]),
        lambda d: d["regions"][0].update(id="EU"),
        lambda d: d["regions"][0]["regimes"][0]["sources"][0].update(url="http://example.org"),
        lambda d: d["regions"][0]["regimes"][0]["must_do"].pop("breach"),
        lambda d: d["regions"][0]["regimes"][0]["must_do"].pop("consent"),
        lambda d: d["regions"][0]["regimes"][0]["sources"][0].update(url="ftp://example.org/x"),
        lambda d: d["regions"][0]["regimes"][0].update(last_checked="yesterday"),
        lambda d: d["regions"][0]["regimes"][0].update(extra=1),
        lambda d: d["regions"][0].pop("app_defaults"),
        lambda d: d["strictest_defaults"].pop("app_defaults"),
        lambda d: d["regions"][0]["app_defaults"].update(sharing="on"),
        lambda d: d["regions"][0]["app_defaults"].update(consent="opt-out"),
        lambda d: d["regions"][0]["app_defaults"].update(min_age=-1),
        lambda d: d["regions"][0]["app_defaults"].update(rights_response_days="30"),
        lambda d: d["regions"][0]["app_defaults"].update(notice_languages="pt-BR"),
        lambda d: d["regions"][0]["app_defaults"].pop("min_age"),
    ],
)
def test_schema_rejects_bad_checklists(mutate):
    data = copy.deepcopy(raw())
    mutate(data)
    assert compliance.validate_checklist(data, ROOT)


# --- pages


def test_every_regime_page_exists():
    for region in raw()["regions"]:
        for regime in region["regimes"]:
            assert (DOCS / regime["page"]).is_file(), regime["id"]


@pytest.mark.parametrize("page", PAGES, ids=lambda p: p.name)
def test_page_has_last_checked_and_ends_with_disclaimer(page):
    text = page.read_text(encoding="utf-8")
    assert re.search(r"^last checked:? ", text, re.IGNORECASE | re.MULTILINE), page.name
    last = [line for line in text.splitlines() if line.strip()][-1]
    assert last == DISCLAIMER


def test_readme_links_every_page():
    readme = (DOCS / "README.md").read_text(encoding="utf-8")
    for page in PAGES:
        assert page.name in readme, page.name


# --- API


def test_region_ids_and_unknown_id():
    ids = compliance.region_ids()
    assert {"eu", "uk", "br", "cn", "ca", "au", "us", "us-wa", "us-ca", "us-other"} <= set(ids)
    with pytest.raises(compliance.ComplianceError, match="valid ids: eu"):
        compliance.checklist("mars")


def test_us_states_include_federal_first():
    for rid in ("us-wa", "us-ca", "us-other"):
        regimes = [g["id"] for g in compliance.checklist(rid)["regimes"]]
        assert regimes[0] == "us-hipaa" and "us-ftc-hbnr" in regimes and len(regimes) > 2


def test_every_region_has_private_app_defaults():
    data = raw()
    for entry in [data["strictest_defaults"], *data["regions"]]:
        d = entry["app_defaults"]
        assert d["sharing"] == "off" and d["consent"] == "explicit-opt-in"


# --- CLI


def test_cli_single_region_has_app_defaults(capsys):
    code, out = run(capsys, "compliance", "us-wa")
    assert code == 0 and out["app_defaults"]["rights_response_days"] == 45
    code, out = run(capsys, "compliance", "all")
    assert out["strictest_defaults"]["app_defaults"]["min_age"] == 16
    assert all("app_defaults" in r for r in out["regions"])


def test_cli_text_shows_app_defaults(capsys):
    assert main(["compliance", "br"]) == 0
    assert "app defaults: sharing off, consent explicit-opt-in" in capsys.readouterr().out


def test_cli_eu(capsys):
    code, out = run(capsys, "compliance", "eu")
    assert code == 0 and out["ok"] is True and out["region"] == "eu"
    assert out["regimes"][0]["id"] == "eu-gdpr"
    assert out["disclaimer"] == DISCLAIMER and out["last_checked"]


def test_cli_us_wa_includes_hipaa(capsys):
    code, out = run(capsys, "compliance", "us-wa")
    ids = [g["id"] for g in out["regimes"]]
    assert code == 0 and "us-hipaa" in ids and "us-wa-mhmda" in ids


def test_cli_all(capsys):
    code, out = run(capsys, "compliance", "all")
    assert code == 0 and out["region"] == "all"
    assert [r["id"] for r in out["regions"]] == compliance.region_ids()
    assert out["strictest_defaults"]["must_do"]


@pytest.mark.parametrize("region", ["unknown", ""])
def test_cli_unknown(capsys, region):
    code, out = run(capsys, "compliance", region)
    assert code == 0 and out["note"] == "region unknown: strictest defaults apply"
    assert out["strictest_defaults"]["summary"] and len(out["regions"]) >= 10


def test_cli_list(capsys):
    code, out = run(capsys, "compliance", "--list")
    assert code == 0 and "eu" in [r["id"] for r in out["regions"]]
    assert out["extra"] == ["all", "unknown"] and out["disclaimer"] == DISCLAIMER


def test_cli_invalid_region_exits_2(capsys):
    code, out = run(capsys, "compliance", "mars")
    assert code == 2 and out["ok"] is False and "valid ids" in out["error"]


def test_cli_no_region_exits_2(capsys):
    code, out = run(capsys, "compliance")
    assert code == 2 and out["ok"] is False


def test_cli_text_ends_with_disclaimer(capsys):
    assert main(["compliance", "eu"]) == 0
    lines = [x for x in capsys.readouterr().out.splitlines() if x.strip()]
    assert lines[-1] == DISCLAIMER


# --- MCP


def test_mcp_tool_returns_disclaimer():
    out, is_error = tool("compliance_checklist", {"region": "us-wa"})
    assert not is_error and out["ok"] is True and out["disclaimer"] == DISCLAIMER
    assert out["regimes"][0]["id"] == "us-hipaa"


def test_mcp_tool_unknown_region_is_an_error():
    out, is_error = tool("compliance_checklist", {"region": "mars"})
    assert is_error and out["ok"] is False and "valid ids" in out["error"]
