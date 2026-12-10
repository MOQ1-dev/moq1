"""Checks for the moq1.dev front door in site/ (stdlib only)."""

import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

import pytest

SITE = Path(__file__).resolve().parent.parent / "site"
LANGS = ("en", "pt", "es", "fr")
# The front door only. The Playground and the hosted app are separate builds that land in
# site/playground/ and site/app/ (gitignored build output). Their size budgets are enforced by
# apps/playground/scripts/check-size.mjs, which `npm run build` runs.
BUILT_APPS = (SITE / "playground", SITE / "app")
SOURCES = [
    p
    for ext in ("html", "css", "js")
    for p in sorted(SITE.rglob(f"*.{ext}"))
    if not any(app in p.parents for app in BUILT_APPS)
]
JS = (SITE / "site.js").read_text(encoding="utf-8")
INDEX = (SITE / "index.html").read_text(encoding="utf-8")
LEGAL = (SITE / "legal" / "index.html").read_text(encoding="utf-8")
PAGES = sorted(p for p in SOURCES if p.suffix == ".html" and p.name != "og.html")
ALL_TEXT = {p: p.read_text(encoding="utf-8") for p in SOURCES}


def parse_headers(text: str) -> list[tuple[str, list[tuple[str, str]]]]:
    """Cloudflare _headers: unindented path lines, then indented `Name: value` or `! Name`."""
    rules: list[tuple[str, list[tuple[str, str]]]] = []
    for line in text.splitlines():
        if not line.strip() or line.strip().startswith("#"):
            continue
        if not line[0].isspace():
            rules.append((line.strip(), []))
        elif line.strip().startswith("!"):
            rules[-1][1].append((line.strip(), ""))
        else:
            name, _, value = line.strip().partition(":")
            rules[-1][1].append((name.strip(), value.strip()))
    return rules


def lang_blocks() -> dict[str, str]:
    parts = re.split(r"^  (en|pt|es|fr): \{$", JS, flags=re.M)
    return {parts[i]: parts[i + 1].split("\n  }")[0] for i in range(1, len(parts), 2)}


def test_size_budget():
    # the legal page carries the full disclaimer, privacy text and the app privacy rules (with the
    # country list) in four languages; the stand page adds its text in four languages too
    total = sum(len(p.read_bytes()) for p in SOURCES)
    assert total < 72 * 1024, f"html+css+js is {total} bytes"


def test_legal_footer_matches_playground():
    """The site and the Playground carry the same footer text in all four languages."""
    i18n = SITE.parent / "apps" / "playground" / "src" / "i18n.ts"
    pattern = re.compile(r'\blegal:\s*"((?:[^"\\]|\\.)*)"')
    site = pattern.findall(JS)
    playground = pattern.findall(i18n.read_text(encoding="utf-8"))
    assert len(site) == len(LANGS) == len(playground)
    assert site == playground


def test_og_png_size():
    og = SITE / "og.png"
    if og.exists():
        assert og.stat().st_size < 100 * 1024


def test_no_foreign_urls():
    for path, text in ALL_TEXT.items():
        for url in re.findall(r"https?://[^\s\"'<>)]+", text):
            assert re.match(r"https?://(github\.com/MOQ1-dev|moq1\.dev)", url), (path.name, url)
            assert "github.com/moq1-dev" not in url, (path.name, url)


def test_no_lowercase_org_in_site():
    for path, text in ALL_TEXT.items():
        assert "github.com/moq1-dev" not in text, path.name


@pytest.mark.parametrize("bad", ["document.cookie", "localStorage", "sessionStorage"])
def test_no_storage(bad):
    for path, text in ALL_TEXT.items():
        assert bad not in text, path.name


def test_no_external_scripts():
    for path, text in ALL_TEXT.items():
        assert not re.search(r'<script[^>]+src=["\']https?:', text), path.name
        inline = re.search(r"<script(?![^>]*\bsrc=)[^>]*>\s*\S", text)
        assert not inline, f"inline script {path.name}"


APPS = SITE.parent / "apps"
# every page moq1.dev serves: the static pages, the playground and hosted-app sources, and their
# build output when it is present (after `npm run build` / `build:site`)
SERVED_HTML = sorted(
    {p for p in SITE.rglob("*.html")}
    | {APPS / "playground" / "index.html", APPS / "whitelabel-web" / "index.html"}
)
SERVED_CSS = sorted(
    {p for p in SITE.rglob("*.css")}
    | {p for app in ("playground", "whitelabel-web") for p in (APPS / app / "src").rglob("*.css")}
)
# <link rel> values that load a resource (canonical, alternate and the like only name a URL)
LOADING_RELS = {"stylesheet", "preload", "modulepreload", "prefetch", "icon", "manifest"}


class _Resources(HTMLParser):
    """Collects the URLs a page loads: <script src> and resource <link href>."""

    def __init__(self) -> None:
        super().__init__()
        self.urls: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "script" and a.get("src"):
            self.urls.append(a["src"])
        if tag == "base" and a.get("href"):  # a foreign <base> makes every path foreign
            self.urls.append(a["href"])
        rels = set(a.get("rel", "").lower().split())
        if tag == "link" and a.get("href") and (rels & LOADING_RELS or "apple-touch-icon" in rels):
            self.urls.append(a["href"])


def _foreign(url: str) -> bool:
    """Any URL with a scheme or a host is not the page's own: on moq1.dev, workers.dev or a
    preview host, only a path stays same-origin. The CSP (script-src/style-src 'self') blocks
    the rest in the browser; this catches it in the repo first."""
    parts = urlsplit(url.strip())
    return bool(parts.scheme or parts.netloc)


@pytest.mark.parametrize("page", SERVED_HTML, ids=lambda p: str(p.relative_to(SITE.parent)))
def test_served_page_loads_scripts_and_styles_only_from_its_own_host(page):
    parser = _Resources()
    parser.feed(page.read_text(encoding="utf-8"))
    foreign = [u for u in parser.urls if _foreign(u)]
    assert not foreign, foreign


@pytest.mark.parametrize("sheet", SERVED_CSS, ids=lambda p: str(p.relative_to(SITE.parent)))
def test_stylesheet_imports_nothing_from_another_host(sheet):
    text = sheet.read_text(encoding="utf-8")
    refs = re.findall(r"""@import\s+(?:url\()?\s*["']?([^"')\s;]+)""", text)
    refs += re.findall(r"""url\(\s*["']?([^"')\s]+)""", text)
    # inline data: images and fonts in CSS are fine; pages stay strict (no data: scripts or styles)
    foreign = [u for u in refs if _foreign(u) and not u.startswith("data:")]
    assert not foreign, foreign


def test_foreign_resource_check_catches_an_injected_script():
    """a script tag a CDN injects into the page (an analytics beacon, say) must fail the check;
    the canonical link and same-origin files must not."""
    parser = _Resources()
    parser.feed(
        '<script defer src="https://static.example.net/beacon.js"></script>'
        '<link rel="stylesheet" href="//cdn.example.org/x.css"><link rel="canonical" '
        'href="https://moq1.dev/"><script src="/site.js"></script>'
        '<base href="https://example.com/">'
    )
    assert [u for u in parser.urls if _foreign(u)] == [
        "https://static.example.net/beacon.js",
        "//cdn.example.org/x.css",
        "https://example.com/",
    ]


def test_all_languages_for_each_key():
    blocks = lang_blocks()
    assert tuple(blocks) == LANGS
    keys = {lang: set(re.findall(r"^\s+(\w+):", b, re.M)) for lang, b in blocks.items()}
    required = {"crew", "e1", "e2", "ok", "ask", "enter", "language", "legal", "legalLink"}
    required |= {"rsvTitle", "rsvAge", "back", "enterHint"}
    for lang in LANGS:
        assert required <= keys[lang], lang
        assert keys[lang] == keys["en"], lang


def test_data_i18n_keys_exist():
    en = lang_blocks()["en"]
    for path in PAGES:
        for key in re.findall(r'data-i18n="(\w+)"', path.read_text(encoding="utf-8")):
            assert re.search(rf"^\s+{key}:", en, re.M), (path.name, key)


SESSION = [
    ("cmd", "order band --qty 1"),
    (
        "e1",
        "error: MOQ is 1,000 units. a wechat call and an NDA come first. "
        "datasheet: PDF, chinese only.",
    ),
    ("cmd", "build ios --target simulator"),
    ("e2", "error: the SDK is a closed binary. simulator not supported."),
    ("cmd", "moq1"),
    (
        "ok",
        "ok: the full protocol, a twin your agent can build against tonight, "
        "and one real unit when it works.",
    ),
]


def test_front_door_is_one_calm_screen():
    """the terminal session, [ENTER] and [L], the agent prompt, the hero line, one legal line."""
    main = INDEX.split("<main", 1)[1].split("</main>", 1)[0]
    # the session opens the page; the menu ([ENTER] with its hint, then [L]), the blinking prompt
    # line right under [L], then the agent prompt (what to do first, then what to hand an agent);
    # the hero line closes it, above the legal line
    order = [
        'id="session"',
        'id="m-enter"',
        'data-i18n="enterHint"',
        'id="m-lang"',
        'class="prompt"',
        'data-i18n="askLabel"',
        'id="ask"',
        'id="copy"',
        'data-i18n="crew"',
        'class="legal"',
    ]
    at = [main.index(marker) for marker in order]
    assert at == sorted(at)
    # the session, in order, complete in the page (not drawn only by script)
    session = main.split('id="session"', 1)[1].split("</section>", 1)[0]
    at = 0
    for key, text in SESSION:
        needle = (
            f"C:\\MOQ1&gt;</span> {text}</p>" if key == "cmd" else f'data-i18n="{key}">{text}</p>'
        )
        found = session.find(needle, at)
        assert found > at, (key, text)
        at = found
    assert session.count('class="t err"') == 2 and session.count('class="t ok"') == 1
    # the only controls: [COPY], [ENTER] (the github org page, our home) and [L]; one link
    # besides: the legal page
    assert re.findall(r"\[[A-Z]+\]", main) == ["[ENTER]", "[L]", "[COPY]"]
    hrefs = re.findall(r'href="([^"]+)"', main)
    assert hrefs == ["https://github.com/MOQ1-dev", "/legal/"]
    # the prompt line comes straight after the menu, nothing between [L] and it
    assert re.search(r'</nav>\s*<p class="prompt">', main)
    for gone in ("/playground/", "/reserve/", "discord", "uvx moq1", "m-try", "m-prompts"):
        assert gone not in INDEX and gone not in JS, gone
    assert 'k === "l"' in JS and 'k === "enter"' in JS
    assert re.findall(r'k === "(\w+)"', JS) == ["enter", "l"]


def test_agent_prompt_in_every_language():
    for lang, block in lang_blocks().items():
        ask = re.search(r'^\s+ask: "(.*)",$', block, re.M).group(1)
        assert "https://github.com/MOQ1-dev/manual" in ask and "MOQ1.dev" in ask, lang
        # who we are (the manual), then the code (its AGENTS.md); the agent asks, then builds
        assert "https://github.com/MOQ1-dev/moq1 " in ask and "AGENTS.md" in ask, lang
        prose = ask
        for keep in (
            "MOQ1.dev",
            "https://github.com/MOQ1-dev/manual",
            "https://github.com/MOQ1-dev/moq1",
            "AGENTS.md",
        ):
            prose = prose.replace(keep, "")
        assert prose == prose.lower(), lang
        assert len(ask) < 450, lang  # two repos and the ask-then-build steps, short enough to paste
    en = lang_blocks()["en"]
    assert re.search(r'^\s+ask: "(.*)",$', en, re.M).group(1) in INDEX
    assert 'getElementById("ask")' in JS


def test_session_types_once_and_respects_reduced_motion():
    css = (SITE / "site.css").read_text(encoding="utf-8")
    assert "prefers-reduced-motion: reduce" in JS
    reduced = css.split("@media (prefers-reduced-motion: reduce)", 1)[1].split("}\n}", 1)[0]
    assert ".typing .t" in reduced and "animation: none" in reduced
    assert "infinite" not in css.split("@keyframes type", 1)[0].split(".typing .t", 1)[1]
    # dim red errors and green ok, both at least 4.5:1 on black
    assert ".err { color: #d04848; }" in css and ".ok { color: #55ff55; }" in css
    for hex_ in ("d04848", "55ff55"):
        rgb = [int(hex_[i : i + 2], 16) / 255 for i in (0, 2, 4)]
        lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
        lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
        assert (lum + 0.05) / 0.05 >= 4.5, hex_


def test_every_page_links_the_legal_page():
    assert PAGES, "no site pages found"
    for path in PAGES:
        text = path.read_text(encoding="utf-8")
        assert re.search(r'<footer class="legal">.*href="/legal/"', text), path


def test_legal_page_holds_the_full_texts_in_four_languages():
    for lang in LANGS:
        article = LEGAL.split(f'data-lang="{lang}"', 1)[1].split("</article>", 1)[0]
        assert article.count("<h2") >= 3, lang
        assert "Apache-2.0" in article and "CC BY 4.0" in article, lang
        assert "github.com/MOQ1-dev/moq1/blob/main/docs/official-sources.md" in article, lang
        if lang != "en":
            assert "MOQ1-dev/manual/blob/main/" in article, lang
    en = LEGAL.split('data-lang="en"', 1)[1].split("</article>", 1)[0]
    assert "software provided as-is, under the Apache-2.0 (code)" in en
    assert "MOQ1 runs no server for app data." in en
    # no long disclaimer block anywhere else on the site
    for path, text in ALL_TEXT.items():
        if path.name != "index.html" or path.parent.name != "legal":
            assert "provided as-is, under the" not in text, path
            assert "does not receive or store" not in text, path


def test_reserve_page():
    page = (SITE / "reserve" / "index.html").read_text(encoding="utf-8")
    assert "<form" not in page and "<input" not in page
    # no Manual link here, so the Manual's public flag has nothing to switch
    assert "data-manual-public" not in page
    for lang, block in lang_blocks().items():
        assert "18" in re.search(r"rsvAge: \"(.*)\"", block).group(1), lang


HOME = "https://github.com/MOQ1-dev"
BACK = {"en": "back to MOQ1.dev", "pt": "voltar para MOQ1.dev", "es": "volver a MOQ1.dev"}
BACK["fr"] = "retour à MOQ1.dev"
ENTER = {"en": "build yourself", "pt": "construa você mesmo", "es": "constrúyelo tú mismo"}
ENTER["fr"] = "construis-le toi-même"


def test_back_goes_to_the_github_org_never_to_the_site_root():
    """github.com/MOQ1-dev is home: every back command on the site goes there,
    labelled "back to MOQ1.dev"; the front door's [ENTER] "build yourself" goes there too."""
    for lang, block in lang_blocks().items():
        assert re.search(r'^\s+back: "(.*)",$', block, re.M).group(1) == BACK[lang], lang
        assert re.search(r'^\s+enter: "(.*)",$', block, re.M).group(1) == ENTER[lang], lang
    for name in ("legal", "reserve"):
        page = (SITE / name / "index.html").read_text(encoding="utf-8")
        back = f'<a id="m-enter" href="{HOME}" data-home><span class="key">[ENTER]</span>'
        assert back + ' <span data-i18n="back">back to MOQ1.dev</span></a>' in page, name
    front = (
        f'<a id="m-enter" class="enter" href="{HOME}" data-home><span class="key">[ENTER]</span>'
    )
    assert front + ' <span data-i18n="enter">build yourself</span></a>' in INDEX
    # the Enter key follows the same link on every page
    assert 'if (a) location.href = a.getAttribute("href");' in JS
    for gone in ("data-manual-public", "data-manual-url", "soonManual", "manualPublic"):
        assert gone not in JS, gone
        for path in PAGES:
            assert gone not in path.read_text(encoding="utf-8"), (path, gone)
    playground = SITE.parent / "apps" / "playground"
    html = (playground / "index.html").read_text(encoding="utf-8")
    assert (
        f'<a id="back" href="{HOME}" data-testid="back-link"><span class="key">[B]</span>' in html
    )
    main_ts = (playground / "src" / "main.ts").read_text(encoding="utf-8")
    assert f'const HOME = "{HOME}";' in main_ts and 'k === "b") location.href = HOME;' in main_ts
    i18n = (playground / "src" / "i18n.ts").read_text(encoding="utf-8")
    assert re.findall(r'^\s+back: "(.*)",$', i18n, re.M) == list(BACK.values())
    # nothing on the site links "/" as home; the front door stays reachable by typing moq1.dev
    for path in [*PAGES, playground / "index.html"]:
        text = path.read_text(encoding="utf-8")
        assert not re.search(r'href="/(\?[^"]*)?"', text), path
    for source in (JS, main_ts):
        assert not re.search(r"""["'`]/\?lang=""", source)
        assert 'location.href = "/"' not in source


def test_open_graph_meta():
    for needle in (
        'property="og:title" content="MOQ1.dev · MOQ: 1."',
        'property="og:image" content="https://moq1.dev/og.png"',
        'name="twitter:card"',
        'property="og:description"',
    ):
        assert needle in INDEX


def test_hosting_files():
    rules = parse_headers((SITE / "_headers").read_text())
    assert rules[0][0] == "/*"
    strict = (
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; "
        "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    )
    assert ("Content-Security-Policy", strict) in rules[0][1]
    for path, lines in rules:
        names = [n for n, _ in lines]
        if path != "/*" and any(n == "Content-Security-Policy" and v for n, v in lines):
            # A later rule adds to the earlier ones in Cloudflare; detach before setting.
            assert "! Content-Security-Policy" in names, path
            detach = names.index("! Content-Security-Policy")
            assert detach < names.index("Content-Security-Policy"), path
        for name, value in lines:
            if name == "Content-Security-Policy":
                assert "'unsafe-eval'" not in value and "'unsafe-inline'" not in value, path
                assert not re.search(r"https?:", value), path
    assert "/playground/*" in dict(rules)
    assert "/app/*" in dict(rules)
    # Framing: DENY / 'none' from /* and no rule may loosen it, except /app/*, which the Playground
    # frames from its own origin (same origin only: 'self' and SAMEORIGIN, never another origin).
    for path, lines in rules:
        names = [n for n, _ in lines]
        for name, value in lines:
            if name == "X-Frame-Options":
                assert value == ("SAMEORIGIN" if path == "/app/*" else "DENY"), path
            if name == "Content-Security-Policy":
                ancestors = re.search(r"frame-ancestors ([^;]+)", value)
                assert ancestors, path
                assert ancestors.group(1) == ("'self'" if path == "/app/*" else "'none'"), path
        if path == "/app/*":
            # detach what /* set, then set the new value in the same block
            assert "! X-Frame-Options" in names
            assert names.index("! X-Frame-Options") < names.index("X-Frame-Options")
    app = dict(rules)["/app/*"]
    app_csp = dict(app)["Content-Security-Policy"]
    # the hosted app runs its twin in the page and talks to nobody else
    assert "connect-src 'self';" in app_csp
    assert "script-src 'self';" in app_csp and "style-src 'self';" in app_csp
    assert not re.search(r"(https?|wss?):|\*", app_csp)


def test_playground_model_size():
    # the 3D band and ring are drawn in code; any model file added later stays under 1 MB
    models = SITE / "playground" / "models"
    for f in models.glob("*") if models.is_dir() else []:
        assert f.stat().st_size < 1024 * 1024, f.name
    raw = (SITE / "wrangler.jsonc").read_text()
    stripped = re.sub(r"^\s*//.*$", "", raw, flags=re.M)
    cfg = json.loads(stripped)
    assert cfg["name"] == "moq1-site"
    assert "routes" not in cfg
    assert "custom_domain" not in stripped
    # moq1.dev is attached in the dashboard; workers.dev stays on as the fallback
    assert cfg["workers_dev"] is True


HINT = {"en": "press enter or click", "pt": "aperte enter ou clique"}
HINT |= {"es": "pulsa enter o haz clic", "fr": "appuie sur entrée ou clique"}


def test_enter_hint_in_every_language():
    for lang, block in lang_blocks().items():
        hint = re.search(r'^\s+enterHint: "(.*)",$', block, re.M).group(1)
        assert hint == HINT[lang] and hint == hint.lower(), lang
    assert '<p class="hint" data-i18n="enterHint">press enter or click</p>' in INDEX
    css = (SITE / "site.css").read_text(encoding="utf-8")
    assert ".menu .enter {" in css and ".hint {" in css


def test_crew_line_in_every_language():
    # the crew line says SZ in every language; elsewhere it stays shenzhen
    for lang, block in lang_blocks().items():
        assert re.search(r'^\s+crew: "MOQ1\.dev, .* SZ",$', block, re.M), lang
    hero = "MOQ1.dev, from a small crew of curious people in SZ"
    assert f'crew: "{hero}"' in JS
    assert f'<h1 class="crew" data-i18n="crew">{hero}</h1>' in INDEX
    assert INDEX.count("curious people") == 1


def test_workflow_deploys_only_from_main_with_account_fallback_and_smoke():
    path = SITE.parent / ".github" / "workflows" / "site.yml"
    if not path.exists():
        pytest.skip("the site deploy workflow is not part of this checkout")
    wf = path.read_text(encoding="utf-8")
    assert wf.count("github.ref == 'refs/heads/main'") >= 2
    assert '[ -n "$CLOUDFLARE_API_TOKEN" ] && [ -n "$CLOUDFLARE_ACCOUNT_ID" ]' in wf
    assert "vars.CLOUDFLARE_ACCOUNT_ID || secrets.CLOUDFLARE_ACCOUNT_ID" in wf
    assert "::notice::" in wf
    assert "cancel-in-progress: false" in wf
    assert ".github/workflows/site.yml" in wf
    # the custom domain is checked first, the workers.dev fallback second
    primary = wf.index('check "https://moq1.dev"')
    fallback = wf.index('check "https://moq1-site.moq1.workers.dev"')
    assert primary < fallback
    assert "|| domain=failed" in wf and "|| fallback=failed" in wf
    assert "playground/ app/" in wf
    marker = re.search(r"marker='([^']+)'", wf).group(1)
    assert marker in INDEX


def test_language_carried_across_internal_links():
    assert "a[href^='/']" in JS and '"?lang="' in JS
    assert "e.isComposing" in JS and "e.repeat" in JS
    assert "(hover: hover)" in (SITE / "site.css").read_text(encoding="utf-8")
    assert lang_blocks()["fr"].count(" :") == 7  # literal U+00A0 before each FR colon
    assert " :" not in lang_blocks()["fr"]
    assert ".wrangler" in (SITE / ".assetsignore").read_text(encoding="utf-8")


def test_forbidden_words():
    names = ["claude", "codex", "cursor", "copilot", "gemini", "chatgpt", "openai", "anthropic"]
    wellness = ["blood pressure", "blood glucose", "glucose"]
    # the disclaimer says, in each language, that these are not covered: that sentence only
    not_covered = (
        "we do not cover blood pressure or blood glucose.",
        "não tratamos de pressão arterial nem de glicose no sangue.",
        "no cubrimos presión arterial ni glucosa en sangre.",
    )
    for path, text in ALL_TEXT.items():
        # the CSS `cursor:` property is not a product name
        low = text.lower().replace("cursor:", "") if path.suffix == ".css" else text.lower()
        if path == SITE / "legal" / "index.html":
            for sentence in not_covered:
                assert low.count(sentence) == 1, sentence
                low = low.replace(sentence, "")
        for word in names + wellness:
            assert word not in low, (path.name, word)
