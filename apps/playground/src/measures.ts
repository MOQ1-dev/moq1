// The measurements panel of the playground (its own chunk, loaded the first time [M] opens it). For the
// picked device it lists what the spec says the unit can measure: name, one line, whether the spec for
// it is verified, a tag where the value is an estimate, the battery cost, and, where the spec has the
// bytes, a switch and an interval for the automatic measurement. On the twin a switch writes to the
// twin in this browser and then reads the setting back, so what shows is what the twin answered. While
// a real unit is connected the settings are read from it and nothing is written.
//
// Medical-grade and sensitive measures sit in a collapsed section with no switch: the spec has no
// settings bytes for them yet. A measure the unit's own support flags say it lacks is not drawn.

import type { DeviceId, Measure } from "@moq1/sdk";
import { measuresFor } from "./session.ts";
import { h } from "./dom.ts";
import type { Lang } from "./lang.ts";
import { intervalOptions, listMeasures, needsDisclaimer, readRequest, readState, writeRequest, type Listing } from "./measures/list.ts";
import { measureName, mt, type Key } from "./measures/i18n.ts";
import type { MeasureAccess, SupportFields } from "./measures/types.ts";
import "./measures/measures.css";

const DOCS_URL = "https://github.com/MOQ1-dev/moq1/blob/main/docs/measures.md";

export interface MeasuresOptions {
  lang: Lang;
  deviceId: string;
  /** How to reach the device now (the twin, or a connected unit); null while the twin is not ready. */
  access(): MeasureAccess | null;
  /** The close button: the page switches the panel off. */
  onClose(): void;
}

export interface MeasuresHandle {
  readonly el: HTMLElement;
  setLang(lang: Lang): void;
  setDevice(deviceId: string): void;
  /** The way to reach the device may have changed (the twin started, a real unit connected or left). */
  refresh(): void;
  dispose(): void;
}

export function createMeasures(root: HTMLElement, options: MeasuresOptions): MeasuresHandle {
  return new Measures(root, options);
}

/** What was last read back for a measure. */
interface Seen {
  on: boolean;
  interval: number | null;
}

/** What a row says under its controls; "readBack" is worded from what was read, in the page's language. */
type Note = "reading" | "writing" | "noAnswer" | "readBack" | null;

class Measures implements MeasuresHandle {
  readonly el: HTMLElement;
  private lang: Lang;
  private deviceId: string;
  private run = 0;
  private disposed = false;
  private mode: "twin" | "real" | "none" = "none";
  private listing: Listing | null = null;
  private readonly seen = new Map<string, Seen>();
  private readonly busy = new Set<string>();
  private readonly notes = new Map<string, Note>();
  private readonly body = h("div", { class: "ms-body", "data-testid": "measures-body" });

  constructor(
    root: HTMLElement,
    private readonly options: MeasuresOptions,
  ) {
    this.lang = options.lang;
    this.deviceId = options.deviceId;
    this.el = h("section", { class: "ms", "aria-labelledby": "ms-heading", "data-testid": "measures" }, this.body);
    root.replaceChildren(this.el);
    this.draw();
    void this.load();
  }

  // --- the handle

  setLang(lang: Lang): void {
    this.lang = lang;
    this.draw();
  }

  setDevice(deviceId: string): void {
    if (deviceId === this.deviceId) return;
    this.deviceId = deviceId;
    this.seen.clear();
    this.notes.clear();
    this.listing = null;
    this.draw();
    void this.load();
  }

  refresh(): void {
    const mode = this.options.access()?.mode ?? "none";
    if (mode !== this.mode) void this.load();
  }

  dispose(): void {
    this.disposed = true;
    this.run += 1;
    this.el.remove();
  }

  // --- words

  private t(key: Key, params?: Record<string, string | number>): string {
    return mt(this.lang, key, params);
  }

  // --- loading: the support flags first, then every setting once

  private async load(): Promise<void> {
    const run = ++this.run;
    const access = this.options.access();
    this.mode = access?.mode ?? "none";
    this.seen.clear();
    this.notes.clear();
    let fields: SupportFields | null = null;
    if (access) {
      try {
        fields = await access.supportFields();
      } catch {
        fields = null; // not known: nothing is hidden
      }
      if (this.disposed || run !== this.run) return;
    }
    this.listing = listMeasures(measuresFor(this.deviceId as DeviceId), fields);
    this.draw();
    if (!access) return;
    for (const m of this.listing.main) {
      if (m.settings === null) continue;
      await this.read(access, m, run);
      if (this.disposed || run !== this.run) return;
    }
  }

  /** Read one setting and keep what the answer says. */
  private async read(access: MeasureAccess, m: Measure, run: number): Promise<boolean> {
    const s = m.settings;
    if (s === null) return false;
    this.setNote(m.key, "reading");
    let answer: Record<string, unknown> | undefined;
    try {
      answer = await access.request(s.command, readRequest());
    } catch {
      answer = undefined;
    }
    if (this.disposed || run !== this.run) return false;
    const state = answer ? readState(s, answer) : null;
    if (state === null) {
      this.setNote(m.key, "noAnswer");
      return false;
    }
    this.seen.set(m.key, state);
    this.setNote(m.key, "readBack");
    return true;
  }

  private noteText(key: string, note: Note): string {
    if (note === null) return "";
    if (note !== "readBack") return this.t(note);
    const state = this.seen.get(key);
    if (!state) return "";
    const word = this.t(state.on ? "switchOn" : "switchOff");
    return state.interval === null
      ? this.t("readBack", { state: word })
      : this.t("readBackEvery", { state: word, minutes: state.interval });
  }

  /** A switch or an interval was changed: write, then read back. The row shows what the read says. */
  private async write(m: Measure, on: boolean, interval: number | null): Promise<void> {
    const access = this.options.access();
    const s = m.settings;
    if (!access || access.mode !== "twin" || s === null) return;
    const run = this.run;
    this.busy.add(m.key);
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.testid : undefined;
    this.setNote(m.key, "writing");
    this.drawRow(m.key);
    try {
      await access.request(s.command, writeRequest(s, on, interval ?? this.seen.get(m.key)?.interval ?? null));
    } catch {
      // the read below says what the twin holds
    }
    if (this.disposed || run !== this.run) return;
    await this.read(access, m, run);
    if (this.disposed || run !== this.run) return;
    this.busy.delete(m.key);
    this.drawRow(m.key);
    // the row was drawn again while it was busy: the control the builder used gets its focus back
    if (focused?.startsWith(`measure-${m.key}-`)) this.body.querySelector<HTMLElement>(`[data-testid="${focused}"]`)?.focus();
  }

  private setNote(key: string, note: Note): void {
    this.notes.set(key, note);
    this.drawRow(key);
  }

  // --- drawing

  private draw(): void {
    const listing = this.listing;
    const close = h("button", { type: "button", class: "ms-close", "aria-label": this.t("close"), "data-testid": "measures-close" }, "[x]");
    close.addEventListener("click", () => this.options.onClose());
    const parts: (Node | null)[] = [
      h("header", { class: "ms-head" }, h("h2", { id: "ms-heading" }, this.t("heading")), close),
      h("p", { class: "ms-note", "data-testid": "measures-intro" }, this.t("intro")),
      h(
        "p",
        { class: "ms-note", "data-testid": "measures-mode" },
        this.t(this.mode === "real" ? "modeReal" : "modeTwin"),
      ),
      this.mode === "real" ? h("p", { class: "ms-warn", "data-testid": "measures-real-readonly" }, this.t("realReadOnly")) : null,
      h(
        "p",
        { class: "ms-note", "data-testid": "measures-docs" },
        this.t("docsLine"),
        h("a", { href: DOCS_URL, target: "_blank", rel: "noopener", "data-testid": "measures-docs-link" }, this.t("docsLink")),
      ),
    ];
    if (listing === null) {
      parts.push(h("p", { class: "ms-note", role: "status" }, this.t(this.options.access() ? "reading" : "notReady")));
    } else {
      if (needsDisclaimer(listing)) {
        parts.push(h("p", { class: "ms-disclaimer", role: "note", "data-testid": "measures-disclaimer" }, this.t("disclaimer")));
      }
      if (listing.main.length === 0 && listing.medical.length === 0) parts.push(h("p", { class: "ms-note" }, this.t("empty")));
      const rows = h("ul", { class: "ms-list", "data-testid": "measures-list" });
      for (const m of listing.main) rows.append(this.row(m, false));
      parts.push(rows);
      if (listing.medical.length > 0) {
        const inner = h("ul", { class: "ms-list" });
        for (const m of listing.medical) inner.append(this.row(m, true));
        parts.push(
          h(
            "details",
            { class: "ms-medical", "data-testid": "measures-medical" },
            h("summary", { "data-testid": "measures-medical-summary" }, this.t("medicalHeading")),
            h("p", { class: "ms-note" }, this.t("medicalNote")),
            inner,
          ),
        );
      }
      if (listing.hidden.length > 0) {
        const names = listing.hidden.map((m) => measureName(this.lang, m.key)).join(", ");
        parts.push(h("p", { class: "ms-note", "data-testid": "measures-hidden" }, this.t("hidden", { names })));
      }
    }
    this.body.replaceChildren(...parts.filter((p): p is Node => p !== null));
  }

  /** Redraw one row in place (after a read or a write), keeping the rest of the panel and its focus. */
  private drawRow(key: string): void {
    const old = this.body.querySelector(`[data-measure="${key}"]`);
    const m = [...(this.listing?.main ?? []), ...(this.listing?.medical ?? [])].find((x) => x.key === key);
    if (!old || !m) return;
    const hadFocus = old.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.testid : null;
    const next = this.row(m, old.closest(".ms-medical") !== null);
    old.replaceWith(next);
    if (hadFocus) {
      const again = next.querySelector<HTMLElement>(`[data-testid="${hadFocus}"]`);
      if (again && !(again as HTMLInputElement).disabled) again.focus();
    }
  }

  private row(m: Measure, guarded: boolean): HTMLElement {
    const name = measureName(this.lang, m.key);
    const level = m.battery;
    const chips: HTMLElement[] = [
      h(
        "span",
        { class: m.verified ? "ms-chip ms-ok" : "ms-chip", "data-testid": `measure-${m.key}-chip` },
        this.t(m.verified ? "verified" : "unverified"),
      ),
    ];
    if (m.tags.medical) chips.push(h("span", { class: "ms-tag", "data-testid": `measure-${m.key}-tag-medical` }, this.t("tagMedical")));
    if (m.tags.sensitive) chips.push(h("span", { class: "ms-tag", "data-testid": `measure-${m.key}-tag-sensitive` }, this.t("tagSensitive")));
    if (m.tags.estimate) chips.push(h("span", { class: "ms-tag", "data-testid": `measure-${m.key}-tag-estimate` }, this.t("tagEstimate")));
    const meta = h(
      "p",
      { class: "ms-meta" },
      `${this.t("battery")}${this.t(level)}`,
      " · ",
      h("span", { "data-testid": `measure-${m.key}-confidence` }, `${this.t("confidence")}${m.confidence}`),
    );
    const row = h(
      "li",
      { class: "ms-row", "data-measure": m.key, "data-testid": `measure-${m.key}`, "data-guarded": guarded ? "yes" : "no" },
      h("div", { class: "ms-title" }, h("strong", { class: "ms-name" }, name), ...chips),
      h("p", { class: "ms-summary" }, m.summary),
      meta,
    );
    const s = m.settings;
    if (guarded) return row; // no switch: the spec has no settings bytes for these yet
    if (s === null) {
      row.append(h("p", { class: "ms-missing", "data-testid": `measure-${m.key}-missing` }, this.t("missing")));
      return row;
    }
    const state = this.seen.get(m.key) ?? null;
    const writable = this.mode === "twin" && !this.busy.has(m.key);
    const sw = h("input", {
      type: "checkbox",
      role: "switch",
      "aria-label": this.t("switchAria", { name }),
      "data-testid": `measure-${m.key}-switch`,
    });
    sw.checked = state?.on ?? false;
    sw.disabled = !writable || state === null;
    sw.addEventListener("change", () => void this.write(m, sw.checked, null));
    const controls = h(
      "div",
      { class: "ms-controls" },
      h("label", { class: "ms-switch" }, sw, " ", h("span", {}, this.t(sw.checked ? "switchOn" : "switchOff"))),
    );
    if (s.intervalField !== null) {
      const sel = h("select", { "aria-label": this.t("intervalAria", { name }), "data-testid": `measure-${m.key}-interval` });
      for (const minutes of intervalOptions(s, state?.interval ?? null)) {
        sel.append(h("option", { value: minutes }, String(minutes)));
      }
      if (state?.interval != null) sel.value = String(state.interval);
      sel.disabled = !writable || state === null;
      sel.addEventListener("change", () => void this.write(m, sw.checked, Number(sel.value)));
      controls.append(h("label", { class: "ms-interval" }, this.t("intervalLabel"), " ", sel, " ", this.t("intervalUnit")));
    }
    row.append(controls);
    const note = this.notes.get(m.key) ?? null;
    row.dataset.state = state === null ? "unknown" : state.on ? "on" : "off";
    row.append(
      h(
        "p",
        { class: "ms-status", role: "status", "aria-live": "polite", "data-testid": `measure-${m.key}-status` },
        this.noteText(m.key, note),
      ),
    );
    return row;
  }
}
