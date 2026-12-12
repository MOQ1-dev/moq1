// The tap game's pure logic: the beat schedule, judging a tap against the nearest beat, scoring and the
// round summary. No DOM, no clock: every time is a number of milliseconds the caller passes in (the
// game panel reads performance.now(); the tests pass fixed numbers), so a round replays the same way.
//
// All times below are "elapsed ms since the round started". Beat n (1-based) lands at n * interval, so
// the first beat comes one interval after the start and the last one at the end of the round.

export interface RhythmConfig {
  /** Tempo in beats per minute. */
  bpm: number;
  /** Length of the round in ms; the beats that fit in it are the beats of the round. */
  durationMs: number;
  /** A tap this close to a beat is perfect (3 points). */
  perfectMs: number;
  /** A tap this close to a beat is good (1 point); further away is a miss (0 points). */
  goodMs: number;
  /**
   * The twin delivers a touch to the app on its own tick (50 ms), so a tap reaches the game between 0 and
   * one tick after the finger came down. The game cannot know which, so it takes the middle: it shifts
   * every arrival back by half a tick and widens both windows by half a tick. A finger that is exactly
   * perfect stays perfect whatever the delivery delay in that range.
   */
  tickAllowanceMs: number;
}

/** The twin's delivery tick, in ms (the twin host pumps its output every 50 ms). */
export const TWIN_TICK_MS = 50;

/** 100 BPM (one beat every 600 ms), 30 seconds (50 beats), perfect within 90 ms, good within 180 ms. */
export const DEFAULT_CONFIG: RhythmConfig = {
  bpm: 100,
  durationMs: 30_000,
  perfectMs: 90,
  goodMs: 180,
  tickAllowanceMs: TWIN_TICK_MS,
};

export const POINTS = { perfect: 3, good: 1, miss: 0 } as const;

export type Verdict = keyof typeof POINTS;

/** The countdown before a round: 3, 2, 1. */
export const COUNTDOWN_STEPS = 3;
export const COUNTDOWN_STEP_MS = 1000;

export function intervalMs(cfg: RhythmConfig): number {
  return Math.round(60_000 / cfg.bpm);
}

/** How many beats the round has. */
export function beatCount(cfg: RhythmConfig): number {
  return Math.floor(cfg.durationMs / intervalMs(cfg));
}

/** When beat `index` (0-based) lands, in ms since the start. */
export function beatTime(cfg: RhythmConfig, index: number): number {
  return (index + 1) * intervalMs(cfg);
}

/** Every beat time of the round. */
export function beatSchedule(cfg: RhythmConfig): number[] {
  return Array.from({ length: beatCount(cfg) }, (_, i) => beatTime(cfg, i));
}

/** How many beats have landed by `elapsedMs` (0 before the first, `beatCount` at the end and after). */
export function beatsLanded(cfg: RhythmConfig, elapsedMs: number): number {
  if (elapsedMs <= 0) return 0;
  return Math.min(beatCount(cfg), Math.floor(elapsedMs / intervalMs(cfg)));
}

/** The moment the round is over: the end plus the time the last beat can still be answered. */
export function endMs(cfg: RhythmConfig): number {
  return cfg.durationMs + cfg.goodMs + cfg.tickAllowanceMs;
}

/** The number to show during the countdown (3, 2, 1), or null once it is over. */
export function countdownNumber(elapsedMs: number): number | null {
  const left = COUNTDOWN_STEPS - Math.floor(Math.max(0, elapsedMs) / COUNTDOWN_STEP_MS);
  return left >= 1 ? left : null;
}

/** Seconds left to show on the clock (whole seconds, rounded up; 0 at the end). */
export function secondsLeft(cfg: RhythmConfig, elapsedMs: number): number {
  return Math.max(0, Math.ceil((cfg.durationMs - Math.max(0, elapsedMs)) / 1000));
}

/** Judge one offset (ms from the beat, after the delivery shift) against the windows. */
export function judge(offsetMs: number, cfg: RhythmConfig): Verdict {
  const half = cfg.tickAllowanceMs / 2;
  const off = Math.abs(offsetMs);
  if (off <= cfg.perfectMs + half) return "perfect";
  if (off <= cfg.goodMs + half) return "good";
  return "miss";
}

export interface TapResult {
  verdict: Verdict;
  /** The beat the tap was matched with (0-based), or null when no beat was near or free. */
  beat: number | null;
  /** Signed ms from the beat after the delivery shift: negative is early, positive is late. */
  offsetMs: number;
  points: number;
  combo: number;
}

export interface Summary {
  score: number;
  perfect: number;
  good: number;
  /** Taps that were a miss: off the beat, or a second tap on a beat already answered. */
  miss: number;
  /** Beats nobody answered. */
  missedBeats: number;
  beats: number;
  taps: number;
  /** Percent of (beats + missed taps) that were answered perfect or good, rounded; 0 with no beats. */
  accuracy: number;
  bestCombo: number;
}

/** One round: feed it taps (and the passing of time) in the order they happen. */
export class Round {
  private readonly beats: number;
  private readonly hit: boolean[];
  /** Beats before this index are decided: answered, or unanswered and counted as missed. */
  private resolved = 0;
  private perfect = 0;
  private good = 0;
  private miss = 0;
  private missedBeats = 0;
  private score = 0;
  private combo = 0;
  private bestCombo = 0;

  constructor(readonly cfg: RhythmConfig) {
    this.beats = beatCount(cfg);
    this.hit = new Array<boolean>(this.beats).fill(false);
  }

  /**
   * A tap that reached the game `elapsedMs` after the round started. Null when it is outside the round
   * (before the start, or after the end), which is not a tap of this round.
   */
  tap(elapsedMs: number): TapResult | null {
    if (elapsedMs < 0 || elapsedMs > endMs(this.cfg)) return null;
    this.advance(elapsedMs);
    const interval = intervalMs(this.cfg);
    const shifted = elapsedMs - this.cfg.tickAllowanceMs / 2;
    const near = Math.round(shifted / interval) - 1; // the beat nearest to the shifted time
    const inRound = near >= 0 && near < this.beats;
    const offsetMs = shifted - beatTime(this.cfg, Math.max(0, Math.min(this.beats - 1, near)));
    let verdict: Verdict = inRound ? judge(offsetMs, this.cfg) : "miss";
    let beat: number | null = null;
    if (verdict !== "miss") {
      if (this.hit[near]) verdict = "miss"; // a second tap on a beat that was already answered
      else beat = near;
    }
    if (beat !== null) {
      this.hit[beat] = true;
      if (verdict === "perfect") this.perfect += 1;
      else this.good += 1;
      this.combo += 1;
      if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    } else {
      this.miss += 1;
      this.combo = 0;
    }
    const points = POINTS[verdict];
    this.score += points;
    return { verdict, beat, offsetMs, points, combo: this.combo };
  }

  /** Time passed with no tap: beats whose window has closed and that nobody answered are missed beats. */
  advance(elapsedMs: number): void {
    const window = this.cfg.goodMs + this.cfg.tickAllowanceMs; // arrival after which a beat cannot be answered
    while (this.resolved < this.beats && beatTime(this.cfg, this.resolved) + window < elapsedMs) {
      if (!this.hit[this.resolved]) {
        this.missedBeats += 1;
        this.combo = 0;
      }
      this.resolved += 1;
    }
  }

  /** What the round looks like now (live score and combo for the screen). */
  get current(): { score: number; combo: number } {
    return { score: this.score, combo: this.combo };
  }

  /** The end of the round: every beat still open is closed, then the summary. */
  finish(): Summary {
    this.advance(Number.POSITIVE_INFINITY);
    return this.summary();
  }

  summary(): Summary {
    const answered = this.perfect + this.good;
    const denominator = this.beats + this.miss;
    return {
      score: this.score,
      perfect: this.perfect,
      good: this.good,
      miss: this.miss,
      missedBeats: this.missedBeats,
      beats: this.beats,
      taps: answered + this.miss,
      accuracy: denominator === 0 ? 0 : Math.round((100 * answered) / denominator),
      bestCombo: this.bestCombo,
    };
  }
}
