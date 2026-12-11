// The messages the shell shows above the content. A pure function of the link state and the
// conditions the session tracks, so it is easy to test. Texts come from the i18n layer, in the
// language that is current when this runs.

import { DICTIONARIES, t, tm, type Key, type Message } from "./i18n";
import type { Fallback } from "./realdevice";
import type { Conditions } from "./session";
import type { TransportState } from "./transport/types";

/** The English text, for tests and docs. The shell shows `t("banner.unsupported")`. */
export const UNSUPPORTED_MESSAGE = DICTIONARIES.en["banner.unsupported"];

export type BannerLevel = "error" | "warning" | "info";

export interface Banner {
  id: string;
  level: BannerLevel;
  text: string;
  /** Offer a retry button. */
  retry?: boolean;
  /** Offer a button that starts the real-device flow again (it opens the permission notice). */
  tryReal?: boolean;
}

export interface BannerInput {
  transport?: TransportState;
  /** The user asked for the real band in a browser without Web Bluetooth. */
  unsupported?: boolean;
  conditions?: Conditions;
  /** The band is a twin that runs in the browser (hosted or embedded app): say so, always. */
  simulatedInBrowser?: boolean;
  /** Extra notes (for example, why a device could not be identified). */
  notes?: readonly (Message | string)[];
  /** The app is on a real device: remind that its values are still to be checked there. */
  realDevice?: { unverified: boolean };
  /** The app went back to the twin because the real device did not work out. */
  fallback?: Fallback;
  /** Say that an operating system may hold the device (a mac keeps a band as a mouse): the kind of
   *  the brand's device ("band", "ring") or "device" when the brand has none. */
  mouseHint?: string;
}

const MOUSE_KEY: Record<string, Key> = { band: "real.mouse.band", ring: "real.mouse.ring" };

const FAILURE_KEY: Record<string, Key> = {
  unsupported: "banner.unsupported",
  denied: "banner.denied",
  cancelled: "banner.cancelled",
  unreachable: "banner.unreachable",
  twin: "banner.twinUnavailable",
  gatt: "banner.gatt",
  unknown: "banner.unknown",
};

export function computeBanners(input: BannerInput): Banner[] {
  const out: Banner[] = [];
  if (input.simulatedInBrowser) out.push({ id: "simulated", level: "info", text: t("banner.simulatedInBrowser") });
  if (input.unsupported) out.push({ id: "unsupported", level: "error", text: t("banner.unsupported") });
  if (input.realDevice?.unverified) out.push({ id: "real-check", level: "info", text: t("real.check") });
  const fb = input.fallback;
  if (fb?.reason === "cancelled") {
    out.push({ id: "real-cancelled", level: "info", text: t("real.fallback.cancelled"), tryReal: true });
  } else if (fb) {
    out.push({
      id: `real-${fb.reason}`,
      level: "warning",
      text: t(fb.reason === "lost" ? "real.fallback.lost" : "real.fallback.failed"),
      tryReal: true,
    });
  }
  if (fb && input.mouseHint) {
    out.push({ id: "real-mouse", level: "info", text: t(MOUSE_KEY[input.mouseHint] ?? "real.mouse.device") });
  }

  const tr = input.transport;
  if (tr?.status === "failed") {
    out.push({
      id: `failed-${tr.failure ?? "unknown"}`,
      level: "error",
      text: t(FAILURE_KEY[tr.failure ?? "unknown"] ?? "banner.unknown"),
      retry: tr.failure !== "unsupported" && tr.failure !== "denied",
    });
  } else if (tr?.status === "reconnecting") {
    out.push({ id: "reconnecting", level: "info", text: t("banner.reconnecting", { attempt: tr.attempt }) });
  } else if (tr?.status === "disconnected") {
    out.push({ id: "disconnected", level: "info", text: t("banner.disconnected"), retry: true });
  }

  const c = input.conditions;
  if (c?.lowBattery && c.battery) {
    out.push({
      id: "low-battery",
      level: "warning",
      text: t(c.battery.charging ? "banner.lowBatteryCharging" : "banner.lowBattery", { level: c.battery.level }),
    });
  }
  if (c?.notWorn) {
    out.push({ id: "not-worn", level: "warning", text: t("banner.notWorn") });
  }
  for (const note of input.notes ?? []) {
    const id = typeof note === "string" ? `note-${note.length}-${note.slice(0, 12)}` : `note-${note.key}`;
    out.push({ id, level: "info", text: typeof note === "string" ? note : tm(note) });
  }
  return out;
}
