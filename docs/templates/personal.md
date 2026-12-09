# personal wellness

app name in the template: **daily pulse**.

## who it is for

one person who wants heart rate, steps, sleep and a daily goal in one calm app. no coach, no group,
nobody else sees the numbers.

## what the app shows

- **hr**: the live heart rate in beats per minute.
- **steps**: steps so far today.
- **sleep**: the last nights, with the time asleep.
- **goals**: progress towards a daily step goal.
- **streak**: how many days in a row the step goal was reached.

## the look

- theme `clear`, rounded corners, font `inter`, a tinted background.
- colours: primary `#2563eb`, accent `#0f9d8a`.
- these come from [apps/templates/personal/brand.json](../../apps/templates/personal/brand.json).

## sample recordings

- band-qc-01: `resting` at 10x speed.
- ring-qc-01: `resting` at 10x speed (the ring has no other recording).

press "play sample" in the studio to start it.

## what is simulated

everything runs on the twin and the recordings are synthetic, so the numbers say nothing about a
real person. no real band is involved until you connect one yourself.

## privacy notes

- the data stays in the browser in the studio; nothing is sent anywhere.
- in a real app, ask where your users are and run the compliance checklist before you store or
  send health data.
- wellness only: no diagnosis, no medical claims.

## open it

https://moq1.dev/playground/#studio&t=personal

## build it for real

the prompt is [prompts/templates/personal.md](../../prompts/templates/personal.md). back to the
[template list](README.md).
