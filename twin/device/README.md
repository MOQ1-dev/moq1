# twin/device (import: `moq1.device`)

the real-device bridge. one interface, two clients, one session on top.

- `ble.py`: `BleClient`, the small bluetooth LE interface (scan, connect, notify, write, read).
- `bleak_client.py`: the real client over the mac's bluetooth (`bleak`, imported lazily).
- `loopback.py`: the same interface backed by an in-process twin. `--sim` and tests use it;
  `.host` lets tests inject faults.
- `session.py`: `DeviceSession`. encodes requests from the spec, collects and decodes answers
  (multi-packet and big-data included), keeps `state` and a bounded `log`, and writes every
  packet to a JSONL capture.
- `cli.py`: the `moq1 device scan|connect|send|record|verify` handlers.
- `record.py`: `moq1 device record` (a live session to a JSONL recording).
- `verify.py`, `verify_report.py`: `moq1 device verify` checks, report and `verified:` block.
- `probes.py`: the open-question probes `verify` runs after its checks (report only).

nothing here knows a protocol byte; it all comes from the spec. user guide:
[docs/real-device.md](../../docs/real-device.md). output rules: [docs/cli.md](../../docs/cli.md).
