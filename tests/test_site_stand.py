"""Checks for the stand page, moq1.dev/stand (stdlib only)."""

import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

import pytest

SITE = Path(__file__).resolve().parent.parent / "site"
LANGS = ("en", "pt", "es", "fr")
PAGE = (SITE / "stand" / "index.html").read_text(encoding="utf-8")
JS = (SITE / "site.js").read_text(encoding="utf-8")
REPO = "https://github.com/MOQ1-dev/moq1"
DEVICES = ("band 1", "band 2", "ring 1", "ring 2")


def lang_blocks() -> dict[str, str]:
    parts = re.split(r"^  (en|pt|es|fr): \{$", JS, flags=re.M)
    return {parts[i]: parts[i + 1].split("\n  }")[0] for i in range(1, len(parts), 2)}


def value(block: str, key: str) -> str:
    return re.search(rf'^\s+{key}: "(.*?)",?$', block, re.M).group(1)


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tags: list[tuple[str, dict[str, str]]] = []

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, {k: v or "" for k, v in attrs}))


def tags() -> list[tuple[str, dict[str, str]]]:
    parser = _Links()
    parser.feed(PAGE)
    return parser.tags


def test_page_is_served_at_stand():
    """static assets serve stand/index.html at /stand/ and /stand: the folder is in the upload
    (not in .assetsignore) and no header rule or route in the config stands in the way."""
    assert (SITE / "stand" / "index.html").is_file()
    ignored = (SITE / ".assetsignore").read_text(encoding="utf-8").split()
    assert not any(line.strip("/") in ("stand", "stand/index.html") for line in ignored)
    assert '"directory": "."' in (SITE / "wrangler.jsonc").read_text(encoding="utf-8")
    headers = (SITE / "_headers").read_text(encoding="utf-8")
    assert "/stand" not in headers  # the strict default policy of /* applies
    assert 'href="https://moq1.dev/stand/"' in PAGE


def test_every_i18n_key_exists_in_all_four_languages():
    keys = re.findall(r'data-i18n="(\w+)"', PAGE)
    assert {"standLine", "standAsk", "standDesign", "back", "legal", "legalLink"} <= set(keys)
    blocks = lang_blocks()
    assert tuple(blocks) == LANGS
    for lang, block in blocks.items():
        for key in keys:
            assert re.search(rf"^\s+{key}: ", block, re.M), (lang, key)


def test_prompt_in_every_language():
    for lang, block in lang_blocks().items():
        ask = value(block, "standAsk")
        assert REPO + " " in ask, lang
        for needle in (
            "docs/agents/studio.md",
            "moq1.app.json",
            "AGENTS.md",
            "starter",
            "moq1 app validate moq1.app.json",
            "docs/agents/android.md",
            *DEVICES,
        ):
            assert needle in ask, (lang, needle)
        assert "moq1 app new --from moq1.app.json --platform web" in ask, lang
        assert "moq1 app new --from moq1.app.json --platform android" in ask, lang
        # lowercase prose: only the typed ids stay as they are
        prose = ask
        for keep in (
            REPO,
            "AGENTS.md",
            "docs/agents/studio.md",
            "moq1.app.json",
            "--platform web",
            "--platform android",
        ):
            prose = prose.replace(keep, "")
        assert prose == prose.lower(), lang
        # friendly names, with the ring's spec (the default spec is the band's)
        assert "moq1 device connect --device ring-qc-01 --name 'moq1 ring 1'" in ask, lang
        assert len(ask) < 1300, lang
        for banned in ("blood", "glucose", "pressure"):
            assert banned not in ask.lower(), lang
    # the english prompt is the page's own text, and [COPY] reads it from #ask
    assert value(lang_blocks()["en"], "standAsk") in PAGE
    assert 'id="ask"' in PAGE and 'id="copy"' in PAGE and 'getElementById("ask")' in JS


def test_page_text_matches_english_table():
    """the english text in the page is the english table entry, so it reads the same without
    script."""
    en = lang_blocks()["en"]
    for key in re.findall(r'data-i18n="(stand\w+)"', PAGE):
        assert value(en, key) in PAGE, key


def test_device_names_stay_as_on_the_stickers():
    assert "<code>band 1 · band 2 · ring 1 · ring 2</code>" in PAGE
    for block in lang_blocks().values():
        assert not re.search(r"(banda|bracelet|anel|anillo|bague) [12]\b", block)


def test_two_tracks_and_the_twin_fallback():
    en = lang_blocks()["en"]
    assert "about 5 minutes" in value(en, "standWebHead")
    web = value(en, "standWeb")
    assert "web bluetooth" in web and "chrome" in web and "android phone" in web
    android = value(en, "standAndroid")
    for need in ("android studio", "USB cable", "developer mode", "kotlin", "BLE"):
        assert need in android, need
    assert "twin" in value(en, "standTwin") and "bluetooth fails" in value(en, "standTwin")
    assert "bring your agent. it reads our docs and builds your app." in value(en, "standLine")
    assert value(en, "standLine").endswith("a real band or ring, here.")
    assert "real band or ring, here." in PAGE


def test_links_are_internal_files_or_the_org_repos():
    anchors = [a for tag, a in tags() if tag == "a"]
    hrefs = {a["href"] for a in anchors}
    assert hrefs == {
        "https://github.com/MOQ1-dev",
        "https://github.com/MOQ1-dev/moq1/blob/main/docs/agents/android.md",
        "/playground/#studio",
        "/legal/",
    }
    for href in hrefs:
        parts = urlsplit(href)
        if parts.scheme:
            assert href.startswith("https://github.com/MOQ1-dev"), href
        elif parts.path == "/playground/":
            assert parts.fragment == "studio"  # built output, gitignored: not a file here
        else:
            assert (SITE / parts.path.strip("/") / "index.html").is_file(), href


def test_the_hash_of_a_link_survives_the_language_rewrite():
    # "/playground/#studio" must become "/playground/?lang=pt#studio", never "...#studio?lang=pt"
    assert 'split("#")' in JS and '"?lang=" + l + hash' in JS


def test_no_external_requests_no_form_no_fetch():
    for tag, attrs in tags():
        assert tag not in ("form", "input", "iframe", "object", "embed", "video", "audio"), tag
        if tag in ("script", "img", "link", "source"):
            ref = attrs.get("src") or attrs.get("href") or ""
            if tag == "link" and attrs.get("rel") in ("canonical",):
                continue
            assert ref.startswith("/") and not ref.startswith("//"), (tag, ref)
        for name in ("src", "srcset", "action", "poster"):
            assert not re.match(r"(https?:)?//", attrs.get(name, "")), (tag, name)
    # the only script is the shared one, and none runs inline
    scripts = [a for tag, a in tags() if tag == "script"]
    assert scripts == [{"src": "/site.js"}]
    assert not re.search(r"<script(?![^>]*\bsrc=)", PAGE)
    for bad in ("fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "@import", "style="):
        assert bad not in PAGE, bad
    assert "fetch(" not in JS and "XMLHttpRequest" not in JS and "sendBeacon" not in JS


def test_house_rules_on_the_page():
    low = PAGE.lower()
    assert "data-manual-public" not in PAGE  # [ENTER] goes home, not to the manual
    assert re.search(r'<a id="m-enter" href="https://github.com/MOQ1-dev" data-home>', PAGE)
    assert re.search(r'<footer class="legal">.*href="/legal/"', PAGE)
    assert "wellness, not medical" in PAGE
    for word in ("blood pressure", "blood glucose", "glucose"):
        assert word not in low
    assert not re.search(r"MOQ1-\d+", PAGE + JS)


@pytest.mark.parametrize("lang", LANGS)
def test_stand_strings_are_lowercase(lang):
    block = lang_blocks()[lang]
    keys = ("standLine", "standWebHead", "standWeb", "standAndroidHead", "standAndroid")
    keys += ("standDevicesHead", "standDevices", "standTwin", "standDesign")
    for key in keys:
        text = value(block, key)
        for keep in ("BLE", "USB", "moq1.app.json"):
            text = text.replace(keep, "")
        assert text == text.lower(), (lang, key)
