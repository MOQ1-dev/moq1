"""The legal page and the Manual's disclaimer carry the privacy rules a MOQ1 app starts with.

The section is stamped with the checklist's `last_checked` date; when the checklist is rechecked,
the page and the Manual (four languages) must be re-dated with it. The Manual is a separate
repository: point MOQ1_MANUAL_DIR at a checkout, or keep it in a sibling folder named moq1-manual.
It skips cleanly when the Manual is absent (the public mirror), and fails if CI is set.
"""

import os
import re
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parent.parent
LEGAL = (REPO / "site" / "legal" / "index.html").read_text(encoding="utf-8")
LANGS = ("en", "pt", "es", "fr")
DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")


def last_checked() -> str:
    data = yaml.safe_load((REPO / "docs" / "compliance" / "checklist.yaml").read_text("utf-8"))
    return str(data["last_checked"])


def article(lang: str) -> str:
    return LEGAL.split(f'data-lang="{lang}"', 1)[1].split("</article>", 1)[0]


def manual_dir() -> Path | None:
    env = os.environ.get("MOQ1_MANUAL_DIR")
    candidate = Path(env) if env else REPO.parent / "moq1-manual"
    return candidate if candidate.is_dir() else None


def test_legal_page_has_the_app_privacy_section_in_every_language():
    for lang in LANGS:
        text = article(lang)
        assert text.count('data-anchor="app-privacy"') == 1, lang
        assert "30" in text and "16" in text, lang
    # the plain anchor works without script (every article shows) and lands on english
    assert LEGAL.count('id="app-privacy"') == 1
    assert 'id="app-privacy" data-anchor="app-privacy"' in article("en")
    # the id of the other languages is unique but carries the same anchor name
    for lang in ("pt", "es", "fr"):
        assert f'id="app-privacy-{lang}" data-anchor="app-privacy"' in article(lang)


def test_legal_page_date_equals_the_checklist_date():
    want = last_checked()
    for lang in LANGS:
        times = re.findall(r'<time datetime="([^"]+)">([^<]+)</time>', article(lang))
        assert times == [(want, want)], f"{lang}: {times} vs checklist {want}"


def test_legal_page_defaults_match_the_strictest_region():
    import json

    data = json.loads((REPO / "apps" / "shared" / "privacy" / "regions.json").read_text("utf-8"))
    d = data["strictest"]["defaults"]
    assert (d["min_age"], d["rights_response_days"]) == (16, 30)
    assert data["last_checked"] == last_checked()
    for lang in LANGS:
        text = article(lang)
        assert re.search(r"\b16\b", text) and re.search(r"\b30\b", text), lang


def test_manual_disclaimer_has_the_same_section_and_date():
    root = manual_dir()
    if root is None:
        if os.environ.get("CI"):
            pytest.fail("CI is set but no Manual checkout was found (set MOQ1_MANUAL_DIR)")
        pytest.skip("no Manual checkout (set MOQ1_MANUAL_DIR)")
    want = last_checked()
    files = {
        "en": root / "7 - disclaimer.md",
        "pt-br": root / "translations" / "pt-br" / "7 - disclaimer.md",
        "es": root / "translations" / "es" / "7 - disclaimer.md",
        "fr": root / "translations" / "fr" / "7 - disclaimer.md",
    }
    texts = {lang: path.read_text(encoding="utf-8") for lang, path in files.items()}
    # CI clones the public Manual at main, which gets the section only after this change merges
    pending = [lang for lang, text in texts.items() if "docs/compliance/us-hipaa.md" not in text]
    if pending:
        pytest.skip(
            f"the Manual push with the app privacy section is pending ({', '.join(pending)})"
        )
    for lang, text in texts.items():
        # the stamp line of a translation holds a hash, not a date; the dates are the prose ones
        assert DATE.findall(text) == [want], f"{lang}: {DATE.findall(text)} vs checklist {want}"
        assert "docs/compliance/us-hipaa.md" in text, lang
        assert "docs/compliance/china-pipl.md" in text, lang
