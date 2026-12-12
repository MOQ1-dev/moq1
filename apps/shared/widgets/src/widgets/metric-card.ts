import type { IconName } from "../../../../../design/generated/icons.ts";
import { mount } from "../core.ts";
import { fraction, h, setProgressAria, svg } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export type MetricTag = "verified" | "unverified" | "estimate" | "simulated";

export interface MetricGoal {
  value: number;
  goal: number;
  unit?: string;
}

export interface MetricCardProps {
  /** what the card is about, in the reader's language ("activity", "sleep", ...) */
  title?: string;
  icon?: IconName;
  /** the main value: a number is formatted for the language, a string is shown as it is */
  value: number | string | null;
  /** digits after the point when `value` is a number (default 0) */
  decimals?: number;
  unit?: string;
  /** progress towards a goal: "6,200 / 8,000 steps" and a bar */
  goal?: MetricGoal | null;
  /** up to the last 7 numbers, oldest first; null is a gap (a day with no reading) */
  spark?: (number | null)[];
  sparkKind?: "line" | "bars";
  /** what the card says about its data: verified, to be checked on the real device, an estimate, simulated */
  tags?: MetricTag[];
  /** one line of text under the value, e.g. "could not read: ..." or "reading..." */
  note?: string | null;
  /** more content under the sparkline (a stage bar, a list of numbers) */
  extra?: HTMLElement | null;
}

const MAX_POINTS = 7;
const W = 120;
const H = 36;
const PAD = 3;

/** The points of a sparkline as runs of consecutive readings: a gap (null) ends a run. */
export function sparkRuns(values: readonly (number | null)[]): { x: number; y: number }[][] {
  const last = values.slice(-MAX_POINTS);
  const numbers = last.filter((v): v is number => v !== null && Number.isFinite(v));
  if (numbers.length === 0) return [];
  const lo = Math.min(...numbers);
  const hi = Math.max(...numbers);
  const span = hi - lo;
  const step = last.length > 1 ? (W - 2 * PAD) / (last.length - 1) : 0;
  const runs: { x: number; y: number }[][] = [];
  let run: { x: number; y: number }[] = [];
  last.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      if (run.length > 0) runs.push(run);
      run = [];
      return;
    }
    // a flat series sits in the middle
    const y = span === 0 ? H / 2 : H - PAD - ((v - lo) / span) * (H - 2 * PAD);
    run.push({ x: last.length > 1 ? PAD + i * step : W / 2, y });
  });
  if (run.length > 0) runs.push(run);
  return runs;
}

export function createMetricCard(
  props: MetricCardProps,
  opts: { lang: Lang },
): WidgetHandle<MetricCardProps> {
  return mount(
    "metric-card",
    "sparkle",
    props,
    opts,
    (body, { props: p, t, nf }) => {
      const whole = nf({ maximumFractionDigits: p.decimals ?? 0, minimumFractionDigits: p.decimals ?? 0 });
      const grouped = nf({ maximumFractionDigits: 1 });

      const main = h("div", "moq-w-line");
      const shown = p.value === null ? "—" : typeof p.value === "number" ? whole.format(p.value) : p.value;
      main.append(h("span", "moq-w-big moq-w-metric-value", shown));
      if (p.unit) main.append(h("span", "moq-w-unit", p.unit));
      body.append(main);

      if (p.goal && p.goal.goal > 0) {
        const g = p.goal;
        const text = t("metric-card.of", {
          value: grouped.format(g.value),
          goal: grouped.format(g.goal),
          unit: g.unit ? ` ${g.unit}` : "",
        });
        const track = h("div", "moq-w-track");
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", p.title ?? t("metric-card.title"));
        setProgressAria(track, g.value, g.goal);
        track.setAttribute("aria-valuetext", text);
        const bar = h("div", "moq-w-fill");
        bar.style.width = `${(fraction(g.value, g.goal) * 100).toFixed(1)}%`;
        track.append(bar);
        body.append(track, h("p", "moq-w-muted moq-w-goal-text", text));
      }

      if (p.note) body.append(h("p", "moq-w-muted moq-w-note", p.note));

      const spark = p.spark ?? [];
      const days = spark.slice(-MAX_POINTS);
      if (days.length > 0) body.append(drawSpark(days, p.sparkKind ?? "line", t, grouped));

      if (p.extra) {
        const slot = h("div", "moq-w-extra");
        slot.append(p.extra);
        body.append(slot);
      }

      if (p.tags && p.tags.length > 0) {
        const tags = h("ul", "moq-w-tags");
        for (const tag of p.tags) {
          const li = h("li", `moq-w-chip moq-w-tag moq-w-tag-${tag}`, t(`metric-card.tag.${tag}`));
          tags.append(li);
        }
        body.append(tags);
      }
    },
    (p) => ({ title: p.title, icon: p.icon }),
  );
}

function drawSpark(
  days: readonly (number | null)[],
  kind: "line" | "bars",
  t: (key: string, vars?: Record<string, string | number>) => string,
  nf: Intl.NumberFormat,
): SVGSVGElement {
  const picture = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    role: "img",
    focusable: "false",
  });
  picture.setAttribute("class", "moq-w-spark");
  const present = days.filter((v): v is number => v !== null && Number.isFinite(v));
  picture.setAttribute(
    "aria-label",
    present.length === 0
      ? t("metric-card.spark.empty")
      : t("metric-card.spark.aria", {
          n: days.length,
          values: days.map((v) => (v === null || !Number.isFinite(v) ? t("metric-card.spark.gap") : nf.format(v))).join(", "),
        }),
  );
  picture.dataset.points = String(present.length);
  // a faint baseline, so an empty week still reads as a chart
  picture.append(svg("line", { x1: PAD, y1: H - 1, x2: W - PAD, y2: H - 1 }, "moq-w-spark-base"));

  if (kind === "bars") {
    const hi = Math.max(0, ...present);
    const slot = (W - 2 * PAD) / days.length;
    days.forEach((v, i) => {
      if (v === null || !Number.isFinite(v) || hi <= 0) return;
      const height = Math.max(1.5, (v / hi) * (H - 2 * PAD));
      const last = i === days.length - 1;
      picture.append(
        svg(
          "rect",
          {
            x: (PAD + i * slot + slot * 0.15).toFixed(2),
            y: (H - 1 - height).toFixed(2),
            width: (slot * 0.7).toFixed(2),
            height: height.toFixed(2),
            rx: 1.5,
          },
          last ? "moq-w-spark-bar moq-w-spark-last" : "moq-w-spark-bar",
        ),
      );
    });
    return picture;
  }

  for (const run of sparkRuns(days)) {
    if (run.length === 1) {
      const only = run[0] as { x: number; y: number };
      picture.append(svg("line", { x1: only.x - 1, y1: only.y, x2: only.x + 1, y2: only.y }, "moq-w-spark-line"));
      continue;
    }
    picture.append(
      svg("polyline", { points: run.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(" "), fill: "none" }, "moq-w-spark-line"),
    );
  }
  return picture;
}
