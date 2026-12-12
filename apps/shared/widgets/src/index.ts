import type { CapabilityId } from "../../../../sdk/ts/src/generated/capabilities.ts";
import { createAlerts } from "./widgets/alerts.ts";
import { createCheckIn } from "./widgets/check-in.ts";
import { createDeviceStatus } from "./widgets/device-status.ts";
import { createGoalProgress } from "./widgets/goal-progress.ts";
import { createHeartRate } from "./widgets/heart-rate.ts";
import { createHistoryList } from "./widgets/history-list.ts";
import { createMetricCard } from "./widgets/metric-card.ts";
import { createPacketLog } from "./widgets/packet-log.ts";
import { createScoreRings } from "./widgets/score-rings.ts";
import { createSleepChart } from "./widgets/sleep-chart.ts";
import { createStepsRing } from "./widgets/steps-ring.ts";
import { createStreak } from "./widgets/streak.ts";
import { createTeamLeaderboard } from "./widgets/team-leaderboard.ts";
import { createWorkoutCard } from "./widgets/workout-card.ts";
import type { WidgetDef } from "./types.ts";

export type { Lang, WidgetDef, WidgetHandle, WidgetId } from "./types.ts";
export { icon } from "./dom.ts";
export { widgetTitle } from "./i18n.ts";

export { createAlerts, type AlertItem, type AlertsProps } from "./widgets/alerts.ts";
export { createCheckIn, type CheckInProps } from "./widgets/check-in.ts";
export { createDeviceStatus, type DeviceStatusProps } from "./widgets/device-status.ts";
export { createGoalProgress, type GoalProgressProps } from "./widgets/goal-progress.ts";
export { createHeartRate, type HeartRateProps } from "./widgets/heart-rate.ts";
export { createHistoryList, type HistoryItem, type HistoryListProps } from "./widgets/history-list.ts";
export {
  createMetricCard,
  sparkRuns,
  type MetricCardProps,
  type MetricGoal,
  type MetricTag,
} from "./widgets/metric-card.ts";
export { createPacketLog, type PacketLogProps, type PacketLogRow } from "./widgets/packet-log.ts";
export {
  createScoreRings,
  type ScoreName,
  type ScoreRing,
  type ScoreRingsProps,
  type ScoreTierName,
} from "./widgets/score-rings.ts";
export { createSleepChart, type SleepChartProps } from "./widgets/sleep-chart.ts";
export { createStepsRing, type StepsRingProps } from "./widgets/steps-ring.ts";
export { createStreak, type StreakProps } from "./widgets/streak.ts";
export {
  createTeamLeaderboard,
  type LeaderboardRow,
  type TeamLeaderboardProps,
} from "./widgets/team-leaderboard.ts";
export { createWorkoutCard, type WorkoutCardProps } from "./widgets/workout-card.ts";

/** Every widget, in a fixed order. `needs` and `audience` are what a host filters on. */
export const WIDGETS: readonly WidgetDef<any>[] = [
  { id: "heart-rate", icon: "heartbeat", needs: ["live_heart_rate"], audience: "user", create: createHeartRate },
  { id: "steps-ring", icon: "footprints", needs: ["live_activity"], audience: "user", create: createStepsRing },
  { id: "sleep-chart", icon: "moon-stars", needs: ["sleep_history"], audience: "user", create: createSleepChart },
  { id: "workout-card", icon: "person-simple-run", needs: ["live_heart_rate"], audience: "user", create: createWorkoutCard },
  { id: "history-list", icon: "clock-counter-clockwise", needs: [], audience: "user", create: createHistoryList },
  { id: "goal-progress", icon: "target", needs: ["live_activity"], audience: "user", create: createGoalProgress },
  { id: "streak", icon: "fire", needs: ["steps_history"], audience: "user", create: createStreak },
  { id: "alerts", icon: "bell", needs: [], audience: "user", create: createAlerts },
  { id: "team-leaderboard", icon: "users-three", needs: ["live_activity"], audience: "user", create: createTeamLeaderboard },
  { id: "check-in", icon: "calendar-check", needs: [], audience: "user", create: createCheckIn },
  { id: "device-status", icon: "watch", needs: ["battery"], audience: "user", create: createDeviceStatus },
  { id: "packet-log", icon: "terminal-window", needs: [], audience: "developer", create: createPacketLog },
  { id: "score-rings", icon: "sparkle", needs: [], audience: "user", create: createScoreRings },
  { id: "metric-card", icon: "sparkle", needs: [], audience: "user", create: createMetricCard },
];

type CapabilityMap = Partial<Record<CapabilityId, { available: boolean }>>;

function isIterable(value: unknown): value is Iterable<CapabilityId> {
  return typeof value === "object" && value !== null && Symbol.iterator in value;
}

/** The widgets a device can feed: every one of a widget's `needs` is available. */
export function widgetsFor(caps: Iterable<CapabilityId> | CapabilityMap): WidgetDef<any>[] {
  const have = new Set<CapabilityId>();
  if (isIterable(caps)) {
    for (const id of caps) have.add(id);
  } else {
    for (const [id, cap] of Object.entries(caps)) {
      if (cap?.available) have.add(id as CapabilityId);
    }
  }
  return WIDGETS.filter((w) => w.needs.every((need) => have.has(need)));
}
