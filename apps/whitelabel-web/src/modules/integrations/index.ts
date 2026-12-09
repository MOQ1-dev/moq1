// Integrations: the webhook's status (host only, last delivery, outbox, retry now) and the export
// of the saved history as CSV or JSON. Needs no device capability.
//
// Exported files and webhook payloads are data, not interface: their headers and field names are
// the same in every language.

import { download, historyJson, sleepCsvOf, workoutsCsvOf } from "../../export";
import { fill, h } from "../../dom";
import { formatDateTime } from "../../format";
import { fmtList, t, tn } from "../../i18n";
import type { DeliveryResult } from "../../outbox";
import { NO_ANSWER_PATTERN } from "../../webhook";
import type { FeatureModule, ModuleContext } from "../types";

let teardown: (() => void) | null = null;
let redraw: (() => void) | null = null;

/** Stands in for the host while the sentence is built, so the host can be shown in bold. */
const HOST_MARK = "@@host@@";

/** The delivery error as shown: the timeout text is translated, the rest (HTTP codes, the browser's
 *  own message) is shown as it came. The timeout text is the one webhook.ts writes
 *  (`noAnswerText`), recognised with the pattern that file exports, so the two cannot drift. */
function errorText(error: string): string {
  const timeout = NO_ANSWER_PATTERN.exec(error);
  return timeout ? t("integrations.timeout", { seconds: timeout[1] as string }) : error;
}

export function lastDeliveryText(last: DeliveryResult | null): string {
  if (!last) return t("integrations.noDelivery");
  const when = formatDateTime(last.at);
  if (last.ok) return t("integrations.delivered", { event: last.event, when, status: last.status ?? "ok" });
  return t("integrations.failed", { event: last.event, when, error: errorText(last.error ?? `HTTP ${last.status ?? "?"}`) });
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

const integrations: FeatureModule = {
  id: "integrations",
  get title() {
    return t("module.integrations");
  },
  requires: [],

  mount(el: HTMLElement, ctx: ModuleContext) {
    const { webhook, store } = ctx;
    const outbox = webhook.outbox;

    const render = () => {
      const items = store.list();
      const workouts = items.filter((i) => i.kind === "workout").length;
      const nights = items.filter((i) => i.kind === "sleep").length;
      const waiting = outbox.size;
      const sharingOn = ctx.sharing.allowed();

      const webhookCard = webhook.configured
        ? h(
            "div",
            { "data-testid": "webhook-status" },
            sharingOn
              ? h(
                  "p",
                  {},
                  // the host is shown in bold, so the sentence is cut around a marker
                  ...t("integrations.sendsTo", { host: HOST_MARK, events: fmtList(webhook.events) })
                    .split(HOST_MARK)
                    .flatMap((part, i) => (i === 0 ? [part] : [h("strong", { "data-testid": "webhook-host" }, webhook.host ?? t("integrations.hostUnreadable")), part])),
                )
              : h("p", { "data-testid": "webhook-sharing-off" }, t("integrations.sharingOff")),
            h("p", { class: "muted", "data-testid": "webhook-last" }, lastDeliveryText(outbox.last)),
            h(
              "p",
              { "data-testid": "webhook-outbox", "data-count": String(waiting) },
              [t("integrations.waiting", { count: waiting }), outbox.dropped > 0 ? t("integrations.dropped", { count: outbox.dropped }) : ""].filter(Boolean).join(" "),
            ),
            h("button", { "data-testid": "webhook-retry", disabled: waiting === 0 || !sharingOn, onclick: () => void webhook.flush(true) }, t("integrations.retry")),
          )
        : h("p", { class: "muted", "data-testid": "webhook-none" }, t("integrations.noWebhook"));

      fill(
        el,
        h(
          "section",
          { class: "card", "data-testid": "module-integrations" },
          h("h2", {}, t("integrations.webhook")),
          webhookCard,
          h("p", { class: "footnote" }, t("integrations.publicNote")),
        ),
        h(
          "section",
          { class: "card", "data-testid": "export-card" },
          h("h2", {}, t("integrations.export")),
          h("p", { class: "muted" }, t("integrations.saved", { workouts: tn("count.workout", workouts), nights: tn("count.night", nights) })),
          h(
            "div",
            { class: "row" },
            h("button", { "data-testid": "export-workouts-csv", disabled: workouts === 0, onclick: () => download(`workouts-${stamp()}.csv`, "text/csv", workoutsCsvOf(store.list())) }, t("integrations.exportWorkouts")),
            h("button", { "data-testid": "export-sleep-csv", disabled: nights === 0, onclick: () => download(`sleep-${stamp()}.csv`, "text/csv", sleepCsvOf(store.list())) }, t("integrations.exportSleep")),
            h("button", { "data-testid": "export-json", disabled: items.length === 0, onclick: () => download(`history-${stamp()}.json`, "application/json", historyJson(store.list())) }, t("integrations.exportAll")),
          ),
        ),
      );
    };

    render();
    const offOutbox = outbox.onChange(render);
    const offStore = store.onChange(render);
    const offConsent = ctx.sharing.onChange(render);
    redraw = render;
    teardown = () => {
      offOutbox();
      offStore();
      offConsent();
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

export default integrations;
