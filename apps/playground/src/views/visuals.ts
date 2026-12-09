import { DEFAULT_LABELS, type ViewLabel, type ViewState } from "./types.ts";

/** The LED pulses only when the device is worn, the link is up and there is a heart rate. */
export function ledOn(s: ViewState): boolean {
  return s.worn && s.link_up && s.heart_rate > 0;
}

/** Battery bar fill in whole percent, clamped to 0..100 (NaN counts as 0). */
export function batteryFill(battery: number): number {
  if (!Number.isFinite(battery)) return 0;
  return Math.round(Math.min(100, Math.max(0, battery)));
}

/** Same palette as the front door: green, yellow when low, red when almost empty. */
export function batteryColor(battery: number): string {
  const pct = batteryFill(battery);
  if (pct <= 15) return "#ff5555";
  if (pct <= 30) return "#ffff55";
  return "#55ff55";
}

export function heartText(s: ViewState): string {
  return ledOn(s) ? String(Math.round(s.heart_rate)) : "--";
}

export function labelFor(labels: Partial<Record<ViewLabel, string>> | undefined, key: ViewLabel): string {
  return labels?.[key] ?? DEFAULT_LABELS[key];
}

/** How far the wrist/finger and the charging pad are shown: 1 = fully, 0 = gone. */
export function wearTarget(s: ViewState): number {
  return s.worn && !s.charging ? 1 : 0;
}

/** Charging takes the visual place of the wrist (the device sits on the cradle). */
export function cradleTarget(s: ViewState): number {
  return s.charging ? 1 : 0;
}

/** Device is lifted off when it is not worn and not sitting on the cradle. */
export function liftTarget(s: ViewState): number {
  return s.worn || s.charging ? 0 : 1;
}

/**
 * What the small status LED on the pod's side edge shows: charging wins over the link.
 * "charging" = yellow, slow swell; "link" = cyan, steady; "off" = dim red, slow blink.
 */
export type StatusLed = "charging" | "link" | "off";

export function statusLed(s: ViewState): StatusLed {
  if (s.charging) return "charging";
  return s.link_up ? "link" : "off";
}

export const STATUS_COLORS: Record<StatusLed, string> = {
  charging: "#ffff55",
  link: "#55ffff",
  off: "#ff5555",
};

/** Brightness (0..1) of the status LED at time `t` seconds. Reduced motion: steady. */
export function statusBrightness(led: StatusLed, t: number, reducedMotion: boolean): number {
  if (led === "link") return 1;
  if (reducedMotion) return led === "charging" ? 0.8 : 0.35;
  if (led === "charging") return 0.55 + 0.45 * Math.sin(t * 2.5);
  return Math.sin(t * Math.PI) > 0.6 ? 0.6 : 0.1; // short blink every 2 s
}
