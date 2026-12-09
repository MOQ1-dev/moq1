import { beatPeriod } from "./beat.ts";
import { otherSide } from "./hint.ts";
import type { Renderer, Side, ViewState } from "./types.ts";
import { cradleTarget, ledOn, liftTarget, statusLed, wearTarget } from "./visuals.ts";

// Original, flat drawings. No three.js here: this path must stay tiny.
// The band follows the maker's photos: one pod with no screen; a status LED and a button on one
// long side edge; on the back, two charging pins above a round sensor window with six green LEDs
// around a central photodiode. The strap is perforated silicone and carries no electronics.

const BOLT = `<path class="glyph" d="M262 96 L247 118 H257 L254 136 L271 112 H261 Z" opacity="0"/>`;

/** A strap piece (top or bottom) with two columns of holes. Holes only: no electronics. */
function strap(y: number, h: number, rows: number[]): string {
  const holes = rows
    .map((r) => `<rect class="hole" x="143" y="${r}" width="10" height="6" rx="3"/><rect class="hole" x="167" y="${r}" width="10" height="6" rx="3"/>`)
    .join("");
  return `<rect class="strap-body" x="132" y="${y}" width="56" height="${h}" rx="10"/>${holes}`;
}

/** Six LEDs on a ring around the photodiode, centred on (cx, cy). */
function sensor(cx: number, cy: number): string {
  const leds: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const x = cx + Math.cos(a) * 16;
    const y = cy + Math.sin(a) * 16;
    leds.push(`<rect class="led" x="${(x - 2.5).toFixed(1)}" y="${(y - 3.5).toFixed(1)}" width="5" height="7" rx="1.5"/>`);
  }
  return `<g class="sensor" data-testid="view-sensor" data-pulsing="false">
    <circle class="window-rim" cx="${cx}" cy="${cy}" r="29"/>
    <circle class="window" cx="${cx}" cy="${cy}" r="26"/>
    <circle class="glow" cx="${cx}" cy="${cy}" r="24"/>
    ${leds.join("")}
    <rect class="pd" x="${cx - 3.5}" y="${cy - 3.5}" width="7" height="7" rx="1"/>
  </g>`;
}

const BAND = `
<defs>
  <linearGradient id="mq-brushed" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#1b1c1f"/><stop offset="0.45" stop-color="#3a3c41"/>
    <stop offset="0.55" stop-color="#2c2e32"/><stop offset="1" stop-color="#17181a"/>
  </linearGradient>
</defs>
<rect class="skin" x="8" y="76" width="304" height="88" rx="44"/>
<rect class="pad" x="104" y="50" width="112" height="140" rx="22" opacity="0"/>
${BOLT}
<g class="dev" data-lift="16">
  <g class="flip">
    <g class="side-front" data-side="front">
      <g class="strap">${strap(-12, 84, [10, 26, 42])}${strap(168, 84, [186, 202, 218])}</g>
      <g class="pod">
        <rect class="pod-face" x="116" y="62" width="88" height="116" rx="16"/>
        <rect class="sheen" x="122" y="68" width="76" height="104" rx="12"/>
        <g class="edge">
          <rect class="edge-body" x="203" y="76" width="7" height="88" rx="3.5"/>
          <circle class="status-led" data-testid="view-status-led" cx="206.5" cy="94" r="2.6" data-state="off"/>
          <rect class="button" x="204.5" y="116" width="4" height="18" rx="2"/>
        </g>
      </g>
    </g>
    <g class="side-back" data-side="back" hidden>
      <g class="strap">${strap(-12, 84, [10, 26, 42])}${strap(168, 84, [204, 220])}
        <rect class="buckle" x="127" y="178" width="66" height="18" rx="5"/>
      </g>
      <g class="pod pod-back" data-testid="view-pod-back">
        <rect class="pod-face back-face" x="116" y="62" width="88" height="116" rx="16"/>
        <rect class="pins-well" x="145" y="76" width="30" height="13" rx="6.5"/>
        <circle class="pin" cx="154" cy="82.5" r="3.2"/>
        <circle class="pin" cx="166" cy="82.5" r="3.2"/>
        ${sensor(160, 130)}
        <g class="edge">
          <rect class="edge-body" x="110" y="76" width="7" height="88" rx="3.5"/>
          <circle class="status-led" cx="113.5" cy="94" r="2.6" data-state="off"/>
          <rect class="button" x="111.5" y="116" width="4" height="18" rx="2"/>
        </g>
      </g>
    </g>
  </g>
</g>`;

const RING = `
<circle class="skin" cx="160" cy="120" r="52"/>
<rect class="pad" x="96" y="212" width="128" height="14" rx="7" opacity="0"/>
${BOLT}
<g class="dev" data-lift="40">
  <g class="flip">
    <g class="side-front" data-side="front">
      <path class="ring-body" fill-rule="evenodd" d="M160 46 a74 74 0 1 0 0.01 0 Z M160 62 a58 58 0 1 1 -0.01 0 Z"/>
      <g class="sensor" data-testid="view-sensor" data-pulsing="false">
        <rect class="window" x="146" y="170" width="28" height="7" rx="3"/>
        <circle class="led" cx="153" cy="173.5" r="2.4"/><circle class="led" cx="167" cy="173.5" r="2.4"/>
        <rect class="pd" x="157.5" y="171" width="5" height="5" rx="1"/>
      </g>
    </g>
    <g class="side-back" data-side="back" hidden>
      <rect class="ring-body" x="50" y="96" width="220" height="48" rx="10"/>
      <rect class="ring-inner" x="56" y="102" width="208" height="36" rx="7"/>
      <g class="sensor" data-pulsing="false">
        <rect class="window" x="134" y="106" width="52" height="28" rx="8"/>
        <circle class="led" cx="146" cy="120" r="4"/><circle class="led" cx="174" cy="120" r="4"/>
        <rect class="pd" x="155.5" y="115.5" width="9" height="9" rx="1.5"/>
      </g>
    </g>
  </g>
</g>`;

const FLIP_MS = 140;
const DRAG_PX = 24;
const TAP_PX = 6;

export class TwoDView implements Renderer {
  private svg: SVGSVGElement;
  private sensors: SVGElement[];
  private statusLeds: SVGElement[];
  private dev: SVGElement;
  private flip: SVGElement;
  private front: SVGElement;
  private back: SVGElement;
  private skin: SVGElement;
  private pad: SVGElement;
  private glyph: SVGElement;
  private lift: number;
  private side: Side = "front";
  private timer = 0;
  private downX: number | null = null;
  private reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  constructor(
    stage: HTMLElement,
    category: string,
    private readonly onSide?: (side: Side) => void,
  ) {
    const ring = category === "ring";
    stage.insertAdjacentHTML(
      "beforeend",
      // A button: tap, Enter or Space flips it (the hint, via aria-describedby, says so).
      `<svg class="mq-svg" viewBox="0 0 320 240" role="button" aria-label="${ring ? "ring" : "band"}" preserveAspectRatio="xMidYMid meet">${ring ? RING : BAND}</svg>`,
    );
    this.svg = stage.lastElementChild as SVGSVGElement;
    const q = (sel: string) => this.svg.querySelector(sel) as SVGElement;
    this.sensors = Array.from(this.svg.querySelectorAll<SVGElement>(".sensor"));
    this.statusLeds = Array.from(this.svg.querySelectorAll<SVGElement>(".status-led"));
    this.dev = q(".dev");
    this.flip = q(".flip");
    this.front = q(".side-front");
    this.back = q(".side-back");
    this.skin = q(".skin");
    this.pad = q(".pad");
    this.glyph = q(".glyph");
    this.lift = Number(this.dev.getAttribute("data-lift"));
    this.svg.addEventListener("pointerdown", this.onDown);
    this.svg.addEventListener("pointerup", this.onUp);
    this.svg.addEventListener("pointercancel", this.onCancel);
    this.svg.addEventListener("keydown", this.onKey);
    this.draw();
  }

  private onDown = (e: PointerEvent) => {
    this.downX = e.clientX;
  };

  private onCancel = () => {
    this.downX = null;
  };

  /** A sideways drag or a tap/click flips the device. */
  private onUp = (e: PointerEvent) => {
    if (this.downX === null) return;
    const dx = Math.abs(e.clientX - this.downX);
    this.downX = null;
    if (dx >= DRAG_PX || dx <= TAP_PX) this.userFlip();
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      this.userFlip();
    }
  };

  private userFlip(): void {
    const next = otherSide(this.side);
    this.setSide(next, true);
    this.onSide?.(next);
  }

  private draw(): void {
    this.front.toggleAttribute("hidden", this.side !== "front");
    this.back.toggleAttribute("hidden", this.side !== "back");
    this.svg.setAttribute("data-side", this.side);
  }

  setSide(side: Side, animate: boolean): void {
    if (side === this.side && !this.timer) return;
    this.side = side;
    if (this.timer) clearTimeout(this.timer);
    if (!animate || this.reduced.matches) {
      this.timer = 0;
      this.flip.classList.remove("out");
      this.draw();
      return;
    }
    // A short flip: squeeze to nothing, swap the sides, open again.
    this.flip.classList.add("out");
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.draw();
      this.flip.classList.remove("out");
    }, FLIP_MS);
  }

  update(s: ViewState): void {
    const pulsing = String(ledOn(s));
    const period = `${beatPeriod(s.heart_rate)}s`;
    for (const g of this.sensors) {
      g.setAttribute("data-pulsing", pulsing);
      (g as SVGElement & ElementCSSInlineStyle).style.setProperty("--mq-beat", period);
    }
    const led = statusLed(s);
    for (const el of this.statusLeds) el.setAttribute("data-state", led);
    const lift = liftTarget(s) * this.lift;
    (this.dev as SVGElement & ElementCSSInlineStyle).style.transform = `translateY(${-lift}px)`;
    this.skin.style.opacity = String(wearTarget(s) > 0 ? 1 : lift > 0 ? 0.15 : 0);
    const cradle = cradleTarget(s);
    this.pad.style.opacity = String(cradle);
    this.glyph.style.opacity = String(cradle);
    this.glyph.classList.toggle("on", s.charging);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.svg.removeEventListener("pointerdown", this.onDown);
    this.svg.removeEventListener("pointerup", this.onUp);
    this.svg.removeEventListener("pointercancel", this.onCancel);
    this.svg.removeEventListener("keydown", this.onKey);
    this.svg.remove();
  }
}
