// Every widget with realistic sample data, once per theme. `?lang=pt-BR` switches the language.
import "../../../../design/generated/fonts/fonts.css";
import "../../../../design/generated/tokens.css";
import "../src/widgets.css";
import "./gallery.css";
import { WIDGETS } from "../src/index.ts";
import { isLang } from "../src/i18n.ts";
import type { Lang, WidgetId } from "../src/types.ts";

const THEMES = ["clear", "night", "friendly"] as const;

const requested = new URLSearchParams(location.search).get("lang");
const lang: Lang = isLang(requested) ? requested : "en";
document.documentElement.lang = lang;

const SAMPLES: Record<WidgetId, object> = {
  "heart-rate": { bpm: 72, state: "measuring" },
  "steps-ring": { steps: 7342, goal: 10000 },
  "sleep-chart": {
    stages: { deep: 95, light: 240, rem: 85, awake: 20 },
    date: "2026-12-09",
  },
  "workout-card": {
    state: "running",
    elapsedS: 1834,
    avgBpm: 128,
    maxBpm: 154,
    zone: 3,
    onStart: () => {},
    onStop: () => {},
  },
  "history-list": {
    items: [
      { id: "a", kind: "workout", at: "2026-12-09T07:10:00Z", title: "morning run", detail: "32 min" },
      { id: "b", kind: "sleep", at: "2026-12-09T06:30:00Z", title: "night", detail: "7 h 20 min" },
      { id: "c", kind: "steps", at: "2026-12-08T21:00:00Z", title: "daily steps", detail: "10,412" },
    ],
  },
  "goal-progress": { label: "move", value: 420, goal: 600, unit: "kcal" },
  streak: {
    days: 5,
    best: 12,
    week: [false, true, false, true, true, true, true],
    today: "2026-12-09",
  },
  alerts: {
    items: [
      { level: "warning", text: "battery below 20%" },
      { level: "info", text: "new firmware notes are ready" },
    ],
  },
  "team-leaderboard": {
    rows: [
      { name: "ana", steps: 11840 },
      { name: "you", steps: 9120, you: true },
      { name: "kofi", steps: 7550 },
      { name: "mei", steps: 4310 },
    ],
  },
  "check-in": { checkedIn: false, onCheckIn: () => {} },
  "device-status": { battery: 64, charging: false, worn: true, link: "connected", name: "band-qc-01" },
  "packet-log": {
    rows: [
      { t: 120, dir: "tx", name: "battery", hex: "03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03" },
      { t: 164, dir: "rx", name: "battery", hex: "03 3f 00 00 00 00 00 00 00 00 00 00 00 00 00 42" },
      { t: 2310, dir: "event", text: "link dropped, retrying" },
    ],
  },
  "score-rings": {
    rings: [
      { key: "recovery", value: 78, tier: "building" },
      { key: "effort", value: 42, tier: "solid" },
      { key: "rest", value: null, tier: null, reason: "no night of sleep read yet" },
    ],
  },
  "metric-card": {
    value: 6200,
    unit: "steps",
    goal: { value: 6200, goal: 8000, unit: "steps" },
    spark: [5200, 7400, null, 8100, 6900, 9800, 6200],
    sparkKind: "bars",
    tags: ["unverified", "estimate", "simulated"],
  },
};

const root = document.getElementById("gallery") as HTMLElement;
for (const theme of THEMES) {
  const section = document.createElement("section");
  section.dataset.theme = theme;
  section.className = "gallery-theme";
  const heading = document.createElement("h2");
  heading.textContent = theme;
  const grid = document.createElement("div");
  grid.className = "gallery-grid";
  for (const def of WIDGETS) {
    const figure = document.createElement("figure");
    figure.dataset.widget = def.id;
    figure.dataset.theme = theme;
    figure.className = "gallery-figure";
    figure.append(def.create(SAMPLES[def.id], { lang }).el);
    grid.append(figure);
  }
  section.append(heading, grid);
  root.append(section);
}
