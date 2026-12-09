"""The MCP server on the real target, through the loopback client (``--sim``): same session as
the twin test, but the twin-only tools must refuse. Never touches Bluetooth."""

from __future__ import annotations

from mcp_helpers import McpProc, scripted_session


def test_scripted_session_on_the_real_target_with_loopback(tmp_path):
    mcp = McpProc(["band-qc-01", "--target", "real", "--sim"], tmp_path / "err.txt")
    try:
        scripted_session(mcp, expect_twin_tools=False)
        state, _ = mcp.call("get_state")
        assert state["target"] == "real"
        assert state["simulated"] is True
        assert state["connected"] is True
    finally:
        code = mcp.close()
    assert code == 0, mcp.stderr_text()
