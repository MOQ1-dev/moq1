import type { IconName } from "../../../../../design/generated/icons.ts";
import { empty, mount } from "../core.ts";
import { h, icon } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface AlertItem {
  level: "info" | "warning" | "danger";
  text: string;
}

export interface AlertsProps {
  items: AlertItem[];
}

const LEVEL_ICON: Record<AlertItem["level"], IconName> = {
  info: "info",
  warning: "warning",
  danger: "warning",
};

export function createAlerts(props: AlertsProps, opts: { lang: Lang }): WidgetHandle<AlertsProps> {
  return mount("alerts", "bell", props, opts, (body, { props: p, t }) => {
    if (p.items.length === 0) {
      const ok = h("div", "moq-w-line moq-w-ok");
      ok.append(icon("check-circle", { size: 20 }), h("span", "", t("alerts.empty")));
      body.append(ok);
      return;
    }
    const list = h("ul", "moq-w-list");
    list.setAttribute("role", "status");
    for (const item of p.items) {
      const li = h("li", `moq-w-alert moq-w-level-${item.level}`);
      const lead = icon(LEVEL_ICON[item.level] ?? "info", { size: 20 });
      lead.classList.add("moq-w-lead");
      const text = h("div", "moq-w-list-text");
      text.append(h("strong", "moq-w-level-name", t(`alerts.level.${item.level}`)), h("span", "", item.text));
      li.append(lead, text);
      list.append(li);
    }
    body.append(list);
  });
}
