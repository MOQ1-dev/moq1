# any other language: python, go, rust, .net, java and the rest

the protocol is data, not code: every command id, packet layout, checksum and UUID is in
`device.yaml` (merged with its platform file). so any language can implement it, and your agent can
do the port. python can skip the port and use the codec that the twin itself uses.

read [README.md](README.md) first for the routes and the confidence caveat. everything the twin
returns is simulated, and only a few commands are verified on a real band and ring so far.

## where to read the protocol

| what | where |
|---|---|
| dense text for agents | `devices/band/band-qc-01/protocol.txt` |
| readable version | `devices/band/band-qc-01/protocol.md` |
| one page per command | `devices/band/band-qc-01/commands/*.md` |
| the truth (data) | `devices/band/band-qc-01/device.yaml` + `platforms/qc-wireless/platform.yaml`; `uv run moq1 validate` checks them |
| the merged specs as plain data | `sdk/ts/src/generated/specs.ts` |
| where each fact came from | `devices/band/band-qc-01/SOURCES.md` |

the `protocol.*` and `commands/*` files are generated: change the spec, never those files. every
field has a `confidence`. say in your code or output when you depend on one below `verified`, which
today is every one.

## python: use the codec, no port needed

`moq1.spec.load_device` loads and merges the spec; `moq1.core.Codec` encodes and decodes with it.
install the checkout into your environment (`uv add --editable /path/to/moq1` or `pip install -e
/path/to/moq1`) or run with `uv run --directory /path/to/moq1`. the commands read specs from the
checkout (`$MOQ1_ROOT`, else the current directory or a parent). this example has been run against a
live twin (`uv run moq1 twin band-qc-01 --port 4262`):

```python
import asyncio
import json

from moq1.core import Codec
from moq1.spec import load_device
from websockets.asyncio.client import connect

codec = Codec(load_device("band-qc-01"))
uart = next(s for s in codec.spec["gatt"]["services"] if s["name"] == "uart")
write = next(c["uuid"] for c in uart["characteristics"] if c["role"] == "write")
notify = next(c["uuid"] for c in uart["characteristics"] if c["role"] == "notify")


async def main() -> None:
    async with connect("ws://127.0.0.1:4242/ble") as ws:
        await ws.send(json.dumps({"op": "subscribe", "char": notify}))
        request = codec.encode_request("battery")  # bytes, checksum included
        await ws.send(json.dumps({"op": "write", "char": write, "hex": request.hex(" ")}))
        while True:
            msg = json.loads(await asyncio.wait_for(ws.recv(), 3))
            if msg.get("op") == "notify":
                decoded = codec.decode(bytes.fromhex(msg["hex"]), direction="response")
                print(decoded.command, decoded.values, decoded.unknown_fields)
                break


asyncio.run(main())
```

- `Codec.decode` returns `command`, `kind`, `values`, `unknown_fields` (the spec entries with
  `unknown` confidence the packet relies on), `warnings` and the raw bytes.
- multi-packet answers (steps, heart-rate history) go through the assembler in
  `moq1.core` (`Assembler`, `assemble`); big-data answers (sleep, SpO2) arrive in notification-sized
  chunks that `moq1.core.reassemble(codec, chunks)` joins into whole messages (a streaming
  version is `codec.framings["big_data"].reassembler()`). their characteristic is the big-data
  notify one, so subscribe to that too. the assembler tests in `tests/` show usage.
- a browser-free client such as this one sends no `Origin` header, so the twin accepts it. the
  twin listens on loopback only.

## any other language: port from the spec

1. **parse the spec as data.** convert `device.yaml` and `platform.yaml` (merge rule: the device
   `extends` its platform and overrides only what differs) or take the already-merged JSON-shaped
   data from `sdk/ts/src/generated/specs.ts`. keep it as data in your project; do not copy command
   bytes into code.
2. **write a small generic interpreter**, not per-command code: fixed and length-prefixed framing,
   checksum chosen by the algorithm name in the spec, the field types, packet-kind matching, the
   multi-packet assembler and the big-data reassembler. the reference is
   [`sdk/ts/src/runtime/`](../../sdk/ts/src/runtime/) (about 800 lines) and the python original in
   `twin/core/codec.py` and `twin/core/assembler.py`.
3. **prove it with the conformance vectors.** `sdk/ts/src/generated/examples.ts` holds every spec
   example together with the values the python codec decodes from it. your decoder must produce the
   same values, your encoder the same bytes. when a vector fails, the port is wrong, not the spec.
4. **run it against the twin** (below) before any real band.
5. handle the unknowns: `unknown_fields` must reach whoever uses the data.

keep the rule from the typescript runtime: **no protocol constants in your interpreter**. a test
that fails when a hex literal or a UUID appears in the interpreter keeps you honest
(`sdk/ts/test/no-constants.test.ts` is the example).

## the twin endpoint

```sh
uv run moq1 twin band-qc-01      # panel http://127.0.0.1:4242/, bytes at ws://127.0.0.1:4242/ble
```

`ws://127.0.0.1:4242/ble` carries the exact BLE bytes as JSON frames (`write`, `read`, `subscribe`
in; `notify`, `read`, `link`, `subscribed`, `error` out), with the characteristic UUID from the spec
and the packet as hex. the full description, including the binary-frame shortcut for the UART
characteristic, link drops and MTU chunking, is in
[twin/transports/README.md](../../twin/transports/README.md).

## cross-check from the command line

the CLI uses the same codec and talks to a simulated band with `--sim`, with no bluetooth:

```sh
uv run moq1 device send battery --sim --json
uv run moq1 device send realtime_start data_type=heart_rate action=start --sim --json
uv run moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43 --json
```

compare your port's request bytes (`request_hex`) and decoded `values` with the JSON. never run
`moq1 device` without `--sim` unless you mean to use a real band over bluetooth. the output contract
is in [docs/cli.md](../cli.md).

## test with an agent

`uv run moq1 mcp band-qc-01 --target twin` gives an agent tools to send commands, inject faults and
read the packet log ([docs/agents/mcp.md](../agents/mcp.md)). use it to check what your port sends
on the wire (`get_packet_log`) and how it behaves on a dropped link.
