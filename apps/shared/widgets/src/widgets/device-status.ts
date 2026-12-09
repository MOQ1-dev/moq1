import type { IconName } from "../../../../../design/generated/icons.ts";
import { mount } from "../core.ts";
import { h, icon } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface DeviceStatusProps {
  battery: number | null;
  charging?: boolean;
  worn?: boolean | null;
  link: "connected" | "connecting" | "reconnecting" | "disconnected" | "failed";
  name?: string;
}

function batteryIcon(pct: number | null, charging: boolean): IconName {
  if (charging) return "battery-charging";
  if (pct === null) return "battery-empty";
  if (pct <= 10) return "battery-empty";
  if (pct <= 30) return "battery-low";
  if (pct <= 60) return "battery-medium";
  if (pct <= 85) return "battery-high";
  return "battery-full";
}

function linkIcon(link: DeviceStatusProps["link"]): IconName {
  if (link === "connected") return "bluetooth-connected";
  if (link === "disconnected" || link === "failed") return "bluetooth-slash";
  return "bluetooth";
}

export function createDeviceStatus(
  props: DeviceStatusProps,
  opts: { lang: Lang },
): WidgetHandle<DeviceStatusProps> {
  return mount("device-status", "watch", props, opts, (body, { props: p, t, nf }) => {
    if (p.name) body.append(h("p", "moq-w-label", p.name));

    const pct = p.battery === null ? null : Math.min(100, Math.max(0, p.battery));
    const battery = h("div", "moq-w-line");
    const batteryText =
      pct === null ? t("device-status.unknown") : nf({ style: "percent", maximumFractionDigits: 0 }).format(pct / 100);
    battery.append(
      icon(batteryIcon(pct, p.charging === true), { size: 28 }),
      h("span", "moq-w-big", batteryText),
    );
    if (p.charging) battery.append(h("span", "moq-w-chip", t("device-status.charging")));
    battery.setAttribute("aria-label", t("device-status.battery", { pct: batteryText }));

    const link = h("div", `moq-w-line moq-w-link moq-w-link-${p.link}`);
    link.append(icon(linkIcon(p.link), { size: 20 }), h("span", "moq-w-label", t(`device-status.link.${p.link}`)));

    body.append(battery, link);
    if (p.worn !== null && p.worn !== undefined) {
      body.append(h("p", "moq-w-muted", p.worn ? t("device-status.worn") : t("device-status.not-worn")));
    }
  });
}
