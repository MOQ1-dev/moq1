import type { IconName } from "../../../../../design/generated/icons.ts";
import { empty, mount } from "../core.ts";
import { h, icon } from "../dom.ts";
import { formatDateTime } from "../i18n.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface HistoryItem {
  id: string;
  kind: "workout" | "sleep" | "steps";
  /** ISO time */
  at: string;
  title: string;
  detail?: string;
}

export interface HistoryListProps {
  items: HistoryItem[];
}

const KIND_ICON: Record<HistoryItem["kind"], IconName> = {
  workout: "person-simple-run",
  sleep: "moon",
  steps: "footprints",
};

export function createHistoryList(
  props: HistoryListProps,
  opts: { lang: Lang },
): WidgetHandle<HistoryListProps> {
  return mount("history-list", "clock-counter-clockwise", props, opts, (body, { props: p, lang, t }) => {
    if (p.items.length === 0) {
      body.append(empty(t("history-list.empty")));
      return;
    }
    const list = h("ul", "moq-w-list");
    for (const item of p.items) {
      const li = h("li", "moq-w-list-item");
      li.dataset.id = item.id;
      const lead = icon(KIND_ICON[item.kind] ?? "list", { size: 20 });
      lead.classList.add("moq-w-lead");
      const text = h("div", "moq-w-list-text");
      text.append(h("span", "moq-w-list-title", item.title));
      if (item.detail) text.append(h("span", "moq-w-muted", item.detail));
      const when = h("time", "moq-w-muted moq-w-when", formatDateTime(lang, item.at));
      when.dateTime = item.at;
      const kind = h("span", "moq-w-sr", t(`history-list.kind.${item.kind}`));
      li.append(lead, kind, text, when);
      list.append(li);
    }
    body.append(list);
  });
}
