# templates

eight starting points for an app on MOQ1 hardware. each one is a ready look and a ready set of
modules in the playground studio, so you can see an idea running on the twin in a minute and then
ask your agent to build it for real.

## what a template is

a template is a folder in [apps/templates/](../../apps/templates/README.md) with:

- **a brand file** (`brand.json`): the app name, colours, theme, corners, font and the list of
  modules (`features`). it follows the white-label brand schema, so the same file also rebrands
  [apps/whitelabel-web/](../../apps/whitelabel-web/README.md).
- **a module set**: which screens the app has (heart rate, steps, sleep, a class total, a breathing
  circle and so on).
- **a style**: theme, colours, corners, font and background.
- **sample recordings**: a recorded session per device that the twin plays back, so the preview
  moves without a real band.
- **a "who it is for" page** in this folder.
- **an agent prompt** in [prompts/templates/](../../prompts/README.md) that builds the template as
  a real app.

## the eight

| id | who it is for | modules | sample on band-qc-01 | sample on ring-qc-01 | open |
|---|---|---|---|---|---|
| [personal](personal.md) | one person who wants a calm daily app | hr, steps, sleep, goals, streak | resting | resting | https://moq1.dev/playground/#studio&t=personal |
| [gym](gym.md) | gyms and personal trainers | hr, workouts, zones, clients | workout | resting | https://moq1.dev/playground/#studio&t=gym |
| [school](school.md) | PE teachers (minors) | steps, minutes, class | workout | resting | https://moq1.dev/playground/#studio&t=school |
| [family](family.md) | families and carers | steps, alerts, checkin, device | resting | resting | https://moq1.dev/playground/#studio&t=family |
| [sleep](sleep.md) | sleep coaches and their clients | sleep, history, routine, weekly | sleep-night | resting | https://moq1.dev/playground/#studio&t=sleep |
| [team](team.md) | companies and clubs | steps, goals, streak, team | workout | resting | https://moq1.dev/playground/#studio&t=team |
| [calm](calm.md) | meditation teachers and apps | hr, breathing | resting | resting | https://moq1.dev/playground/#studio&t=calm |
| [research](research.md) | wellness researchers | hr, consent, sessions, export | workout | resting | https://moq1.dev/playground/#studio&t=research |

## open one in the studio

1. go to https://moq1.dev/playground/ and open the studio, then use "change template" in the
   picker, or open the link for the template straight from the table.
2. press "play sample". the twin plays the template's recording and the preview moves.
3. change the name, colours or modules if you like. the link in the address bar keeps your choices.

to run it on your own machine instead, start the twin with `uvx --from . moq1 twin band-qc-01`.

## the ring and its recording

`ring-qc-01` has one recording only, `resting`. every template's ring sample is therefore
`resting`, and where a template wants `workout` or `sleep-night` on the band, the ring falls back
to `resting`. the preview still works; it just moves less.

## what is simulated

everything. the studio runs on the twin, the recordings are synthetic, and the sample people
(clients, classmates, colleagues) are made up. no template sends anything anywhere. see the page of
each template for its privacy notes, and run the compliance checklist (`moq1 compliance <region>
--json`) before you store or send health data in a real app.

## from template to app

each page links to a prompt that turns the template into a real app on the twin. the rules in
[AGENTS.md](../../AGENTS.md) apply: never invent protocol bytes, check the `confidence` of every
field, wellness only.
