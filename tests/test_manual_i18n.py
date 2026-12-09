"""tools/manual_i18n/check.py against small Manual checkouts built in a temp folder."""

from __future__ import annotations

import importlib.util
import json
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "manual_i18n" / "check.py"

spec = importlib.util.spec_from_file_location("manual_i18n_check", TOOL)
mi = importlib.util.module_from_spec(spec)
sys.modules["manual_i18n_check"] = mi
spec.loader.exec_module(mi)

ENGLISH = {
    "README.md": "# start here\n\n1. [for factories](5%20-%20For%20factories.md)\n",
    "1 - How MOQ1 works.md": "# 1 - how MOQ1 works\n\nspec, twin, agent.\n",
    "5 - For factories.md": "# 5 - for factories\n\nsend one sample.\n",
}
NOTES = {
    "pt-BR": "_traduzido do inglês; se houver diferença, o inglês prevalece._",
    "es": "_traducido del inglés; si difieren, prevalece el inglés._",
    "fr": "_traduit de l'anglais ; en cas de différence, l'anglais fait foi._",
    "zh-CN": "_译自英文；如有不同，以英文为准。_",
}


def all_translations() -> list[str]:
    out = []
    for lang in ("pt-BR", "es", "fr"):
        out += [f"{lang}/{name}" for name in ENGLISH]
    return [*out, "zh-CN/5 - For factories.md"]


@pytest.fixture
def manual(tmp_path: Path) -> Path:
    """A fresh Manual: English at the root, every required translation stamped."""
    root = tmp_path / "manual"
    root.mkdir()
    for name, text in ENGLISH.items():
        (root / name).write_text(text, encoding="utf-8")
    (root / "LICENSE").write_text("license text\n", encoding="utf-8")
    for rel in all_translations():
        lang = rel.split("/")[0]
        path = root / rel
        path.parent.mkdir(exist_ok=True)
        path.write_text(f"{NOTES[lang]}\n\n# translated\n", encoding="utf-8")
    mi.stamp(root, all_translations())
    return root


def kinds(root: Path) -> dict[str, str]:
    return {p.translation: p.kind for p in mi.check(root)}


def test_fresh_manual_passes(manual: Path, capsys) -> None:
    assert mi.check(manual) == []
    assert mi.main(["check", str(manual)]) == 0
    assert "10 checked" in capsys.readouterr().out


def test_changed_english_file_fails_and_lists_what_to_regenerate(manual: Path, capsys) -> None:
    (manual / "1 - How MOQ1 works.md").write_text("# 1 - how MOQ1 works\n\nnew text.\n")
    assert kinds(manual) == {
        "pt-BR/1 - How MOQ1 works.md": "stale",
        "es/1 - How MOQ1 works.md": "stale",
        "fr/1 - How MOQ1 works.md": "stale",
    }
    assert mi.main(["check", str(manual)]) == 1
    out = capsys.readouterr().out
    assert "regenerate:" in out
    assert "  fr/1 - How MOQ1 works.md  (from 1 - How MOQ1 works.md)" in out


def test_factories_chapter_change_also_flags_chinese(manual: Path) -> None:
    (manual / "5 - For factories.md").write_text("# 5 - for factories\n\nsend two samples.\n")
    assert "zh-CN/5 - For factories.md" in kinds(manual)


def test_crlf_and_lf_hash_the_same(manual: Path) -> None:
    name = "README.md"
    (manual / name).write_bytes(ENGLISH[name].replace("\n", "\r\n").encode("utf-8"))
    assert mi.check(manual) == []


def test_missing_translation(manual: Path) -> None:
    (manual / "es" / "README.md").unlink()
    assert kinds(manual) == {"es/README.md": "missing"}


def test_new_english_file_needs_all_three_languages_but_not_chinese(manual: Path) -> None:
    (manual / "9 - New.md").write_text("# 9 - new\n")
    assert kinds(manual) == {f"{lang}/9 - New.md": "missing" for lang in ("pt-BR", "es", "fr")}


def test_unmarked_translation(manual: Path) -> None:
    (manual / "fr" / "README.md").write_text("# start ici\n", encoding="utf-8")
    assert kinds(manual) == {"fr/README.md": "unmarked"}


def test_marker_naming_another_source(manual: Path) -> None:
    path = manual / "pt-BR" / "README.md"
    good = mi.file_hash(manual / "1 - How MOQ1 works.md")
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    lines[0] = mi.marker_line("1 - How MOQ1 works.md", good) + "\n"
    path.write_text("".join(lines), encoding="utf-8")
    assert kinds(manual) == {"pt-BR/README.md": "wrong-source"}


def test_orphan_translation_when_english_file_is_gone(manual: Path, capsys) -> None:
    (manual / "1 - How MOQ1 works.md").unlink()
    assert set(kinds(manual).values()) == {"orphan"}
    assert mi.main(["check", str(manual)]) == 1
    assert "remove or rename:" in capsys.readouterr().out


def test_chinese_translation_of_another_chapter_is_an_orphan(manual: Path) -> None:
    shutil.copy(manual / "fr" / "README.md", manual / "zh-CN" / "README.md")
    assert kinds(manual) == {"zh-CN/README.md": "orphan"}


def test_stamp_refreshes_an_existing_marker_without_duplicating_it(manual: Path) -> None:
    (manual / "README.md").write_text("# start here\n\nchanged.\n", encoding="utf-8")
    mi.stamp(manual, ["es/README.md"])
    lines = (manual / "es" / "README.md").read_text(encoding="utf-8").splitlines()
    assert lines[0] == mi.marker_line("README.md", mi.file_hash(manual / "README.md"))
    assert lines[1] == NOTES["es"]
    assert sum(1 for line in lines if "manual-i18n" in line) == 1
    assert "es/README.md" not in kinds(manual)


def test_stamp_rejects_paths_outside_the_language_folders(manual: Path) -> None:
    with pytest.raises(mi.InputError):
        mi.stamp(manual, ["README.md"])
    with pytest.raises(mi.InputError):
        mi.stamp(manual, ["de/README.md"])
    with pytest.raises(mi.InputError):
        mi.stamp(manual, ["es/9 - Nope.md"])


def test_json_output(manual: Path, capsys) -> None:
    (manual / "README.md").write_text("# start here\n\nchanged.\n", encoding="utf-8")
    assert mi.main(["check", str(manual), "--json"]) == 1
    data = json.loads(capsys.readouterr().out)
    assert data["ok"] is False
    assert data["regenerate"] == ["es/README.md", "fr/README.md", "pt-BR/README.md"]
    assert {p["kind"] for p in data["problems"]} == {"stale"}


def test_hashes_command(manual: Path, capsys) -> None:
    assert mi.main(["hashes", str(manual), "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert set(data) == set(ENGLISH)
    assert data["README.md"] == mi.file_hash(manual / "README.md")


def test_not_a_manual_checkout(tmp_path: Path, capsys) -> None:
    assert mi.main(["check", str(tmp_path)]) == 2
    assert "not a Manual checkout" in capsys.readouterr().err
