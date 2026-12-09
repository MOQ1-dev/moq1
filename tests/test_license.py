"""The code license is Apache-2.0 and NOTICE credits every community source."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


def test_license_is_apache_2() -> None:
    text = (ROOT / "LICENSE").read_text(encoding="utf-8")
    assert text.lstrip().startswith("Apache License")
    assert "Version 2.0, January 2004" in text
    assert "END OF TERMS AND CONDITIONS" in text


def test_pyproject_license() -> None:
    data = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    assert data["project"]["license"] == "Apache-2.0"
    assert "NOTICE" in data["project"]["license-files"]


def test_package_json_licenses() -> None:
    found = [
        p
        for p in ROOT.rglob("package.json")
        if not {"node_modules", ".venv", ".claude"} & set(p.relative_to(ROOT).parts)
    ]
    assert found
    for path in found:
        assert json.loads(path.read_text(encoding="utf-8")).get("license") == "Apache-2.0", path


def test_notice_names_every_community_source() -> None:
    notice = (ROOT / "NOTICE").read_text(encoding="utf-8")
    assert "Copyright 2026 MOQ1 contributors" in notice
    specs = [*ROOT.glob("platforms/*/platform.yaml"), *ROOT.glob("devices/*/*/device.yaml")]
    urls: set[str] = set()
    for spec in specs:
        sources = (yaml.safe_load(spec.read_text(encoding="utf-8")) or {}).get("sources") or {}
        for source in sources.values():
            if isinstance(source, dict) and source.get("kind") == "community":
                urls.add(source["url"])
    assert urls
    for url in urls:
        assert url.rstrip("/") in notice, url
