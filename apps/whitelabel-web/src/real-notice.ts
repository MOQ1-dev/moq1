// The permission notice shown before the browser's device chooser opens. It says what the app reads
// (as much as its enabled modules need), that it sets the device's clock, that nothing leaves the
// browser, how to stop, and that only a few commands are verified on hardware so far. It is an inline
// card, reachable by keyboard: Escape cancels, and the app moves focus to it when it opens.

import { h } from "./dom";
import { fmtList, t, type Key } from "./i18n";

/** What each module of the app asks the device for, in plain words. A module that reads nothing
 *  from the device (integrations) is not listed. */
const READS: Readonly<Record<string, Key>> = {
  live: "real.notice.reads.live",
  workouts: "real.notice.reads.workouts",
  sleep: "real.notice.reads.sleep",
  history: "real.notice.reads.history",
};

/** The reads to name: the ones every session makes, then one per enabled module that reads more. */
export function readItems(enabledModules: readonly string[]): string[] {
  const items = [t("real.notice.reads.base")];
  for (const id of enabledModules) {
    const key = READS[id];
    if (key) items.push(t(key));
  }
  return items;
}

export interface RealNoticeOptions {
  /** The ids of the modules this brand and device show. */
  enabledModules: readonly string[];
  /** Runs inside the click on "continue": the chooser must be opened from here (a user gesture). */
  onContinue(): void;
  onCancel(): void;
  /** A device this site was allowed before: "reconnect to ..." skips the chooser (the click is the
   *  user gesture, as for "continue"). */
  reconnect?: { name: string; onReconnect(): void };
}

export function realNotice(options: RealNoticeOptions): HTMLElement {
  const title = h("h2", { id: "real-notice-title" }, t("real.notice.title"));
  const card = h(
    "section",
    {
      class: "card real-notice",
      role: "region",
      "aria-labelledby": "real-notice-title",
      tabindex: "-1",
      "data-testid": "real-notice",
      onkeydown: (ev) => {
        if ((ev as KeyboardEvent).key === "Escape") options.onCancel();
      },
    },
    title,
    h("p", { "data-testid": "real-notice-reads" }, t("real.notice.reads", { items: fmtList(readItems(options.enabledModules)) })),
    h("p", {}, t("real.notice.clock")),
    h("p", { "data-testid": "real-notice-stays" }, t("real.notice.stays")),
    h("p", {}, t("real.notice.chooser")),
    h("p", {}, t("real.notice.stop")),
    h("p", { class: "muted" }, t("real.notice.wellness")),
    h("p", { "data-testid": "real-notice-unverified" }, t("real.notice.unverified")),
    h(
      "div",
      { class: "notice-actions" },
      h("button", { class: "primary", "data-testid": "real-continue", onclick: () => options.onContinue() }, t("real.notice.continue")),
      options.reconnect
        ? h("button", { "data-testid": "real-reconnect", onclick: () => options.reconnect?.onReconnect() }, t("real.reconnect", { name: options.reconnect.name }))
        : null,
      h("button", { "data-testid": "real-cancel", onclick: () => options.onCancel() }, t("real.notice.cancel")),
    ),
    options.reconnect ? h("p", { class: "muted", "data-testid": "real-reconnect-note" }, t("real.reconnect.note")) : null,
  );
  return card;
}
