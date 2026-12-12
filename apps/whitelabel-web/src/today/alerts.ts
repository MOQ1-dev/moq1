// The alerts strip of the Today screen: what is wrong with the device or the link, and what to do
// about it. A pure function of what the app already knows (the session's conditions, the link, the
// time of the last packet), so it can be tested without a device. The words are messages, drawn in
// the language that is current.

import { msg, type Message } from "../i18n";
import type { Conditions } from "../session";
import type { AlertSettings } from "./prefs";

export type AlertId = "link" | "battery" | "noData" | "notWorn";

export interface Alert {
  id: AlertId;
  level: "error" | "warning" | "info";
  /** What happened. */
  what: Message;
  /** What to do. */
  todo: Message;
}

export interface AlertInput {
  conditions: Conditions | undefined;
  /** Is the link to the device up? */
  linkUp: boolean;
  /** When the session last saw a decoded packet (ms), or null when it has seen none. */
  lastPacketAt: number | null;
  /** Now (ms). */
  now: number;
  settings: AlertSettings;
}

const HOUR_MS = 3_600_000;

/** The alerts that hold now, most urgent first. */
export function computeAlerts(input: AlertInput): Alert[] {
  const out: Alert[] = [];
  if (!input.linkUp) {
    out.push({ id: "link", level: "error", what: msg("today.alert.link"), todo: msg("today.alert.link.todo") });
  }
  const battery = input.conditions?.battery;
  if (battery && !battery.charging && battery.level <= input.settings.lowBatteryPct) {
    out.push({
      id: "battery",
      level: "warning",
      what: msg("today.alert.battery", { level: battery.level }),
      todo: msg("today.alert.battery.todo"),
    });
  }
  if (input.linkUp && input.lastPacketAt !== null) {
    const hours = (input.now - input.lastPacketAt) / HOUR_MS;
    if (hours >= input.settings.noDataHours) {
      out.push({
        id: "noData",
        level: "warning",
        what: msg("today.alert.noData", { hours: Math.floor(hours) }),
        todo: msg("today.alert.noData.todo"),
      });
    }
  }
  if (input.conditions?.notWorn) {
    out.push({ id: "notWorn", level: "info", what: msg("today.alert.notWorn"), todo: msg("today.alert.notWorn.todo") });
  }
  return out;
}
