import { mount } from "../core.ts";
import { h } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface HeartRateProps {
  bpm: number | null;
  state?: "idle" | "measuring" | "stale";
}

export function createHeartRate(
  props: HeartRateProps,
  opts: { lang: Lang },
): WidgetHandle<HeartRateProps> {
  return mount("heart-rate", "heartbeat", props, opts, (body, { props: p, t, nf }) => {
    const state = p.state ?? (p.bpm === null ? "idle" : "measuring");
    body.classList.add(`moq-w-state-${state}`);

    const line = h("div", "moq-w-line");
    const dot = h("span", "moq-w-dot");
    dot.setAttribute("aria-hidden", "true");
    const value = h("span", "moq-w-big", p.bpm === null ? "—" : nf({ maximumFractionDigits: 0 }).format(p.bpm));
    line.append(dot, value, h("span", "moq-w-unit", t("heart-rate.unit")));

    const note = h(
      "p",
      "moq-w-muted",
      p.bpm === null && state === "idle" ? t("heart-rate.empty") : t(`heart-rate.state.${state}`),
    );
    body.append(line, note);
  });
}
