"""Validator tests: the reference platform, a clean tiny tree, and one failing fixture per rule."""

from __future__ import annotations

import pytest
from conftest import SRC, fld, pkt

from moq1.spec import find_root
from moq1.spec.validate import WELLNESS_FORBIDDEN, validate_all, validate_path


def run(tree, which="platform"):
    tree.write()
    path = tree.platform_path if which == "platform" else tree.device_path
    return validate_path(path, tree.root)


def one(issues, location, *words):
    """Exactly one issue, at this location, whose message holds all the words."""
    assert len(issues) == 1, [str(i) for i in issues]
    issue = issues[0]
    assert location in issue.location, issue.location
    for w in words:
        assert w in issue.message, issue.message
    return issue


# ---- clean trees -----


def test_reference_platform_has_no_unexpected_issues():
    root = find_root()
    issues = validate_path(root / "platforms" / "qc-wireless" / "platform.yaml", root)
    assert issues == []


def test_tiny_tree_is_clean(tree):
    tree.write()
    results = validate_all(tree.root)
    assert set(results) == {tree.platform_path, tree.device_path}
    assert all(issues == [] for issues in results.values()), results


def test_device_overrides_and_removes_still_validate(tree):
    tree.device["remove"] = {"commands": ["history"]}
    tree.device["commands"].append(
        {**tree.cmd("ping"), "summary": "Override: read the level again."}
    )
    assert run(tree, "device") == []


# ---- schema: confidence and source -----


def test_missing_confidence_is_reported_where_it_is(tree):
    del tree.cmd("ping")["response"]["fields"][0]["confidence"]
    issue = one(run(tree), "commands[0] (ping).response.fields[0] (level)", "missing required key")
    assert "confidence" in issue.message and "verified" in issue.message


def test_missing_source(tree):
    del tree.platform["gatt"]["services"][0]["source"]
    one(run(tree), "gatt.services[0] (uart)", "missing required key", "source")


def test_bad_confidence_value(tree):
    tree.cmd("ping")["confidence"] = "certain"
    one(run(tree), "commands[0] (ping).confidence", "'certain'", "verified, community")


def test_unknown_source_key(tree):
    tree.cmd("ping")["source"] = ["community-src", "nowhere"]
    one(run(tree), "commands[0] (ping).source[1]", "unknown source key 'nowhere'", "community-src")


def test_verified_needs_a_verification_source(tree):
    tree.cmd("ping")["confidence"] = "verified"
    one(run(tree), "commands[0] (ping).confidence", "verified", "verification")


def test_verified_with_a_verification_source_is_fine(tree):
    tree.cmd("ping")["confidence"] = "verified"
    tree.cmd("ping")["source"] = ["community-src", "verify-src"]
    assert run(tree) == []


def test_unknown_key_lists_allowed_keys(tree):
    tree.cmd("ping")["colour"] = "red"
    one(run(tree), "commands[0] (ping)", "unknown key 'colour'", "allowed keys")


def test_wrong_type_is_plain_english(tree):
    tree.cmd("ping")["id"] = "three"
    one(run(tree), "commands[0] (ping).id", "expected a whole number but found text")


def test_enum_field_needs_values(tree):
    del tree.cmd("setup")["request"]["fields"][0]["values"]
    one(run(tree), "request.fields[0] (mode)", "missing required key 'values'")


def test_array_needs_count(tree):
    tree.cmd("ping")["response"]["fields"].append(fld("series", 2, "array", item="u8"))
    one(run(tree), "response.fields[1] (series)", "count")


def test_response_needs_one_form(tree):
    tree.cmd("ping")["response"] = {"confidence": "community", "source": SRC}
    one(run(tree), "commands[0] (ping).response", "none, stream, fields, packets")


def test_packet_match_form(tree):
    tree.cmd("history")["response"]["packets"][0]["match"] = {"offset": 1}
    one(run(tree), "packets[0] (header).match", "{offset, equals}")


# ---- rule 2: uniqueness -----


def test_duplicate_command_name(tree):
    tree.platform["commands"].append(dict(tree.cmd("ping")))
    issues = run(tree)
    issue = next(i for i in issues if "duplicate name" in i.message)
    assert "commands[5] (ping)" in issue.location
    assert "'ping'" in issue.message and "commands[0]" in issue.message
    assert "unique" in issue.message


def test_duplicate_id_and_subcommand(tree):
    tree.platform["commands"].append({**tree.cmd("ping"), "name": "ping_again"})
    one(run(tree), "commands[5] (ping_again)", "id 0x01", "already used by 'ping'")


def test_same_id_with_different_subcommands_is_fine(tree):
    a = {**tree.cmd("ping"), "name": "ping_a", "subcommand": {"offset": 2, "value": 1}}
    b = {**tree.cmd("ping"), "name": "ping_b", "subcommand": {"offset": 2, "value": 2}}
    a["examples"] = [{"name": "a", "request": pkt(0x01, 0, 1), "response": [pkt(0x01, 5, 1)]}]
    b["examples"] = [{"name": "b", "request": pkt(0x01, 0, 2), "response": [pkt(0x01, 5, 2)]}]
    tree.platform["commands"] += [a, b]
    tree.platform["commands"].remove(tree.cmd("ping"))
    assert run(tree) == []


def test_device_command_clashing_with_inherited_id(tree):
    tree.device["commands"][0]["id"] = 0x01
    tree.device["commands"][0]["examples"][0]["request"] = pkt(0x01)
    one(run(tree, "device"), "(flash)", "id 0x01", "already used by 'ping'")


# ---- rule 3: fields -----


def test_overlapping_fields(tree):
    tree.cmd("setup")["request"]["fields"][3]["offset"] = 3  # count (u16) now sits on minute
    issue = next(i for i in run(tree) if "overlaps" in i.message)  # the example may also complain
    assert "request.fields[3] (count)" in issue.location
    assert "overlaps field 'minute'" in issue.message and "bytes" in issue.message


def test_field_beyond_the_payload(tree):
    tree.cmd("ping")["response"]["fields"].append(fld("late", 7, "u8"))  # byte 7 is the checksum
    one(run(tree), "response.fields[1] (late)", "outside the payload", "bytes 1..6")


def test_field_wider_than_remaining_payload(tree):
    tree.cmd("ping")["response"]["fields"].append(fld("wide", 6, "u16"))
    one(run(tree), "response.fields[1] (wide)", "outside the payload")


def test_range_wider_than_the_type(tree):
    tree.cmd("ping")["response"]["fields"][0]["range"] = [0, 300]
    one(run(tree), "response.fields[0] (level).range", "wider than", "u8", "0..255")


def test_const_must_fit_type(tree):
    tree.cmd("setup")["request"]["fields"][1]["const"] = 300
    issue = next(i for i in run(tree) if "does not fit" in i.message)
    assert "fields[1] (magic).const" in issue.location and "type u8" in issue.message


# ---- rule 4: examples -----


def test_example_with_bad_checksum(tree):
    good = pkt(0x01, 0x40)
    tree.cmd("ping")["examples"][0]["response"] = [good[:-2] + "00"]
    issue = one(run(tree), "examples[0] (level 64).response[0]", "checksum", "0x41")
    assert "0x00" in issue.message and "offset 7" in issue.message


def test_example_with_wrong_length(tree):
    tree.cmd("ping")["examples"][0]["request"] = "01 00 00 00 00 00 01"
    one(run(tree), "examples[0] (level 64).request", "7 bytes", "8 bytes")


def test_example_with_wrong_command_byte(tree):
    tree.cmd("ping")["examples"][0]["response"] = [pkt(0x02, 0x40)]
    one(run(tree), "response[0]", "command byte", "0x02", "0x01")


def test_example_enum_value_not_in_values(tree):
    tree.cmd("setup")["examples"][0]["request"] = pkt(0x02, 0x09, 0x05, 0x45, 0xE8, 0x03)
    one(run(tree), "examples[0] (slow).request", "'mode'", "value 9", "1=fast, 2=slow")


def test_example_const_mismatch(tree):
    tree.cmd("setup")["examples"][0]["request"] = pkt(0x02, 0x01, 0x06, 0x45, 0xE8, 0x03)
    one(run(tree), "examples[0] (slow).request", "'magic'", "always 5")


def test_example_out_of_range(tree):
    tree.cmd("ping")["examples"][0]["response"] = [pkt(0x01, 101)]
    one(run(tree), "response[0]", "'level'", "outside the range 0..100")


def test_example_bcd_digits(tree):
    tree.cmd("setup")["examples"][0]["request"] = pkt(0x02, 0x01, 0x05, 0x4A, 0xE8, 0x03)
    one(run(tree), "examples[0] (slow).request", "'minute'", "not valid BCD")


def test_example_bcd_value_is_decoded_for_range(tree):
    tree.cmd("setup")["examples"][0]["request"] = pkt(0x02, 0x01, 0x05, 0x75, 0xE8, 0x03)
    one(run(tree), "examples[0] (slow).request", "value 75", "0..59")


def test_example_multibyte_uses_framing_byte_order(tree):
    # 0x03E8 little endian is 1000 (in range); big endian reading would be 59395
    assert run(tree) == []
    tree.cmd("setup")["examples"][0]["request"] = pkt(0x02, 0x01, 0x05, 0x45, 0x03, 0xE8)
    one(run(tree), "examples[0] (slow).request", "'count'", "value 59395")


def test_multi_packet_example_picks_kind_by_match(tree):
    tree.cmd("history")["examples"][0]["response"] = [pkt(0x03, 0xF0, 0x02), pkt(0x03, 0x0B)]
    one(run(tree), "response[1]", "'value'", "value 11", "0..10")


def test_packet_command_needs_an_example(tree):
    del tree.cmd("ping")["examples"]
    one(run(tree), "commands[0] (ping)", "no examples")


def test_example_response_for_a_command_without_answer(tree):
    tree.cmd("setup")["examples"][0]["response"] = [pkt(0x02)]
    one(run(tree), "examples[0] (slow).response[0]", "no answer")


def test_length_prefixed_example_checks_magic_id_and_length(tree):
    tree.cmd("big")["examples"][0]["response"] = ["BD 06 03 00 AA BB CC"]
    issues = run(tree)
    messages = " | ".join(i.message for i in issues)
    assert "magic 0xBC" in messages and "data id is 0x06" in messages
    tree.cmd("big")["examples"][0]["response"] = ["BC 05 05 00 AA BB CC"]
    one(run(tree), "response[0]", "length field 'length' says 5", "is 3 bytes")


def test_length_prefixed_unknown_checksum_is_skipped(tree):
    assert run(tree) == []  # the 'big' example has no checksum byte at all


# ---- rule 5: folders and extends -----


def test_device_id_must_match_folder(tree):
    tree.device["id"] = "other-id"
    one(run(tree, "device"), "id", "'other-id'", "'dev-01'")


def test_device_category_must_match_folder(tree):
    tree.device["category"] = "ring"
    one(run(tree, "device"), "category", "'ring'", "'band'")


def test_platform_id_must_match_folder(tree):
    tree.platform["id"] = "tq"
    tree.write()
    issues = validate_path(tree.root / "platforms" / "tp" / "platform.yaml", tree.root)
    one(issues, "id", "'tq'", "'tp'")


def test_unknown_extends(tree):
    tree.device["extends"] = "nope"
    issue = one(run(tree, "device"), "extends", "unknown platform 'nope'")
    assert "tp" in issue.message  # lists the platforms that do exist


def test_device_missing_required_keys(tree):
    del tree.device["maker"]
    one(run(tree, "device"), "(top level)", "missing required key 'maker'")


def test_platform_forbids_device_keys(tree):
    tree.platform["maker"] = "maker-a"
    one(run(tree), "maker", "not allowed")


def test_device_with_a_broken_platform_points_at_the_platform(tree):
    tree.cmd("ping")["confidence"] = "certain"
    issue = one(run(tree, "device"), "extends", "platform 'tp'", "1 issue")
    assert "confidence" in issue.message


def test_invalid_yaml_is_an_issue_not_a_crash(tree):
    tree.write()
    tree.platform_path.write_text("id: [unclosed\n", encoding="utf-8")
    issues = validate_path(tree.platform_path, tree.root)
    assert len(issues) == 1 and "invalid YAML" in issues[0].message


# ---- references -----


def test_framing_must_point_at_a_write_characteristic(tree):
    tree.platform["framings"]["small"]["write"] = "uart.notify"
    one(run(tree), "framings.small.write", "role 'notify'", "needs role 'write'")


def test_gatt_read_needs_a_readable_characteristic(tree):
    tree.cmd("firmware")["characteristic"] = "uart.write"
    one(run(tree), "(firmware).characteristic", "not a readable characteristic")


# ---- rule 6: wellness only -----


def test_forbidden_command_name(tree):
    tree.cmd("ping")["name"] = "blood_pressure"
    one(run(tree), "commands[0] (blood_pressure).name", "blood pressure", "wellness only")


def test_forbidden_enum_value_in_spaced_form(tree):
    tree.cmd("setup")["request"]["fields"][0]["values"][3] = "Blood Glucose"
    one(run(tree), "request.fields[0] (mode).values.3", "wellness only")


def test_forbidden_flag_bit_and_packet_kind(tree):
    tree.cmd("ping")["response"]["fields"].append(
        fld("status", 2, "flags", bits={0: "blood_sugar_high"})
    )
    one(run(tree), "response.fields[1] (status).bits.0", "wellness only")
    tree.cmd("ping")["response"]["fields"].pop()
    tree.cmd("history")["response"]["packets"][1]["kind"] = "bloodpressure_item"
    one(run(tree), "packets[1] (bloodpressure_item).kind", "wellness only")


def test_forbidden_notification_name(tree):
    tree.platform["notifications"] = [
        {
            "name": "blood_glucose_report",
            "id": 0x70,
            "summary": "x",
            "direction": "device-to-app",
            "response": {"fields": [fld("v", 1, "u8")]},
            "examples": [{"name": "e", "response": [pkt(0x70, 1)]}],
            "confidence": "community",
            "source": SRC,
        }
    ]
    one(run(tree), "notifications[0] (blood_glucose_report).name", "wellness only")


@pytest.mark.parametrize(
    "text",
    [
        "blood_pressure",
        "blood pressure",
        "Blood-Glucose",
        "bloodSugar",
        "systolic",
        "glucose_level",
    ],
)
def test_wellness_regex_catches_forms(text):
    assert WELLNESS_FORBIDDEN.search(text)


@pytest.mark.parametrize("text", ["heart_rate", "spo2", "battery", "bpm", "hrv", "blood_oxygen"])
def test_wellness_regex_allows_wellness_names(text):
    assert not WELLNESS_FORBIDDEN.search(text)


# ---- readability -----


def test_messages_are_one_readable_line(tree):
    tree.cmd("ping")["confidence"] = "certain"
    tree.cmd("ping")["response"]["fields"][0]["range"] = "wide"
    for issue in run(tree):
        assert "\n" not in issue.message and len(issue.message) < 200
        assert "{" not in issue.message or "{offset" in issue.message
        assert "jsonschema" not in issue.message
