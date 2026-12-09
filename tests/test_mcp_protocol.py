"""MCP server, in-process: JSON-RPC framing, tool listing, errors, and the tools on an embedded
twin. No subprocess and no network (the twin is not served)."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from moq1.mcp.protocol import McpServer
from moq1.mcp.targets import LocalTwinTarget, Target, TargetError
from moq1.mcp.tools import ArgError, Toolbox, validate_args
from moq1.spec import load_device

TOOLS = {
    "get_state",
    "set_value",
    "inject_fault",
    "play_recording",
    "send_command",
    "get_packet_log",
    "explain_packet",
    "list_commands",
    "get_command_doc",
    "compliance_checklist",
    "studio_config",
}


def talk(messages: list[Any], target_factory=None) -> list[dict[str, Any]]:
    """Feed messages (dicts, or raw strings) to a server and return every reply."""

    async def main() -> list[dict[str, Any]]:
        spec = load_device("band-qc-01")
        target = target_factory(spec) if target_factory else LocalTwinTarget(spec, port=None)
        await target.start()
        try:
            server = McpServer(Toolbox(target, spec), "test instructions", version="9.9.9")
            lines = iter(m if isinstance(m, str) else json.dumps(m) for m in messages)

            async def read() -> str | None:
                return next(lines, None)

            out: list[str] = []
            await server.serve(read, out.append)
            return [json.loads(x) for x in out]
        finally:
            await target.close()

    return asyncio.run(main())


def call(name: str, arguments: dict[str, Any] | None = None, msg_id: int = 1) -> dict[str, Any]:
    params: dict[str, Any] = {"name": name}
    if arguments is not None:
        params["arguments"] = arguments
    return {"jsonrpc": "2.0", "id": msg_id, "method": "tools/call", "params": params}


def tool(name: str, arguments: dict[str, Any] | None = None) -> tuple[dict[str, Any], bool]:
    (reply,) = talk([call(name, arguments)])
    result = reply["result"]
    payload = json.loads(result["content"][0]["text"])
    assert payload == result["structuredContent"]
    return payload, result["isError"]


# --- protocol


@pytest.mark.parametrize("asked", ["2025-06-18", "2025-03-26", "2024-11-05"])
def test_initialize_echoes_a_supported_version(asked):
    msg = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": asked}}
    (reply,) = talk([msg])
    result = reply["result"]
    assert reply["id"] == 1
    assert result["protocolVersion"] == asked
    assert result["capabilities"] == {"tools": {"listChanged": False}}
    assert result["serverInfo"] == {"name": "moq1", "version": "9.9.9"}
    assert result["instructions"] == "test instructions"


def test_initialize_unknown_version_falls_back_to_latest():
    msg = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "1999"}}
    (reply,) = talk([msg])
    assert reply["result"]["protocolVersion"] == "2025-06-18"


def test_tools_list_has_exactly_the_eleven_tools():
    (reply,) = talk([{"jsonrpc": "2.0", "id": 7, "method": "tools/list"}])
    tools = reply["result"]["tools"]
    assert {t["name"] for t in tools} == TOOLS
    assert len(tools) == 11
    for t in tools:
        assert t["description"]
        assert t["inputSchema"]["type"] == "object"
    faults = next(t for t in tools if t["name"] == "inject_fault")["inputSchema"]
    assert "disconnect" in faults["properties"]["name"]["enum"]


def test_ping():
    (reply,) = talk([{"jsonrpc": "2.0", "id": "p", "method": "ping"}])
    assert reply == {"jsonrpc": "2.0", "id": "p", "result": {}}


def test_unknown_method():
    (reply,) = talk([{"jsonrpc": "2.0", "id": 3, "method": "no/such"}])
    assert reply["error"]["code"] == -32601
    assert reply["id"] == 3


def test_bad_json_is_a_parse_error_and_the_server_carries_on():
    replies = talk(["{not json", {"jsonrpc": "2.0", "id": 2, "method": "ping"}])
    assert replies[0]["error"]["code"] == -32700
    assert replies[0]["id"] is None
    assert replies[1]["result"] == {}


def test_nan_is_refused():
    (reply,) = talk(['{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":NaN}}'])
    assert reply["error"]["code"] == -32700


def test_a_reply_that_cannot_be_encoded_becomes_an_internal_error():
    class Nan:
        def list_tools(self):
            return []

        async def call_tool(self, name, arguments):
            return {"ok": True, "x": float("nan")}, False

    async def main():
        server = McpServer(Nan(), "i")
        line = '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"t"}}'
        return await server.handle_line(line)

    reply = json.loads(asyncio.run(main()))
    assert reply["id"] == 4
    assert reply["error"]["code"] == -32603


def test_a_non_object_message_is_an_invalid_request():
    (reply,) = talk(["[1, 2]"])
    assert reply["error"]["code"] == -32600


def test_notifications_get_no_reply():
    replies = talk(
        [
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "method": "no/such"},  # unknown, but a notification
            {"jsonrpc": "2.0", "method": "ping"},
            {"jsonrpc": "2.0", "id": 9, "method": "ping"},
        ]
    )
    assert [r["id"] for r in replies] == [9]


def test_unknown_tool_and_missing_name_are_invalid_params():
    r1, r2 = talk(
        [
            call("no_such_tool", {}, 1),
            {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {}},
        ]
    )
    assert r1["error"]["code"] == -32602
    assert r2["error"]["code"] == -32602


def test_arguments_must_be_an_object():
    (reply,) = talk([call("get_state", None) | {"params": {"name": "get_state", "arguments": [1]}}])
    assert reply["error"]["code"] == -32602


def test_tool_errors_are_is_error_results():
    payload, is_error = tool("set_value", {"field": "nonsense", "value": 1})
    assert is_error is True
    assert payload["ok"] is False
    assert "nonsense" in payload["error"]
    assert payload["target"] == "twin"
    assert payload["simulated"] is True


def test_host_errors_become_tool_errors():
    payload, is_error = tool("set_value", {"field": "battery", "value": 500})
    assert is_error and "battery" in payload["error"]
    payload, is_error = tool("inject_fault", {"name": "mtu"})  # needs a mtu parameter
    assert is_error and "mtu" in payload["error"]
    payload, is_error = tool("play_recording", {"name": "no_such_recording"})
    assert is_error and "unknown recording" in payload["error"]


def test_validate_args_fills_defaults_and_rejects_bad_types():
    schema = {
        "type": "object",
        "properties": {
            "n": {"type": "integer", "minimum": 1, "default": 5},
            "s": {"type": "string"},
        },
        "required": ["s"],
    }
    assert validate_args(schema, {"s": "x"}) == {"n": 5, "s": "x"}
    for bad in ({}, {"s": 1}, {"s": "x", "n": True}, {"s": "x", "n": 0}, {"s": "x", "z": 1}):
        with pytest.raises(ArgError):
            validate_args(schema, bad)


# --- tools on an embedded twin


def test_every_result_says_target_and_simulated():
    payload, is_error = tool("get_state")
    assert not is_error
    assert payload["ok"] is True
    assert payload["target"] == "twin"
    assert payload["simulated"] is True
    assert payload["link_up"] is True
    assert payload["mode"] == "embedded"
    assert "type" not in payload
    assert "recordings" in payload


def test_set_value_changes_the_state():
    replies = talk(
        [
            call("set_value", {"field": "heart_rate", "value": 133}, 1),
            call("get_state", {}, 2),
        ]
    )
    by_id = {r["id"]: r["result"]["structuredContent"] for r in replies}
    assert by_id[1]["value"] == 133
    assert by_id[2]["heart_rate"] == 133


def test_send_command_battery_decodes_the_answer():
    payload, is_error = tool("send_command", {"command": "battery"})
    assert not is_error
    assert payload["complete"] is True
    assert payload["answer_shape"] == "single"
    (answer,) = payload["answers"]
    assert answer["command"] == "battery"
    assert set(answer["values"]) == {"level", "charging"}
    assert payload["request_hex"].startswith("03 ")
    assert "unknown_fields" in answer


def test_send_command_with_raw_hex_matches_the_named_command():
    named, _ = tool("send_command", {"command": "battery"})
    raw, is_error = tool("send_command", {"hex": named["request_hex"]})
    assert not is_error
    assert raw["command"] == "battery"
    assert raw["answers"][0]["values"] == named["answers"][0]["values"]


def test_send_command_without_answer_returns_at_once():
    payload, is_error = tool("send_command", {"command": "blink", "wait_s": 5})
    assert not is_error
    assert payload["answer_shape"] == "none"
    assert payload["complete"] is True
    assert payload["answers"] == []


def test_send_command_multi_packet_history_is_assembled():
    # a day long ago has no data: the device answers with one no_data packet, a complete answer
    payload, is_error = tool(
        "send_command", {"command": "heart_rate_history", "values": {"day_start": 0}}
    )
    assert not is_error
    assert payload["answer_shape"] == "multi-packet"
    assert payload["complete"] is True
    assert payload["answers"][-1]["kind"] == "no_data"


def test_send_command_gatt_read():
    payload, is_error = tool("send_command", {"command": "firmware_version"})
    assert not is_error
    assert payload["answers"][0]["values"]["version"]
    assert payload["complete"] is True


def test_send_command_errors():
    for args in (
        {},
        {"command": "battery", "hex": "03"},
        {"command": "nope"},
        {"command": "realtime_start", "values": {"data_type": "bogus", "action": "start"}},
        {"hex": "zz"},
        {"command": "battery", "values": {"extra": 1}},
    ):
        payload, is_error = tool("send_command", args)
        assert is_error is True, args
        assert payload["ok"] is False


def test_write_while_link_is_down_reports_it():
    replies = talk(
        [
            call("inject_fault", {"name": "disconnect"}, 1),
            call("send_command", {"command": "battery", "wait_s": 0.2}, 2),
        ]
    )
    result = {r["id"]: r["result"]["structuredContent"] for r in replies}
    assert result[2]["complete"] is False
    assert result[2]["link_up"] is False
    assert "link is down" in result[2]["note"]


def test_packet_log_has_sequence_numbers_and_since():
    replies = talk(
        [
            call("send_command", {"command": "battery"}, 1),
            call("get_packet_log", {}, 2),
            call("get_packet_log", {"since": 1000}, 3),
        ]
    )
    log = replies[1]["result"]["structuredContent"]
    assert [r["dir"] for r in log["records"]] == ["write", "notify"]
    assert [r["seq"] for r in log["records"]] == [1, 2]
    assert log["latest_seq"] == 2
    assert log["records"][1]["command"] == "battery"
    assert replies[2]["result"]["structuredContent"]["records"] == []


def test_explain_packet_uses_the_shared_decoder():
    payload, is_error = tool(
        "explain_packet", {"hex": "03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43"}
    )
    assert not is_error
    assert payload["command"] == "battery"
    assert payload["values"]["level"] == 64
    payload, is_error = tool("explain_packet", {"hex": "12 34"})
    assert is_error and payload["error"]


def test_list_commands_covers_commands_and_notifications():
    payload, _ = tool("list_commands")
    names = {c["name"]: c for c in payload["commands"]}
    spec = load_device("band-qc-01")
    for c in spec["commands"]:
        assert c["name"] in names and names[c["name"]]["kind"] == "command"
    for n in spec["notifications"]:
        assert names[n["name"]]["kind"] == "notification"
    assert names["battery"]["answer"] == "single"
    assert names["blink"]["answer"] == "none"
    assert names["heart_rate_history"]["answer"] == "multi-packet"
    assert names["realtime_start"]["answer"] == "stream"
    fields = {f["name"]: f for f in names["realtime_start"]["request_fields"]}
    assert "heart_rate" in fields["data_type"]["values"]
    assert names["battery"]["confidence"] in ("verified", "community", "vendor-doc", "unknown")


def test_get_command_doc_returns_the_generated_page():
    payload, is_error = tool("get_command_doc", {"name": "battery"})
    assert not is_error
    assert payload["source"] == "generated doc"
    assert payload["text"].startswith("<!-- generated")
    payload, is_error = tool("get_command_doc", {"name": "../../etc/passwd"})
    assert is_error


def test_get_command_doc_falls_back_to_the_spec_entry(monkeypatch):
    from moq1.mcp import tools

    def missing(device_id):
        raise tools.SpecError("no such device dir")

    monkeypatch.setattr(tools, "device_path", missing)
    payload, is_error = tool("get_command_doc", {"name": "battery"})
    assert not is_error
    assert payload["source"] == "spec entry"
    assert "name: battery" in payload["text"]


# --- a target that is not the twin


class FakeReal(Target):
    kind = "real"
    simulated = False

    def describe(self) -> str:
        return "fake"

    async def get_state(self):
        return {"connected": True}

    async def set_value(self, field, value):
        raise TargetError("never reached")

    inject_fault = play_recording = send_command = get_packet_log = set_value


def test_twin_only_tools_refuse_on_the_real_target():
    replies = talk(
        [
            call("inject_fault", {"name": "disconnect"}, 1),
            call("set_value", {"field": "battery", "value": 5}, 2),
            call("play_recording", {"name": None}, 3),
            call("get_state", {}, 4),
        ],
        target_factory=lambda spec: FakeReal(),
    )
    results = {r["id"]: r["result"] for r in replies}
    for i in (1, 2, 3):
        assert results[i]["isError"] is True
        assert "only available on the twin target" in results[i]["structuredContent"]["error"]
        assert results[i]["structuredContent"]["target"] == "real"
        assert results[i]["structuredContent"]["simulated"] is False
    assert results[4]["isError"] is False
