// Workouts: start and stop, live heart-rate zone and elapsed time, then a summary. The workout
// itself lives in the WorkoutController (src/workout.ts), so it keeps running when you switch
// tabs or the link drops; this module only draws it.

import { fill, h } from "../../dom";
import { confidenceNote, formatDateTime, formatDuration, unknownFieldsNote } from "../../format";
import { fmtNumber, t, tn } from "../../i18n";
import { ZONE_COUNT, zoneHint, zoneName, zoneRange, type WorkoutSummary, type WorkoutView } from "../../workout";
import type { FeatureModule, ModuleContext } from "../types";

let teardown: (() => void) | null = null;
let redraw: (() => void) | null = null;

/** One row per zone: name, range, a bar for the share of time, and the time. */
export function zoneRows(zoneMs: readonly number[], maxHr: number, currentZone: number | null): HTMLElement {
  const total = zoneMs.reduce((a, b) => a + b, 0);
  return h(
    "div",
    { class: "zones", "data-testid": "zone-table" },
    ...Array.from({ length: ZONE_COUNT }, (_, zone) => zone)
      .reverse()
      .map((zone) => {
        const ms = zoneMs[zone] ?? 0;
        return h(
          "div",
          { class: "zone", "data-zone": zone, "data-current": String(currentZone === zone) },
          h("span", {}, `${zoneName(zone)} (${zoneRange(zone, maxHr)})`),
          h("span", { class: "bar-fill", style: `width:${total > 0 ? Math.max(2, Math.round((ms / total) * 100)) : 2}%` }),
          h("span", { "data-testid": `zone-time-${zone}` }, formatDuration(ms)),
        );
      }),
  );
}

export function summaryCard(summary: WorkoutSummary): HTMLElement {
  const gapMs = summary.gaps.reduce((total, g) => total + (g.to - g.from), 0);
  return h(
    "div",
    { "data-testid": "workout-summary" },
    h(
      "div",
      { class: "row" },
      h("div", { class: "metric" }, h("strong", { "data-testid": "summary-duration" }, formatDuration(summary.durationMs)), h("small", {}, t("workout.duration"))),
      h("div", { class: "metric" }, h("strong", { "data-testid": "summary-avg-hr" }, summary.avgHr === null ? "--" : String(summary.avgHr)), h("small", {}, t("workout.avgBpm"))),
      h("div", { class: "metric" }, h("strong", { "data-testid": "summary-max-hr" }, summary.maxHrSeen === null ? "--" : String(summary.maxHrSeen)), h("small", {}, t("workout.maxBpm"))),
      h("div", { class: "metric" }, h("strong", { "data-testid": "summary-steps" }, summary.steps === null ? "--" : fmtNumber(summary.steps)), h("small", {}, t("workout.stepsDuring"))),
    ),
    summary.gaps.length > 0
      ? h("p", { class: "muted", "data-testid": "summary-gaps" }, tn("workout.gaps", summary.gaps.length, { duration: formatDuration(gapMs) }))
      : null,
    h("h3", {}, t("workout.zonesHeading")),
    zoneRows(summary.zoneMs, summary.maxHr, null),
  );
}

const workouts: FeatureModule = {
  id: "workouts",
  get title() {
    return t("module.workouts");
  },
  requires: ["live_heart_rate"],

  mount(el: HTMLElement, ctx: ModuleContext) {
    const { workouts: controller, brand, capabilities, store } = ctx;
    const maxHr = brand.workout.maxHr;
    let drawnState: string | null = null;
    let elapsed: HTMLElement | null = null;
    let hrEl: HTMLElement | null = null;
    let zoneEl: HTMLElement | null = null;
    let gapEl: HTMLElement | null = null;
    let warnEl: HTMLElement | null = null;
    let zonesHost: HTMLElement | null = null;

    const footnote = () => {
      const note = confidenceNote([
        [t("confidence.heartRate"), capabilities.live_heart_rate],
        [t("confidence.steps"), capabilities.live_activity.available ? capabilities.live_activity : undefined],
      ]);
      const unknown = unknownFieldsNote([capabilities.live_heart_rate, capabilities.live_activity.available ? capabilities.live_activity : undefined]);
      return h("p", { class: "footnote" }, [t("workout.footnoteZones", { maxHr: String(maxHr) }), t("workout.footnoteSteps"), note, unknown].filter(Boolean).join(" "));
    };

    const draw = (view: WorkoutView) => {
      if (view.state === "idle") {
        fill(
          el,
          h(
            "section",
            { class: "card", "data-testid": "module-workouts" },
            h("h2", {}, t("workout.idleTitle")),
            h("p", { class: "muted" }, t("workout.idleHint")),
            h("button", { class: "primary accent", "data-testid": "workout-start", onclick: () => void controller.start() }, t("workout.start")),
            footnote(),
          ),
        );
      } else if (view.state === "running") {
        elapsed = h("div", { class: "big", "data-testid": "workout-elapsed" }, "0:00");
        hrEl = h("strong", { "data-testid": "workout-hr" }, "--");
        zoneEl = h("strong", { "data-testid": "workout-zone" }, "--");
        gapEl = h("p", { class: "banner warning", "data-testid": "workout-gap", hidden: true });
        warnEl = h("p", { class: "banner warning", "data-testid": "workout-warning", hidden: true });
        zonesHost = h("div", {});
        fill(
          el,
          h(
            "section",
            { class: "card", "data-testid": "module-workouts" },
            h("h2", {}, t("workout.runningTitle")),
            h(
              "div",
              { class: "row" },
              elapsed,
              h("div", { class: "metric" }, hrEl, h("small", {}, t("workout.bpm"))),
              h("div", { class: "metric" }, zoneEl, h("small", {}, t("workout.zone"))),
            ),
            gapEl,
            warnEl,
            zonesHost,
            h("button", { class: "danger", "data-testid": "workout-stop", onclick: () => void controller.stop() }, t("workout.stop")),
            footnote(),
          ),
        );
      } else {
        const summary = controller.summary();
        fill(
          el,
          h(
            "section",
            { class: "card", "data-testid": "module-workouts" },
            h("h2", {}, t("workout.summaryTitle")),
            summary ? h("p", { class: "muted" }, formatDateTime(summary.startedAt)) : null,
            summary ? summaryCard(summary) : null,
            h("p", { class: "footnote", "data-testid": "workout-saved" }, store.persistent ? t("workout.saved") : t("workout.savedPageOnly")),
            h("button", { class: "primary", "data-testid": "workout-new", onclick: () => controller.reset() }, t("workout.new")),
            footnote(),
          ),
        );
      }
      drawnState = view.state;
    };

    const update = (view: WorkoutView) => {
      if (view.state !== drawnState) draw(view);
      if (view.state !== "running") return;
      if (elapsed) elapsed.textContent = formatDuration(view.elapsedMs);
      if (hrEl) hrEl.textContent = view.hr === null ? "--" : String(view.hr);
      if (zoneEl) {
        zoneEl.textContent = view.zone === null ? "--" : `${zoneName(view.zone)} (${zoneHint(view.zone)})`;
        zoneEl.setAttribute("data-zone", view.zone === null ? "" : String(view.zone));
      }
      if (gapEl) {
        gapEl.hidden = !view.gapOpen;
        gapEl.textContent = view.gapOpen ? t("workout.gapOpen") : "";
      }
      if (warnEl) {
        warnEl.hidden = view.warning === null;
        warnEl.textContent = view.warning ?? "";
      }
      if (zonesHost) {
        const run = controller.liveZones();
        zonesHost.replaceChildren(zoneRows(run, maxHr, view.zone));
      }
    };

    update(controller.view());
    const off = controller.on("update", update);
    teardown = () => off();
    // a language change draws the card again from the controller's state: nothing is sent
    redraw = () => {
      drawnState = null;
      update(controller.view());
    };
  },

  unmount() {
    teardown?.();
    teardown = null;
    redraw = null;
  },

  relabel() {
    redraw?.();
  },
};

export default workouts;
