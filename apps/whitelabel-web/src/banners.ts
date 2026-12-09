// The messages the shell shows above the content. A pure function of the link state and the
// conditions the session tracks, so it is easy to test. Texts come from the i18n layer, in the
// language that is current when this runs.

import { DICTIONARIES, t, tm, type Key, type Message } from "./i18n";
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
}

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
