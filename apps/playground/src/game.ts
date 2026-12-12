// The tap game ([G], its own chunk, loaded the first time it opens): tap with the beat for 30 seconds.
//
// The spec has no motion or gesture stream. What it has is the platform's `device_report` notification of
// kind `button_event` (spec confidence: vendor-doc, not checked on a real device), so this is a
// tap-rhythm game on touch events. The big on-screen button does NOT score: it asks the twin for a touch
// (`host.touch("single")`), the twin sends the spec's bytes, the app's client decodes them, and the
// page calls `press()` below. That is the point of the demo. Only `press("single")` counts as a tap; a
// real unit connected in the [R] panel arrives through the same call.
//
// The round, the judging and the score are pure code in game/rhythm.ts. Nothing is stored or sent: the
// best score lives in this module's memory until the page is closed.

import { h } from "./dom.ts";
import { gt, type Key } from "./game/i18n.ts";
import { COUNTDOWN_STEPS, COUNTDOWN_STEP_MS, DEFAULT_CONFIG, Round, beatCount, beatsLanded, countdownNumber, endMs, intervalMs, secondsLeft, type RhythmConfig, type Summary } from "./game/rhythm.ts";
import type { Lang } from "./lang.ts";
import type { GameHandle, PanelContext, PressSource } from "./panels.ts";
import "./game/game.css";

/** How often the round is looked at (ms). The beat pulse is drawn at most this late. */
const FRAME_MS = 25;

/**
 * `?gameSeconds=5` shortens the round (3 to 120 whole seconds); only this panel reads it, so the end to
 * end tests can play a whole round quickly. Anything else gives the normal 30 seconds.
 */
function roundConfig(search: string): RhythmConfig {
  const asked = new URLSearchParams(search).get("gameSeconds");
  const seconds = asked === null ? NaN : Number(asked);
  if (!Number.isInteger(seconds) || seconds < 3 || seconds > 120) return DEFAULT_CONFIG;
  return { ...DEFAULT_CONFIG, durationMs: seconds * 1000 };
}

/** The best score of this visit, in memory only. */
let bestScore = 0;

type State = "idle" | "countdown" | "playing" | "done";

export function createGame(root: HTMLElement, ctx: PanelContext): GameHandle {
  return new Game(root, ctx, () => performance.now(), roundConfig(location.search));
}

/** The same with its own clock and round settings, for a test that needs them. */
export function createGameWith(root: HTMLElement, ctx: PanelContext, now: () => number, cfg: RhythmConfig): GameHandle {
  return new Game(root, ctx, now, cfg);
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

class Game implements GameHandle {
  private lang: Lang;
  private state: State = "idle";
  private round: Round | null = null;
  private summary: Summary | null = null;
  private countdownStart = 0;
  private roundStart = 0;
  private landed = 0;
  private lastSource: PressSource | null = null;
  private verdict: { key: Key; verdict: string; suffix: Key | null } | null = null;
  private message: { key: Key; params?: Record<string, string | number> } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  private readonly el: HTMLElement;
  private readonly title = h("h2", { id: "gm-heading" });
  private readonly intro = h("p", { class: "gm-note" });
  private readonly scoreLabel = h("span");
  private readonly scoreValue = h("strong", { "data-testid": "game-score" }, "0");
  private readonly timeLabel = h("span");
  private readonly timeValue = h("strong", { "data-testid": "game-time" });
  private readonly timeUnit = h("span");
  private readonly comboLabel = h("span");
  private readonly comboValue = h("strong", { "data-testid": "game-combo" }, "0");
  private readonly clock = h("progress", { class: "gm-clock", max: 1, value: 0, "aria-hidden": "true" });
  private readonly ring = h("div", { class: "gm-ring", "aria-hidden": "true", "data-on": "no" });
  private readonly tapButton = h("button", { type: "button", class: "gm-tap", "data-testid": "game-tap" });
  private readonly countdown = h("p", { class: "gm-count", role: "status", "data-testid": "game-countdown" });
  private readonly cells = [0, 1, 2, 3].map(() => h("span", { class: "gm-cell", "data-on": "no" }));
  private readonly counter = h("p", { class: "gm-counter", "data-testid": "game-beat-counter" });
  private readonly verdictEl = h("p", { class: "gm-verdict", "aria-live": "off", "data-testid": "game-verdict" });
  private readonly messageEl = h("p", { class: "gm-real", role: "status", "data-testid": "game-message" });
  private readonly startButton = h("button", { type: "button", "data-testid": "game-start" });
  private readonly againButton = h("button", { type: "button", "data-testid": "game-again" });
  private readonly resultTitle = h("h3");
  private readonly resultLines = [0, 1, 2, 3, 4, 5].map(() => h("p"));
  private readonly resultBox = h("div", { class: "gm-result", role: "status", "data-testid": "game-result" });
  private readonly startRow = h("div", { class: "gm-actions" }, this.startButton);
  private readonly againRow = h("div", { class: "gm-actions" }, this.againButton);
  private readonly pathLine = h("p", { class: "gm-path", "data-testid": "game-path" });
  private readonly sourceLine = h("p", { class: "gm-note", "data-testid": "game-source" });
  private readonly realLine = h("p", { class: "gm-real", "data-testid": "game-real-note" });
  private readonly idleLine = h("p", { class: "gm-note" });
  private readonly sourceNote = h("div", { "data-testid": "game-source-note" }, this.pathLine, this.sourceLine, this.realLine);

  constructor(
    private readonly root: HTMLElement,
    private readonly ctx: PanelContext,
    private readonly now: () => number,
    private readonly cfg: RhythmConfig,
  ) {
    this.lang = ctx.lang;
    const close = h("button", { type: "button", class: "gm-close", "data-testid": "game-close" }, "[x]");
    close.addEventListener("click", () => ctx.onClose());
    this.close = close;
    this.el = h(
      "section",
      { class: "gm", "aria-labelledby": "gm-heading", "data-testid": "game" },
      h("header", { class: "gm-head" }, this.title, close),
      this.intro,
      h(
        "div",
        { class: "gm-stats" },
        h("span", {}, this.scoreLabel, ": ", this.scoreValue),
        h("span", {}, this.timeLabel, ": ", this.timeValue, this.timeUnit),
        h("span", {}, this.comboLabel, ": ", this.comboValue),
      ),
      this.clock,
      h("div", { class: "gm-stage" }, this.ring, this.tapButton, this.countdown),
      h("div", { class: "gm-bar", "aria-hidden": "true" }, ...this.cells),
      this.counter,
      this.verdictEl,
      this.messageEl,
      this.idleLine,
      this.startRow,
      this.resultBox,
      this.againRow,
      this.sourceNote,
    );
    this.resultBox.append(this.resultTitle, ...this.resultLines);
    this.el.style.setProperty("--gm-beat", `${intervalMs(cfg)}ms`);
    // pointerdown, not click: the tap lands as soon as the finger does. A click with no pointer behind it
    // (detail 0: Space or Enter on the focused button) is the keyboard way.
    this.tapButton.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return; // the main button, a finger or a pen; not a right-click
      e.preventDefault();
      this.sendTap();
    });
    // A held key repeats its click: one press of Space or Enter is one tap.
    this.tapButton.addEventListener("keydown", (e) => {
      if (e.repeat && (e.key === " " || e.key === "Enter")) e.preventDefault();
    });
    this.tapButton.addEventListener("click", (e) => {
      if (e.detail === 0) this.sendTap();
    });
    this.startButton.addEventListener("click", () => this.begin());
    this.againButton.addEventListener("click", () => this.begin());
    root.replaceChildren(this.el);
    this.refresh();
    this.timer = setInterval(() => this.tick(), FRAME_MS);
  }

  private readonly close: HTMLElement;

  // --- the handle

  setLang(lang: Lang): void {
    this.lang = lang;
    this.refresh();
  }

  setDevice(_deviceId: string): void {
    this.reset();
    this.lastSource = null;
    this.message = null;
    this.verdict = null;
    this.refresh();
  }

  press(event: string, source: PressSource): void {
    if (event !== "single") return; // only a single press is a tap here
    this.lastSource = source;
    if (this.state === "playing" && this.round) {
      const result = this.round.tap(this.now() - this.roundStart);
      if (result) {
        const suffix: Key | null = result.verdict === "good" ? (result.offsetMs < 0 ? "early" : "late") : null;
        this.verdict = { key: result.verdict, verdict: result.verdict, suffix };
      }
    }
    this.refresh();
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.state = "idle";
    this.round = null;
    this.root.replaceChildren();
  }

  // --- the round

  private reset(): void {
    this.state = "idle";
    this.round = null;
    this.summary = null;
    this.landed = 0;
    this.ring.dataset.on = "no";
  }

  private begin(): void {
    this.reset();
    this.verdict = null;
    this.message = null;
    this.state = "countdown";
    this.countdownStart = this.now();
    this.refresh();
    this.tapButton.focus(); // a keyboard player started it with Space or Enter: keep the keys on the tap button
  }

  /** The tap button: ask the twin for a touch. Scoring happens only when the report comes back to press(). */
  private sendTap(): void {
    const session = this.ctx.session();
    if (!session) {
      this.message = { key: "notReady" };
    } else {
      try {
        session.host.touch("single");
        this.message = null;
      } catch (err) {
        this.message = { key: "sendFail", params: { why: err instanceof Error ? err.message : String(err) } };
      }
    }
    this.refresh();
  }

  private tick(): void {
    if (this.state === "countdown") {
      const elapsed = this.now() - this.countdownStart;
      if (countdownNumber(elapsed) === null) {
        this.state = "playing";
        this.roundStart = this.countdownStart + COUNTDOWN_STEPS * COUNTDOWN_STEP_MS;
        this.round = new Round(this.cfg);
        this.landed = 0;
        this.restartRing();
      }
      this.refresh();
    } else if (this.state === "playing" && this.round) {
      const elapsed = this.now() - this.roundStart;
      this.round.advance(elapsed);
      const landed = beatsLanded(this.cfg, elapsed);
      if (landed !== this.landed) {
        this.landed = landed;
        if (landed < beatCount(this.cfg)) this.restartRing();
        else this.ring.dataset.on = "no";
      }
      if (elapsed >= endMs(this.cfg)) {
        this.summary = this.round.finish();
        bestScore = Math.max(bestScore, this.summary.score);
        this.state = "done";
        this.ring.dataset.on = "no";
      }
      this.refresh();
    } else if (this.state === "idle" || this.state === "done") {
      this.refresh();
    }
  }

  /** The ring shrinks onto the button over one beat, so it lands on the next beat. */
  private restartRing(): void {
    this.ring.dataset.on = "no";
    void this.ring.offsetWidth; // let the browser see the reset so the animation starts again
    this.ring.dataset.on = "yes";
  }

  // --- drawing

  private t(key: Key, params?: Record<string, string | number>): string {
    return gt(this.lang, key, params);
  }

  private refresh(): void {
    const cfg = this.cfg;
    const total = beatCount(cfg);
    const playing = this.state === "playing";
    const elapsed = playing ? this.now() - this.roundStart : 0;
    const live = this.round?.current ?? { score: 0, combo: 0 };
    const sum = this.summary;
    setText(this.title, this.t("heading"));
    this.close.setAttribute("aria-label", this.t("close"));
    setText(this.intro, this.t("intro", { seconds: Math.round(cfg.durationMs / 1000), bpm: cfg.bpm }));
    setText(this.scoreLabel, this.t("score"));
    setText(this.timeLabel, this.t("time"));
    setText(this.comboLabel, this.t("combo"));
    setText(this.timeUnit, this.t("seconds"));
    setText(this.scoreValue, String(sum ? sum.score : live.score));
    setText(this.comboValue, String(live.combo));
    const left = playing ? secondsLeft(cfg, elapsed) : this.state === "done" ? 0 : Math.round(cfg.durationMs / 1000);
    setText(this.timeValue, String(left));
    this.clock.value = playing ? Math.min(1, elapsed / cfg.durationMs) : this.state === "done" ? 1 : 0;
    setText(this.tapButton, this.t("tap"));
    this.tapButton.setAttribute("aria-label", this.t("tap"));
    const n = this.state === "countdown" ? countdownNumber(this.now() - this.countdownStart) : null;
    this.countdown.hidden = n === null;
    setText(this.countdown, n === null ? "" : this.t("countdown", { n }));
    this.cells.forEach((cell, i) => {
      cell.dataset.on = playing && this.landed > 0 && (this.landed - 1) % 4 === i ? "yes" : "no";
    });
    setText(this.counter, this.t("beat", { n: this.landed, total }));
    setText(
      this.verdictEl,
      this.verdict ? (this.verdict.suffix ? `${this.t(this.verdict.key)} · ${this.t(this.verdict.suffix)}` : this.t(this.verdict.key)) : playing ? this.t("waiting") : "",
    );
    if (this.verdict) this.verdictEl.dataset.verdict = this.verdict.verdict;
    else delete this.verdictEl.dataset.verdict;
    setText(this.messageEl, this.message ? this.t(this.message.key, this.message.params) : "");
    this.messageEl.hidden = this.message === null;
    // start and play again
    const real = this.ctx.realConnected();
    setText(this.startButton, this.t("start"));
    setText(this.againButton, this.t("again"));
    this.startRow.hidden = this.state !== "idle";
    this.againRow.hidden = this.state !== "done";
    this.idleLine.hidden = this.state !== "idle";
    setText(this.idleLine, `${this.t("tapIdle")}${real ? ` ${this.t("tapReal")}` : ""}`);
    // the result
    this.resultBox.hidden = sum === null || this.state !== "done";
    if (sum) {
      setText(this.resultTitle, this.t("resultHeading"));
      const lines = [
        this.t("rScore", { n: sum.score }),
        this.t("rCounts", { p: sum.perfect, g: sum.good, m: sum.miss }),
        this.t("rMissedBeats", { n: sum.missedBeats }),
        this.t("rAccuracy", { n: sum.accuracy }),
        this.t("rCombo", { n: sum.bestCombo }),
        this.t("rBest", { n: bestScore }),
      ];
      this.resultLines.forEach((p, i) => setText(p, lines[i] ?? ""));
    }
    // where the taps come from: the bytes path, the label of the last tap, and the real unit note
    setText(this.pathLine, this.t("path"));
    setText(this.sourceLine, this.lastSource === null ? this.t("srcNone") : this.t(this.lastSource === "real" ? "srcReal" : "srcTwin"));
    this.realLine.hidden = !real;
    setText(this.realLine, real ? this.t("realNote") : "");
  }
}
