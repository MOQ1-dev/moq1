// The tap game's logic (beat schedule, judging, scoring, summary) and its words. Times are plain numbers
// the test passes in, so every round replays the same way. With the default settings (100 BPM, 50 ms
// delivery tick) a beat lands every 600 ms and a tap that arrives 25 ms after the beat is exactly on it.

import { describe, expect, it } from "vitest";
import { GAME_TABLES, gt } from "../src/game/i18n.ts";
import { LANGS } from "../src/lang.ts";
import {
  DEFAULT_CONFIG,
  POINTS,
  Round,
  beatCount,
  beatSchedule,
  beatTime,
  beatsLanded,
  countdownNumber,
  endMs,
  intervalMs,
  judge,
  secondsLeft,
  type RhythmConfig,
} from "../src/game/rhythm.ts";

const cfg = DEFAULT_CONFIG;
/** An arrival time that is exactly on beat `i` once the half-tick delivery shift is taken off. */
const on = (i: number, c: RhythmConfig = cfg): number => beatTime(c, i) + c.tickAllowanceMs / 2;
/** A short round: 10 beats at 100 BPM. */
const short: RhythmConfig = { ...cfg, durationMs: 6000 };

describe("the schedule", () => {
  it("is 50 beats, 600 ms apart, the first one an interval after the start", () => {
    expect(intervalMs(cfg)).toBe(600);
    expect(beatCount(cfg)).toBe(50);
    const schedule = beatSchedule(cfg);
    expect(schedule).toHaveLength(50);
    expect(schedule[0]).toBe(600);
    expect(schedule[49]).toBe(30_000);
    expect(schedule.every((t, i) => i === 0 || t - (schedule[i - 1] as number) === 600)).toBe(true);
  });

  it("follows the tempo and the length", () => {
    expect(intervalMs({ ...cfg, bpm: 120 })).toBe(500);
    expect(beatCount({ ...cfg, bpm: 120 })).toBe(60);
    expect(beatCount({ ...cfg, durationMs: 5000 })).toBe(8); // the e2e round
    expect(beatTime(cfg, 2)).toBe(1800);
  });

  it("counts the beats that have landed", () => {
    expect(beatsLanded(cfg, -100)).toBe(0);
    expect(beatsLanded(cfg, 599)).toBe(0);
    expect(beatsLanded(cfg, 600)).toBe(1);
    expect(beatsLanded(cfg, 1799)).toBe(2);
    expect(beatsLanded(cfg, 30_000)).toBe(50);
    expect(beatsLanded(cfg, 99_999)).toBe(50);
  });

  it("ends a little after the last beat so it can still be answered", () => {
    expect(endMs(cfg)).toBe(30_000 + 180 + 50);
  });

  it("counts 3, 2, 1 and then nothing", () => {
    expect(countdownNumber(-5)).toBe(3);
    expect(countdownNumber(0)).toBe(3);
    expect(countdownNumber(999)).toBe(3);
    expect(countdownNumber(1000)).toBe(2);
    expect(countdownNumber(2999)).toBe(1);
    expect(countdownNumber(3000)).toBeNull();
  });

  it("shows whole seconds left, rounded up", () => {
    expect(secondsLeft(cfg, 0)).toBe(30);
    expect(secondsLeft(cfg, 1)).toBe(30);
    expect(secondsLeft(cfg, 1000)).toBe(29);
    expect(secondsLeft(cfg, 29_999)).toBe(1);
    expect(secondsLeft(cfg, 30_000)).toBe(0);
    expect(secondsLeft(cfg, 31_000)).toBe(0);
  });
});

describe("judging", () => {
  it("has the windows of the delivery tick on top of 90 and 180 ms", () => {
    expect(judge(0, cfg)).toBe("perfect");
    expect(judge(115, cfg)).toBe("perfect");
    expect(judge(-115, cfg)).toBe("perfect");
    expect(judge(116, cfg)).toBe("good");
    expect(judge(-205, cfg)).toBe("good");
    expect(judge(205, cfg)).toBe("good");
    expect(judge(206, cfg)).toBe("miss");
  });

  it("is exactly 90 and 180 ms when there is no delivery tick", () => {
    const direct = { ...cfg, tickAllowanceMs: 0 };
    expect(judge(90, direct)).toBe("perfect");
    expect(judge(91, direct)).toBe("good");
    expect(judge(180, direct)).toBe("good");
    expect(judge(181, direct)).toBe("miss");
  });

  it("scores 3, 1 and 0", () => {
    expect(POINTS).toEqual({ perfect: 3, good: 1, miss: 0 });
  });

  it("a finger exactly on the beat is perfect whatever the delivery delay of 0 to 50 ms", () => {
    for (const delay of [0, 10, 25, 40, 50]) {
      const round = new Round(cfg);
      expect(round.tap(beatTime(cfg, 0) + delay)?.verdict).toBe("perfect");
    }
  });

  it("a tap on the beat is perfect with no offset, and one early or late is judged by its distance", () => {
    const round = new Round(cfg);
    const exact = round.tap(on(0));
    expect(exact).toMatchObject({ verdict: "perfect", beat: 0, offsetMs: 0, points: 3, combo: 1 });
    const early = round.tap(on(1) - 100);
    expect(early).toMatchObject({ verdict: "perfect", beat: 1, offsetMs: -100 });
    const lateGood = round.tap(on(2) + 150);
    expect(lateGood).toMatchObject({ verdict: "good", beat: 2, offsetMs: 150, points: 1 });
    const earlyGood = round.tap(on(3) - 200);
    expect(earlyGood).toMatchObject({ verdict: "good", beat: 3, offsetMs: -200 });
  });

  it("matches a tap to the nearest beat, not the next one in line", () => {
    const round = new Round(cfg);
    // 4th beat is at 2400; a tap just before it must be matched to it even though beats 0 to 2 were never tapped
    expect(round.tap(on(3) - 40)).toMatchObject({ verdict: "perfect", beat: 3 });
  });

  it("a tap far from every beat is a miss that takes no beat", () => {
    const round = new Round(cfg);
    const between = round.tap(beatTime(cfg, 0) + 300); // half way between beat 0 and beat 1
    expect(between).toMatchObject({ verdict: "miss", beat: null, points: 0, combo: 0 });
    // the beat it was nearest to can still be answered
    expect(round.tap(on(0) + 150)).toMatchObject({ verdict: "good", beat: 0 });
  });

  it("a second tap on a beat that was already answered is a miss", () => {
    const round = new Round(cfg);
    expect(round.tap(on(0))?.verdict).toBe("perfect");
    const again = round.tap(on(0) + 30);
    expect(again).toMatchObject({ verdict: "miss", beat: null, points: 0, combo: 0 });
    expect(round.summary()).toMatchObject({ perfect: 1, miss: 1, score: 3 });
  });

  it("a tap in the lead-in, nowhere near the first beat, is a miss", () => {
    const round = new Round(cfg);
    expect(round.tap(100)).toMatchObject({ verdict: "miss", beat: null });
  });

  it("a tap outside the round is not a tap of the round", () => {
    const round = new Round(cfg);
    expect(round.tap(-1)).toBeNull();
    expect(round.tap(endMs(cfg) + 1)).toBeNull();
    expect(round.summary().taps).toBe(0);
  });
});

describe("combo and score", () => {
  it("counts a streak of hits, a miss breaks it, the best streak is kept", () => {
    const round = new Round(cfg);
    expect(round.tap(on(0))?.combo).toBe(1);
    expect(round.tap(on(1))?.combo).toBe(2);
    expect(round.tap(on(2) + 150)?.combo).toBe(3); // a good one keeps the streak
    expect(round.tap(on(3) + 300)?.combo).toBe(0); // off the beat
    expect(round.tap(on(4))?.combo).toBe(1);
    expect(round.current).toEqual({ score: 3 + 3 + 1 + 0 + 3, combo: 1 });
    expect(round.summary().bestCombo).toBe(3);
  });

  it("a beat nobody answered breaks the streak when its time has passed", () => {
    const round = new Round(cfg);
    round.tap(on(0));
    // beat 1 is skipped; beat 2 is tapped after beat 1's window closed
    const next = round.tap(on(2));
    expect(next?.combo).toBe(1);
    const summary = round.summary();
    expect(summary.missedBeats).toBe(1);
    expect(summary.bestCombo).toBe(1);
  });

  it("closes beats as time passes with no tap", () => {
    const round = new Round(cfg);
    round.advance(beatTime(cfg, 0) + 229);
    expect(round.summary().missedBeats).toBe(0); // the window of beat 0 is still open
    round.advance(beatTime(cfg, 0) + 231);
    expect(round.summary().missedBeats).toBe(1);
    round.advance(beatTime(cfg, 0) + 231); // the same moment again counts nothing twice
    expect(round.summary().missedBeats).toBe(1);
  });

  it("a round of no taps is all missed beats and a score of 0", () => {
    const summary = new Round(cfg).finish();
    expect(summary).toEqual({
      score: 0,
      perfect: 0,
      good: 0,
      miss: 0,
      missedBeats: 50,
      beats: 50,
      taps: 0,
      accuracy: 0,
      bestCombo: 0,
    });
  });

  it("a perfect round is 150 points, 100 percent and a combo of 50", () => {
    const round = new Round(cfg);
    for (let i = 0; i < 50; i++) round.tap(on(i));
    expect(round.finish()).toEqual({
      score: 150,
      perfect: 50,
      good: 0,
      miss: 0,
      missedBeats: 0,
      beats: 50,
      taps: 50,
      accuracy: 100,
      bestCombo: 50,
    });
  });

  it("extra taps lower the accuracy and never the beats that were answered", () => {
    const round = new Round(short);
    for (let i = 0; i < 10; i++) {
      round.tap(on(i, short) - 300); // between beats
      round.tap(on(i, short));
    }
    const summary = round.finish();
    expect(summary).toMatchObject({ perfect: 10, miss: 10, missedBeats: 0, taps: 20, score: 30 });
    expect(summary.accuracy).toBe(50); // 10 of (10 beats + 10 missed taps)
  });

  it("mixes perfect, good, miss and unanswered beats into one summary", () => {
    const round = new Round(short);
    round.tap(on(0, short)); // perfect
    round.tap(on(1, short) + 160); // good
    round.tap(beatTime(short, 1) + 300 + 25); // miss, between beats
    // beats 2 and 3 are left alone
    round.tap(on(4, short) - 20); // perfect
    const summary = round.finish();
    expect(summary).toMatchObject({ perfect: 2, good: 1, miss: 1, taps: 4, score: 3 + 1 + 0 + 3 });
    expect(summary.missedBeats).toBe(10 - 3);
    expect(summary.accuracy).toBe(Math.round((100 * 3) / 11));
  });

  it("finish closes everything and calling it again changes nothing", () => {
    const round = new Round(short);
    round.tap(on(0, short));
    const once = round.finish();
    expect(round.finish()).toEqual(once);
    expect(once.missedBeats).toBe(9);
  });

  it("is deterministic: the same taps give the same summary", () => {
    const play = (): ReturnType<Round["summary"]> => {
      const round = new Round(cfg);
      for (const at of [on(0), on(1) + 120, on(1) + 160, on(5) - 190, 29_000]) round.tap(at);
      return round.finish();
    };
    expect(play()).toEqual(play());
  });
});

describe("the words", () => {
  const keys = Object.keys(GAME_TABLES.en);

  it("has every key in every language", () => {
    for (const lang of LANGS) expect(Object.keys(GAME_TABLES[lang]).sort()).toEqual([...keys].sort());
  });

  it("is lowercase everywhere but BPM", () => {
    for (const lang of LANGS) {
      for (const [key, text] of Object.entries(GAME_TABLES[lang])) {
        const plain = text.replace(/BPM/g, "bpm");
        expect(plain, `${lang}.${key}`).toBe(plain.toLowerCase());
      }
    }
  });

  it("fills in the parameters in every language", () => {
    for (const lang of LANGS) {
      expect(gt(lang, "beat", { n: 7, total: 50 })).toMatch(/7\/50/);
      expect(gt(lang, "rAccuracy", { n: 88 })).toContain("88%");
      expect(gt(lang, "intro", { seconds: 30, bpm: 100 })).toMatch(/30.*100 BPM/);
    }
  });

  it("names the start button in each language", () => {
    expect([gt("en", "start"), gt("pt", "start"), gt("es", "start"), gt("fr", "start")]).toEqual(["start", "começar", "empezar", "commencer"]);
  });

  it("says in every language that real-unit touches are to be checked", () => {
    expect(gt("en", "srcReal")).toMatch(/to be checked on the real device/);
    expect(gt("pt", "srcReal")).toMatch(/a verificar/);
    expect(gt("es", "srcReal")).toMatch(/por comprobar/);
    expect(gt("fr", "srcReal")).toMatch(/à vérifier/);
  });

  it("keeps the spec's names as they are", () => {
    for (const lang of LANGS) expect(gt(lang, "path")).toContain("device_report button_event");
  });

  it("puts a no-break space before French colons", () => {
    expect(gt("fr", "rScore", { n: 3 })).toBe("score : 3");
  });
});
