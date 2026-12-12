import { mount } from "../core.ts";
import { h, svg } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export type ScoreName = "recovery" | "effort" | "rest";
export type ScoreTierName = "calibrating" | "building" | "solid";

export interface ScoreRing {
  key: ScoreName;
  /** 0 to 100, or null when the score is not possible from the data */
  value: number | null;
  /** how far to trust it; null when there is no value */
  tier: ScoreTierName | null;
  /** why there is no value, short, in the reader's language (the host words it) */
  reason?: string;
  /** replace the widget's own words (the host may use another table, e.g. the sdk's) */
  name?: string;
  tierText?: string;
  /** what the tier means, shown as a tooltip */
  tierAbout?: string;
}

export interface ScoreRingsProps {
  rings: ScoreRing[];
  /** the note under the rings; the widget's own "estimate, not medical" when left out */
  note?: string;
}

const R = 40;
const CIRC = 2 * Math.PI * R;
const COLOUR: Record<ScoreName, string> = { recovery: "1", effort: "2", rest: "3" };

export function createScoreRings(
  props: ScoreRingsProps,
  opts: { lang: Lang },
): WidgetHandle<ScoreRingsProps> {
  return mount("score-rings", "sparkle", props, opts, (body, { props: p, t, nf }) => {
    const whole = nf({ maximumFractionDigits: 0 });
    const row = h("div", "moq-w-rings");
    for (const ring of p.rings) {
      const name = ring.name ?? t(`score-rings.${ring.key}`);
      const has = ring.value !== null && Number.isFinite(ring.value);
      const value = has ? Math.min(100, Math.max(0, Math.round(ring.value as number))) : null;
      const tierText = ring.tier ? (ring.tierText ?? t(`score-rings.tier.${ring.tier}`)) : "";

      const cell = h("div", `moq-w-ring-cell moq-w-score-${ring.key}`);
      cell.dataset.score = ring.key;
      cell.dataset.state = has ? "value" : "none";

      // one picture per ring: a screen reader gets the sentence, not the pieces
      const art = h("div", "moq-w-score");
      art.setAttribute("role", "img");
      art.setAttribute(
        "aria-label",
        value === null
          ? t("score-rings.aria.none", { name, reason: ring.reason ?? t("score-rings.not-possible") })
          : t("score-rings.aria", { name, value: whole.format(value), tier: tierText }),
      );
      const picture = svg("svg", { viewBox: "0 0 100 100", "aria-hidden": "true", focusable: "false" });
      picture.append(svg("circle", { cx: 50, cy: 50, r: R, fill: "none" }, "moq-w-score-track"));
      if (value === null) {
        // not possible: an empty dashed ring, never a made-up number
        picture.append(svg("circle", { cx: 50, cy: 50, r: R, fill: "none" }, "moq-w-score-dashed"));
      } else if (value > 0) {
        picture.append(
          svg(
            "circle",
            {
              cx: 50,
              cy: 50,
              r: R,
              fill: "none",
              transform: "rotate(-90 50 50)",
              "stroke-dasharray": CIRC.toFixed(2),
              "stroke-dashoffset": (CIRC * (1 - value / 100)).toFixed(2),
            },
            `moq-w-score-fill moq-w-chart-stroke-${COLOUR[ring.key]}`,
          ),
        );
      }
      const centre = h("div", "moq-w-ring-center");
      centre.append(h("span", "moq-w-big moq-w-score-value", value === null ? "—" : whole.format(value)));
      art.append(picture, centre);

      cell.append(art, h("span", "moq-w-label moq-w-center", name));
      if (value === null) {
        cell.append(h("span", "moq-w-chip moq-w-tier moq-w-tier-none", t("score-rings.not-possible")));
        if (ring.reason) cell.append(h("span", "moq-w-muted moq-w-center moq-w-reason", ring.reason));
      } else if (ring.tier) {
        const pill = h("span", `moq-w-chip moq-w-tier moq-w-tier-${ring.tier}`, tierText);
        if (ring.tierAbout) pill.title = ring.tierAbout;
        cell.append(pill);
      }
      row.append(cell);
    }
    body.append(row, h("p", "moq-w-muted moq-w-center moq-w-estimate", p.note ?? t("score-rings.estimate")));
  });
}
