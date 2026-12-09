// The privacy screens: the first-run card (shown above the tabs until the user has confirmed the
// current notice) and the "privacy and your data" panel (always reachable: notice, region,
// consent status, the sharing switch, export and delete). Both are drawn again whenever the
// consent, the saved data or the language changes; what the user typed or chose and has not
// confirmed yet (the sharing box on the card, an open delete question) is kept in this object.

import type { Brand, WebhookEvent } from "../brand";
import { fill, h, type Child } from "../dom";
import { download, sleepCsvOf, workoutsCsvOf } from "../export";
import { fmtDateTime, fmtList, lang, t, type Key } from "../i18n";
import type { HistoryStore, StorageLike } from "../store";
import type { WebhookClient } from "../webhook";
import { NOTICE_VERSION, type ConsentStore } from "./consent";
import { collectUserData, deleteAll, userDataFilename, userDataJson } from "./data";
import { noticeLines, regionName } from "./notice";
import { REGION_IDS, parseRegion } from "./regions";

export interface PrivacyDeps {
  brand: Brand;
  consent: ConsentStore;
  webhook: WebhookClient;
  store: HistoryStore;
  storage: StorageLike | null;
  /** In another page's frame (the Playground): no first-run card, sharing stays off until switched on. */
  embedded: boolean;
  /** The platform's display name, for the export file. */
  platformName: string;
}

const WHAT_KEY: Record<WebhookEvent, Key> = {
  "workout.finished": "privacy.what.workout",
  "sleep.synced": "privacy.what.sleep",
};

const ROOTS = '[data-testid="privacy-first-run"], [data-testid="privacy"]';

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export class PrivacyView {
  /** Holds the first-run card, or nothing. Sits above the tabs. */
  readonly slot = h("div", { class: "privacy-slot" });
  /** The always-reachable panel. */
  readonly panel = h("details", { class: "about privacy", "data-testid": "privacy" });
  private shareDraft = false;
  private confirming = false;

  constructor(private readonly d: PrivacyDeps) {
    d.consent.onChange(() => this.render());
    d.store.onChange(() => this.render());
  }

  render(): void {
    const focus = this.focusKey();
    const open = this.panel.open;
    fill(this.slot, this.d.embedded || !this.d.consent.needsNotice ? null : this.firstRun());
    fill(this.panel, h("summary", {}, t("privacy.summary")), ...this.panelBody());
    this.panel.open = open;
    this.restoreFocus(focus);
  }

  // --- pieces

  private regionSelect(): HTMLSelectElement {
    const current = this.d.consent.region;
    const select = h(
      "select",
      {
        "data-testid": "privacy-region",
        "aria-label": t("privacy.region.label"),
        onchange: () => this.d.consent.setRegion(parseRegion(select.value)),
      },
      ...REGION_IDS.map((id) => h("option", { value: id, selected: id === current }, regionName(id))),
    );
    return select;
  }

  private notice(): HTMLElement {
    const region = this.d.consent.region;
    return h("div", { class: "privacy-notice", "data-testid": "privacy-notice", "data-region": region }, ...noticeLines(region).map((line, i) => h("p", { class: i === 0 ? "" : "muted" }, line)));
  }

  /** "share my workouts with host": the host the webhook would send to, named in the text. */
  private shareText(): string {
    const { webhook } = this.d;
    const what = fmtList(webhook.events.map((e) => t(WHAT_KEY[e])));
    return t("privacy.share.webhook", { host: webhook.host ?? t("integrations.hostUnreadable"), what });
  }

  private statusText(): string {
    const { consent } = this.d;
    const record = consent.current;
    if (!record) return t("privacy.status.none");
    const date = fmtDateTime(Date.parse(record.acknowledgedAt));
    if (consent.needsNotice) return t("privacy.status.stale", { date, version: record.noticeVersion });
    return t("privacy.status.recorded", { date, version: record.noticeVersion, sharing: t(consent.isGranted() ? "privacy.state.on" : "privacy.state.off") });
  }

  // --- the first-run card

  private firstRun(): HTMLElement {
    const { webhook, consent } = this.d;
    let sharing: Child = h("p", { class: "muted", "data-testid": "privacy-shares-nothing" }, t("privacy.shares.nothing"));
    if (webhook.configured) {
      const box = h("input", {
        type: "checkbox",
        "data-testid": "privacy-share-webhook",
        checked: this.shareDraft,
        onchange: () => {
          this.shareDraft = box.checked;
        },
      });
      sharing = h("div", {}, h("label", { class: "privacy-check" }, box, h("span", {}, this.shareText())), h("p", { class: "muted" }, t("privacy.share.help")));
    }
    return h(
      "section",
      { class: "card privacy-card", "data-testid": "privacy-first-run" },
      h("h2", {}, t("privacy.first.heading")),
      this.notice(),
      h("label", { class: "privacy-region" }, h("span", {}, t("privacy.region.label")), this.regionSelect()),
      sharing,
      h(
        "button",
        {
          class: "primary",
          "data-testid": "privacy-continue",
          onclick: () => {
            consent.acknowledge({ region: consent.region, share: webhook.configured && this.shareDraft });
            this.shareDraft = false;
          },
        },
        t("privacy.continue"),
      ),
    );
  }

  // --- the panel

  private panelBody(): Child[] {
    const { webhook, consent, store, embedded } = this.d;
    const items = store.list();
    const workouts = items.filter((i) => i.kind === "workout").length;
    const nights = items.filter((i) => i.kind === "sleep").length;

    let sharing: Child = h("p", { class: "muted", "data-testid": "privacy-shares-nothing" }, t("privacy.shares.nothing"));
    if (webhook.configured) {
      const box = h("input", {
        type: "checkbox",
        "data-testid": "privacy-share-webhook",
        checked: consent.isGranted(),
        // on a first run the card has to be confirmed first
        disabled: !embedded && consent.needsNotice,
        onchange: () => (box.checked ? consent.grant() : consent.withdraw()),
      });
      sharing = h("div", {}, h("label", { class: "privacy-check" }, box, h("span", {}, this.shareText())), h("p", { class: "muted" }, t("privacy.share.help")));
    }

    const deleteBox = this.confirming
      ? h(
          "div",
          { class: "privacy-confirm", role: "alertdialog", "aria-label": t("privacy.delete.heading"), "data-testid": "privacy-delete-question" },
          h("p", {}, t("privacy.delete.warn")),
          h("div", { class: "row" },
            h(
              "button",
              {
                class: "danger",
                "data-testid": "privacy-delete-confirm",
                onclick: () => {
                  this.confirming = false;
                  this.shareDraft = false;
                  deleteAll({ store: this.d.store, consent: this.d.consent, storage: this.d.storage });
                  this.render();
                },
              },
              t("privacy.delete.confirm"),
            ),
            h(
              "button",
              {
                "data-testid": "privacy-delete-cancel",
                onclick: () => {
                  this.confirming = false;
                  this.render();
                },
              },
              t("privacy.delete.cancel"),
            ),
          ),
        )
      : h(
          "button",
          {
            class: "danger",
            "data-testid": "privacy-delete",
            onclick: () => {
              this.confirming = true;
              this.render();
            },
          },
          t("privacy.delete"),
        );

    return [
      this.notice(),
      h("label", { class: "privacy-region" }, h("span", {}, t("privacy.region.label")), this.regionSelect()),
      h("h3", {}, t("privacy.consent.heading")),
      h("p", { "data-testid": "privacy-consent-status" }, this.statusText()),
      consent.persistent ? null : h("p", { class: "banner warning", "data-testid": "privacy-not-saved" }, t("privacy.status.notSaved")),
      sharing,
      h("h3", {}, t("privacy.export.heading")),
      h("p", { class: "muted" }, t("privacy.export.note")),
      h(
        "div",
        { class: "row" },
        h("button", { "data-testid": "privacy-export-json", onclick: () => this.exportAll() }, t("privacy.export.json")),
        h("button", { "data-testid": "privacy-export-workouts-csv", disabled: workouts === 0, onclick: () => download(`workouts-${stamp()}.csv`, "text/csv", workoutsCsvOf(store.list())) }, t("privacy.export.workouts")),
        h("button", { "data-testid": "privacy-export-sleep-csv", disabled: nights === 0, onclick: () => download(`sleep-${stamp()}.csv`, "text/csv", sleepCsvOf(store.list())) }, t("privacy.export.sleep")),
      ),
      h("h3", {}, t("privacy.delete.heading")),
      deleteBox,
    ];
  }

  private exportAll(): void {
    const { brand, consent, store, platformName } = this.d;
    const data = collectUserData({ store, consent, app: { brand: brand.name, platform: platformName, language: lang() }, noticeVersion: NOTICE_VERSION });
    download(userDataFilename(brand.name), "application/json", userDataJson(data));
  }

  // --- keep the keyboard focus across a redraw

  private focusKey(): { root: string; id: string } | null {
    const el = document.activeElement;
    const id = el?.getAttribute("data-testid");
    const root = el?.closest(ROOTS)?.getAttribute("data-testid");
    return id && root ? { root, id } : null;
  }

  private restoreFocus(key: { root: string; id: string } | null): void {
    if (!key) return;
    document.querySelector<HTMLElement>(`[data-testid="${key.root}"] [data-testid="${key.id}"]`)?.focus();
  }
}
