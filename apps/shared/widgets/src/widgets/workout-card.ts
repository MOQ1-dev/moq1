import { mount } from "../core.ts";
import { h } from "../dom.ts";
import { formatClock } from "../i18n.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface WorkoutCardProps {
  state: "idle" | "running" | "paused" | "finished";
  elapsedS: number;
  avgBpm?: number | null;
  maxBpm?: number | null;
  zone?: 1 | 2 | 3 | 4 | 5 | null;
  onStart?(): void;
  onStop?(): void;
}

export function createWorkoutCard(
  props: WorkoutCardProps,
  opts: { lang: Lang },
): WidgetHandle<WorkoutCardProps> {
  return mount("workout-card", "person-simple-run", props, opts, (body, { props: p, lang, t, nf }) => {
    body.classList.add(`moq-w-state-${p.state}`);
    const bpm = nf({ maximumFractionDigits: 0 });

    const top = h("div", "moq-w-line");
    top.append(
      h("span", "moq-w-big moq-w-clock", formatClock(lang, p.elapsedS)),
      h("span", "moq-w-chip", t(`workout-card.state.${p.state}`)),
    );

    const stats = h("dl", "moq-w-stats");
    const stat = (label: string, value: number | null | undefined) => {
      const cell = h("div", "moq-w-stat");
      const text = value === null || value === undefined ? "—" : `${bpm.format(value)} ${t("heart-rate.unit")}`;
      cell.append(h("dt", "moq-w-muted", label), h("dd", "moq-w-stat-value", text));
      stats.append(cell);
    };
    stat(t("workout-card.avg"), p.avgBpm);
    stat(t("workout-card.max"), p.maxBpm);

    body.append(top, stats);

    if (p.zone) {
      const zoneText = t("workout-card.zone", { n: nf().format(p.zone) });
      const zone = h("div", "moq-w-zone");
      zone.setAttribute("role", "img");
      zone.setAttribute("aria-label", zoneText);
      for (let i = 1; i <= 5; i++) {
        zone.append(h("span", i <= p.zone ? "moq-w-zone-step moq-w-on" : "moq-w-zone-step"));
      }
      body.append(zone, h("p", "moq-w-muted", zoneText));
    }

    const running = p.state === "running" || p.state === "paused";
    const button = h("button", "moq-w-btn", running ? t("workout-card.stop") : t("workout-card.start"));
    button.type = "button";
    button.dataset.key = running ? "stop" : "start";
    const handler = running ? p.onStop : p.onStart;
    if (handler) button.addEventListener("click", () => handler());
    else button.disabled = true;
    body.append(button);
  });
}
