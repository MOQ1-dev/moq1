"""Loader tests: extends resolution and the device-over-platform merge rules."""

from __future__ import annotations

import pytest

from moq1.spec import SpecError, device_path, load_device, load_spec, merge_spec


def names(items):
    return [i["name"] for i in items]


def test_load_device_merges_with_platform(tree):
    tree.write()
    spec = load_device("dev-01", tree.root)
    assert spec["kind"] == "device" and spec["platform"] == "tp"
    assert spec["id"] == "dev-01"
    assert "ping" in names(spec["commands"]) and "flash" in names(spec["commands"])


def test_override_by_name_keeps_position(tree):
    tree.device["commands"] = [{**tree.cmd("setup"), "summary": "Overridden."}]
    spec = merge_spec(tree.platform, tree.device)
    assert names(spec["commands"]) == names(tree.platform["commands"])
    assert next(c for c in spec["commands"] if c["name"] == "setup")["summary"] == "Overridden."


def test_new_names_are_appended_in_device_order(tree):
    extra = [{**tree.cmd("ping"), "name": n, "id": i} for n, i in (("zeta", 9), ("alpha", 8))]
    tree.device["commands"] = extra
    spec = merge_spec(tree.platform, tree.device)
    assert names(spec["commands"])[-2:] == ["zeta", "alpha"]


def test_remove_drops_inherited_entries(tree):
    tree.device["remove"] = {"commands": ["ping", "history"]}
    del tree.device["commands"]
    spec = merge_spec(tree.platform, tree.device)
    assert "ping" not in names(spec["commands"]) and "history" not in names(spec["commands"])
    assert "setup" in names(spec["commands"])


def test_sources_dict_merge(tree):
    tree.device["sources"] = {
        "device-capture": {"kind": "verification", "title": "Capture"},
        "community-src": {"kind": "community", "title": "Replaced title"},
    }
    spec = merge_spec(tree.platform, tree.device)
    assert set(spec["sources"]) == {"community-src", "verify-src", "device-capture"}
    assert spec["sources"]["community-src"]["title"] == "Replaced title"


def test_gatt_services_merge_by_name(tree):
    new = {"name": "extra", "uuid": "0000aaaa-0000-1000-8000-00805f9b34fb", "characteristics": []}
    tree.device["gatt"] = {"services": [new]}
    spec = merge_spec(tree.platform, tree.device)
    assert names(spec["gatt"]["services"]) == ["uart", "info", "extra"]


def test_framings_merge_by_key(tree):
    tree.device["framings"] = {"extra": {"kind": "fixed"}}
    spec = merge_spec(tree.platform, tree.device)
    assert set(spec["framings"]) == {"small", "long", "extra"}


def test_edge_cases_and_gaps_concatenate(tree):
    edge = {"when": "a", "behaviour": "b", "confidence": "unknown", "source": ["community-src"]}
    tree.platform["edge_cases"] = [edge]
    tree.device["edge_cases"] = [{**edge, "when": "c"}]
    spec = merge_spec(tree.platform, tree.device)
    assert [e["when"] for e in spec["edge_cases"]] == ["a", "c"]


def test_merge_does_not_mutate_inputs(tree):
    before = repr(tree.platform), repr(tree.device)
    merge_spec(tree.platform, tree.device)
    assert (repr(tree.platform), repr(tree.device)) == before


def test_unknown_extends_is_a_spec_error(tree):
    tree.device["extends"] = "nope"
    tree.write()
    with pytest.raises(SpecError, match="unknown platform 'nope'"):
        load_spec(device_path("dev-01", tree.root), tree.root)


def test_platform_loads_as_is(tree):
    tree.write()
    assert load_spec(tree.platform_path)["kind"] == "platform"
