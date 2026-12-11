# stand demo: 3 minutes, both tracks

the "send in your agent" stand, shown to a visitor or a small group in three minutes. the crew's
setup, device sharing and fallbacks are in the [stand runbook](../stand/runbook.md); this page is
only what to do and say. everything in it was walked on the twin and on a mocked web bluetooth;
no real band or ring has been used yet, so every value on screen is "to be checked on the real
device" until the hardware check says otherwise.

before the first visitor: the stand laptop runs the twin (`uvx --from . moq1 twin band-qc-01`),
https://moq1.dev/stand is open, and the sticker table of the runbook (setup step 4) is filled in.

| part | time | track |
|---|---|---|
| 1. the stand page and the prompt | 0:00 to 0:30 | both |
| 2. the web track | 0:30 to 1:45 | web |
| 3. the android track | 1:45 to 2:30 | android |
| 4. one real unit | 2:30 to 3:00 | both |

## 1. the stand page and the prompt (0:00 to 0:30)

**do.** point at the roll-up's QR, or open moq1.dev/stand on the laptop. press **[L]** once to
show the four languages, then **[COPY]** under "give this to your agent".

**say.** "bring your own agent. this prompt is all it needs: it reads our open docs, builds your
app from the design you made in the playground, and connects it to a real band or ring here on
the table. the devices are band 1, band 2, ring 1 and ring 2, by the stickers."

## 2. the web track (0:30 to 1:45)

**do.** with a visitor's `moq1.app.json` (or the stand's sample "iron house"), paste the prompt
into the agent. it runs `moq1 app validate`, then
`moq1 app new --from moq1.app.json --platform web`, and the app opens at
http://localhost:5173/?lang=pt (the language of the config's first country). point at the
app's name, the brand colour and the live heart rate, marked "simulated".

**say.** "your app, your name, your colours, already running. right now it talks to the twin: the
same bluetooth protocol, in software."

**do.** press **connect real device**, read the notice aloud in one line, press continue, and pick
the entry whose name ends in the suffix of the visitor's sticker (the runbook's table; chrome shows
the advertised name, our app then shows the friendly name). if the app then asks which
device type it is, pick `band-qc-01` for a band and `ring-qc-01` for a ring.

**say.** "that is the real band now, live heart rate in your own app. nothing leaves this browser,
and only a few commands are verified on hardware so far, so the app says so." when done: **back to the twin**.

**fallback lines.**

- the chooser is empty, or the device is busy: "your app works, it is just on the simulator for
  now. same protocol, nothing changes later." the app stays on the twin; press **connect real
  device** again when one is free.
- the link drops: the app goes back to the twin by itself with a banner and "try the real device
  again". "that is the fallback working: you never get a spinner."
- the agent wanders or is slow: stop at 90 seconds and open the stock app at
  https://moq1.dev/app/: "this is the same app without your branding; your agent finishes yours
  at home from the same prompt."

## 3. the android track (1:45 to 2:30)

for a visitor with a laptop, android studio and an android phone. show it, do not build it live
in three minutes: the first android studio sync alone takes minutes.

**do.** the same prompt and file. the agent runs
`moq1 app new --from moq1.app.json --platform android` and prints its steps, each marked for the
agent or for the visitor. point at the steps marked for the human: install android studio, USB
debugging on the phone, accept the USB prompt, open the project and pick the phone, allow
"nearby devices".

**say.** "same design file, now a native kotlin app. your agent does the code and the commands;
only you can click in android studio and say yes on your phone. the guide lists every step and
who does it."

**fallback lines.**

- no phone, or setup past 15 minutes: "the same app runs on the android emulator against the
  twin, or switch to the web track now and do android at home."
- the app finds no device: it falls back to the twin, then to an offline demo marked simulated.
  "it never pretends: the top bar says which link it is on."
- the android app lists every band and ring nearby in a picker and never connects by itself:
  "tap the one whose friendly name is on the sticker on yours".

## 4. one real unit (2:30 to 3:00)

**say.** "when your app works on the twin, you can order one real unit from the same factory, and
later a pilot and production. MOQ: 1. wellness only: heart rate, sleep, steps, no medical claims."

**do.** open moq1.dev/reserve (the printables do not carry it): reservations open soon; no form,
nothing collected.

## after each visitor

free the device as in the runbook ("one device per visitor, and how to free it"): back to the
twin, forget the device in chrome, power-cycle, wait 10 seconds. on the stand laptop, stop the
visitor's app (Ctrl-C in its terminal) before the next one starts: the next app needs port 5173.
the twin on 4242 can stay; `moq1 app new` reuses it.
