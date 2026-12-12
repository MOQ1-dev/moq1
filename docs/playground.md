# the playground

the playground is one web page, [moq1.dev/playground](https://moq1.dev/playground/): a device twin
and an app side by side in your browser. nothing to install, no account, nothing sent anywhere.
everything you see there is **simulated**: the twin speaks the same bytes as the real band or ring,
but no value on the page is measured. wellness readings only; every score is an estimate, not
medical.

new to MOQ1? read [start here](start-here.md) first, and [the manual](https://github.com/MOQ1-dev/manual)
for the whole road from an idea to a real unit. the page links both from its footer.

![the playground on a laptop: the device twin on the left, its controls in the middle, the app config preview on the right](playground/overview.png)

## the page at a glance

| part | where | what it does |
|---|---|---|
| device twin | left column | a drawing of the band or ring (3D or 2D). drag or tap to turn it. it shakes when the app makes it vibrate and ripples when you touch it. "what this device can do" opens the capability list. |
| live values | left column | what the twin holds right now: heart rate, HRV, SpO2, battery, steps, worn, charging, link, sleep stage. |
| set values | middle column | sliders and switches that change the twin. moving one stops a playing recording. |
| faults | middle column | latency, a small MTU, packet loss, a dropped link, low battery, not worn, charging. see how an app copes. |
| recording | middle column | play a recorded session (resting, a workout, a night) on the twin, in a loop or once. |
| packet log | middle column | every packet the twin sent or received, decoded, with the spec's confidence. the `in` rows are the app asking the twin. |
| app config | right column | pick features and a look; the preview on the right is a real app fed by the twin. |
| today and replay | top of the preview | three daily scores (recovery, effort, rest) and "replay the week". |

top bar keys (press the letter, or click the button):

| key | opens |
|---|---|
| `[B]` | back to MOQ1.dev |
| `[D]` | the device picker (band-qc-01, ring-qc-01) |
| `[R]` | real device: connect a real band or ring with web bluetooth (desktop chrome or edge) |
| `[M]` | measurements: what the device can measure, with a switch where the spec allows it |
| `[C]` | controls: touch the device, take it off, make it vibrate |
| `[G]` | game: the tap game |
| `[L]` | language: english, português, español, français |
| `[S]` | start building: download your layout as `moq1.app.json`, a share link, an agent prompt |

on a phone the page has two tabs, device and app config; the side panels open above them.

## device controls `[C]`

![the device controls panel next to the twin](playground/controls.png)

what you can do:

- **touch the device**: single tap, double tap, long press. the twin sends the app the spec's
  `device_report` with kind `button_event`. the spec has no "double" value, so a double tap is two
  single reports 250 ms apart. the app preview shows a short note ("the app saw a tap"), the
  drawing ripples, and the panel's "what the app saw" list grows.
- **wearing**: switch worn off and the app sees "not worn". a fault that holds the value (the
  "not worn" fault) disables the switch until you clear it.
- **vibration and light**: "find my device" and "blink" are sent by the app, through the SDK, to
  the twin. the drawing shakes when the twin vibrates.

all of it is simulated and marked "not checked on a real device": the touch report is `vendor-doc`
in the spec, and on the ring the device-initiated touch report is still a gap.

**try this**

1. open the playground and press `C`.
2. press "double tap". watch the app preview on the right: a note says what it saw.
3. open the packet log: two `device_report` rows went out, 250 ms apart.
4. switch "worn" off. the live values say `worn: no` and the app follows.
5. press "app: find my device". the drawing shakes.

## what this device can do

"what this device can do", under the device card, lists every capability of the catalogue for the
device you picked, in three groups:

- **checked on a real device**: the spec has these bytes proven on real hardware (`verified`).
- **to be checked on the real device**: documented (`vendor-doc` or `community`) but not yet
  proven on hardware. build on them, but say so.
- **not on this device**: the device does not have it.

estimates (SpO2, HRV, temperature, stress and the like) carry the tag "estimate, not medical" and
the disclaimer from [measures.md](measures.md). the list comes from the generated SDK, which comes
from the spec: it never says more than the spec.

![the capability list for the ring](playground/capabilities.png)

**try this**

1. pick `ring-qc-01` with `D`.
2. click "what this device can do". count how many rows are checked and how many are still to check.
3. switch to `band-qc-01`: the list changes with the device.

## today and replay the week

the top of the app preview shows three daily scores: **recovery**, **effort** and **rest**, 0 to
100, each with how sure it is (calibrating, building, solid). they come from the SDK's
`dailyScores` over the twin's history; see [scores.md](scores.md). an estimate, not medical, and the
data is simulated.

"replay the week" plays the twin's last seven days one day at a time (a little over a second per
day), so you can watch the scores move as the history grows. press it again to stop.

![the today header during the week replay](playground/replay.png)

**try this**

1. scroll the preview to the today header.
2. press "replay the week". the day label counts up and the three rings move.
3. press it again to stop: the header goes back to today.

## the tap game `[G]`

a 30-second rhythm game played by touching the device. a beat runs at 100 BPM; tap on the beat.
a tap within 90 ms of the beat is **perfect** (3 points), within 180 ms is **good** (1 point).
combos count in a row. the best score stays in the page's memory only, until you reload.
every touch report counts, wherever it comes from: a "double tap" from the controls panel is two
taps 250 ms apart, so its second tap usually misses the beat and breaks the combo.

every tap goes through the spec's bytes: the button presses `single` on the twin, the twin sends
`device_report` / `button_event`, and only that report scores. so the game plays the same way on a
real ring once its touch report is checked on hardware: connect it with `[R]` and tap the ring.
until then, real-device play is unverified.

it works on a phone: the tap button is large and the panel fits a narrow screen.

![the tap game on a phone](playground/game-phone.png)

**try this**

1. press `G`, then "start".
2. tap the big button with the beat. watch "perfect" and "good" light up.
3. after 30 seconds, read your score and try to beat it.
4. with a real ring at hand (desktop chrome): press `R`, connect, start the game and tap the ring.
   the panel says whether a tap came from the twin or from the real device.

## the rest of the page

- **measurements `[M]`**: every measure the device documents, verified or not, with "estimate, not
  medical" where it applies and a switch where the spec has the settings bytes. medical-grade
  measures sit in a closed section, off by default. see [measures.md](measures.md).
- **real device `[R]`**: connect a real band or ring from desktop chrome or edge. the preview
  follows the real unit; the page never shows the advertised name. see
  [real-band-browser.md](real-band-browser.md).
- **start building `[S]`**: save your layout as `moq1.app.json`, copy a share link or an agent
  prompt, and build the app with `uvx --from . moq1 app new --from moq1.app.json --platform web`.
  see [agents/studio.md](agents/studio.md).

## for developers

how the page is built, its size budgets and its tests: [apps/playground/README.md](../apps/playground/README.md).
the twin's touch API (`host.touch("single" | "double" | "long_press")`, and the control message
`{"type": "touch", "gesture": ...}` on the twin's websocket) is in both twins, typescript and
python, and is simulated: the spec's report bytes are `vendor-doc`.
