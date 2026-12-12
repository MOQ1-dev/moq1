import type { IconName } from "../../../../design/generated/icons.ts";
import type { CapabilityId } from "../../../../sdk/ts/src/generated/capabilities.ts";

export type Lang = "en" | "pt-BR" | "es" | "fr";

export type WidgetId =
  | "heart-rate"
  | "steps-ring"
  | "sleep-chart"
  | "workout-card"
  | "history-list"
  | "goal-progress"
  | "streak"
  | "alerts"
  | "team-leaderboard"
  | "check-in"
  | "device-status"
  | "packet-log"
  | "score-rings"
  | "metric-card";

/** What `create` returns. The widget only displays: the host passes data in and calls `update`. */
export interface WidgetHandle<P> {
  readonly el: HTMLElement;
  update(props: Partial<P>): void;
  setLang(lang: Lang): void;
  destroy(): void;
}

export interface WidgetDef<P = unknown> {
  id: WidgetId;
  icon: IconName;
  /** every one of these must be available on the device; an empty list means any device */
  needs: readonly CapabilityId[];
  audience: "user" | "developer";
  create(props: P, opts: { lang: Lang }): WidgetHandle<P>;
}
