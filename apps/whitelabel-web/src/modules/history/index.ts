// History: finished workouts and fetched sleep nights, from the local store.

import { fill, h } from "../../dom";
import { clockOf, formatDate, formatDateTime, formatDuration, formatMinutes } from "../../format";
import { fmtNumber, t } from "../../i18n";
import type { StoredItem } from "../../store";
import type { FeatureModule, ModuleContext } from "../types";

let teardown: (() => void) | null = null;
let redraw: (() => void) | null = null;

function itemRow(item: StoredItem): HTMLElement {
  if (item.kind === "workout") {
    const s = item.summary;
    const line = [
      t("history.workoutLine", { duration: formatDuration(s.durationMs), avg: s.avgHr ?? "--", max: s.maxHrSeen ?? "--" }),
      s.steps === null ? "" : t("history.steps", { steps: fmtNumber(s.steps) }),
      s.gaps.length > 0 ? t("history.dropped", { count: s.gaps.length }) : "",
    ]
      .filter(Boolean)
      .join(", ");
    return h(
      "div",
      { class: "card", "data-testid": "history-workout" },
      h("strong", {}, t("history.workoutTitle", { when: formatDateTime(s.startedAt) })),
      h("p", { class: "muted" }, line),
    );
  }
  const total = item.night.stages.reduce((sum, s) => sum + s.minutes, 0);
  return h(
    "div",
    { class: "card", "data-testid": "history-sleep" },
    h("strong", {}, t("history.sleepTitle", { date: formatDate(item.endAt) })),
    h("p", { class: "muted" }, t("history.sleepLine", { from: clockOf(item.night.startMin), to: clockOf(item.night.endMin), duration: formatMinutes(total) })),
  );
}

const history: FeatureModule = {
  id: "history",
  get title() {
    return t("module.history");
  },
  requires: [],

  mount(el: HTMLElement, ctx: ModuleContext) {
    const { store } = ctx;
    const render = () => {
      const items = store.list();
      fill(
        el,
        h(
          "section",
          { class: "card", "data-testid": "module-history" },
          h(
            "div",
            { class: "row" },
            h("h2", {}, t("module.history")),
            items.length > 0 ? h("button", { "data-testid": "history-clear", onclick: () => store.clear() }, t("history.clear")) : null,
          ),
          store.persistent ? null : h("p", { class: "banner warning", "data-testid": "history-not-saved" }, t("history.notSaved")),
          items.length === 0 ? h("p", { class: "muted", "data-testid": "history-empty" }, t("history.empty")) : null,
        ),
        ...items.map(itemRow),
      );
    };
    render();
    const off = store.onChange(render);
    redraw = render;
    teardown = () => off();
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

export default history;
