"""Tests for tools/vendor_guard.py: unit checks plus real git repos end to end.

Marker strings are assembled by concatenation so this file never contains a
marker literally; it must pass the guard with no allowlist.
"""

from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
GUARD = ROOT / "tools" / "vendor_guard.py"
HOOK = ROOT / ".githooks" / "pre-commit"

spec = importlib.util.spec_from_file_location("vendor_guard", GUARD)
vg = importlib.util.module_from_spec(spec)
sys.modules["vendor_guard"] = vg
spec.loader.exec_module(vg)

SWIFT_FIELD = "SWIFT" + " Code"
PAYEE_FIELD = "Benefi" + "ciary"
PROFORMA = "Proforma" + " Invoice"
CODE = "ABCD" + "CNBJ"  # shaped like a bank identifier code


# --- path rules ---------------------------------------------------------------


@pytest.mark.parametrize(
    "path",
    [
        "manual.pdf",
        "docs/Guide.PDF",
        "sdk/Vendor.framework/Headers/Sdk.h",
        "android/sdk.aar",
        "firmware/fw.bin",
        "samples.zip",
        "App.xcodeproj/project.xcworkspace/xcuserdata/me.xcuserdatad/UserInterfaceState.xcuserstate",
        "acmecorp/readme.txt",
        "vendor/Acmecorp-sdk/notes.md",
        "tests/test_ACMECORP_ids.py",
    ],
)
def test_blocked_paths(path, monkeypatch):
    monkeypatch.setattr(vg, "BLOCKED_PATH_WORDS", ("acmecorp",))
    assert vg.check_path(path), path


def test_guard_words_come_from_an_optional_list(tmp_path):
    assert vg._load_guard_words(tmp_path / "absent.txt") == ()
    words = tmp_path / "words.txt"
    words.write_text("# comment\n\nAcmeCorp\n  other  \n")
    assert vg._load_guard_words(words) == ("acmecorp", "other")
    broken = tmp_path / "broken.txt"
    broken.write_bytes(b"\xff\xfe\xfa")
    assert vg._load_guard_words(broken) == ()  # never crash the hook


@pytest.mark.parametrize(
    "path",
    [
        "cad/housing.step",
        "cad/housing.STP",
        "cad/case.stl",
        "cad/a.iges",
        "cad/a.igs",
        "cad/a.3mf",
        "cad/a.f3d",
        "dl/a.7z",
        "dl/a.rar",
        "dl/a.tar.gz",
        "dl/a.tgz",
        "app/Demo.ipa",
        "app/Demo.apk",
        "libs/Sdk.xcframework/Info.plist",
        "libs/libsdk.so",
        "libs/libsdk.a",
        "libs/libsdk.dylib",
        "libs/sdk.jar",
        "libs/classes.dex",
        "office/spec.docx",
        "office/sheet.xlsx",
        "office/deck.pptx",
        "office/old.doc",
        "photos/IMG_0001.jpg",
        "photos/IMG_0002.JPEG",
        "vault/devices/band/notes.md",
        "acme-vault/readme.md",
        "docs/acme-vendor/readme.md",
        "docs/Acme-Vault/readme.md",
    ],
)
def test_vault_style_paths_are_blocked(path):
    assert vg.check_path(path), path


@pytest.mark.parametrize(
    "path",
    [
        "site/og.png",
        "apps/whitelabel-web/public/logo.svg",
        "devices/band/band-qc-01/images/band-front-black-silicone.webp",
        "docs/vaulted-ideas.md",
        "docs/vault-notes.md",
        "docs/vendor-list.md",
        "docs/acme-vendors/a.md",
        "docs/data.json",
        "docs/area.md",
    ],
)
def test_own_images_and_lookalikes_stay_allowed(path):
    assert vg.check_path(path) == [], path


def test_lfs_pointer_content_is_blocked():
    pointer = b"version https://git-lfs.github.com/spec/v1\noid sha256:00\nsize 1\n"
    assert "git-lfs-pointer" in vg.check_content(pointer)
    assert vg.check_content(b"notes about version https://example.com") == []


@pytest.mark.parametrize(
    "path",
    [
        "README.md",
        "twin/cli.py",
        "scripts/bin/run",  # a directory named bin is fine; only *.bin files are blocked
        "devices/band/band-qc-01/device.yaml",
        "platforms/qc-wireless/platform.yaml",
        "docs/pdf-notes.md",
        "framework.md",
    ],
)
def test_allowed_paths(path):
    assert vg.check_path(path) == []


# --- content rules ------------------------------------------------------------


@pytest.mark.parametrize(
    "text",
    [
        f"{SWIFT_FIELD}: ABCDCNBJ",
        "swift" + " code : ABCDCNBJ",
        "Swift" + ": ABCDCNBJXXX",
        "SWIFT" + "/BIC " + CODE,
        "SWIFT" + " BIC " + CODE,
        "BIC" + "/SWIFT " + CODE,
        "SWIFT" + "\u00a0Code: ABCDCNBJ",  # no-break space
        "IB" + "AN: GB00 0000",
        "Bank" + " Account No. 123",
        f"{PAYEE_FIELD} Name: Someone",
        f"{PAYEE_FIELD.upper()} BANK",
        f"{PROFORMA} No. 123",
        "PRO-FORMA" + " INVOICE",
        "pro forma" + " invoice",
    ],
)
def test_blocked_content(text):
    assert vg.check_content(text.encode()), text


@pytest.mark.parametrize(
    "text",
    [
        "a native app comes later; write Swift code against the same protocol layer.",
        "Invoice-free ordering: 1 unit, pilot, production.",
        "heart rate, HRV, SpO2, steps, sleep",
        "Here is the Swift code:\n```swift\nlet band = Band()\n```",
        "Open the app's settings to link your bank later.",
    ],
)
def test_allowed_content(text):
    assert vg.check_content(text.encode()) == []


def test_content_check_handles_binary():
    blob = b"\x00\x01\xff" + SWIFT_FIELD.encode() + b"\x00"
    assert vg.check_content(blob)


@pytest.mark.parametrize("encoding", ["utf-16", "utf-16-le", "utf-16-be"])
def test_content_check_handles_utf16_text(encoding):
    assert "bank-payee-field" in vg.check_content(f"{PAYEE_FIELD}: x".encode(encoding))


@pytest.mark.parametrize(
    ("blob", "reason"),
    [
        (b"%PDF-1.7\n...", "pdf-content"),
        (b"\n\n%PDF-1.4 junk before header is allowed by the spec", "pdf-content"),
        (b"PK\x03\x04\x14\x00", "zip-content"),
        (b"\xcf\xfa\xed\xfe\x0c\x00\x00\x01", "mach-o-binary"),
        (b"\xca\xfe\xba\xbe\x00\x00\x00\x02", "mach-o-binary"),
    ],
)
def test_renamed_binary_is_caught_by_content(blob, reason):
    assert vg.check_path("manual.txt") == []  # the name alone would pass
    assert reason in vg.check_content(blob)


def test_symlink_target_is_scanned(tmp_path):
    link = tmp_path / "link"
    link.symlink_to("../acmecorp/sdk.h")
    assert vg.scan_paths([str(link)]) == []  # path is fine; target is content, not path
    link2 = tmp_path / "link2"
    link2.symlink_to(f"{PAYEE_FIELD}.txt")
    assert [v.reason for v in vg.scan_paths([str(link2)])] == ["bank-payee-field"]


def test_guard_and_its_tests_pass_their_own_scan():
    assert vg.scan_paths([str(GUARD), __file__, str(HOOK)]) == []


def test_cli_requires_exactly_one_mode():
    with pytest.raises(SystemExit) as exc:
        vg.main([])
    assert exc.value.code == 2


# --- end to end in a throwaway git repo ---------------------------------------


def _git(repo: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, check=check)


@pytest.fixture
def repo(tmp_path, monkeypatch) -> Path:
    """A fresh repo with the real guard and hook installed, like a fresh clone."""
    for key, value in {
        "GIT_AUTHOR_NAME": "test",
        "GIT_AUTHOR_EMAIL": "test@example.invalid",
        "GIT_COMMITTER_NAME": "test",
        "GIT_COMMITTER_EMAIL": "test@example.invalid",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_NOSYSTEM": "1",
    }.items():
        monkeypatch.setenv(key, value)
    _git(tmp_path, "init", "-q", "-b", "main")
    (tmp_path / "tools").mkdir()
    (tmp_path / ".githooks").mkdir()
    shutil.copy(GUARD, tmp_path / "tools" / "vendor_guard.py")
    shutil.copy(HOOK, tmp_path / ".githooks" / "pre-commit")
    (tmp_path / ".githooks" / "pre-commit").chmod(0o755)
    _git(tmp_path, "config", "core.hooksPath", ".githooks")
    (tmp_path / "README.md").write_text("ok\n")
    _git(tmp_path, "add", ".")
    _git(tmp_path, "commit", "-q", "-m", "init")
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_hook_rejects_commit_with_pdf(repo):
    (repo / "manual.pdf").write_bytes(b"%PDF-1.4 fake")
    _git(repo, "add", "-f", "manual.pdf")  # -f: .gitignore alone is not the defence
    result = _git(repo, "commit", "-m", "add pdf", check=False)
    assert result.returncode != 0
    assert "manual.pdf: blocked extension .pdf" in result.stderr
    assert _git(repo, "log", "--oneline").stdout.count("\n") == 1  # nothing committed


def test_hook_rejects_commit_with_payment_marker(repo):
    (repo / "notes.md").write_text(f"{PAYEE_FIELD}: someone\n")
    _git(repo, "add", "notes.md")
    result = _git(repo, "commit", "-m", "notes", check=False)
    assert result.returncode != 0
    assert "notes.md: bank-payee-field" in result.stderr


def test_hook_allows_clean_commit(repo):
    (repo / "notes.md").write_text("heart rate notes\n")
    _git(repo, "add", "notes.md")
    result = _git(repo, "commit", "-m", "notes", check=False)
    assert result.returncode == 0, result.stderr
    assert "vendor-guard: OK" in result.stderr  # git relays hook output on stderr


def test_staged_mode_reads_index_not_working_tree(repo, capsys):
    (repo / "notes.md").write_text(f"{PROFORMA}\n")
    _git(repo, "add", "notes.md")
    (repo / "notes.md").write_text("cleaned up, but not re-staged\n")
    assert vg.main(["--staged"]) == 1
    assert "invoice-proforma" in capsys.readouterr().err


def test_ci_range_rejects_pdf_even_if_deleted_later(repo, capsys):
    """What CI runs on a PR: a bypassed hook (--no-verify) is still caught."""
    base = _git(repo, "rev-parse", "HEAD").stdout.strip()
    (repo / "manual.pdf").write_bytes(b"%PDF-1.4 fake")
    _git(repo, "add", "-f", "manual.pdf")
    _git(repo, "commit", "-q", "--no-verify", "-m", "sneak pdf in")
    _git(repo, "rm", "-q", "manual.pdf")
    _git(repo, "commit", "-q", "-m", "remove it again")

    assert vg.main(["--all"]) == 0  # the tree is clean now...
    capsys.readouterr()
    assert vg.main(["--range", f"{base}..HEAD"]) == 1  # ...but history is not
    assert "manual.pdf: blocked extension .pdf" in capsys.readouterr().err


def test_ci_all_rejects_tracked_vendor_dir(repo, capsys, monkeypatch):
    monkeypatch.setattr(vg, "BLOCKED_PATH_WORDS", ("acmecorp",))
    (repo / "acmecorp").mkdir()
    (repo / "acmecorp" / "header.h").write_text("// vendor header\n")
    _git(repo, "add", "-f", "acmecorp/header.h")
    _git(repo, "commit", "-q", "--no-verify", "-m", "vendor dir")
    assert vg.main(["--all"]) == 1
    assert 'acmecorp/header.h: path contains "acmecorp"' in capsys.readouterr().err


def test_ci_range_handles_root_commit(repo, capsys):
    assert vg.main(["--range", "HEAD"]) == 0  # rev-list HEAD includes the root commit
