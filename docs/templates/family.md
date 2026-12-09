# family check-in

app name in the template: **stay in touch**.

## who it is for

families and carers who want to know the band is worn, see a daily activity summary and get alerts
for a low battery or a band that is not worn. it is not a medical alarm.

## what the app shows

- **steps**: steps so far today, as a simple activity summary.
- **alerts**: a warning when the battery is low or the band is not worn.
- **checkin**: a button to say "i am fine today". the note under it says who receives the summary.
- **device**: battery, charging, worn or not, and whether the link is up.

## the look

- theme `clear`, round corners, font `system`, a plain background.
- colours: primary `#0e7490`, accent `#16a34a`.
- these come from [apps/templates/family/brand.json](../../apps/templates/family/brand.json).

## sample recordings

- band-qc-01: `resting` at 10x speed.
- ring-qc-01: `resting` at 10x speed.

press "play sample" in the studio to start it.

## what is simulated

everything runs on the twin and the recording is synthetic. the check-in is kept in memory in the
preview and goes nowhere.

## privacy notes

- this is not a medical alarm. it does not detect falls or emergencies, and it must never be
  presented as if it did.
- the summary goes only to the member who was invited, and the person wearing the band agrees
  first and can stop it at any time.
- run the compliance checklist for the region of your users before you store or send health data.
- wellness only: no diagnosis, no medical claims.

## open it

https://moq1.dev/playground/#studio&t=family

## build it for real

the prompt is [prompts/templates/family.md](../../prompts/templates/family.md). back to the
[template list](README.md).
