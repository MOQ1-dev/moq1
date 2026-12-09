import { mount } from "../core.ts";
import { fraction, h, setProgressAria } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface GoalProgressProps {
  label: string;
  value: number;
  goal: number;
  unit?: string;
}

export function createGoalProgress(
  props: GoalProgressProps,
  opts: { lang: Lang },
): WidgetHandle<GoalProgressProps> {
  return mount("goal-progress", "target", props, opts, (body, { props: p, t, nf }) => {
    const num = nf({ maximumFractionDigits: 1 });
    const frac = fraction(p.value, p.goal);
    const unit = p.unit ? ` ${p.unit}` : "";
    const valueText = t("goal-progress.of", {
      value: num.format(p.value),
      goal: num.format(p.goal),
      unit,
    });

    const track = h("div", "moq-w-track");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", p.label);
    setProgressAria(track, p.value, p.goal);
    track.setAttribute("aria-valuetext", valueText);
    const fill = h("div", "moq-w-fill");
    fill.style.width = `${(frac * 100).toFixed(1)}%`;
    track.append(fill);

    const head = h("div", "moq-w-line moq-w-spread");
    head.append(
      h("span", "moq-w-label", p.label),
      h("span", "moq-w-muted", nf({ style: "percent", maximumFractionDigits: 0 }).format(frac)),
    );
    body.append(head, track, h("p", "moq-w-muted", valueText));
  });
}
