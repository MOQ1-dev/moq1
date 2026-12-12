// What each card of the Today screen shows, worked out from the data read so far. Each function
// returns the props of one shared metric-card (plus the shared tiles it made, so the screen can
// destroy them), and the scores' props for the three rings. No protocol code here: the values come
// from the decoded logs in TodayData.

import type { CapabilityId } from "@moq1/sdk";
import { dailyScores, scoreString, type DailyScores, type ScoreProfile } from "@moq1/sdk";
import {
  createSleepChart,
  type MetricCardProps,
  type MetricTag,
  type ScoreRing,
  type ScoreRingsProps,
} from "@moq1/widgets";
import type { CapabilityView } from "../device";
import { h } from "../dom";
import { confidenceNote } from "../format";
import { fmtNumber, t, tm, tn, type Key } from "../i18n";
import type { StoredItem } from "../store";
import { widgetLang } from "../widgets";
import { chartStages } from "../modules/sleep";
import type { CardId } from "./cards";
import { CARD_NAME, cardSources } from "./cards";
import { formatDuration, type Goals } from "./goals";
import { WEEK, exerciseMinutes, type TodayData } from "./model";

export interface CardEnv {
  data: TodayData;
  goals: Goals;
  capabilities: Record<CapabilityId, CapabilityView>;
  /** The saved items of the local history (workouts are read from it). */
  items: readonly StoredItem[];
  now: Date;
  /** The twin: its values are simulated. */
  simulated: boolean;
  /** The real device: nothing is read until the person asks. */
  real: boolean;
}

/** A shared tile the screen has to destroy when it draws again. */
export interface Destroyable {
  destroy(): void;
}

export interface BuiltCard {
  props: MetricCardProps;
  /** Tiles made for the card; the caller destroys them when the card is redrawn. */
  widgets: Destroyable[];
}

const ICON: Record<CardId, NonNullable<MetricCardProps["icon"]>> = {
  activity: "footprints",
  sleep: "moon-stars",
  heart: "heartbeat",
  workouts: "person-simple-run",
  temperature: "thermometer",
  spo2: "drop",
};

const CAPABILITY: Record<CardId, CapabilityId | null> = {
  activity: "steps_history",
  sleep: "sleep_history",
  heart: "heart_rate_history",
  workouts: null,
  temperature: "temperature",
  spo2: "spo2_history",
};

/** Which cards carry an "estimate, not medical" tag: the ones whose number the app works out or the
 *  spec does not settle. */
const ESTIMATE: Record<CardId, boolean> = { activity: true, sleep: false, heart: true, workouts: false, temperature: true, spo2: true };

function paramText(p: unknown): string {
  return typeof p === "object" && p !== null ? tm(p as Parameters<typeof tm>[0]) : String(p);
}

/** One line about the state of the card's sources, or null when they are all read. */
export function cardNote(card: CardId, env: Pick<CardEnv, "data" | "real">): string | null {
  const sources = cardSources(card);
  if (sources.length === 0) return null;
  const status = sources.map((s) => ({ s, st: env.data.status[s] }));
  const failed = status.find((x) => x.st.state === "error");
  if (failed) return t("today.card.error", { message: paramText(failed.st.error) });
  if (status.some((x) => x.st.state === "loading")) return t("today.reading");
  if (status.some((x) => x.st.state === "idle")) return env.real ? t("today.card.notRead") : t("today.reading");
  if (status.every((x) => x.st.state === "empty")) return t("today.card.empty");
  return null;
}

function tagsOf(card: CardId, env: CardEnv): MetricTag[] {
  const id = CAPABILITY[card];
  const tags: MetricTag[] = [];
  // verified only when the capability is and none of the fields it relies on is unknown
  if (id) {
    const cap = env.capabilities[id];
    tags.push(cap.confidence === "verified" && (cap.unknownFields ?? []).length === 0 ? "verified" : "unverified");
  }
  if (ESTIMATE[card]) tags.push("estimate");
  if (env.simulated && id) tags.push("simulated");
  return tags;
}

function footnote(card: CardId, env: CardEnv, label: string, text?: string): HTMLElement {
  const id = CAPABILITY[card];
  const parts = [text, id ? confidenceNote([[label, env.capabilities[id]]]) : ""].filter(Boolean);
  return h("p", { class: "footnote today-foot" }, parts.join(" "));
}

function goalRow(label: string, value: number | null, goal: number, unit: string, testid: string, decimals = 0): HTMLElement {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, (value / goal) * 100));
  const shown = value === null ? "--" : decimals > 0 ? value.toFixed(decimals) : fmtNumber(Math.round(value));
  const goalText = decimals > 0 ? String(goal) : fmtNumber(goal);
  return h(
    "div",
    { class: "today-goal", "data-testid": testid },
    h("span", { class: "today-goal-label" }, label),
    h("span", { class: "today-goal-text" }, t("today.of", { value: shown, goal: goalText, unit })),
    h(
      "div",
      { class: "today-goal-bar", role: "progressbar", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) },
      h("div", { class: "today-goal-fill", style: `width:${pct}%` }),
    ),
  );
}

function latest<T>(of: (daysAgo: number) => T | null): { daysAgo: number; value: T } | null {
  for (let d = 0; d < WEEK; d += 1) {
    const v = of(d);
    if (v !== null) return { daysAgo: d, value: v };
  }
  return null;
}

/** "yesterday" or "3 days ago": the day a value is from, for a value that is not today's. */
export function whenText(daysAgo: number): string {
  return daysAgo === 1 ? t("today.when.yesterday") : t("today.when.daysAgo", { count: daysAgo });
}

/** The props of one card. The value is the latest day the device had data for; when that is not
 *  today the card says which day. */
export function buildCard(card: CardId, env: CardEnv): BuiltCard {
  const label = t(CARD_NAME[card]);
  const base: MetricCardProps = { title: label, icon: ICON[card], value: null, tags: tagsOf(card, env), note: cardNote(card, env) };
  const widgets: Destroyable[] = [];
  const d = env.data;
  const dated = (daysAgo: number | undefined): string | null => (daysAgo !== undefined && daysAgo > 0 ? t("today.card.latest", { when: whenText(daysAgo) }) : null);
  switch (card) {
    case "activity": {
      const last = latest((n) => d.steps.get(n) ?? null);
      const today = last ? last.value : null;
      const minutes = exerciseMinutes(today);
      const extra = h(
        "div",
        { class: "today-goals" },
        goalRow(t("today.goal.distance"), today ? today.distanceM / 1000 : null, env.goals.distanceKm, "km", "today-distance", 1),
        goalRow(t("today.goal.calories"), today ? today.calories : null, env.goals.calories, "kcal", "today-calories"),
        goalRow(t("today.goal.exercise"), minutes, env.goals.exerciseMin, "min", "today-exercise"),
        footnote(card, env, t("confidence.steps"), t("today.activity.note")),
      );
      return {
        props: {
          ...base,
          note: base.note ?? dated(last?.daysAgo),
          value: today ? today.steps : null,
          unit: t("today.goal.steps"),
          goal: today ? { value: today.steps, goal: env.goals.steps, unit: t("today.goal.steps") } : null,
          spark: d.stepsWeek(),
          sparkKind: "bars",
          extra,
        },
        widgets,
      };
    }
    case "sleep": {
      const last = latest((n) => d.asleepMinutes(n));
      const night = last ? d.nightOf(last.daysAgo) : undefined;
      let chartEl: HTMLElement | null = null;
      if (night) {
        const chart = createSleepChart({ stages: chartStages(night) }, { lang: widgetLang() });
        widgets.push(chart);
        chartEl = chart.el;
      }
      const extra = h(
        "div",
        { class: "today-sleep" },
        last ? goalRow(t("today.goal.sleep"), last.value, env.goals.sleepMin, "min", "today-sleep-goal") : null,
        chartEl,
        footnote(card, env, t("confidence.sleep"), t("today.sleep.note")),
      );
      return {
        props: {
          ...base,
          note: base.note ?? dated(last?.daysAgo),
          value: last ? formatDuration(last.value) : null,
          spark: d.week((n) => d.asleepMinutes(n)),
          sparkKind: "bars",
          extra,
        },
        widgets,
      };
    }
    case "heart": {
      const last = latest((n) => d.restingHrOf(n));
      return {
        props: {
          ...base,
          note: base.note ?? dated(last?.daysAgo),
          value: last ? Math.round(last.value) : null,
          unit: "bpm",
          spark: d.week((n) => d.restingHrOf(n)),
          sparkKind: "line",
          extra: footnote(card, env, t("confidence.heartRate"), t("today.heart.note")),
        },
        widgets,
      };
    }
    case "workouts": {
      const start = new Date(env.now.getFullYear(), env.now.getMonth(), env.now.getDate() - (WEEK - 1)).getTime();
      const perDay = new Array<number>(WEEK).fill(0);
      let count = 0;
      for (const item of env.items) {
        if (item.kind !== "workout" || item.summary.startedAt < start) continue;
        const day = Math.min(WEEK - 1, Math.floor((new Date(item.summary.startedAt).setHours(0, 0, 0, 0) - start) / 86_400_000));
        perDay[Math.max(0, day)] = (perDay[Math.max(0, day)] ?? 0) + item.summary.activeMs / 60_000;
        count += 1;
      }
      const minutes = Math.round(perDay.reduce((a, b) => a + b, 0));
      return {
        props: {
          ...base,
          value: tn("count.workout", count),
          spark: perDay.map((m) => (m > 0 ? m : null)),
          sparkKind: "bars",
          note: count === 0 ? t("today.workouts.none") : t("today.workouts.minutes", { minutes }),
          extra: h("p", { class: "footnote today-foot" }, t("today.workouts.note")),
        },
        widgets,
      };
    }
    case "temperature": {
      const last = latest((n) => d.temperatureMean(n));
      return {
        props: {
          ...base,
          note: base.note ?? dated(last?.daysAgo),
          value: last ? last.value : null,
          decimals: 1,
          unit: "°C",
          spark: d.week((n) => d.temperatureMean(n)),
          sparkKind: "line",
          extra: footnote(card, env, t("today.card.temperature"), t("today.temperature.note")),
        },
        widgets,
      };
    }
    case "spo2": {
      const last = latest((n) => d.spo2Mean(n));
      return {
        props: {
          ...base,
          note: base.note ?? dated(last?.daysAgo),
          value: last ? Math.round(last.value) : null,
          unit: "%",
          spark: d.week((n) => d.spo2Mean(n)),
          sparkKind: "line",
          extra: footnote(card, env, "SpO2", t("today.spo2.note")),
        },
        widgets,
      };
    }
  }
}

// --- the scores

/** Why a score is not possible: the SDK's reason code -> the app's words. */
const REASON: Record<string, Key> = {
  no_sleep: "today.reason.no_sleep",
  no_hrv: "today.reason.no_hrv",
  no_baseline: "today.reason.no_baseline",
  no_heart_rate: "today.reason.no_heart_rate",
  no_age: "today.reason.no_age",
  no_resting_hr: "today.reason.no_resting_hr",
  no_heart_rate_reserve: "today.reason.no_heart_rate_reserve",
};

export function reasonText(code: string | null): string {
  return t(code !== null && Object.hasOwn(REASON, code) ? (REASON[code] as Key) : "today.reason.other");
}

export type ScoresState = "unavailable" | "waiting" | "ready";

export function scoresState(env: Pick<CardEnv, "data" | "capabilities">): ScoresState {
  const c = env.capabilities;
  if (!c.sleep_history.available || !c.heart_rate_history.available) return "unavailable";
  const s = env.data.status;
  return (["sleep", "heart", "hrv"] as const).some((k) => s[k].state === "idle" || s[k].state === "loading") ? "waiting" : "ready";
}

/** The three rings of the shared tile. A score that cannot be worked out has no number and says
 *  why, in the user's language; the names, tiers and their meaning are the SDK's own words. */
export function scoreRings(env: Pick<CardEnv, "data" | "capabilities">, profile: ScoreProfile): ScoreRingsProps {
  const lang = widgetLang();
  const state = scoresState(env);
  const names = ["recovery", "effort", "rest"] as const;
  let scores: DailyScores | null = null;
  const daysAgo = env.data.scoreDaysAgo();
  if (state === "ready") scores = dailyScores(env.data.dayInputs(), profile, WEEK - 1 - daysAgo);
  const rings: ScoreRing[] = names.map((key) => {
    const r = scores?.[key];
    const common = { key, name: scoreString(lang, key) };
    if (!r || r.value === null) {
      const reason = state === "unavailable" ? t("today.scores.unavailable") : state === "waiting" ? t("today.scores.waiting") : reasonText(r?.not_possible ?? null);
      return { ...common, value: null, tier: null, reason };
    }
    return {
      ...common,
      value: r.value,
      tier: r.tier,
      tierText: r.tier ? scoreString(lang, `tier.${r.tier}`) : "",
      tierAbout: r.tier ? scoreString(lang, `tier.${r.tier}.about`) : "",
    };
  });
  // when the newest night is not last night's, say which day the rings are for
  const when = state === "ready" && daysAgo > 0 ? ` · ${t("today.scores.for", { when: whenText(daysAgo) })}` : "";
  return { rings, note: `${scoreString(lang, "estimate")}${when}` };
}
