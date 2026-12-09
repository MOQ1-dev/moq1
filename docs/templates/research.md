# research study kit

app name in the template: **study companion**.

## who it is for

wellness researchers who want a consent screen, recorded sessions and an export of the data, to run
a small study on wellness data only.

## what the app shows

- **hr**: the live heart rate in beats per minute.
- **consent**: a plain consent screen. the participant ticks the box and joins, and can leave.
- **sessions**: the recordings the twin can play. it stays locked until the participant has joined.
- **export**: builds a JSON file of today's numbers and the last nights and hands it to the user
  as a download. it also stays locked until the participant has joined.

## the look

- theme `clear`, sharp corners, font `system`, a plain background.
- colours: primary `#334155`, accent `#0284c7`.
- these come from [apps/templates/research/brand.json](../../apps/templates/research/brand.json).

## sample recordings

- band-qc-01: `workout` at 10x speed.
- ring-qc-01: `resting` at 10x speed (the ring has no other recording).

press "play sample" in the studio to start it.

## what is simulated

the export is marked as simulated and holds synthetic numbers. everything runs on the twin.

## privacy notes

- consent comes before anything is shared: no session and no export until the participant joins.
- the export is made in the browser and handed to the user; nothing is uploaded.
- a real study needs more than this screen: an ethics review where your institution requires one,
  and the compliance checklist for the region of the participants (`moq1 compliance <region>
  --json`). use the strictest defaults if you cannot tell.
- wellness data only. no diagnosis, no medical claims.

## open it

https://moq1.dev/playground/#studio&t=research

## build it for real

the prompt is [prompts/templates/research.md](../../prompts/templates/research.md). back to the
[template list](README.md).
