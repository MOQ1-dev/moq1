# stand runbook

for the crew at the "send in your agent" stand. plain and short. the printables are described in
[README.md](README.md).

the idea: a visitor brings a coding agent (or uses the stand laptop). the agent reads our public
docs and builds the visitor's own app from a `moq1.app.json` designed in the playground. the app
talks live to a real band or ring at the stand. when no device is free, or bluetooth fails, the app
runs on the twin instead. there are four devices, named by stickers: band 1, band 2, ring 1,
ring 2 (our apps show them as "moq1 band 1" and so on; the CLI's `--name` takes either form).
one app per device at a time.

## what to bring

- a laptop with microsoft edge (the browser tested with the real devices on the stand mac; chrome
  on that mac heard no device at all), and uv, node 22 and git installed. the repo cloned, the
  twin tested.
- an android phone with chrome.
- a USB cable that fits the phone (the usual type c, or whatever it takes), plus a spare.
- the four devices, charged, with their chargers.
- the stickers, already stuck on them (see setup).
- the printed kit: roll-up, poster, table cards, spare stickers.
- a power strip.

## setup, in order (friday night or saturday morning)

0. before printing and before the stand: check that https://moq1.dev/stand and the app's
   "connect real device" control are live (they ship in the same update as this kit).
1. charge all four devices.
2. print the kit. scanning every small sticker (25 x 15 mm) with a phone before sticking it is
   mandatory: do not stick one that does not scan. scan the other printed QRs too, then stick the
   stickers on the devices.
3. on the laptop, in edge, open the hosted app https://moq1.dev/app/ and the playground's real
   band mode. check each device once, following `docs/real-band-browser.md`.
4. check the name map. each device advertises its own name: a model prefix, an underscore and 4
   hex digits (the end of its address). the prefix is a model code that we never show, so every
   one of our apps, the CLI and the agents show a friendly name instead, from the stand name map
   (`stand/names.json`): the friendly name is keyed by those last 4 hex digits, the suffix. two
   devices of the same kind differ only in the suffix.

   | sticker | friendly name (what apps, the CLI and agents show) | suffix (last 4 hex of the advertised name) | checked |
   |---|---|---|---|
   | band 1 | moq1 band 1 | AD96 | |
   | band 2 | moq1 band 2 | (fill in the morning) | |
   | ring 1 | moq1 ring 1 | B65A | |
   | ring 2 | moq1 ring 2 | 35D2 | |

   the browser's chooser cannot be changed: it shows the advertised name, which ends in the
   suffix. it lists only the kind picked in the app (bands or rings). the visitor picks the entry
   that ends in the suffix of their sticker, and our apps then show the friendly name. the android
   picker and `moq1 device scan` show the friendly names directly (and list only the chosen kind;
   `--all` lists everything). a name can be typed in either form: "moq1 ring 1", the sticker says
   ring 1, so `moq1 device connect --device ring-qc-01 --name "ring 1"` works as well as
   `--name "moq1 ring 1"` (the 4-hex suffix works too). to fill in band 2: scan once, read the suffix of
   the new band, put it in `stand/names.json` (the empty slot for "moq1 band 2"), run
   `uv run moq1 sdk` so the apps and SDKs follow, and write it in the table above. a device that
   is not in the map shows as "moq1 band · XXXX" or "moq1 ring · XXXX" with its own suffix. if two
   devices ever share a suffix, tell the visitor to connect and look at the battery or the live
   data, and change the sticker note here.
5. start the twin: `uvx --from . moq1 twin band-qc-01` (panel at http://localhost:4242).
6. run the demo check: `uvx --from . moq1 demo --check`.
7. open https://moq1.dev/stand on the laptop, ready for visitors.

## the flow per visitor (web track, about 5 minutes)

before each visitor, on the stand laptop: stop the previous visitor's app (Ctrl-C in its
terminal). the next app needs port 5173; the twin on 4242 can stay, `moq1 app new` reuses it.

1. the visitor scans the QR or opens moq1.dev/stand.
2. optional: they design their app in the playground's app config and save `moq1.app.json`.
3. they copy the prompt from the page into their agent.
4. the agent clones the repo and runs
   `moq1 app new --from moq1.app.json --platform web`.
5. the app opens on the twin at http://localhost:5173. it works already, with simulated data.
6. when a device is free, the visitor taps "connect real device", reads the notice, and picks the
   device in the browser's chooser whose name ends in the suffix of the sticker you give them (the table
   above). the app then shows the friendly name, and asks
   "which device is this?": it starts on the config's device, or on what the device advertised
   when chrome lets the app read it; a band sticker is `band-qc-01`, a ring sticker `ring-qc-01`.
7. done: live heart rate on their own app.

tell the visitor which device is theirs, and write it on a whiteboard so nobody takes it.

## serving the app to an android phone

chrome's USB port forwarding: no certificates, no accounts.

1. on the phone: developer mode on, USB debugging on.
2. cable from the phone to the laptop. allow the debugging prompt on the phone.
3. on the laptop, in chrome, open chrome://inspect/#devices.
4. click "port forwarding...", add a rule: port 5173 to localhost:5173, tick "enable port
   forwarding", done.
5. on the phone, in chrome, open http://localhost:5173.

localhost counts as a secure page, so web bluetooth works. the twin keeps working too, because the
app's dev server proxies /twin to the twin on the laptop (port 4242).

without a cable: the stock hosted app at https://moq1.dev/app/ works on the phone, but it is the
stock app, not the visitor's build.

## one device per visitor, and how to free it

when a visitor is done:

1. in the app, tap "back to the twin".
2. in chrome, forget the device: chrome://settings/content/bluetoothDevices, or the lock icon,
   site settings, reset permissions.
3. power-cycle the device. how, for the band and for the ring: per the maker's instructions;
   check on friday and write it here: band: ______ ring: ______
4. wait 10 seconds before the next visitor takes it.

### the band shows as a mouse

the band can also act as a bluetooth camera remote, so macos may keep it connected as an input
device after a session: system information calls it a mouse, system settings may not list it, and
the band stops advertising. browsers, phones and other macs then cannot find it. we keep that
feature; the fix is on the mac that holds it:

1. switch that mac's bluetooth off and on. on 2026-12-11 that was the only thing that released
   it.
2. in the playground, a site that was allowed before offers "reconnect to moq1 band 1", which
   uses the link the mac already has (not yet checked on a real unit).
3. the CLI finds a band the mac already holds (it asks the system for connected devices when its
   scan finds nothing), so `moq1 device` commands should still work; not yet checked on a real
   unit.
4. the android app's picker lists devices the phone already holds or has paired, marked
   "connected to this phone" or "paired"; not yet checked on a real unit.

when the browser's chooser finds nothing, the playground and the app say this in plain words.

## when bluetooth fails

go down the list:

- bluetooth is on (laptop or phone).
- the browser is microsoft edge (or chrome), not firefox or safari. on the stand mac, chrome
  heard no device at all: use edge.
- a band missing from every list: see "the band shows as a mouse" above.
- the page is https or localhost.
- the device is charged and not connected elsewhere. the phone's own vendor app must not be paired
  with it: forget the device in the OS bluetooth settings too.
- move closer.
- power-cycle the device (see above).
- reload the page.
- in the chooser, if the list is empty: tick "list every nearby device" (see
  `docs/real-band-browser.md`).

still nothing: use the twin. the app keeps running on the twin. say so plainly: "your app works,
it is just on the simulator for now". nothing is lost, and they can try a real device again later.

## the android track

for a visitor with a laptop, android studio installed, an android phone in developer mode with USB
debugging on, and the cable. the agent builds a native kotlin app that talks to the device over
BLE.

the route is [docs/agents/android.md](../agents/android.md): the visitor's agent runs
`moq1 app new --from moq1.app.json --platform android`, and the visitor does the steps marked
"only the human can do this" (android studio, usb debugging, the bluetooth permission, picking
the phone). do not improvise commands. an existing android app that only wants the protocol layer
uses [docs/integrate/android.md](../integrate/android.md). if the visitor's setup takes more than
15 minutes, switch them to the web track.

the app opens on the twin and then shows a device picker: every band and ring nearby, with its
friendly name (from the name map above), "band" or "ring" (from what it advertises) and a signal
bar, nearest first. it never connects by itself, not even when it finds only one. give the visitor
a free device and tell them to tap the row whose friendly name is on the sticker (to be checked on
a phone). two rows with the same name: the short code
under the name tells them apart; hold the visitor's device closer, it moves to the top. on a real
device the app has "switch device" (back to the picker) and "back to the twin": when the visitor is
done, tap "back to the twin", then free the device as below. an empty list after about 10 seconds
offers the twin: the app keeps working there.

## the 30-second pitch

"this is MOQ1. the idea: you bring your coding agent. it reads our open docs, builds your app, and
your app talks to a real band or ring, here on the table. design it in the playground, give the
prompt to your agent, and in about five minutes you have live heart rate in your own app. if all
the devices are busy, it runs on our simulator, the same protocol, so nothing changes later. and
when it works, you can order one real unit from the same factory. MOQ: 1."

## wellness only

if someone asks about medical use: these are wellness devices. heart rate, sleep, steps and
similar are for general wellbeing. they do not diagnose, treat or prevent anything, and we make no
medical claims. if they build something for health care, they should talk to a specialist about
the rules where their users are. `moq1 compliance <region>` has a checklist.

## privacy

no accounts and no server of ours. everything runs on the visitor's machine and in their own
browser. nothing is recorded at the stand: no sessions, no heart rate, no photos of screens.
if a visitor wants to keep their data, it stays on their laptop.
