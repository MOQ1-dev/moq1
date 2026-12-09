"""Guard the twin/ -> moq1 remap: every Python package under twin/ must be declared."""

import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TWIN = ROOT / "twin"


def _config():
    return tomllib.loads((ROOT / "pyproject.toml").read_text())["tool"]["setuptools"]


def test_every_twin_package_is_declared():
    config = _config()
    assert config["package-dir"] == {"moq1": "twin"}
    declared = set(config["packages"])
    on_disk = {
        ".".join(("moq1",) + init.parent.relative_to(TWIN).parts)
        for init in TWIN.rglob("__init__.py")
    }
    missing = on_disk - declared
    assert not missing, f"add these to [tool.setuptools].packages in pyproject.toml: {missing}"


def test_sdk_capabilities_file_is_package_data():
    """The generator reads capabilities.yaml at run time; the wheel must ship it."""
    data = tomllib.loads((ROOT / "pyproject.toml").read_text())["tool"]["setuptools"][
        "package-data"
    ]
    assert "capabilities.yaml" in data["moq1.sdkgen"]
    assert (TWIN / "sdkgen" / "capabilities.yaml").is_file()


def test_no_python_module_outside_a_regular_package():
    """A .py file in a folder without __init__.py would silently not ship in the wheel."""
    orphans = [
        str(py.relative_to(ROOT))
        for py in TWIN.rglob("*.py")
        if not (py.parent / "__init__.py").exists()
    ]
    assert not orphans, f"add an __init__.py next to: {orphans}"
