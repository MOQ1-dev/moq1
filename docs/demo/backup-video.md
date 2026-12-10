# backup video

a 60 to 90 second screen recording of the [demo](script.md), recorded the day before as the
fallback if the live demo cannot run. it shows only the twin, so it is true on any machine.

## shot list

total about 85 seconds.

| shot | seconds | on screen | caption or voiceover |
|---|---|---|---|
| 1 | 0 to 8 | the moq1.dev front door types its three commands; press ENTER, the github org page opens at the manual's "start here" | "MOQ: 1. the protocol, a twin, and one real unit." |
| 2 | 8 to 20 | terminal: `uv run moq1 demo` prints the devices and steps; then the band panel with values moving. | "one command starts the device twin. simulated, no hardware." |
| 3 | 20 to 40 | agent window: the request "build me a white-label workout app for a gym chain on this band." the agent works (sped up); the app opens at `?brand=gym-chain`. | "any agent follows the repo rules and builds against the twin." |
| 4 | 40 to 52 | panel: drag the heart-rate slider; the app's heart rate follows. | "move a value, the app reacts." |
| 5 | 52 to 66 | agent calls `inject_fault` `low_battery`, then `disconnect`; the app shows the banner, then reconnects. | "low battery and a dropped link: tested tonight, not in the field." |
| 6 | 66 to 76 | the ring's device page and its panel on port 4243 (leave out if there is no ring). | "a second device on the same platform." |
| 7 | 76 to 85 | `ORDERING.md`: one unit, pilot, production. end card "MOQ: 1." | "one unit, a pilot, production. same factory, same code." |

without the ring, drop shot 6 and give its time to shot 3.

## recording settings

- resolution 1920 x 1080, 30 frames per second, a single display.
- browser zoom and terminal font large enough to read at phone size.
- highlight the mouse pointer and show clicks; hide the dock and menu bar clock if possible.
- no personal data on screen: clean browser profile or private window, no bookmarks bar, a short
  shell prompt, no account names or file paths outside the repository.
- notifications off (do not disturb) before pressing record.
- record from a fresh `uv run moq1 demo` so the numbers match the script; run the
  [checklist](checklist.md) first.
- captions burned in (the video may play without sound); voiceover optional.
- save the file outside the repository. videos are not committed.
