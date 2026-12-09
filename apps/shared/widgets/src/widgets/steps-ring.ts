import { mount } from "../core.ts";
import { fraction, h, setProgressAria, svg } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface StepsRingProps {
  steps: number | null;
  goal: number;
}

const R = 52;
const CIRC = 2 * Math.PI * R;

export function createStepsRing(
  props: StepsRingProps,
  opts: { lang: Lang },
): WidgetHandle<StepsRingProps> {
  return mount("steps-ring", "footprints", props, opts, (body, { props: p, t, nf }) => {
    const count = nf({ maximumFractionDigits: 0 });
    const frac = p.steps === null ? 0 : fraction(p.steps, p.goal);
    const pct = nf({ style: "percent", maximumFractionDigits: 0 }).format(frac);

    const ring = h("div", "moq-w-ring");
    ring.setAttribute("role", "progressbar");
    ring.setAttribute("aria-label", t("steps-ring.title"));
    setProgressAria(ring, p.steps, p.goal);
    if (p.steps !== null) {
      ring.setAttribute(
        "aria-valuetext",
        t("steps-ring.aria", { steps: count.format(p.steps), goal: count.format(p.goal) }),
      );
    }

    const art = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": "true", focusable: "false" });
    art.append(
      svg("circle", { cx: 60, cy: 60, r: R, fill: "none" }, "moq-w-ring-track"),
    );
    if (frac > 0) {
      art.append(
        svg(
          "circle",
          {
            cx: 60,
            cy: 60,
            r: R,
            fill: "none",
            transform: "rotate(-90 60 60)",
            "stroke-dasharray": CIRC.toFixed(2),
            "stroke-dashoffset": (CIRC * (1 - frac)).toFixed(2),
          },
          "moq-w-ring-fill",
        ),
      );
    }

    const center = h("div", "moq-w-ring-center");
    center.append(
      h("span", "moq-w-big", p.steps === null ? "—" : count.format(p.steps)),
      h("span", "moq-w-muted", t("steps-ring.goal", { goal: count.format(p.goal) })),
    );
    ring.append(art, center);

    const note = h(
      "p",
      "moq-w-muted moq-w-center",
      p.steps === null
        ? t("steps-ring.empty")
        : frac >= 1
          ? t("steps-ring.reached")
          : t("steps-ring.percent", { pct }),
    );
    body.append(ring, note);
  });
}
