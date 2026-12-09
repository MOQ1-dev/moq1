import { mount } from "../core.ts";
import { h, icon } from "../dom.ts";
import { plural, weekdayBack } from "../i18n.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface StreakProps {
  days: number;
  best?: number;
  /** seven flags, oldest first, the last one is today */
  week?: boolean[];
  /** the day the week ends on, as "2026-12-09"; today when left out */
  today?: string;
}

export function createStreak(
  props: StreakProps,
  opts: { lang: Lang },
): WidgetHandle<StreakProps> {
  return mount("streak", "fire", props, opts, (body, { props: p, lang, t, nf }) => {
    const count = nf({ maximumFractionDigits: 0 });
    const line = h("div", "moq-w-line");
    line.append(
      h("span", "moq-w-big", count.format(p.days)),
      h("span", "moq-w-unit", t(`streak.days.${plural(lang, p.days)}`)),
    );
    body.append(line);
    if (p.best !== undefined) {
      body.append(h("p", "moq-w-muted", t("streak.best", { n: count.format(p.best) })));
    }

    if (p.week && p.week.length > 0) {
      const days = p.week.slice(-7);
      const row = h("ol", "moq-w-week");
      days.forEach((done, i) => {
        const name = weekdayBack(lang, p.today, days.length - 1 - i);
        const li = h("li", done ? "moq-w-day moq-w-done" : "moq-w-day");
        li.setAttribute("aria-label", `${name}: ${t(done ? "streak.done" : "streak.missed")}`);
        const mark = h("span", "moq-w-day-mark");
        if (done) mark.append(icon("check", { size: 14 }));
        li.append(mark, h("span", "moq-w-muted", name));
        row.append(li);
      });
      body.append(row);
    }
  });
}
