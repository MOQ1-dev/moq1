import { beatPeriod } from "./beat.ts";
import type { ViewLabel, ViewState } from "./types.ts";
import { batteryColor, batteryFill, heartText, labelFor, ledOn } from "./visuals.ts";

const ANNOUNCE_EVERY_MS = 10_000;
const SVG_NS = "http://www.w3.org/2000/svg";

function svg(viewBox: string, path: string, cls: string): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, "svg");
  el.setAttribute("viewBox", viewBox);
  el.setAttribute("class", cls);
  el.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", path);
  p.setAttribute("fill", "currentColor");
  el.appendChild(p);
  return el;
}

const HEART_PATH = "M12 21 C4 14 1 10.5 1 7 A5.2 5.2 0 0 1 12 5.2 A5.2 5.2 0 0 1 23 7 C23 10.5 20 14 12 21 Z";
const BOLT_PATH = "M13 1 L4 13 H10 L9 23 L20 9 H13 Z";

function span(cls: string): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = cls;
  return el;
}

/** The shared readout under the drawing: heart + BPM, battery bar, charging, worn, link. */
export class Overlay {
  readonly root = document.createElement("div");
  private heart: SVGSVGElement;
  private bpm = span("mq-bpm");
  private bpmUnit = span("mq-unit");
  private fill = span("mq-fill");
  private pct = span("mq-pct");
  private battLabel = span("mq-battlabel");
  private bolt: SVGSVGElement;
  private chargeText = span("mq-chargetext");
  private wornEl = span("mq-worn");
  private linkEl = span("mq-link");
  private live = span("mq-sr");
  private last: ViewState | null = null;
  private lastKey = "";
  private lastAnnounce = 0;

  constructor(private labels: Partial<Record<ViewLabel, string>> | undefined) {
    this.root.className = "mq-hud";
    // The numbers change every beat, so the group itself is not a live region. A hidden summary
    // is announced instead, rarely (see `announce`).
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", labelFor(labels, "readout"));
    this.live.className = "mq-sr";
    this.live.setAttribute("role", "status");
    this.live.setAttribute("aria-live", "polite");

    const hr = span("mq-hr");
    this.heart = svg("0 0 24 24", HEART_PATH, "mq-heart beat");
    hr.append(this.heart, this.bpm, this.bpmUnit);

    const batt = span("mq-batt");
    const bar = span("mq-bar");
    bar.appendChild(this.fill);
    this.bolt = svg("0 0 24 24", BOLT_PATH, "mq-bolt");
    batt.append(this.battLabel, bar, this.pct, this.bolt, this.chargeText);

    const flags = span("mq-flags");
    flags.append(this.wornEl, this.linkEl);

    this.root.append(hr, batt, flags, this.live);
  }

  /** Hidden summary for screen readers: at most every 10 s, or at once when a flag changes. */
  private announce(s: ViewState): void {
    const key = `${s.worn}|${s.charging}|${s.link_up}`;
    const now = Date.now();
    if (key === this.lastKey && now - this.lastAnnounce < ANNOUNCE_EVERY_MS) return;
    this.lastKey = key;
    this.lastAnnounce = now;
    const l = (k: ViewLabel) => labelFor(this.labels, k);
    const parts = [
      `${heartText(s)} ${l("bpm")}`,
      `${l("battery")} ${batteryFill(s.battery)}%`,
      l(s.worn ? "worn" : "not_worn"),
      l(s.link_up ? "link_up" : "link_down"),
    ];
    if (s.charging) parts.push(l("charging"));
    this.live.textContent = parts.join(", ");
  }

  /** Swap the words (a language change) and draw again with the last state. */
  setLabels(labels: Partial<Record<ViewLabel, string>> | undefined): void {
    this.labels = labels;
    this.root.setAttribute("aria-label", labelFor(labels, "readout"));
    this.lastKey = "";
    if (this.last) this.update(this.last);
  }

  update(s: ViewState): void {
    this.last = s;
    const pulsing = ledOn(s);
    this.heart.setAttribute("data-pulsing", String(pulsing));
    this.heart.style.animationDuration = `${beatPeriod(s.heart_rate)}s`;
    this.bpm.textContent = heartText(s);
    this.bpmUnit.textContent = labelFor(this.labels, "bpm");

    const pct = batteryFill(s.battery);
    this.fill.style.width = `${pct}%`;
    this.fill.style.background = batteryColor(s.battery);
    this.pct.textContent = `${pct}%`;
    this.battLabel.textContent = labelFor(this.labels, "battery");

    this.bolt.setAttribute("data-charging", String(s.charging));
    this.chargeText.textContent = s.charging ? labelFor(this.labels, "charging") : "";

    this.wornEl.textContent = labelFor(this.labels, s.worn ? "worn" : "not_worn");
    this.wornEl.setAttribute("data-worn", String(s.worn));
    this.linkEl.textContent = labelFor(this.labels, s.link_up ? "link_up" : "link_down");
    this.linkEl.setAttribute("data-link", s.link_up ? "up" : "down");
    this.announce(s);
  }

  dispose(): void {
    this.root.remove();
  }
}
