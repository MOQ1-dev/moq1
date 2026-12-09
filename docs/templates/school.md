# school PE class

app name in the template: **class move**.

## who it is for

PE teachers who want activity minutes and anonymous class totals. the pupils are minors, so the
strictest privacy defaults apply, whatever the country.

## what the app shows

- **steps**: steps so far today for the device in the preview.
- **minutes**: active minutes today against a goal of 60 (an estimate from step activity).
- **class**: totals for a class of 24: total minutes, the average and how many reached the goal.
  no names, totals only.

## the look

- theme `friendly`, round corners, font `system`, a plain background.
- colours: primary `#7c3aed`, accent `#f59e0b`.
- these come from [apps/templates/school/brand.json](../../apps/templates/school/brand.json).

## sample recordings

- band-qc-01: `workout` at 10x speed.
- ring-qc-01: `resting` at 10x speed (the ring has no other recording).

press "play sample" in the studio to start it.

## what is simulated

the other 23 pupils are made up: their minutes are generated numbers, not people. everything runs
on the twin and the recordings are synthetic.

## privacy notes

- pupils are minors. get parental consent first, before any child wears a band.
- no names and no per-child data: the class view shows totals and an average only.
- use the strictest defaults whatever the country, and run the compliance checklist for the school's
  region (`moq1 compliance <region> --json`) before you store or send anything.
- wellness only: no diagnosis, no medical claims, no ranking of children.

## open it

https://moq1.dev/playground/#studio&t=school

## build it for real

the prompt is [prompts/templates/school.md](../../prompts/templates/school.md). back to the
[template list](README.md).
