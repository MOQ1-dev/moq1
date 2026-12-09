# twin/mcp (import: `moq1.mcp`)

the MCP server behind `moq1 mcp band-qc-01 --target twin|real`. hand-rolled JSON-RPC over stdio,
standard library only. user guide: [docs/agents/mcp.md](../../docs/agents/mcp.md).

| file | what |
|---|---|
| `protocol.py` | JSON-RPC 2.0 loop, one JSON message per line. takes a reader and a writer, so tests run it in-process. |
| `tools.py` | the eleven tools: JSON schemas, argument checks, dispatch. |
| `targets.py` | `LocalTwinTarget` (embedded twin, also served on a port), `RemoteTwinTarget` (attach to a running `moq1 twin`), `RealTarget` (`moq1.device.session`). |
| `cli.py` | `run(args)`: picks the target, wires stdin and stdout. stdout is protocol only; logs go to stderr. |

tests: `tests/test_mcp_protocol.py` (in-process), `tests/test_mcp_session.py` (subprocess, twin),
`tests/test_mcp_real.py` (subprocess, real target through the loopback client).
