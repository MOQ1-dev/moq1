# demo script: 10 minutes

a live demo of MOQ1: from the front door to a working white-label app on a simulated band, then a
second device, then ordering. everything runs on your machine against the **twin**, with no
bluetooth and no internet, except the front door in segment 1 (and it has a local copy).

run the [checklist](checklist.md) the night before and 30 minutes before. the 60 to 90 second
backup video is planned in [backup-video.md](backup-video.md). the 3-minute script for the
"send in your agent" stand, both tracks, is [stand.md](stand.md).

start the demo twins in one terminal and leave it open (the command prints the steps below with
your real urls):

```sh
uv run moq1 demo
```

| segment | time | length |
|---|---|---|
| 1. front door | 0:00 | 1:00 |
| 2. the twin and its panel | 1:00 | 1:00 |
| 3. ask your agent for the app | 2:00 | 2:30 |
| 4. slider, then faults | 4:30 | 2:00 |
| 4b. the studio: app config | 6:30 | 1:30 |
| 5. a second device: the ring | 8:00 | 1:00 |
| 6. ordering | 9:00 | 1:00 |

if a segment runs long, cut from segment 5, not from 3, 4 or 4b.

## 1. front door (0:00 to 1:00)

**do.** open moq1.dev (tab 1). let the one-screen terminal page type out its three commands (two
errors, then `ok`), point at the agent prompt below the menu with its **[COPY]** button, then
press **[ENTER] build yourself**: github.com/MOQ1-dev, our home page, opens. it shows the manual's
"start here" (why we build this, the same agent prompt, the chapters). the playground's [B] and
the other pages' back links go there too.

**say.** "MOQ: 1. you want to build your own smart band. the factory wants a thousand units and
a pdf in another language. here you get the protocol, a twin your agent can build against tonight,
and one real unit when it works."

if the org page does not open, open the manual's README instead (tab 2). the page is the same
text.

the front door has no menu beyond [ENTER] and [L]; the playground stays at `/playground/` and the
manual's "start here" links it. it is the twin running in the browser with its own panel and the
app config preview next to it, with nothing to install, and the fallback for segments 2 to 5 if
`uv run moq1 demo` will not start (see "the same path in the browser" below).

## 2. the twin and its panel (1:00 to 2:00)

**do.** switch to the terminal where `uv run moq1 demo` is running. open the band panel,
http://localhost:4242 (tab 3). point at the heart rate, steps, battery and the packet log.

**say.** "this is a device twin: a simulator that speaks the exact same bluetooth protocol as the
band. the numbers are simulated and move on their own. nothing here needs hardware."

in the browser instead (no python): open `/playground/`, pick a device, press play on a recording.
the values and the packet log are in the middle column, the preview of the app on the right. point
at the **in** rows of the packet log: they are the preview asking the twin over the spec's bytes
(the SDK codec), the same requests its app sends a real band.

## 3. ask your agent for the app (2:00 to 4:30)

**do.** in your agent, say exactly:

> build me a white-label workout app for a gym chain on this band.

the agent reads `AGENTS.md`, the band's protocol docs, `apps/whitelabel-web/` and
`integrations/gym-chain/`, and runs the app against the twin. time box: **90 seconds** for it to
get the app on screen (see the fallback in the [checklist](checklist.md)).

**say.** while it works: "any agent works. it follows the rules in AGENTS.md: it does not invent
protocol bytes, it checks how sure the spec is about each field, and it tests against the twin."

when the app is up, open `http://localhost:5173/?brand=gym-chain` (tab 4): the gym brand, live
heart rate, workouts tab. start a workout.

**say.** "same app for every device; the brand is one file."

## 4. slider, then faults (4:30 to 6:30)

**do.**

1. in the band panel (tab 3), drag the **heart rate** slider up. the app's heart rate follows.
2. in your agent, which has the MCP server attached to the running twin
   (`uvx --from . moq1 mcp band-qc-01 --target twin`, set up in the checklist), ask it to inject
   a **low battery** fault: it calls `inject_fault` with `low_battery`. the app shows the low
   battery banner.
3. ask it to **disconnect**: `inject_fault` with `disconnect`. the app shows the link dropping,
   then reconnects by itself after about a second.
4. ask it to read the packet log (`get_packet_log`) to show what was sent.

**say.** "the agent and the panel see and change the same twin. low battery and a dropped link
are exactly the problems your app has to survive on a real band, and you can test them tonight."

## 4b. the studio: app config (6:30 to 8:00)

the studio is the app side of the playground, headed **app config**: same page, same twin in the
browser. its preview is the one app on the page (there is no second app in a phone frame). it is
fed by the page's twin and asks it over the spec's bytes, so the packet log's **in** rows are its
requests. on a wide window it is the third column, with nothing to switch to; below 900 px wide it
is the **app config** tab. every step has a link that opens it directly, so a missed
click costs nothing. the links below use the local copy from the [checklist](checklist.md),
`http://127.0.0.1:8000/playground/`; on the live site put `https://moq1.dev/playground/` in front
of the same fragment.

| step | do | link that opens it |
|---|---|---|
| 1 | open the playground: the device look and its controls on the left, with the packet log; on the right **app config** (the studio) and its preview. play a recording and the preview reacts; point at the packet log's **in** rows. the address has no fragment yet | `http://127.0.0.1:8000/playground/` |
| 2 | **change template**, pick **gym and personal trainer**: the preview becomes "peak club", the twin plays the workout sample | `http://127.0.0.1:8000/playground/#studio&t=gym` |
| 3 | tab **features**: press **[↑]** twice on **trainer view**: it climbs to second place on the screen, the preview follows at once and the link carries the order | `http://127.0.0.1:8000/playground/#studio&t=gym&m=hr.clients.workouts.zones` |
| 4 | tab **style**: gym already ships the **night** theme, so press **clear** first (the app turns light), then **night** again | clear: `http://127.0.0.1:8000/playground/#studio&t=gym&th=clear&tab=style`, night: `http://127.0.0.1:8000/playground/#studio&t=gym&tab=style` |
| 5 | under the preview, platform **iphone**: the preview in a phone frame (the studio's own platform frame, labelled "preview") | `http://127.0.0.1:8000/playground/#studio&t=gym&pf=ios&tab=style` |
| 6 | press **[S]** (or the **start building** button), then **copy agent prompt**; paste it into the agent | same link as step 5, then the key and the button |

pick the template first, then style it: a template resets the look and the features (it keeps
the app name, the platform and the country). a link opens the layout exactly as written, so the
links of steps 4 to 6 do not carry the order of step 3. a link also does not play the sample on
the twin; after opening a link at step 2, press **play sample**. the studio writes the address
only once something changes, so step 1 shows a plain address.

**say.** at step 1: "the same twin, now with the app config next to the app: features on the
left, a look, and a live preview on the twin. the preview asks the twin over the spec's bytes: see
the in rows of the packet log." at step 3: "you decide the order of the screen: the order of the features is
the order in the file." at step 4: "one design system for web, android and ios: three themes, the
brand's own colours." at step 6: "nothing leaves the browser. no account, no server: the layout is
one small file and this link. your agent takes it from here."

copy the **agent prompt**, not the "or run it yourself" command: the prompt is written in the
page's language and tells the agent everything (the steps, npm 10, preview-only modules, the
privacy checklist, and to answer in your own language). for android the prompt and the command
build the native android app (see [stand.md](stand.md) for that track); ios is planned, so for ios
both build the web app and say so. if the agent should
build live, use segment 3's time box (90 seconds); otherwise just show the prompt and move on.

optional, if there is time: the **country** picker in the footer (brazil:
`http://127.0.0.1:8000/playground/#studio&t=gym&pf=ios&cc=br&tab=style`) switches the preview to
portuguese and its number, date and distance formats. the privacy rules are not on this screen:
the one **privacy and disclaimer** link in the page footer opens them on the disclaimer page.

## 5. a second device: the ring (8:00 to 9:00)

skip this segment if `moq1 demo` printed only one device.

**do.**

1. open the ring's device page (`devices/ring/ring-qc-01/README.md`, tab 5) and show that its
   spec extends the same platform as the band.
2. open the ring's twin panel that `moq1 demo` started, http://localhost:4243 (tab 6).
3. in the terminal, ask a question only the ring understands (it does not exist on the band):
   `uv run moq1 device send device_support --sim --device ring-qc-01 --json`. the twin answers
   with the ring's gesture and touch flags. `touch_control` is the other ring-only command.

**say.** "a second device on the same platform, added in hours: the spec only says what differs
from the platform. the same twin, the same SDK and the same white-label app work with it."

numbers to quote:

> of the ring's 19 commands, 16 came from the platform (14 unchanged, 2 copied with one addition)
> and 3 are new. 79 percent of its fields are inherited as they are. the ring's spec is 401 lines
> against the platform's 1175, and the twin needed 129 lines of code. about 20 minutes of agent
> time, from reading the ring guide to a running ring twin. only a few commands are verified on a real ring so far.

## 6. ordering (9:00 to 10:00)

**do.** open `ORDERING.md` (tab 7).

**say.** "one unit to prove it on real hardware, a pilot of 10 to 200, production from 500, from
the same factory with the same code. reservations open soon: moq1.dev/reserve."

only if a real unit has arrived: stop here for the real band. `uv run moq1 device scan`, then the
real band switch in the app. no hardware has arrived yet, so by default the demo ends on the
twin: it is the product.

## the same path in the browser (fallback)

if python, the demo command or a port fails, walk segments 2 to 5 on the playground: open
`/playground/` on the site or on the local copy (see the [checklist](checklist.md)).
nothing is installed and nothing leaves the page; the twin runs in the page.

| script step | in the playground |
|---|---|
| 2. the panel | the device controls: live heart rate, steps and battery; the recording line reads "playing: resting 0:53/30:00. synthetic data."; the packet log is below, newest first. its **in** rows are the preview's requests over the spec's bytes |
| 3. the app | the preview on the right (app config) is the app on the same twin. for the gym brand open `/app/?brand=gym-chain` in its own tab (that app has its own twin); tab workouts, **start** |
| 4. slider and faults | drag the **heart rate** slider: the preview follows. the fault buttons **low battery** and **disconnect** do what the agent's `inject_fault` does. the packet log shows what the preview asked |
| 4b. the studio | already in the browser: the links in segment 4b work on the site and on the local copy |
| 5. the ring | the device list at the top: pick `ring-qc-01`; the page and the preview switch to the ring |
| language | one switch for the whole page: press **[L]** |

the agent and MCP part of segment 4 has no browser twin: the MCP server attaches to the python
twin. in the browser, say the faults are the same ones and press the buttons.

## rules for the presenter

- say "simulated" whenever a number is on screen. only a few commands are verified on a real band and ring so far; live heart rate is not.
- wellness data only: heart rate, HRV, SpO2, steps, sleep, temperature, battery.
- keep to the script when the agent wanders: the time box is 90 seconds.
