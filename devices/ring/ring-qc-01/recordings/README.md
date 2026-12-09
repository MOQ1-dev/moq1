# recordings

sensor sessions as JSONL, played back by the twin (`moq1.core.recordings.RecordingPlayer`).

**the file here is synthetic.** it was produced by `tools/gen_recordings.py` from a fixed seed
(same seed, same bytes). it is not a capture from a real ring and says nothing about real sensor
behaviour. real sessions will come later from `moq1 device record`.

| file | session | length | interval |
|---|---|---|---|
| `resting.jsonl` | `resting` | 30 min | 5 s |

the format is the same as the band's: see [the band's recordings README](../../../band/band-qc-01/recordings/README.md).
skin temperature is not a recording key, so a recording does not drive it; the twin's skin
temperature comes from the twin's ring profile.

play it with the twin's `play` control (panel, control channel or the MCP `play_recording` tool). regenerate with
`uv run python tools/gen_recordings.py` (or `--check` to verify).
