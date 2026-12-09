# verifying the band: the 5-minute procedure

when the real band arrives, this is how you prove (or disprove) what our spec says about it.
you paste a few commands into a terminal and look at what comes back. you do not edit anything
and you do not commit anything.

> **about `simulated.md` and `simulated.json` in this folder.** they are a practice run against
> the device twin (our simulator), not against a real band. they show what a report looks like
> and what a real run would try to prove. they prove nothing about the band. real reports are
> added here after you run the steps below.

## before you start

1. **charge the band** and keep it within a metre or two of your mac.
2. **make sure no phone app is connected to it.** a band talks to one device at a time. force-quit
   the band's phone app, or turn off bluetooth on your phone.
3. **open a terminal in the repo folder** (the folder that contains `README.md` and `devices/`).

## the steps

### 1. find the band

```sh
uv run moq1 device scan
```

the first time, macos asks whether the terminal may use bluetooth. click **allow**.

if you missed the question or clicked "don't allow": open system settings > privacy & security >
bluetooth, switch the terminal on, then quit the terminal and open it again, and repeat this step.

**what you should see:** a line starting with `1 device(s)`, then one line with a `*` at the
start, a long code (that is the band's address on your mac), a signal number such as `-58`, and
a name. the `*` means the band advertises the service our spec expects.

### 2. connect and read the basics

```sh
uv run moq1 device connect
```

**what you should see:** `connected to ...`, then `firmware:`, `hardware:` and `battery:` lines
with real values (for example a battery level and `charging` yes or no), and a `capture:` path.
if `firmware` or `hardware` says `None`, note it and carry on.

### 3. put the band on your wrist

wear it the way you normally would, snug against the skin. the heart-rate check needs a worn band.

### 4. run the verification

```sh
uv run moq1 device verify band-qc-01
```

it takes about a minute. **keep your arm still** while it runs (rest it on a table). it tries
each command in the spec, one after another, and prints one line per check.

**what you should see:** lines like

```
  verified   firmware_version     read '...'
  verified   battery              battery 64%, charging=False
  verified   set_time             the band answered the time sync
  verified   realtime_heart_rate  3 live readings within 30..220 bpm
  ...
12 spec item(s) upgraded to verified
report: devices/band/band-qc-01/verification/2026-12-12-101500.md
```

the last line names the report that was written. do not worry that the band's clock has been set
to your mac's time: that is part of the `set_time` check.

## what the words mean

| word | meaning | what happens |
|---|---|---|
| **verified** | the band answered exactly as the spec says. | the spec items it proves are upgraded to verified. |
| **conflict** | the band answered, but differently from the spec (wrong format, bad checksum, a value outside the allowed range, answers that did not stop). | nothing is upgraded for that check. the report shows what the spec says and what the band sent. this is useful news: it means the spec is wrong or incomplete there. |
| **no-answer** | nothing usable came back in time (for example no heart rate because the band was loose). | not a conflict, nothing upgraded. wear the band properly and run step 4 again. |
| **skipped** | the check was not run on purpose (for example `reboot`, which would drop the link, and commands that give no answer to look at). | nothing happens. the reason is in the report. |

if any check says `conflict`, the command finishes with an error message at the end. that is
expected and fine; the report is still written.

## when you are done

**do not commit anything and do not edit any file.** the run has already written its report
(here, in this folder) and recorded what it proved in the band's spec file. just tell whoever
helps you with the repository (or your agent): **"verify done"**. the next step reviews the files
and commits them.

## if something goes wrong

- **step 1 finds nothing.** check the band is charged and awake (give it a gentle tap or put it
  on the wrist), close to the mac, and not connected to a phone app (force-quit the app or turn
  off the phone's bluetooth). then try `uv run moq1 device scan --all`: if other bluetooth
  devices show up but not the band, the band is connected elsewhere or asleep.
- **a permission or "not authorized" message, or scans that always find nothing.** open system
  settings > privacy & security > bluetooth, switch the terminal on, quit and reopen the terminal.
  also check bluetooth is switched on in the menu bar.
- **the band is connected to the phone app.** force-quit the app or turn off the phone's
  bluetooth, wait ten seconds, run step 1 again.
- **connects and then the link drops.** move closer, and make sure no phone is trying to connect
  to the band at the same time.
- **a timeout.** wake the band, then run the same command again.
- **anything else.** copy the last lines of the terminal output to whoever helps you. do not send
  the files under `captures/`: they hold raw readings and are personal.

## what is kept private

the report in this folder replaces health readings (heart rate, steps and similar) with
"in range" and their raw bytes with "(redacted: health data)". the raw packets stay in the
`captures/` folder on your mac, which is never committed.
