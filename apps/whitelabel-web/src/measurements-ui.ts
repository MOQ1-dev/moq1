// The "measurements" panel: one row per measure the device has, with the automatic-measurement
// switch and interval. It is a closed panel next to "about this connection": nothing is read from
// the device until the person opens it, so the main screens and the stand demo are untouched.
// On a real device the settings are read, but written only after an explicit, off-by-default
// switch. Menstruation is only a device setting here: nothing about it is stored or sent.

import { measuresFor, type DeviceId, type FieldValues, type Measure, type MeasureKey } from "@moq1/sdk";
import type { Brand } from "./brand";
import { fill, h } from "./dom";
import { errorParam } from "./errors";
import { t, type Key } from "./i18n";
import { hasEstimates, listedMeasures, readRequest, readState, writeRequest, type SettingState } from "./measurements";
import type { Session } from "./session";
import type { TransportKind } from "./transport";

export interface MeasurementsContext {
  session: Session;
  deviceId: DeviceId;
  mode: TransportKind;
  brand: Brand;
}

type Status = "loading" | "ready" | "saving" | "error";

interface Row {
  measure: Measure;
  status: Status;
  state: SettingState;
  last: FieldValues;
  error?: ReturnType<typeof errorParam>;
}

/** The name and the one-line description of each measure, by its key. */
const WORDS: Record<MeasureKey, { name: Key; line: Key }> = {
  heart_rate: { name: "measures.heart_rate.name", line: "measures.heart_rate.line" },
  spo2: { name: "measures.spo2.name", line: "measures.spo2.line" },
  hrv: { name: "measures.hrv.name", line: "measures.hrv.line" },
  stress: { name: "measures.stress.name", line: "measures.stress.line" },
  temperature: { name: "measures.temperature.name", line: "measures.temperature.line" },
  blood_pressure: { name: "measures.blood_pressure.name", line: "measures.blood_pressure.line" },
  blood_sugar: { name: "measures.blood_sugar.name", line: "measures.blood_sugar.line" },
  lipids: { name: "measures.lipids.name", line: "measures.lipids.line" },
  ecg: { name: "measures.ecg.name", line: "measures.ecg.line" },
  menstruation: { name: "measures.menstruation.name", line: "measures.menstruation.line" },
  steps: { name: "measures.steps.name", line: "measures.steps.line" },
  sleep: { name: "measures.sleep.name", line: "measures.sleep.line" },
};

const BATTERY: Record<Measure["battery"], Key> = {
  low: "measures.battery.low",
  medium: "measures.battery.medium",
  high: "measures.battery.high",
};

export class MeasurementsView {
  readonly panel = h("details", { class: "about measurements", "data-testid": "measurements", hidden: true });
  private ctx: MeasurementsContext | null = null;
  private rows: Row[] = [];
  private listed: Measure[] = [];
  private allowRealWrites = false;
  private run = 0;

  constructor() {
    this.panel.addEventListener("toggle", () => {
      if (this.panel.open) void this.load();
    });
  }

  /** A device is connected: list what it has (nothing is read yet). `null` when it is gone. */
  attach(ctx: MeasurementsContext | null): void {
    this.run += 1;
    this.ctx = ctx;
    this.rows = [];
    this.allowRealWrites = false;
    this.listed = ctx
      ? listedMeasures(measuresFor(ctx.deviceId), ctx.session.supportFields(), { medical: ctx.brand.medicalMeasures })
      : [];
    this.panel.hidden = this.listed.length === 0;
    this.draw();
    if (ctx && this.panel.open) void this.load();
  }

  /** The language changed: draw the words again, send nothing. */
  relabel(): void {
    this.draw();
  }

  private canWrite(): boolean {
    return this.ctx?.mode !== "ble" || this.allowRealWrites;
  }

  private async load(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const run = ++this.run;
    this.rows = this.listed.map((measure) => ({ measure, status: "loading", state: { enabled: null, interval: null }, last: {} }));
    this.draw();
    for (const row of this.rows) {
      if (!row.measure.settings) {
        row.status = "ready";
        continue;
      }
      await this.read(ctx, row, run);
      if (run !== this.run) return;
      this.draw();
    }
    this.draw();
  }

  private async read(ctx: MeasurementsContext, row: Row, run: number): Promise<void> {
    const s = row.measure.settings;
    if (!s) return;
    try {
      const d = await ctx.session.request(s.command, readRequest());
      if (run !== this.run) return;
      row.last = d?.fields ?? {};
      row.state = readState(row.measure, row.last);
      row.status = "ready";
      delete row.error;
    } catch (err) {
      if (run !== this.run) return;
      row.status = "error";
      row.error = errorParam(err);
    }
  }

  /** Write one change, then read the setting back: what is shown is what the device says. */
  private async change(row: Row, change: { enabled: boolean; interval?: number }): Promise<void> {
    const ctx = this.ctx;
    const s = row.measure.settings;
    if (!ctx || !s || !this.canWrite()) return;
    const run = this.run;
    row.status = "saving";
    this.draw();
    try {
      const requestFields = (ctx.session.codec.command(s.command).request?.fields ?? []).map((f) => f.name);
      await ctx.session.request(s.command, writeRequest(row.measure, row.last, requestFields, change));
      if (run !== this.run) return;
      await this.read(ctx, row, run);
    } catch (err) {
      if (run !== this.run) return;
      row.status = "error";
      row.error = errorParam(err);
    }
    if (run === this.run) this.draw();
  }

  // --- drawing

  private draw(): void {
    const ctx = this.ctx;
    const hadFocus = this.panel.contains(document.activeElement) ? document.activeElement?.getAttribute("data-testid") : null;
    const open = this.panel.open;
    const real = ctx?.mode === "ble";
    fill(
      this.panel,
      h("summary", { "data-testid": "measurements-summary" }, t("measures.summary")),
      h("h3", {}, t("measures.title")),
      h("p", { class: "muted" }, t("measures.hint")),
      hasEstimates(this.listed) ? h("p", { class: "banner warning", "data-testid": "measures-disclaimer", role: "note" }, t("measures.disclaimer")) : null,
      real
        ? h(
            "div",
            { class: "measure-real" },
            h(
              "label",
              { class: "measure-switch" },
              h("input", {
                type: "checkbox",
                role: "switch",
                "data-testid": "measures-real-write",
                checked: this.allowRealWrites,
                onchange: (e: Event) => {
                  this.allowRealWrites = (e.target as HTMLInputElement).checked;
                  this.draw();
                },
              }),
              h("span", {}, t("measures.real.switch")),
            ),
            h("p", { class: "muted", "data-testid": "measures-real-note" }, t("measures.real.note")),
          )
        : null,
      this.listed.length === 0 ? h("p", { class: "muted" }, t("measures.empty")) : null,
      h("ul", { class: "measure-list" }, ...(this.rows.length > 0 ? this.rows : this.listed.map((measure) => this.placeholder(measure))).map((row) => this.drawRow(row))),
    );
    this.panel.open = open;
    if (hadFocus) this.panel.querySelector<HTMLElement>(`[data-testid="${hadFocus}"]`)?.focus();
  }

  private placeholder(measure: Measure): Row {
    return { measure, status: "loading", state: { enabled: null, interval: null }, last: {} };
  }

  private drawRow(row: Row): HTMLElement {
    const { measure } = row;
    const s = measure.settings;
    const name = t(WORDS[measure.key].name);
    const stateName = row.status === "ready" ? (row.state.enabled === null ? "unknown" : row.state.enabled ? "on" : "off") : row.status;
    const editable = s !== null && row.status === "ready" && row.state.enabled !== null && this.canWrite();
    return h(
      "li",
      { class: "measure-row", "data-testid": `measures-row-${measure.key}`, "data-state": stateName },
      h(
        "div",
        { class: "measure-head" },
        h("strong", {}, name),
        h(
          "span",
          { class: `chip ${measure.verified ? "verified" : "unverified"}`, "data-testid": `measures-chip-${measure.key}`, "data-confidence": measure.confidence, title: measure.confidence },
          t(measure.verified ? "measures.chip.verified" : "measures.chip.unverified"),
        ),
        measure.tags.estimate ? h("span", { class: "chip estimate", "data-testid": `measures-estimate-${measure.key}` }, t("measures.tag.estimate")) : null,
      ),
      h("p", { class: "muted" }, t(WORDS[measure.key].line)),
      h("p", { class: "muted measure-battery" }, t(BATTERY[measure.battery])),
      s === null
        ? h("p", { class: "muted", "data-testid": `measures-missing-${measure.key}` }, t("measures.settingsMissing"))
        : h(
            "div",
            { class: "measure-controls" },
            h(
              "label",
              { class: "measure-switch" },
              h("input", {
                type: "checkbox",
                role: "switch",
                "data-testid": `measures-switch-${measure.key}`,
                "aria-label": t("measures.switch.label", { name }),
                checked: row.state.enabled === true,
                disabled: !editable,
                onchange: (e: Event) => void this.change(row, { enabled: (e.target as HTMLInputElement).checked }),
              }),
              h("span", { "data-testid": `measures-state-${measure.key}` }, this.stateText(row)),
            ),
            s.intervalField !== null && s.intervalChoices
              ? this.intervalSelect(row, name, s.intervalChoices, editable && row.state.enabled === true)
              : null,
            row.status === "error" ? h("p", { class: "muted", role: "status", "data-testid": `measures-error-${measure.key}` }, t("measures.error", { message: row.error ?? "" })) : null,
            this.ctx?.mode === "ble" && !this.allowRealWrites && row.status === "ready" ? h("p", { class: "muted" }, t("measures.real.locked")) : null,
          ),
    );
  }

  private stateText(row: Row): string {
    if (row.status === "loading") return t("measures.state.loading");
    if (row.status === "saving") return t("measures.state.saving");
    if (row.status === "error") return t("measures.state.unknown");
    return t(row.state.enabled === null ? "measures.state.unknown" : row.state.enabled ? "measures.state.on" : "measures.state.off");
  }

  private intervalSelect(row: Row, name: string, choices: readonly number[], enabled: boolean): HTMLElement {
    const current = row.state.interval;
    const options = current !== null && !choices.includes(current) ? [...choices, current].sort((a, b) => a - b) : choices;
    const select = h(
      "select",
      {
        "data-testid": `measures-interval-${row.measure.key}`,
        "aria-label": t("measures.interval.label", { name }),
        disabled: !enabled,
        onchange: () => void this.change(row, { enabled: true, interval: Number(select.value) }),
      },
      ...options.map((m) => h("option", { value: m, selected: m === current }, t("measures.interval.option", { minutes: m }))),
    );
    return select;
  }
}
