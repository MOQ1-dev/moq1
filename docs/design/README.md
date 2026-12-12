# design system

one look for every MOQ1 app. it has two parts: design tokens (named values for colour, type,
spacing, corners, elevation and motion) and a set of shared widgets built on them.

- the tokens, their build and the three themes: [design/README.md](../../design/README.md)
- every token with its value in each theme (generated, never edited by hand): [tokens.md](tokens.md)
- the widgets: [apps/shared/widgets/](../../apps/shared/widgets/README.md)

## themes

| theme | what it is | how to use it |
|---|---|---|
| `clear` | light, the default | nothing to do, or `data-theme="clear"` |
| `night` | dark | `data-theme="night"` on any element |
| `friendly` | warm light, rounder corners | `data-theme="friendly"` on any element |

a theme applies to the element that carries `data-theme` and everything inside it. the widgets
use only tokens, so they follow whichever theme they sit in, and a brand colour set in
`brand.json` reaches them the same way.

## using the widgets

the widgets are plain typescript that builds dom: no framework. a host imports them as source
through a vite alias (`@moq1/widgets` pointing at `apps/shared/widgets/src/index.ts`) and loads
the styles once.

```ts
import "../../design/generated/fonts/fonts.css";
import "../../design/generated/tokens.css";
import "../shared/widgets/src/widgets.css";
import { widgetsFor, createHeartRate } from "@moq1/widgets";

// which widgets can this device feed? (a list of capability ids, or the sdk's capability map)
const available = widgetsFor(["live_heart_rate", "battery"]);

// a widget only displays: the host passes data in and calls update
const hr = createHeartRate({ bpm: null }, { lang: "en" });
document.body.append(hr.el);
hr.update({ bpm: 72, state: "measuring" });
hr.setLang("pt-BR");
hr.destroy();
```

a widget never talks to a device and never builds protocol bytes. text that comes from a device
or a user is always set as text, never as markup. all words come from the package's own strings
in english, portuguese (pt-BR), spanish and french.

## the widgets

`needs` lists the device capabilities that must all be available; an empty list fits any
device. `developer` widgets are for builders, not for the wearer.

| id | what it shows | needs | audience | clear | night |
|---|---|---|---|---|---|
| `heart-rate` | the latest heart rate in bpm, and whether it is being measured | `live_heart_rate` | user | ![heart-rate, clear](widgets/heart-rate-clear.png) | ![heart-rate, night](widgets/heart-rate-night.png) |
| `steps-ring` | steps so far as a ring around the daily goal | `live_activity` | user | ![steps-ring, clear](widgets/steps-ring-clear.png) | ![steps-ring, night](widgets/steps-ring-night.png) |
| `sleep-chart` | one night as a stacked bar of stages, with a legend and the total | `sleep_history` | user | ![sleep-chart, clear](widgets/sleep-chart-clear.png) | ![sleep-chart, night](widgets/sleep-chart-night.png) |
| `workout-card` | a workout: clock, average and highest heart rate, zone, start and stop | `live_heart_rate` | user | ![workout-card, clear](widgets/workout-card-clear.png) | ![workout-card, night](widgets/workout-card-night.png) |
| `history-list` | recent workouts, nights and step days | none | user | ![history-list, clear](widgets/history-list-clear.png) | ![history-list, night](widgets/history-list-night.png) |
| `goal-progress` | any value against a goal, as a bar | `live_activity` | user | ![goal-progress, clear](widgets/goal-progress-clear.png) | ![goal-progress, night](widgets/goal-progress-night.png) |
| `streak` | days in a row, the best run and the last seven days | `steps_history` | user | ![streak, clear](widgets/streak-clear.png) | ![streak, night](widgets/streak-night.png) |
| `alerts` | short notices at three levels: info, warning, urgent | none | user | ![alerts, clear](widgets/alerts-clear.png) | ![alerts, night](widgets/alerts-night.png) |
| `team-leaderboard` | a team ranked by steps, with the reader marked | `live_activity` | user | ![team-leaderboard, clear](widgets/team-leaderboard-clear.png) | ![team-leaderboard, night](widgets/team-leaderboard-night.png) |
| `check-in` | a check-in button, then the time it was done | none | user | ![check-in, clear](widgets/check-in-clear.png) | ![check-in, night](widgets/check-in-night.png) |
| `device-status` | battery, charging, worn or not, and the state of the link | `battery` | user | ![device-status, clear](widgets/device-status-clear.png) | ![device-status, night](widgets/device-status-night.png) |
| `packet-log` | sent and received packets with time, name and hex, in monospace | none | developer | ![packet-log, clear](widgets/packet-log-clear.png) | ![packet-log, night](widgets/packet-log-night.png) |
| `score-rings` | the three daily scores (recovery, effort, rest) as rings, each 0 to 100 or "not possible" with its reason, a tier pill and "estimate, not medical" | none | user | ![score-rings, clear](widgets/score-rings-clear.png) | ![score-rings, night](widgets/score-rings-night.png) |
| `metric-card` | one measure: its value, an optional goal bar, a sparkline of the last 7 days, tags that say what to trust, and a slot for more | none | user | ![metric-card, clear](widgets/metric-card-clear.png) | ![metric-card, night](widgets/metric-card-night.png) |

the screenshots are made by the widgets' gallery page (`npm --prefix apps/shared/widgets run
shots`), with sample data only. nothing here is a medical claim: the widgets show wellness
numbers and nothing more.

## where the widgets are used

- the white-label app ([apps/whitelabel-web](../../apps/whitelabel-web/README.md)): the live module
  draws its heart-rate number with `heart-rate`, and the sleep module draws the stages of each night
  with `sleep-chart`. the today screen draws the daily scores with `score-rings` and each measure
  with `metric-card`. all follow the app's language. the history list and the connection banner
  keep the app's own markup, because the app's tests rely on its exact text and structure.
- the playground ([apps/playground](../../apps/playground/README.md)): the device side panel shows a
  `device-status` tile (battery, charging, worn, link) fed from the twin's state, in the `night`
  theme to match the dark page. it loads on demand, apart from the page shell.
