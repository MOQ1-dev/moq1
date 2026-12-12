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
    # the strict default policy of /* applies to the page; the only stand rule sets the content
    # type of the agent file, nothing else
    stand_rules = re.findall(r"^(/stand\S*)\n((?:[ \t]+.*\n?)+)", headers, re.M)
    assert [path for path, _ in stand_rules] == ["/stand/agent.md"]
    assert stand_rules[0][1].strip() == "Content-Type: text/markdown; charset=utf-8"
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
        assert len(ask) < 1400, lang
        for banned in ("blood", "glucose", "pressure", "wellness only"):
            assert banned not in ask.lower(), lang
    en_ask = value(lang_blocks()["en"], "standAsk")
    assert "estimate, not medical: no diagnosis, no medical claims." in en_ask
    for lang, words in {
        "pt": "estimativa, não médico",
        "es": "estimación, no médico",
        "fr": "estimation, pas médical",
    }.items():
        assert words in value(lang_blocks()[lang], "standAsk"), lang
        for old in ("bem-estar", "bienestar", "bien-être"):
            assert old not in value(lang_blocks()[lang], "standAsk"), lang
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
        "/stand/agent.md",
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
        elif parts.path.endswith(".md"):
            assert (SITE / parts.path.strip("/")).is_file(), href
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


def agent_block() -> str:
    main = PAGE.split('<main class="term">', 1)[1].split("</main>")[0]
    after_prompt = main.split('<p class="prompt">', 1)[1].split("</p>", 1)[1]
    first = re.search(r"<section\b.*?</section>", after_prompt, re.S)
    assert first and after_prompt.lstrip().startswith("<section"), "no section right after prompt"
    return first.group(0)


def test_agent_block_is_the_first_section_after_the_prompt_line():
    block = agent_block()
    assert 'class="agent"' in block and 'id="agents"' in block
    assert "if you are an agent:" in block
    # it stays english in every page language: it declares its language and nothing in it is
    # replaced by the translation script
    assert 'lang="en"' in block.split(">", 1)[0]
    assert "data-i18n" not in block
    # the human sections follow it, in the same order as before
    rest = PAGE.split(block, 1)[1]
    assert rest.index('class="hero"') < rest.index('class="tracks"') < rest.index('id="ask"')


def test_agent_block_links_the_plain_text_entry_point():
    block = agent_block()
    assert 'href="/stand/agent.md"' in block
    assert (SITE / "stand" / "agent.md").is_file()


def test_agent_block_lists_the_four_sticker_names_and_the_device_ids():
    block = agent_block()
    for name in DEVICES:
        assert name in block, name
    assert "--device band-qc-01" in block and "--device ring-qc-01" in block
    assert "never show an advertised name" in block


def test_agent_block_has_five_numbered_steps_with_real_commands():
    block = agent_block()
    assert len(re.findall(r"<li>", block)) == 5
    for needle in (
        "git clone https://github.com/MOQ1-dev/moq1 &amp;&amp; cd moq1",
        "AGENTS.md",
        "uvx --from . moq1 app new --from moq1.app.json --platform web",
        "uvx --from . moq1 app validate moq1.app.json",
        "--platform android",
        "docs/agents/studio.md",
        "docs/agents/android.md",
        "connect real device",
        "stay on the twin",
        "estimate, not medical",
    ):
        assert needle in block, needle
    root = SITE.parent
    for path in ("docs/agents/studio.md", "docs/agents/android.md", "AGENTS.md"):
        assert (root / path).is_file(), path
    assert "wellness only" not in block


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
