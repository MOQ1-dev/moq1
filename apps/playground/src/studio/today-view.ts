// Drawing of the "today" header (three score rings) and of the 7-day sparkline of a module card.
// Display only: the numbers come from studio/today.ts (which calls the SDK's dailyScores). Both are
// drawn in the widgets' own classes (moq-w-*) plus a few of the studio's, so they follow the theme,
// the brand and the corners. Scores are estimates, not medical, and say so under the rings.

import { scoreString, type DailyScores, type ScoreName, type ScoreResult } from "@moq1/sdk";
import { h } from "../dom.ts";
import type { Key } from "./i18n.ts";
import type { DeviceState } from "@moq1/twin";
import { daysFromState, scoresUpTo, todayScores, type Series } from "./today.ts";

const STEP_MS = 1200;

const SCORES: readonly ScoreName[] = ["recovery", "effort", "rest"];
const R = 52;
const CIRC = 2 * Math.PI * R;
const REASONS = new Set(["no_sleep", "no_hrv", "no_baseline", "no_heart_rate", "no_age", "no_resting_hr", "no_heart_rate_reserve"]);

function svg(tag: string, attrs: Record<string, string | number>, cls?: string): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (cls) el.setAttribute("class", cls);
  return el;
}

export interface TodayCtx {
  /** the preview's words (the app language) */
  at(key: Key, p?: Record<string, string | number>): string;
  /** the language of the score words: en, pt-BR, es or fr */
  scoreLang(): string;
  locale(): string;
  /** the twin's state the replay reads, or null while there is no twin */
  state(): DeviceState | null;
}

export interface TodayHeader {
  readonly el: HTMLElement;
  /** Stop a replay that is running (the session changed, or the studio closed). */
  stop(): void;
  /** Redraw when the scores or the language changed (`force` redraws anyway). */
  update(scores: DailyScores | null, force?: boolean): void;
}

function ring(r: ScoreResult, frac: number): HTMLElement {
  const box = h("div", { class: "moq-w-ring st-ring" });
  const art = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": "true", focusable: "false" });
  art.append(svg("circle", { cx: 60, cy: 60, r: R, fill: "none" }, "moq-w-ring-track"));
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
        "moq-w-ring-fill st-ring-fill",
      ),
    );
  }
  const center = h("div", { class: "moq-w-ring-center" }, h("span", { class: "moq-w-big st-score-value" }, r.value === null ? "—" : String(r.value)));
  box.append(art, center);
  return box;
}

export function createTodayHeader(ctx: TodayCtx): TodayHeader {
  const el = h("section", { class: "st-today-scores", "data-testid": "st-scores" });
  const body = h("div", { class: "st-scores-body" });
  const replayBtn = h("button", { type: "button", class: "st-replay-btn", "data-testid": "st-replay" });
  const replayDay = h("span", { class: "moq-w-muted st-replay-day", role: "status", "data-testid": "st-replay-day" });
  el.append(body, h("p", { class: "st-replay" },replayBtn, replayDay));
  let last = "";
  let timer: ReturnType<typeof setInterval> | null = null;
  const labelBtn = () => {
    replayBtn.textContent = ctx.at(timer ? "replayStop" : "replay");
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
    replayDay.textContent = "";
    labelBtn();
  };
  const draw = (scores: DailyScores | null) => {
    labelBtn();
    const lang = ctx.scoreLang();
    el.setAttribute("aria-label", ctx.at("todayAria"));
    const list = h("ul", { class: "st-score-list" });
    for (const name of SCORES) {
      const r = scores?.[name];
      if (!r) continue;
      const label = scoreString(lang, name);
      const tierText = r.tier ? scoreString(lang, `tier.${r.tier}`) : scoreString(lang, "not_possible");
      const reason = r.not_possible ? ctx.at((REASONS.has(r.not_possible) ? `reason_${r.not_possible}` : "reason_other") as Key) : "";
      const box = ring(r, r.value === null ? 0 : r.value / 100);
      box.setAttribute("role", "img");
      box.setAttribute(
        "aria-label",
        r.value === null ? ctx.at("scoreAriaNone", { name: label, reason }) : ctx.at("scoreAria", { name: label, value: r.value, tier: tierText }),
      );
      list.append(
        h(
          "li",
          { class: "st-score", "data-score": name, "data-tier": r.tier ?? "none", "data-testid": `st-score-${name}` },
          box,
          h("span", { class: "moq-w-label st-score-name" }, label),
          h("span", { class: "moq-w-chip st-tier", "data-testid": `st-tier-${name}` }, tierText),
          reason ? h("small", { class: "moq-w-muted st-score-reason" }, reason) : null,
        ),
      );
    }
    body.replaceChildren(
      h("h3", { class: "moq-w-title st-scores-title" }, ctx.at("todayHeading")),
      list,
      h(
        "p",
        { class: "moq-w-muted st-scores-note", title: scoreString(lang, "disclaimer"), "data-testid": "st-scores-note" },
        `${scoreString(lang, "estimate")} · ${ctx.at("scoresSimulated")}`,
      ),
    );
  };
  /** Step through the logged days, oldest first, one every STEP_MS, then back to today. */
  const start = () => {
    const state = ctx.state();
    const dates = state ? daysFromState(state).map((d) => d.date) : [];
    if (!state || dates.length === 0) return;
    let k = 0;
    const show = () => {
      draw(scoresUpTo(state, k));
      replayDay.textContent = ctx.at("replayDay", { k: k + 1, n: dates.length, date: dates[k] as string });
    };
    show();
    timer = setInterval(() => {
      k += 1;
      if (k < dates.length) return show();
      stop();
      last = "";
      draw(todayScores(state));
    }, STEP_MS);
    labelBtn();
  };
  replayBtn.addEventListener("click", () => {
    if (timer) {
      stop();
      last = ""; // the next tick draws today again
      const state = ctx.state();
      if (state) draw(todayScores(state));
    } else start();
  });
  return {
    el,
    stop,
    update(scores, force = false) {
      if (timer) {
        labelBtn();
        if (scores) return; // the replay is showing: today comes back when it ends
        stop(); // no twin any more
      }
      const key = JSON.stringify([ctx.scoreLang(), ctx.locale(), scores && SCORES.map((n) => [scores[n].value, scores[n].tier, scores[n].not_possible])]);
      if (!force && key === last) return;
      last = key;
      el.hidden = scores === null;
      draw(scores);
    },
  };
}

/** A 7-day sparkline: a small line with a dot on the last value, and its caption. Null values are gaps. */
export function sparkline(series: Series, caption: string, nf: Intl.NumberFormat): HTMLElement {
  const W = 100;
  const H = 28;
  const pad = 3;
  const known = series.filter((v): v is number => v !== null);
  const box = h("div", { class: "st-spark", "data-testid": "st-spark" });
  box.dataset.points = String(known.length);
  const art = svg("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true", focusable: "false" }, "st-spark-art");
  if (known.length > 0) {
    const lo = Math.min(...known);
    const hi = Math.max(...known);
    const x = (i: number) => pad + (i * (W - 2 * pad)) / (series.length - 1);
    const y = (v: number) => (hi === lo ? H / 2 : H - pad - ((v - lo) * (H - 2 * pad)) / (hi - lo));
    // one polyline per run of days that have a value, so a missing day is a gap
    let run: string[] = [];
    const flush = () => {
      if (run.length > 1) art.append(svg("polyline", { points: run.join(" "), fill: "none" }, "st-spark-line"));
      run = [];
    };
    series.forEach((v, i) => {
      if (v === null) flush();
      else run.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    });
    flush();
    const lastAt = series.map((v) => v !== null).lastIndexOf(true);
    // the dot is a zero-length stroke with round caps: the line is stretched to the card's width, a circle would be too
    art.append(svg("path", { d: `M${x(lastAt).toFixed(1)} ${y(series[lastAt] as number).toFixed(1)}h0.01`, fill: "none" }, "st-spark-dot"));
  }
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", `${caption}: ${series.map((v) => (v === null ? "-" : nf.format(v))).join(", ")}`);
  box.append(art, h("small", { class: "moq-w-muted st-spark-caption" }, caption));
  return box;
}
