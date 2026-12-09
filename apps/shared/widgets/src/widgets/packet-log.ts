import { empty, mount } from "../core.ts";
import { h } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface PacketLogRow {
  /** milliseconds since the log started */
  t: number;
  dir: "tx" | "rx" | "event";
  hex?: string;
  name?: string;
  text?: string;
}

export interface PacketLogProps {
  rows: PacketLogRow[];
  /** how many of the newest rows to show (default 50) */
  max?: number;
}

export function createPacketLog(
  props: PacketLogProps,
  opts: { lang: Lang },
): WidgetHandle<PacketLogProps> {
  return mount("packet-log", "terminal-window", props, opts, (body, { props: p, t, nf }) => {
    const max = Math.max(1, p.max ?? 50);
    const rows = p.rows.slice(-max);
    if (rows.length === 0) {
      body.append(empty(t("packet-log.empty")));
      return;
    }
    const seconds = nf({ minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const list = h("ol", "moq-w-log");
    list.setAttribute("role", "log");
    for (const row of rows) {
      const li = h("li", `moq-w-log-row moq-w-dir-${row.dir}`);
      li.append(
        h("span", "moq-w-log-time", `+${seconds.format(row.t / 1000)}`),
        h("span", "moq-w-log-dir", t(`packet-log.dir.${row.dir}`)),
      );
      const what = h("span", "moq-w-log-what");
      if (row.name) what.append(h("span", "moq-w-log-name", row.name));
      if (row.hex) what.append(h("span", "moq-w-log-hex", row.hex));
      if (row.text) what.append(h("span", "moq-w-log-text", row.text));
      li.append(what);
      list.append(li);
    }
    body.append(list);
  });
}
