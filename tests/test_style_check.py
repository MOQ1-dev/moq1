"""Tests for tools/style_check.py: the lowercase-prose check."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("style_check", ROOT / "tools" / "style_check.py")
sc = importlib.util.module_from_spec(spec)
sys.modules["style_check"] = sc
spec.loader.exec_module(sc)

NO_ALLOW: tuple[set[str], list[str]] = (set(), [])


def words(text: str, allow=None, phrases=None) -> list[str]:
    return [f[2] for f in sc.check_text(text, allow or set(), phrases or [])]


def md_words(text: str) -> list[str]:
    return words(sc.strip_markdown(text))


def run(
    tmp_path: Path, files: dict[str, str], *args: str, allow: str = ""
) -> tuple[int, list[dict]]:
    for rel, content in files.items():
        p = tmp_path / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
    allow_file = tmp_path / "_allow_test.txt"
    allow_file.write_text(allow, encoding="utf-8")
    import io
    from contextlib import redirect_stdout

    buf = io.StringIO()
    with redirect_stdout(buf):
        code = sc.main(["--root", str(tmp_path), "--allow", str(allow_file), "--json", *args])
    return code, json.loads(buf.getvalue())["findings"]


# --- tokens ---------------------------------------------------------------


def test_lowercase_passes():
    assert words("all of this is lowercase, even 12 things.") == []


def test_title_case_flagged():
    assert words("Shenzhen is a place") == ["Shenzhen"]


def test_acronyms_pass():
    assert words("BLE HR HRV API CLI SDK MOQ1 USB (EU) GDPR.") == []


def test_plural_acronyms_pass():
    assert words("APIs and PRs and SDKs") == []


def test_camel_case_flagged():
    assert words("iPhone macOS JavaScript") == ["iPhone", "macOS", "JavaScript"]


def test_single_capitals_flagged():
    assert words("A cat and I") == ["A", "I"]


def test_single_capital_plural_not_acronym():
    assert words("As") == ["As"]


def test_unicode_capitals_flagged():
    assert words("Écran Ñandú Çà") == ["Écran", "Ñandú", "Çà"]


def test_unicode_acronym_passes():
    assert words("ÉCRAN") == []


def test_surrounding_punctuation_stripped():
    assert words('"Quoted," (Paren) *Bold* “Curly”') == ["Quoted", "Paren", "Bold", "Curly"]


def test_hyphen_and_apostrophe_split():
    assert words("wi-Fi don't Don’t users'") == ["Fi", "Don"]


def test_typed_chunks_skipped():
    text = "Foo/Bar C:\\Dir snake_Case KEY=Value me@Example.com #Tag $Var {Brace} <Tag> a+B a|B"
    assert words(text) == []


def test_dot_or_colon_between_word_chars_skipped():
    assert words("README.md MOQ1.dev e.g. 12:30 Foo.Bar") == []
    assert words("Trailing. Sentence:") == ["Trailing", "Sentence"]


def test_key_hints_skipped():
    assert words("press [P] or [ENTER]") == []
    assert words("press **[T]**: now, or [R], then") == []


def test_key_names_after_ctrl_cmd():
    assert words("Ctrl-C and Cmd-K", allow={"Ctrl", "Cmd"}) == []
    assert words("Ctrl-Click", allow={"Ctrl"}) == ["Click"]


def test_hex_literals_skipped():
    assert words("bytes 0x0F and 0x2A26 and 0XFF") == []


def test_inverted_marks_stripped():
    assert words("¿Qué pasa? ¡Hola!") == ["Qué", "Hola"]


def test_ampersand_and_paren_acronyms():
    assert words("Q&A R&D s. 6D(4) here") == []


def test_dashes_split_pieces():
    assert words("fine—Bad fine–Bad") == ["Bad", "Bad"]


def test_allow_word_exact_case():
    assert words("SpO2 spo2 SPO2x", allow={"SpO2"}) == ["SPO2x"]


def test_allow_phrase_removed():
    phrases = ["Data Protection Act"]
    assert words("under the Data Protection Act today", phrases=phrases) == []
    assert words("under the data Protection Act today", phrases=phrases) == ["Protection", "Act"]


def test_line_and_column():
    found = list(sc.check_text("ok\n  fine Word", set(), []))
    assert [(f[0], f[1], f[2]) for f in found] == [(2, 8, "Word")]
    assert "Word" in found[0][3]


def test_hyphen_piece_column():
    found = list(sc.check_text("a-Bc", set(), []))
    assert [(f[0], f[1]) for f in found] == [(1, 3)]


# --- markdown -------------------------------------------------------------


def test_md_inline_code_skipped():
    assert md_words("use `GetThing` and ``Two `Ticks` `` now") == []


def test_md_fences_skipped():
    text = "intro\n```sh\nRun This\n```\nafter\n~~~\nMore Code\n~~~\n"
    assert md_words(text) == []


def test_md_fence_longer_closer():
    text = "````\n```\nInside Fence\n````\nOutside Word\n"
    assert md_words(text) == ["Outside", "Word"]


def test_md_front_matter_skipped():
    assert md_words("---\ntitle: Big Title\n---\nbody text\n") == []


def test_md_link_text_checked_url_dropped():
    assert md_words("see [Some Link](https://Example.com/Path) now") == ["Some", "Link"]


def test_md_image_url_dropped():
    assert md_words("![alt text](docs/Img/Pic.PNG)") == []


def test_md_reference_definition_and_autolink_and_bare_url():
    text = "[ref]: https://Example.com/Foo\n<https://Example.com> https://Bare.com/Path ok\n"
    assert md_words(text) == []


def test_md_html_comment_and_tags():
    assert md_words('<!-- Hidden Words -->\n<p align="Center">fine</p>') == []


def test_md_html_code_kbd_pre_skipped():
    assert md_words("<kbd>Ctrl</kbd> <code>Foo</code> <pre>Bar\nBaz</pre> end") == []


def test_md_line_numbers_survive_stripping():
    text = "---\na: b\n---\n```\ncode\n```\n<!-- c\nd -->\nfine\nBad word\n"
    found = list(sc.check_text(sc.strip_markdown(text), set(), []))
    assert [(f[0], f[2]) for f in found] == [(10, "Bad")]


def test_md_headings_and_lists():
    assert md_words("# Heading here\n- Item one\n1. Second\n") == ["Heading", "Item", "Second"]


# --- html -----------------------------------------------------------------


def html_words(text: str) -> list[tuple[int, str]]:
    return [(f[0], f[2]) for f in sc.check_html(text, set(), [])]


def test_html_text_nodes():
    assert html_words("<html><body>\n<p>Hello there</p>\n</body></html>") == [(2, "Hello")]


def test_html_skip_script_style_code_pre_kbd():
    text = (
        "<script>var Foo = 1;</script><style>.Bar{}</style>"
        "<code>Code</code><pre>Pre</pre><kbd>Kbd</kbd><p>fine</p>"
    )
    assert html_words(text) == []


def test_html_attributes_checked():
    text = '<img alt="Big Cat" src="X.png"><a title="Tip" aria-label="Label" href="/A">x</a>'
    text += '<input placeholder="Type Here" class="Cls" id="Id">'
    assert [w for _, w in html_words(text)] == ["Big", "Cat", "Tip", "Label", "Type", "Here"]


def test_html_meta_content():
    text = (
        '<meta name="description" content="Some Text">'
        '<meta property="og:title" content="Og Title">'
        '<meta name="twitter:card" content="Summary">'
        '<meta name="viewport" content="Width=device">'
        '<meta charset="UTF-8">'
    )
    assert [w for _, w in html_words(text)] == ["Some", "Text", "Og", "Title", "Summary"]


def test_html_title_element():
    assert html_words("<head>\n<title>Page Name</title></head>") == [(2, "Page"), (2, "Name")]


def test_html_comment_ignored():
    assert html_words("<!-- Big Comment --><p>fine</p>") == []


def test_html_entities_do_not_break():
    assert html_words("<p>fine &amp; fine&nbsp;ok</p>") == []


# --- string tables --------------------------------------------------------


def test_table_js_values_only():
    src = 'const T = {\n  Key: "Value Here",\n  other: "fine",\n};\n'
    src += 'let Thing = "Not A Table Value";\n'
    found = list(sc.check_text(sc.table_mask(src), set(), []))
    assert [(f[0], f[2]) for f in found] == [(2, "Value"), (2, "Here")]


def test_table_value_on_next_line_and_template():
    src = "x = {\n  longKey:\n    'Next Line',\n  tpl: `Plain Text`,\n  dyn: `Has ${Name}`,\n}\n"
    found = list(sc.check_text(sc.table_mask(src), set(), []))
    assert [(f[0], f[2]) for f in found] == [(3, "Next"), (3, "Line"), (4, "Plain"), (4, "Text")]


def test_table_escapes_do_not_leak():
    src = 'a = { k: "line\\nBreak \\"quoted\\" end" }\n'
    # escapes are blanked, so the letter after a backslash is never read as a word
    assert words(sc.table_mask(src)) == ["Break"]


def test_table_keys_not_checked():
    assert words(sc.table_mask('{ "Some.Key": "fine", Other: "fine" }')) == []


# --- driver ---------------------------------------------------------------


def test_exit_clean_and_dirty(tmp_path):
    code, found = run(tmp_path, {"docs/a.md": "all lowercase\n"})
    assert code == 0 and found == []
    code, found = run(tmp_path, {"docs/b.md": "line\nBad word\n"})
    assert code == 1
    assert found == [{"path": "docs/b.md", "line": 2, "col": 1, "word": "Bad"}]


def test_usage_error_exit_2(tmp_path):
    assert sc.main(["--root", str(tmp_path / "missing")]) == 2
    with pytest.raises(SystemExit) as e:
        sc.main(["--bogus"])
    assert e.value.code == 2


def test_json_shape(tmp_path, capsys):
    (tmp_path / "README.md").write_text("Bad\n", encoding="utf-8")
    code = sc.main(["--root", str(tmp_path), "--allow", str(tmp_path / "none.txt"), "--json"])
    data = json.loads(capsys.readouterr().out)
    assert code == 1
    assert set(data) == {"findings", "files_checked"}
    assert data["files_checked"] == 1
    assert set(data["findings"][0]) == {"path", "line", "col", "word"}


def test_text_output(tmp_path, capsys):
    (tmp_path / "README.md").write_text("fine\nsome Bad text\n", encoding="utf-8")
    code = sc.main(["--root", str(tmp_path), "--allow", str(tmp_path / "none.txt")])
    out = capsys.readouterr().out.splitlines()
    assert code == 1
    assert out[0].startswith("README.md:2:6: Bad: ")
    assert out[-1] == "1 findings in 1 files (1 files checked)"


def test_allow_file_in_driver(tmp_path):
    allow = "# comment\nSpO2\nThe Statute Title\n"
    code, found = run(tmp_path, {"docs/a.md": "SpO2 and The Statute Title\n"}, allow=allow)
    assert code == 0 and found == []


def test_file_selection(tmp_path):
    files = {
        "README.md": "Bad\n",
        "README.pt-BR.md": "Bad\n",
        "AGENTS.md": "Bad\n",
        "SECURITY.md": "Bad\n",
        "ORDERING.md": "Bad\n",
        "NOTES.md": "Bad\n",
        "llms.txt": "Bad\n",
        "docs/x.md": "Bad\n",
        "site/index.html": "<p>Bad</p>",
        "site/deep/page.html": "<p>Bad</p>",
        "apps/a/index.html": "<p>Bad</p>",
        "apps/a/other.html": "<p>Bad</p>",
        "examples/e/index.html": "<p>Bad</p>",
        "twin/panel/index.html": "<p>Bad</p>",
        "apps/shared/strings/en.json": '{"_meta": {"label": "EN Label"}, "k": "Bad"}',
        "site/site.js": 'const t = { a: "Bad" };',
        "apps/playground/src/i18n.ts": 'export default { a: "Bad" };',
        "other/notes.txt": "Bad",
        "src/main.js": 'const t = { a: "Bad" };',
    }
    code, found = run(tmp_path, files)
    assert code == 1
    assert sorted({f["path"] for f in found}) == sorted(
        [
            "README.md",
            "README.pt-BR.md",
            "AGENTS.md",
            "SECURITY.md",
            "ORDERING.md",
            "llms.txt",
            "docs/x.md",
            "site/index.html",
            "site/deep/page.html",
            "apps/a/index.html",
            "examples/e/index.html",
            "twin/panel/index.html",
            "apps/shared/strings/en.json",
            "site/site.js",
            "apps/playground/src/i18n.ts",
        ]
    )


def test_json_meta_skipped(tmp_path):
    src = '{\n  "_meta": {\n    "label": "Big Label"\n  },\n  "k": "Good"\n}\n'
    code, found = run(tmp_path, {"apps/shared/strings/en.json": src})
    assert [(f["line"], f["word"]) for f in found] == [(5, "Good")]


def test_excluded_files_and_dirs_ignored(tmp_path):
    bad = "Bad\n"
    files = {
        "LICENSE.md": bad,
        "NOTICE.md": bad,
        "docs/LICENSE": bad,
        "docs/LICENSE.md": bad,
        "CATALOG.md": bad,
        "NOTES.md": bad,
        "devices/band/b/protocol.md": bad,
        "devices/band/b/commands/x.md": bad,
        "apps/whitelabel-web/PRIVACY_POLICY_TEMPLATE.md": bad,
        "apps/whitelabel-web/public/privacy-policy.html": "<p>Bad</p>",
        "node_modules/p/README.md": bad,
        "apps/x/node_modules/p/README.md": bad,
        "apps/x/dist/a.md": bad,
        ".venv/a.md": bad,
        "build/a.md": bad,
        "test-results/a.md": bad,
        "playwright-report/a.md": bad,
        "_manual/a.md": bad,
        ".claude/a.md": bad,
        "captures/a.md": bad,
        "publish/a.md": bad,
        "agents/a.md": bad,
        "internal/a.md": bad,
        "docs/notes/internal/a.md": bad,
        "docs/deep/internal/a.md": bad,
        "site/app/index.html": "<p>Bad</p>",
        "site/playground/index.html": "<p>Bad</p>",
        "sdk/ts/src/generated/a.md": bad,
        "tests/fixtures/a.md": bad,
        "twin/ts/test/vectors/a.md": bad,
        "devices/band/b/hardware.md": bad,
    }
    code, found = run(tmp_path, files)
    assert [f["path"] for f in found] == ["devices/band/b/hardware.md"]


def test_agents_dir_only_excluded_at_root(tmp_path):
    code, found = run(tmp_path, {"agents/a.md": "Bad\n", "docs/agents/a.md": "Bad\n"})
    assert [f["path"] for f in found] == ["docs/agents/a.md"]


def test_explicit_paths(tmp_path):
    code, found = run(
        tmp_path, {"docs/a.md": "Bad\n", "docs/b.md": "Worse\n"}, str(tmp_path / "docs/b.md")
    )
    assert [f["path"] for f in found] == ["docs/b.md"]
    # explicit paths still obey the exclude list
    code, found = run(tmp_path, {"LICENSE.md": "Bad\n"}, str(tmp_path / "LICENSE.md"))
    assert code == 0


def test_default_root_is_repo_root():
    assert sc.DEFAULT_ROOT == ROOT
