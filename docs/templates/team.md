# team challenge

app name in the template: **step up**.

## who it is for

companies and clubs that want a friendly steps leaderboard. it is opt-in: nobody is on the board
unless they join.

## what the app shows

- **steps**: your steps so far today.
- **goals**: progress towards a daily step goal.
- **streak**: days in a row the goal was reached.
- **team**: a leaderboard of steps. before you join, only the sample colleagues are listed; after
  you press join you appear on the board, and you can leave again.

## the look

- theme `clear`, rounded corners, font `inter`, a tinted background.
- colours: primary `#16a34a`, accent `#f97316`.
- these come from [apps/templates/team/brand.json](../../apps/templates/team/brand.json).

## sample recordings

- band-qc-01: `workout` at 10x speed.
- ring-qc-01: `resting` at 10x speed (the ring has no other recording).

press "play sample" in the studio to start it.

## what is simulated

the colleagues are made up and their steps are generated numbers. joining lives in memory in the
preview. everything runs on the twin and the recordings are synthetic.

## privacy notes

- opt-in only: nobody appears on the board unless they join, and anyone can leave.
- an employer or club should see steps on the board and nothing else: no heart rate, no sleep.
- run the compliance checklist for the region of your members before you store or send data.
- wellness only: no diagnosis, no medical claims.

## open it

https://moq1.dev/playground/#studio&t=team

## build it for real

the prompt is [prompts/templates/team.md](../../prompts/templates/team.md). back to the
[template list](README.md).
