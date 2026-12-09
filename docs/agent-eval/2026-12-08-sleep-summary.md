# eval run 2026-12-08: "build me a sleep summary app for this band using the twin"

- clone: the repository in a clean temporary folder, nothing else on the path.
- agent: a fresh agent session that received only the request, the folder and the machine's
  shell policy, with no context from the session that launched it.
- **record:** the agent's own log plus its final report, not a raw transcript of a separate
  agent CLI session. see the [readme](README.md#runs).
- result: **pass**. a working app against a live twin, cross-checked with the CLI, tests green.
  that it read nothing outside the clone rests on its own log (every file it read is listed in
  step 1 and all are inside the clone).

the agent kept the log below while it worked. it is reproduced as written, in lowercase. paths are
relative to the clone.

---

## step 1: orient (read only)

read:
- `CLAUDE.md`/`AGENTS.md` (rules: never invent bytes, check confidence, use the twin, wellness only)
- `README.md`, `docs/start-here.md`, `docs/cli.md`, `docs/agents/mcp.md`, `sdk/README.md`
- `devices/band/band-qc-01/commands/sleep_history.md` (generated page for the command)
- `apps/whitelabel-web/README.md`, `apps/whitelabel-web/src/modules/sleep/index.ts`
- `twin/transports/README.md`, `twin/transports/websocket.py`, `twin/transports/runner.py`
- `twin/core/README.md`, `twin/core/__init__.py`, `twin/core/codec.py` (`Codec`, `Reassembler`,
  `LengthPrefixedFraming`), `twin/core/assembler.py` (`reassemble`), `twin/core/engine.py`
  (`sleep_history` handler), `twin/core/state.py` (seeded sleep nights), `twin/spec/__init__.py`
- `platforms/qc-wireless/platform.yaml` (framings `packet16`/`big_data`, `sleep_history` command)
- `pyproject.toml`, `tests/test_transports.py` (how tests spin up a twin on port 0)

findings:
- `sleep_history` = command `0xBC`, subcommand `0x27`, on the `big_data` framing (length-prefixed,
  6-byte header), written to `big_data.write`, answered on `big_data.notify` in mtu-sized chunks.
  confidence `community`; the request byte `payload` and the header `length`/`check` fields are
  `unknown`. nothing is `verified` on a real band.
- stage enum: 2=light, 3=deep, 4=rem, 5=awake (community). stage 1 unnamed (sources disagree).
- the twin serves GATT-over-websocket at `ws://127.0.0.1:4242/ble` (JSON ops write/read/subscribe).
- the whitelabel web app already has a "sleep" tab that lists nights; there was no focused
  sleep *summary* (totals, averages, efficiency, trends).

decision: build a small standalone python app `apps/sleep-summary/sleep_summary.py` that talks to
the running twin exactly like a real app would (bytes over `/ble`), with **zero protocol constants**:
every command id, UUID, framing and enum comes from the merged spec via `moq1.spec.load_device`
and `moq1.core.Codec`. why python: the repo's codec/reassembler are python and already the reference
the TS SDK mirrors; it is the shortest path to an app that can be verified end to end from a shell.
output: text summary, `--json` (follows the repo's `ok` convention), and `--html FILE` report.

## step 2: environment and twin

- `uv --directory <clone> sync` -> ok, venv created, 23 packages. note: installed
  version is `moq1==0.0.1`, while `docs/cli.md` shows `"version": "0.1.0"` in its examples.
- `uv --directory ... run moq1 twin band-qc-01 --port 4377 --json` (background) -> ready line
  `{"ok": true, "type": "ready", ..., "ble": "ws://127.0.0.1:4377/ble", "simulated": true}`.
  used a non-default port so as not to collide with anything already on 4242.
- problem: `ls` on the temporary folder via bash is blocked by this machine's sandbox; used glob and
  read instead.

## step 3: build the app

wrote `apps/sleep-summary/sleep_summary.py`:
- `load_device(id)` + `Codec(spec)`; framing, write/notify UUIDs from `codec.framing_of("sleep_history")`.
- `/ble`: wait for `link up`, `subscribe` to the big-data notify char, `write` the request
  (`codec.encode_request` fills the `const` payload byte), feed notifications into the spec's
  `Reassembler`, decode with `codec.decode(..., "response", framing=...)`.
- per night: bed/wake time (handles the spec rule "start > end means previous day"), in-bed
  minutes, stage minutes by spec name (unnamed stage values kept apart as `stage N`), asleep =
  light+deep+rem, efficiency, and a transparent 0-100 score (our own, documented as not from the band).
- across nights: averages, best/worst night. text, `--json`, `--html FILE`.
- exit codes mirror docs/cli.md: 0 ok, 2 bad usage/unknown device, 3 twin/link problem.

## step 4: first run

- `uv ... run python apps/sleep-summary/sleep_summary.py --url ws://127.0.0.1:4377/ble --html ...`
  -> worked first time: 7 nights, avg asleep 7h17m, efficiency 98 %, unknown fields
  `big_data.length, big_data.check` surfaced. score was saturated (99-100 for every night), so i
  made it stricter (8 h target, efficiency /100, deep+rem 50 %) to be more informative.
- `--json` run -> one JSON object, `ok: true`, 7 nights.

## step 5: independent cross-check

- `uv ... run moq1 device send sleep_history --sim --json --capture-dir captures` -> same 7 nights
  (e.g. night 0: start 1409 = 23:29, end 447 = 07:27; light 36+38+47+62+25+56 = 264 min, deep
  141) as my app reported. matches.
- that output listed `request_unknown_fields` including `sleep_history.request.payload`, which my
  app had not surfaced (it only listed the answer's). fixed: the app now also decodes its own
  request and merges the request's unknown fields.

## step 6: failure paths

- no twin on the port (`--url ws://127.0.0.1:4399/ble --json`) -> exit 3,
  `{"ok": false, "error": "cannot reach the twin ... Start it: moq1 twin band-qc-01"}`.
- `--device band-nope` -> exit 2, `unknown device id 'band-nope'`.

## step 7: tests

wrote `tests/test_sleep_summary_app.py` (serves a twin on port 0, as `tests/test_transports.py` does):
values match twin state; mtu 19 fault still reassembles; empty sleep log; midnight wrap + unnamed
stage 1 kept apart and not counted as sleep; CLI exit 3 with no twin; CLI text/JSON + HTML against
a live twin.
- `uv ... run pytest -q tests/test_sleep_summary_app.py` -> 7 passed.
- `ruff check` -> 3 x E501, fixed; `ruff format` reformatted 2 files.
- `uv ... run ruff check .` -> all passed; `ruff format --check .` -> 160 files formatted.
- `uv ... run pytest -q` (full suite) -> 713 passed, 2 skipped (npm not installed), 1 deselected.
- `tools/vendor_guard.py <new files>` -> ok. (running it with no args gives a usage error; it
  needs `--all`, `--staged`, `--range` or paths. AGENTS.md doesn't say how to run it by hand.)

## step 8: final run and cleanup

- final run against the live twin, HTML into `captures/sleep-report.html` (gitignored) -> 7
  nights, avg score 93, unknown fields `big_data.length, big_data.check,
  sleep_history.request.payload`.
- stopped the background twin.
- problem: an early run wrote `apps/sleep-summary/sleep-report.html`; the sandbox needed approval
  to `rm` it, so it is still there. it is a generated sample and should be deleted or gitignored.
- no commit (per instructions).

## doc gaps, errors and confusing bits

1. `sleep_history.md` example "one night 23:00 to 07:00" has stages totalling 220 min, while
   23:00 to 07:00 is 480 min. it's marked illustrative, but the numbers don't add up.
2. in the same page the request example shows `BC 27 01 00 FF 00 FF` (check field `FF 00`), but
   the codec/CLI actually sends `BC 27 01 00 00 00 FF` (check written as zero). the page also says
   the check is "shown as 00 00", which matches neither the request example nor what the codec
   sends.
3. `docs/cli.md` shows `"version": "0.1.0"`, but the installed package is `0.0.1`.
4. no guide for "build a non-browser app against the twin". `twin/transports/README.md` documents
   `/ble`, but nothing in `AGENTS.md`/`start-here.md` points to it or says that a python app can
   reuse `moq1.spec.load_device` + `moq1.core.Codec` + `framing.reassembler()`. i found this
   only by reading the source.
5. `docs/start-here.md` links to `agents/mcp.md` (relative to docs/, so ok), but it suggests a
   heart-rate example only; sleep has the extra big-data channel step (subscribe to
   `big_data.notify`, not `uart.notify`). this is only in the transports README.
6. AGENTS.md doesn't say how a *builder's* app should be organised: where apps go, and which of
   the repository's contributor rules apply to it.
7. the twin's seeded nights are all very "good" (97-99 % efficiency, 7+ h), so a summary has
   little variety to show. there is no `/control` way to set or add a sleep night: `set` fields
   don't include sleep, and only the `sleep-night` recording changes it.

---

## final report (the agent's own summary)

built `apps/sleep-summary/sleep_summary.py`, a small python app (with README) that connects to
the twin's BLE-over-websocket endpoint, sends the band's `sleep_history` request exactly as a real
app would, reassembles the multi-packet answer and summarises it: per night bed/wake time, time
asleep, light/deep/rem/awake minutes, efficiency and a documented 0-100 score (an indicator of
its own, not from the band); across nights averages and best/worst night. output as text,
`--json` or `--html FILE`. zero protocol constants in the app: every byte, UUID and stage name
comes from the spec through `moq1.spec` and `moq1.core.Codec`. it states that the data is
simulated, that nothing is verified on a real band, and lists the `unknown` spec fields it relies
on.

verified with a live twin (7 nights, average 7h17m asleep, 98 % efficiency, score 93), cross-
checked against `moq1 device send sleep_history --sim --json` (same nights and minutes), failure
paths (no twin: exit 3; unknown device: exit 2), 7 new tests against a live twin, full suite 713
passed, ruff clean, vendor guard ok on the new files.

most useful files: `twin/transports/README.md`, `devices/band/band-qc-01/commands/sleep_history.md`,
`platforms/qc-wireless/platform.yaml`, `twin/core/codec.py`, `tests/test_transports.py`.
