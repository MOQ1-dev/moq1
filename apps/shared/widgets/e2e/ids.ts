/** The widgets, in the order of WIDGETS (a unit test keeps this list in step with the package). */
export const WIDGET_IDS = [
  "heart-rate",
  "steps-ring",
  "sleep-chart",
  "workout-card",
  "history-list",
  "goal-progress",
  "streak",
  "alerts",
  "team-leaderboard",
  "check-in",
  "device-status",
  "packet-log",
  "score-rings",
  "metric-card",
] as const;

export const THEMES = ["clear", "night", "friendly"] as const;
export type Theme = (typeof THEMES)[number];
