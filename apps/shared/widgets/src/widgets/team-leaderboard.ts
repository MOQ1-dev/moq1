import { empty, mount } from "../core.ts";
import { fraction, h } from "../dom.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface LeaderboardRow {
  name: string;
  steps: number;
  you?: boolean;
}

export interface TeamLeaderboardProps {
  rows: LeaderboardRow[];
}

export function createTeamLeaderboard(
  props: TeamLeaderboardProps,
  opts: { lang: Lang },
): WidgetHandle<TeamLeaderboardProps> {
  return mount("team-leaderboard", "users-three", props, opts, (body, { props: p, t, nf }) => {
    if (p.rows.length === 0) {
      body.append(empty(t("team-leaderboard.empty")));
      return;
    }
    const count = nf({ maximumFractionDigits: 0 });
    const rows = [...p.rows].sort((a, b) => b.steps - a.steps);
    const top = rows[0]?.steps ?? 0;
    const list = h("ol", "moq-w-rank");
    rows.forEach((row, i) => {
      const li = h("li", row.you ? "moq-w-rank-row moq-w-you" : "moq-w-rank-row");
      const name = h("span", "moq-w-rank-name", row.name);
      if (row.you) name.append(h("span", "moq-w-chip", t("team-leaderboard.you")));
      const bar = h("div", "moq-w-bar");
      const fill = h("div", "moq-w-fill");
      fill.style.width = `${(fraction(row.steps, top) * 100).toFixed(1)}%`;
      bar.append(fill);
      li.append(
        h("span", "moq-w-rank-pos", count.format(i + 1)),
        name,
        h("span", "moq-w-rank-steps", count.format(row.steps)),
        bar,
      );
      list.append(li);
    });
    body.append(list);
  });
}
