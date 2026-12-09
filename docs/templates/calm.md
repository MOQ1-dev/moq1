# meditation and breathing

app name in the template: **breathe**.

## who it is for

meditation teachers and apps that want guided breathing sessions next to a live heart rate.

## what the app shows

- **hr**: the live heart rate in beats per minute.
- **breathing**: a circle that grows for the breath in and shrinks for the breath out (4 seconds in,
  6 out). start a session and the app shows the heart rate you began with next to the current one.

## the look

- theme `friendly`, round corners, font `inter`, a gradient background.
- colours: primary `#0d9488`, accent `#a78bfa`.
- these come from [apps/templates/calm/brand.json](../../apps/templates/calm/brand.json).

## sample recordings

- band-qc-01: `resting` at 1x speed, so the heart rate moves like real time.
- ring-qc-01: `resting` at 1x speed.

press "play sample" in the studio to start it.

## what is simulated

the heart rate comes from a synthetic recording on the twin. a breathing session is kept in memory
in the preview. the app does not say the breathing changes your health; it only shows the numbers.

## privacy notes

- heart rate during a session is health data: in a real app keep it on the device unless the user
  chooses to share it.
- run the compliance checklist for the region of your users before you store or send anything.
- wellness only: no diagnosis, no medical claims, no promise of calm or relief.

## open it

https://moq1.dev/playground/#studio&t=calm

## build it for real

the prompt is [prompts/templates/calm.md](../../prompts/templates/calm.md). back to the
[template list](README.md).
