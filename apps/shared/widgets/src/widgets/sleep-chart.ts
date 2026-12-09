import { empty, mount } from "../core.ts";
import { h } from "../dom.ts";
import { formatDay, formatDuration } from "../i18n.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface SleepChartProps {
  /** minutes per stage; null when there is no night to show */
  stages: { deep: number; light: number; rem: number; awake: number; other?: number } | null;
  /** the night, as an ISO day ("2026-12-09") or an instant */
  date?: string;
}

const ORDER = ["deep", "light", "rem", "awake", "other"] as const;

export function createSleepChart(
  props: SleepChartProps,
  opts: { lang: Lang },
): WidgetHandle<SleepChartProps> {
  return mount("sleep-chart", "moon-stars", props, opts, (body, { props: p, lang, t }) => {
    const stages = p.stages;
    const parts = stages
      ? ORDER.map((key, i) => ({ key, minutes: Math.max(0, stages[key] ?? 0), n: i + 1 }))
      : [];
    const total = parts.reduce((sum, part) => sum + part.minutes, 0);
    if (!stages || total <= 0) {
      body.append(empty(t("sleep-chart.empty")));
      return;
    }

    if (p.date) body.append(h("p", "moq-w-muted", formatDay(lang, p.date)));
    const totalText = formatDuration(lang, total);
    body.append(h("p", "moq-w-big", totalText), h("p", "moq-w-muted", t("sleep-chart.total")));

    const bar = h("div", "moq-w-stack");
    bar.setAttribute("role", "img");
    bar.setAttribute(
      "aria-label",
      t("sleep-chart.aria", {
        total: totalText,
        stages: parts
          .filter((x) => x.minutes > 0)
          .map((x) => `${t(`sleep-chart.stage.${x.key}`)} ${formatDuration(lang, x.minutes)}`)
          .join(", "),
      }),
    );
    for (const part of parts) {
      if (part.minutes <= 0) continue;
      const seg = h("span", `moq-w-seg moq-w-chart-${part.n}`);
      seg.style.flexGrow = String(part.minutes);
      bar.append(seg);
    }

    const legend = h("ul", "moq-w-legend");
    for (const part of parts) {
      if (part.key === "other" && part.minutes <= 0) continue;
      const li = h("li", "moq-w-legend-item");
      const swatch = h("span", `moq-w-swatch moq-w-chart-${part.n}`);
      swatch.setAttribute("aria-hidden", "true");
      li.append(
        swatch,
        h("span", "moq-w-legend-name", t(`sleep-chart.stage.${part.key}`)),
        h("span", "moq-w-legend-value", formatDuration(lang, part.minutes)),
      );
      legend.append(li);
    }
    body.append(bar, legend);
  });
}
