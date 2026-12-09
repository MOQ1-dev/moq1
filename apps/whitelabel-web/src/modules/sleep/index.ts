// Sleep: reads the sleep log over the big-data channel and lists the nights with start, end and a
// bar of light, deep, REM and awake minutes. Fetched nights are saved to History.

import { fill, h } from "../../dom";
import { errorParam } from "../../errors";
import { clockOf, confidenceNote, formatDate, formatMinutes } from "../../format";
import { t, tn, type Key } from "../../i18n";
import { CMD, STAGE } from "../../names";
import { sleepOf, type SleepNight, type SleepStage } from "../../readings";
import { nightTimes } from "../../store";
import type { FeatureModule, ModuleContext } from "../types";

let teardown: (() => void) | null = null;
let redraw: (() => void) | null = null;

const STAGE_CLASS: Record<string, string> = {
  [STAGE.light]: "stage-light",
  [STAGE.deep]: "stage-deep",
  [STAGE.rem]: "stage-rem",
  [STAGE.awake]: "stage-awake",
};

const STAGE_KEY: Record<string, Key> = {
  [STAGE.light]: "sleep.stageLight",
  [STAGE.deep]: "sleep.stageDeep",
  [STAGE.rem]: "sleep.stageRem",
  [STAGE.awake]: "sleep.stageAwake",
};

function stageLabel(stage: SleepStage["stage"]): string {
  if (typeof stage !== "string") return t("sleep.stageUnnamed", { stage });
  const key = STAGE_KEY[stage];
  return key ? t(key) : stage;
}

/** Minutes per stage; stages the spec does not name are kept apart, never folded into a named one. */
export function stageTotals(night: SleepNight): { stage: SleepStage["stage"]; minutes: number }[] {
  const totals = new Map<SleepStage["stage"], number>();
  for (const s of night.stages) totals.set(s.stage, (totals.get(s.stage) ?? 0) + s.minutes);
  const order = [STAGE.light, STAGE.deep, STAGE.rem, STAGE.awake] as string[];
  return [...totals.entries()]
    .map(([stage, minutes]) => ({ stage, minutes }))
    .sort((a, b) => {
      const ia = order.indexOf(String(a.stage));
      const ib = order.indexOf(String(b.stage));
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
}

export function nightCard(night: SleepNight, now: Date = new Date()): HTMLElement {
  const { startAt, endAt } = nightTimes(night, now);
  const totals = stageTotals(night);
  const all = totals.reduce((total, s) => total + s.minutes, 0);
  return h(
    "div",
    { class: "card", "data-testid": "sleep-night" },
    h("strong", {}, formatDate(endAt)),
    h(
      "p",
      { class: "muted" },
      t("sleep.inBed", { from: clockOf(night.startMin), to: clockOf(night.endMin), duration: formatMinutes((endAt - startAt) / 60000) }),
    ),
    h(
      "div",
      { class: "stagebar", role: "img", "aria-label": totals.map((s) => t("sleep.stageMinutes", { stage: stageLabel(s.stage), minutes: s.minutes })).join(", ") },
      ...totals.map((s) =>
        h("span", { class: STAGE_CLASS[String(s.stage)] ?? "stage-other", style: `width:${all > 0 ? (s.minutes / all) * 100 : 0}%` }),
      ),
    ),
    h(
      "p",
      { class: "footnote", "data-testid": "sleep-stages" },
      totals.map((s) => `${stageLabel(s.stage)} ${formatMinutes(s.minutes)}`).join(", ") || t("sleep.noStages"),
    ),
  );
}

const sleep: FeatureModule = {
  id: "sleep",
  get title() {
    return t("module.sleep");
  },
  requires: ["sleep_history"],

  mount(el: HTMLElement, ctx: ModuleContext) {
    const { session, store, capabilities } = ctx;
    let mounted = true;
    // What is on screen, kept apart from the elements so a language change can draw it again
    // (`relabel`) without asking the band for the sleep log a second time.
    let nights: SleepNight[] = [];
    let loading = false;
    let statusText: () => string = () => t("sleep.reading");
    let unknownFields: string[] = [];

    const paint = () => {
      const note = confidenceNote([[t("confidence.sleep"), capabilities.sleep_history]]);
      fill(
        el,
        h(
          "section",
          { class: "card", "data-testid": "module-sleep" },
          h(
            "div",
            { class: "row" },
            h("h2", {}, t("module.sleep")),
            h("button", { "data-testid": "sleep-refresh", disabled: loading, onclick: () => void load() }, t("sleep.refresh")),
          ),
          h("p", { class: "muted", "data-testid": "sleep-status" }, statusText()),
          h("div", { "data-testid": "sleep-list" }, ...nights.map((n) => nightCard(n))),
          h("p", { class: "footnote" }, [t("sleep.unnamedNote"), note].filter(Boolean).join(" ")),
          h(
            "p",
            { class: "footnote", "data-testid": "sleep-unknown" },
            unknownFields.length > 0 ? t("sleep.unknownConfidence", { fields: unknownFields.join(", ") }) : "",
          ),
        ),
      );
    };
    paint();

    async function load(): Promise<void> {
      loading = true;
      statusText = () => t("sleep.reading");
      paint();
      try {
        const answer = await session.request(CMD.sleepHistory, {}, { timeoutMs: 8000 });
        if (!mounted) return;
        nights = answer ? sleepOf(answer) : [];
        statusText = () => (nights.length === 0 ? t("sleep.none") : `${tn("count.night", nights.length)}.`);
        unknownFields = answer ? [...answer.unknownFields] : [];
        if (nights.length > 0) {
          const readAt = new Date();
          // only nights that are new or changed go to the webhook: opening Sleep again sends nothing
          const changed = store.addSleep(nights, readAt);
          void ctx.webhook.sleepSynced(changed, ctx.device, readAt);
        }
      } catch (err) {
        if (mounted) {
          const message = errorParam(err);
          statusText = () => t("sleep.failed", { message });
        }
      } finally {
        if (mounted) {
          loading = false;
          paint();
        }
      }
    }

    void load();
    redraw = paint;
    teardown = () => {
      mounted = false;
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

export default sleep;
