# recordings

sensor sessions as JSONL, played back by the twin (`moq1.core.recordings.RecordingPlayer`).

**all three files here are synthetic.** they were produced by `tools/gen_recordings.py` from a
fixed seed (same seed, same bytes). they are not captures from a real band and say nothing about
real sensor behaviour. real sessions come from `moq1 device record`; they are personal data and
stay in `captures/recordings/` (gitignored), not here.

| file | session | length | interval |
|---|---|---|---|
| `resting.jsonl` | `resting` | 30 min | 5 s |
| `workout.jsonl` | `workout` (warm-up, peak with intervals, cool-down) | 45 min | 5 s |
| `sleep-night.jsonl` | `sleep-night` (stage cycles, wake at the end) | 8 h | 60 s |

## format

line 1 is a header: `{"type", "device", "synthetic", "session", "interval_s", "seed"}`.
every other line is a sample: `t` (seconds from the start), `heart_rate` (bpm), `hrv` (ms),
`spo2` (percent), `steps`, `calories` (kcal) and `distance` (m) as cumulative totals for the
session, `worn` (bool) and `sleep_stage` (`light`, `deep`, `rem`, `awake` or `null`).
wellness metrics only; the loader rejects any other key. a header written by
`moq1 device record` also has `"simulated"` (true when the data came from the twin); the loader
accepts that one optional key.

regenerate with `uv run python tools/gen_recordings.py` (or `--check` to verify).
