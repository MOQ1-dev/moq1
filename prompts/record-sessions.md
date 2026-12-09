# record sessions for the twin

## when to use

you want the twin to replay realistic sensor sessions (a workout, a night of sleep) instead of
only the three synthetic ones that ship with the repo. a recording is a JSON lines file the twin
can play back.

## the prompt

```text
read AGENTS.md first and follow it, then docs/real-device.md and
devices/band/band-qc-01/recordings/README.md. answer me in the language i write to you in; keep
code, commands and file names as they are.

goal: record a sensor session of <duration, e.g. 300 seconds> from <device id, e.g. band-qc-01>
and make the twin able to play it back.

rules:
- first run `uv run moq1 device record --help` (or the command with --json). if it answers
  "not implemented yet", stop and report that to me; do not improvise a recorder.
- rehearse first with --sim, which never touches bluetooth:
  `uv run moq1 device record --sim --duration 20 --out captures/recordings/rehearsal.jsonl`.
  a --sim recording comes from the twin, not from a body: its header says `simulated: true`.
  say so whenever you use it.
- only record from a real band if i have one and confirm it is charged and not connected to a
  phone app. real recordings are personal data (heart rate, sleep, steps): they stay in
  captures/ (gitignored) and are never committed, pasted into an issue or shared.
- only the existing synthetic files under devices/<category>/<id>/recordings/ are committed. if
  i want a new committed recording, generate it with the repo's generator
  (tools/gen_recordings.py) so it is marked synthetic with a seed, or ask me.
- format: line 1 is a header, every other line a sample, wellness keys only (heart_rate, hrv,
  spo2, steps, calories, distance, worn, sleep_stage). no blood pressure, no blood glucose.
- never invent protocol bytes or sensor values for a file that claims to be real.

show me how to play the file in the twin, then verify it.
```

## what the agent will do

- run `uv run moq1 device record --sim --duration <seconds> --out <file>` to rehearse, or without
  `--sim` for a real unit (after you confirm).
- open the JSONL and check the header (`type`, `device`, `synthetic`, `session`, `interval_s`)
  and the sample lines (`t` plus wellness values).
- tell you which recordings are synthetic and which are real, and keep real ones out of git.
- show you how to play a recording: `play_recording` through MCP, or the twin panel, using the
  names listed in `get_state`.

## how to check it worked against the twin

1. the file exists where `--out` said, or under `captures/recordings/` by default.
   `git status` must not list it: `captures/` is gitignored.
2. `uv run moq1 device record --sim --duration 10 --json` returns a summary with `samples` and
   `duration_s` and a `simulated: true` flag.
3. start the twin (`uvx --from . moq1 twin band-qc-01`, panel at http://localhost:4242), then in
   MCP call `get_state` (lists playable recordings) and `play_recording` with the name. call
   `get_state` again: heart rate should follow the recording. `play_recording` with `name: null`
   stops it.
4. `get_packet_log` shows the notifications the playback produced;
   `uv run moq1 decode <hex>` explains any packet in it.
5. header sanity: a real recording says `synthetic: false` and `simulated: false`. one made
   with `--sim` says `simulated: true`; one made by the generator says `synthetic: true`.
