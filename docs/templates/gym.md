# gym and personal trainer

app name in the template: **peak club**.

## who it is for

gyms and personal trainers who want workout sessions, heart-rate zones and a trainer view of a few
clients on one screen.

## what the app shows

- **hr**: the live heart rate in beats per minute.
- **workouts**: start and finish a session and see its summary.
- **zones**: the five heart-rate zones as percentages of a maximum heart rate (an assumption you
  set in the brand file, not medical advice), with the current zone marked.
- **clients**: a trainer view with a few clients and the zone each one is in. you are the live
  row; the other rows are made up.

## the look

- theme `night`, sharp corners, font `inter`, a gradient background.
- colours: primary `#ea580c`, accent `#facc15`.
- these come from [apps/templates/gym/brand.json](../../apps/templates/gym/brand.json).

## sample recordings

- band-qc-01: `workout` at 10x speed (warm-up, intervals, cool-down).
- ring-qc-01: `resting` at 10x speed (the ring has no other recording).

press "play sample" in the studio to start it.

## what is simulated

the sample clients are made up and their heart rates are generated. everything runs on the twin and
the recordings are synthetic.

## privacy notes

- a trainer seeing a client's heart rate is health data about that client: in a real app the
  client joins on purpose, and can leave.
- run the compliance checklist for the region of your members before you store or send anything.
- wellness only: no diagnosis, no medical claims; zones are training guidance, nothing more.

## open it

https://moq1.dev/playground/#studio&t=gym

## build it for real

the prompt is [prompts/templates/gym.md](../../prompts/templates/gym.md). back to the
[template list](README.md).
