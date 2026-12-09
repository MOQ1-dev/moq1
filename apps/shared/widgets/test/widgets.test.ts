import { describe, expect, it, vi } from "vitest";
import {
  WIDGETS,
  createAlerts,
  createCheckIn,
  createDeviceStatus,
  createGoalProgress,
  createHeartRate,
  createHistoryList,
  createPacketLog,
  createSleepChart,
  createStepsRing,
  createStreak,
  createTeamLeaderboard,
  createWorkoutCard,
} from "../src/index.ts";
import { LANGS, MISSING_MARK } from "../src/i18n.ts";
import type { Lang, WidgetId } from "../src/types.ts";

const EVIL = '<img src=x onerror="alert(1)">';

const SAMPLES: Record<WidgetId, object> = {
  "heart-rate": { bpm: 72, state: "measuring" },
  "steps-ring": { steps: 12345, goal: 10000 },
  "sleep-chart": { stages: { deep: 90, light: 240, rem: 80, awake: 20, other: 5 }, date: "2026-12-09" },
  "workout-card": { state: "running", elapsedS: 3725, avgBpm: 120, maxBpm: 150, zone: 4, onStop: () => {} },
  "history-list": {
    items: [{ id: "1", kind: "workout", at: "2026-12-09T07:00:00Z", title: "run", detail: "30 min" }],
  },
  "goal-progress": { label: "move", value: 300, goal: 600, unit: "kcal" },
  streak: { days: 1, best: 3, week: [true, false, true, true, false, true, true], today: "2026-12-09" },
  alerts: { items: [{ level: "danger", text: "x" }, { level: "warning", text: "y" }, { level: "info", text: "z" }] },
  "team-leaderboard": { rows: [{ name: "a", steps: 10 }, { name: "b", steps: 20, you: true }] },
  "check-in": { checkedIn: true, at: "2026-12-09T08:05:00Z" },
  "device-status": { battery: 50, charging: true, worn: false, link: "reconnecting", name: "band-qc-01" },
  "packet-log": { rows: [{ t: 1500, dir: "tx", name: "battery", hex: "03 00", text: "hello" }] },
};

describe("every widget", () => {
  for (const def of WIDGETS) {
    for (const lang of LANGS) {
      it(`${def.id} renders in ${lang} with no missing string`, () => {
        const w = def.create(SAMPLES[def.id], { lang });
        expect(w.el.dataset.widget).toBe(def.id);
        expect(w.el.className).toBe(`moq-w moq-w-${def.id}`);
        expect(w.el.getAttribute("aria-label")).toBeTruthy();
        expect(w.el.lang).toBe(lang);
        expect(w.el.textContent).not.toContain(MISSING_MARK);
      });
    }

    it(`${def.id} switches language and can be destroyed`, () => {
      const w = def.create(SAMPLES[def.id], { lang: "en" });
      const host = document.createElement("div");
      host.append(w.el);
      const before = w.el.getAttribute("aria-label");
      w.setLang("pt-BR");
      expect(w.el.lang).toBe("pt-BR");
      if (def.id !== "check-in") expect(w.el.getAttribute("aria-label")).not.toBe(before);
      w.destroy();
      expect(host.children.length).toBe(0);
      w.update({});
      expect(host.children.length).toBe(0);
    });
  }
});

describe("text from outside is never markup", () => {
  it("history titles, alert text, names and packet text stay text", () => {
    const lang: Lang = "en";
    const els = [
      createHistoryList({ items: [{ id: "1", kind: "steps", at: "2026-12-09T07:00:00Z", title: EVIL, detail: EVIL }] }, { lang }),
      createAlerts({ items: [{ level: "info", text: EVIL }] }, { lang }),
      createTeamLeaderboard({ rows: [{ name: EVIL, steps: 1 }] }, { lang }),
      createDeviceStatus({ battery: 1, link: "connected", name: EVIL }, { lang }),
      createPacketLog({ rows: [{ t: 0, dir: "rx", name: EVIL, hex: EVIL, text: EVIL }] }, { lang }),
      createGoalProgress({ label: EVIL, value: 1, goal: 2, unit: EVIL }, { lang }),
    ].map((w) => w.el);
    for (const el of els) {
      expect(el.querySelector("img")).toBeNull();
      expect(el.textContent).toContain("<img");
    }
  });
});

describe("heart-rate", () => {
  it("shows the reading and follows update", () => {
    const w = createHeartRate({ bpm: null }, { lang: "en" });
    expect(w.el.textContent).toContain("no reading yet");
    w.update({ bpm: 80 });
    expect(w.el.textContent).toContain("80");
    expect(w.el.textContent).toContain("bpm");
    expect(w.el.textContent).toContain("measuring");
    w.update({ state: "stale" });
    expect(w.el.textContent).toContain("last reading");
  });
});

describe("steps-ring", () => {
  it("is a progressbar with its values", () => {
    const w = createStepsRing({ steps: 2500, goal: 10000 }, { lang: "en" });
    const bar = w.el.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("2500");
    expect(bar.getAttribute("aria-valuemax")).toBe("10000");
    expect(w.el.textContent).toContain("2,500");
    expect(w.el.querySelector(".moq-w-ring-fill")).not.toBeNull();
  });

  it("clamps above the goal and has no value when there is no reading", () => {
    const w = createStepsRing({ steps: 12000, goal: 10000 }, { lang: "en" });
    expect(w.el.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("10000");
    expect(w.el.textContent).toContain("goal reached");
    w.update({ steps: null });
    expect(w.el.querySelector('[role="progressbar"]')!.hasAttribute("aria-valuenow")).toBe(false);
    expect(w.el.querySelector(".moq-w-ring-fill")).toBeNull();
  });

  it("keeps progressbar values whole and leaves them out for a goal of zero or a NaN", () => {
    const w = createStepsRing({ steps: 2500.6, goal: 10000 }, { lang: "en" });
    const bar = () => w.el.querySelector('[role="progressbar"]')!;
    expect(bar().getAttribute("aria-valuenow")).toBe("2501");
    w.update({ goal: 0 });
    expect(bar().hasAttribute("aria-valuemax")).toBe(false);
    expect(bar().hasAttribute("aria-valuenow")).toBe(false);
    w.update({ goal: 10000, steps: Number.NaN });
    expect(bar().getAttribute("aria-valuemax")).toBe("10000");
    expect(bar().hasAttribute("aria-valuenow")).toBe(false);
  });

  it("formats numbers for the language", () => {
    const en = createStepsRing({ steps: 12345, goal: 20000 }, { lang: "en" });
    const pt = createStepsRing({ steps: 12345, goal: 20000 }, { lang: "pt-BR" });
    expect(en.el.textContent).toContain("12,345");
    expect(pt.el.textContent).toContain("12.345");
  });
});

describe("sleep-chart", () => {
  it("shows a total, a bar segment per stage and a legend", () => {
    const w = createSleepChart({ stages: { deep: 60, light: 240, rem: 90, awake: 30 } }, { lang: "en" });
    expect(w.el.textContent).toContain("7 h 0 min");
    expect(w.el.querySelectorAll(".moq-w-seg").length).toBe(4);
    expect(w.el.querySelectorAll(".moq-w-legend-item").length).toBe(4);
    expect(w.el.querySelector('[role="img"]')!.getAttribute("aria-label")).toContain("deep");
  });

  it("says so when there is no night", () => {
    const w = createSleepChart({ stages: null }, { lang: "en" });
    expect(w.el.textContent).toContain("no sleep recorded");
    w.update({ stages: { deep: 0, light: 0, rem: 0, awake: 0 } });
    expect(w.el.textContent).toContain("no sleep recorded");
  });
});

describe("workout-card", () => {
  it("shows the clock and starts a workout", () => {
    const onStart = vi.fn();
    const w = createWorkoutCard({ state: "idle", elapsedS: 0, onStart }, { lang: "en" });
    expect(w.el.textContent).toContain("00:00:00");
    w.el.querySelector("button")!.click();
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("stops a running workout and shows the zone", () => {
    const onStop = vi.fn();
    const w = createWorkoutCard({ state: "running", elapsedS: 3725, zone: 3, onStop }, { lang: "en" });
    expect(w.el.textContent).toContain("01:02:05");
    expect(w.el.textContent).toContain("zone 3");
    const button = w.el.querySelector("button")!;
    expect(button.textContent).toBe("stop");
    button.click();
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("disables the button when the host gave no handler", () => {
    const w = createWorkoutCard({ state: "idle", elapsedS: 0 }, { lang: "en" });
    expect(w.el.querySelector("button")!.disabled).toBe(true);
  });
});

describe("history-list, alerts, leaderboard", () => {
  it("says when a list is empty", () => {
    expect(createHistoryList({ items: [] }, { lang: "en" }).el.textContent).toContain("nothing here yet");
    expect(createAlerts({ items: [] }, { lang: "en" }).el.textContent).toContain("all clear");
    expect(createTeamLeaderboard({ rows: [] }, { lang: "en" }).el.textContent).toContain("no one on the board");
  });

  it("sorts the leaderboard and marks the reader", () => {
    const w = createTeamLeaderboard(
      { rows: [{ name: "low", steps: 1 }, { name: "me", steps: 9, you: true }] },
      { lang: "en" },
    );
    const names = [...w.el.querySelectorAll(".moq-w-rank-name")].map((n) => n.textContent);
    expect(names[0]).toContain("me");
    expect(names[0]).toContain("you");
    expect(names[1]).toBe("low");
  });
});

describe("goal-progress", () => {
  it("is a progressbar with the goal", () => {
    const w = createGoalProgress({ label: "move", value: 300, goal: 600, unit: "kcal" }, { lang: "en" });
    const bar = w.el.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("300");
    expect(bar.getAttribute("aria-valuemax")).toBe("600");
    expect(bar.getAttribute("aria-label")).toBe("move");
    expect(w.el.textContent).toContain("300 of 600 kcal");
  });
});

describe("streak", () => {
  it("uses the singular and plural form", () => {
    expect(createStreak({ days: 1 }, { lang: "en" }).el.textContent).toContain("day in a row");
    expect(createStreak({ days: 3 }, { lang: "en" }).el.textContent).toContain("days in a row");
  });

  it("draws seven days ending on the given day", () => {
    const w = createStreak(
      { days: 2, week: [false, false, false, false, false, true, true], today: "2026-12-09" },
      { lang: "en" },
    );
    const days = [...w.el.querySelectorAll(".moq-w-day")];
    expect(days.length).toBe(7);
    expect(days[6]!.getAttribute("aria-label")).toBe("wed: done");
    expect(days[0]!.getAttribute("aria-label")).toBe("thu: missed");
  });
});

describe("check-in", () => {
  it("calls the host and then shows the time", () => {
    const onCheckIn = vi.fn();
    const w = createCheckIn({ checkedIn: false, onCheckIn }, { lang: "en" });
    w.el.querySelector("button")!.click();
    expect(onCheckIn).toHaveBeenCalledOnce();
    w.update({ checkedIn: true, at: "2026-12-09T08:05:00Z" });
    expect(w.el.querySelector("button")).toBeNull();
    expect(w.el.textContent).toContain("checked in");
  });
});

describe("device-status", () => {
  it("shows battery, link and wear state", () => {
    const w = createDeviceStatus({ battery: 64, link: "connected", worn: true }, { lang: "en" });
    expect(w.el.textContent).toContain("64%");
    expect(w.el.textContent).toContain("connected");
    expect(w.el.textContent).toContain("worn");
    w.update({ battery: null, worn: null, link: "failed" });
    expect(w.el.textContent).toContain("unknown");
    expect(w.el.textContent).toContain("connection failed");
  });
});

describe("packet-log", () => {
  it("shows the newest rows up to max", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ t: i * 1000, dir: "rx" as const, name: `n${i}` }));
    const w = createPacketLog({ rows, max: 3 }, { lang: "en" });
    const names = [...w.el.querySelectorAll(".moq-w-log-name")].map((n) => n.textContent);
    expect(names).toEqual(["n7", "n8", "n9"]);
    expect(w.el.textContent).toContain("+9.000");
  });
});

describe("focus", () => {
  it("keeps keyboard focus on the button across an update", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const w = createWorkoutCard({ state: "idle", elapsedS: 0, onStart: () => {} }, { lang: "en" });
    host.append(w.el);
    w.el.querySelector<HTMLElement>("button")!.focus();
    w.update({ elapsedS: 5 });
    expect(document.activeElement).toBe(w.el.querySelector("button"));
    host.remove();
  });
});
