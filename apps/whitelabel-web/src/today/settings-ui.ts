// The "settings" panel: the daily goals and the alert limits of the Today screen, and a way to bring
// back the first-run card. A closed panel next to "measurements" and "about this connection". The
// values stay on this device (see prefs.ts); a value outside its bounds is refused with the reason.

import { fill, h } from "../dom";
import { fmtNumber, t, type Key } from "../i18n";
import { GOAL_BOUNDS, GOAL_KEYS, formatDuration, parseDuration, type GoalKey } from "./goals";
import { ALERT_BOUNDS, type AlertSettings, type TodayPrefs } from "./prefs";

const GOAL_LABEL: Record<GoalKey, Key> = {
  steps: "settings.goal.steps",
  distanceKm: "settings.goal.distanceKm",
  calories: "settings.goal.calories",
  exerciseMin: "settings.goal.exerciseMin",
  sleepMin: "settings.goal.sleepMin",
};

const ALERT_LABEL: Record<keyof AlertSettings, Key> = {
  lowBatteryPct: "settings.alert.lowBatteryPct",
  noDataHours: "settings.alert.noDataHours",
};

export class SettingsView {
  readonly panel = h("details", { class: "about settings", "data-testid": "settings", hidden: true });
  private prefs: TodayPrefs | null = null;
  /** Why the last value typed in a field was refused, by field. */
  private readonly errors = new Map<string, string>();

  /** The Today screen is on (`enabled`): list the settings. `null` when it is not. */
  attach(prefs: TodayPrefs | null): void {
    this.prefs = prefs;
    this.errors.clear();
    this.panel.hidden = prefs === null;
    this.draw();
  }

  /** The language changed: draw the words again. */
  relabel(): void {
    this.draw();
  }

  private bounds(key: GoalKey): { min: string; max: string } {
    const [min, max] = GOAL_BOUNDS[key];
    return key === "sleepMin" ? { min: formatDuration(min), max: formatDuration(max) } : { min: fmtNumber(min), max: fmtNumber(max) };
  }

  private setGoal(key: GoalKey, text: string, input: HTMLInputElement): void {
    const prefs = this.prefs;
    if (!prefs) return;
    const value = key === "sleepMin" ? parseDuration(text) : Number(text.replace(",", "."));
    const ok = text.trim() !== "" && value !== null && prefs.setGoal(key, value);
    if (ok) this.errors.delete(key);
    else this.errors.set(key, t("settings.goal.invalid", { label: t(GOAL_LABEL[key]), ...this.bounds(key) }));
    this.refresh(key, input);
  }

  private setAlert(key: keyof AlertSettings, text: string, input: HTMLInputElement): void {
    const prefs = this.prefs;
    if (!prefs) return;
    const [min, max] = ALERT_BOUNDS[key];
    const ok = text.trim() !== "" && prefs.setAlert(key, Number(text));
    if (ok) this.errors.delete(key);
    else this.errors.set(key, t("settings.alert.invalid", { label: t(ALERT_LABEL[key]), min: fmtNumber(min), max: fmtNumber(max) }));
    this.refresh(key, input);
  }

  /** Show or clear the error under one field without redrawing the form (the person is typing in it). */
  private refresh(key: string, input: HTMLInputElement): void {
    const slot = this.panel.querySelector<HTMLElement>(`[data-testid="settings-error-${key}"]`);
    const message = this.errors.get(key) ?? "";
    if (slot) slot.textContent = message;
    input.setAttribute("aria-invalid", String(message !== ""));
    if (message === "" && this.prefs) {
      const goals = this.prefs.goals();
      if ((GOAL_KEYS as readonly string[]).includes(key)) input.value = key === "sleepMin" ? formatDuration(goals.sleepMin) : String(goals[key as GoalKey]);
    }
  }

  private draw(): void {
    const prefs = this.prefs;
    const open = this.panel.open;
    const focused = this.panel.contains(document.activeElement) ? document.activeElement?.getAttribute("data-testid") : null;
    if (!prefs) {
      fill(this.panel, h("summary", {}, t("settings.summary")));
      return;
    }
    const goals = prefs.goals();
    const alerts = prefs.alerts();
    const field = (key: string, label: string, input: HTMLInputElement) =>
      h("label", { class: "setting-field" }, h("span", {}, label), input, h("span", { class: "muted", role: "alert", "data-testid": `settings-error-${key}` }, this.errors.get(key) ?? ""));
    const goalInputs = GOAL_KEYS.map((key) => {
      const [min, max] = GOAL_BOUNDS[key];
      const sleep = key === "sleepMin";
      const input = h("input", {
        "data-testid": `settings-goal-${key}`,
        type: sleep ? "text" : "number",
        ...(sleep ? { inputmode: "numeric", placeholder: "7:30" } : { min: String(min), max: String(max), step: key === "distanceKm" ? "0.5" : "1" }),
        value: sleep ? formatDuration(goals.sleepMin) : String(goals[key]),
        onchange: () => this.setGoal(key, input.value, input),
      });
      return field(key, t(GOAL_LABEL[key]), input);
    });
    const alertInputs = (Object.keys(ALERT_BOUNDS) as (keyof AlertSettings)[]).map((key) => {
      const [min, max] = ALERT_BOUNDS[key];
      const input = h("input", {
        "data-testid": `settings-alert-${key}`,
        type: "number",
        min: String(min),
        max: String(max),
        step: "1",
        value: String(alerts[key]),
        onchange: () => this.setAlert(key, input.value, input),
      });
      return field(key, t(ALERT_LABEL[key]), input);
    });
    fill(
      this.panel,
      h("summary", { "data-testid": "settings-summary" }, t("settings.summary")),
      h("h3", {}, t("settings.goals.title")),
      h("p", { class: "muted" }, t("settings.goals.hint")),
      h("div", { class: "setting-grid" }, ...goalInputs),
      h(
        "button",
        {
          "data-testid": "settings-goals-reset",
          onclick: () => {
            prefs.resetGoals();
            this.errors.clear();
            this.draw();
          },
        },
        t("settings.goals.reset"),
      ),
      h("h3", {}, t("settings.alerts.title")),
      h("div", { class: "setting-grid" }, ...alertInputs),
      h("button", { "data-testid": "settings-onboarding-show", onclick: () => prefs.reopenOnboarding() }, t("settings.onboarding.show")),
    );
    this.panel.open = open;
    if (focused) this.panel.querySelector<HTMLElement>(`[data-testid="${focused}"]`)?.focus();
  }
}
