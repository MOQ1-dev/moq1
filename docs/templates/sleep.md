# sleep coach

app name in the template: **good nights**.

## who it is for

sleep coaches and their clients who want to look at nights, follow an evening routine and read a
weekly report.

## what the app shows

- **sleep**: the last night and its stages, with the time asleep.
- **history**: earlier nights and days, as stored by the band.
- **routine**: a short evening checklist (screens off, lights low, bedtime, wind down) the client
  ticks off.
- **weekly**: a plain weekly report: nights counted, average time asleep and average steps.

## the look

- theme `night`, rounded corners, font `inter`, a gradient background.
- colours: primary `#6366f1`, accent `#22d3ee`.
- these come from [apps/templates/sleep/brand.json](../../apps/templates/sleep/brand.json).

## sample recordings

- band-qc-01: `sleep-night` at 60x speed (an eight-hour night in a few minutes).
- ring-qc-01: `resting` at 10x speed (the ring has no sleep recording, so it falls back).

press "play sample" in the studio to start it.

## what is simulated

the night is synthetic and the routine ticks live in memory in the preview. everything runs on the
twin.

## privacy notes

- sleep is personal data. in a real app the client chooses what the coach sees, and can stop.
- run the compliance checklist for the region of your clients before you store or send anything.
- wellness only: the report describes sleep, it does not judge it. no diagnosis, no medical claims.

## open it

https://moq1.dev/playground/#studio&t=sleep

## build it for real

the prompt is [prompts/templates/sleep.md](../../prompts/templates/sleep.md). back to the
[template list](README.md).
