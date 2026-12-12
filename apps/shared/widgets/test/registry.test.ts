import { describe, expect, it } from "vitest";
import { ICONS } from "../../../../design/generated/icons.ts";
import { CAPABILITY_IDS } from "../../../../sdk/ts/src/generated/capabilities.ts";
import { WIDGETS, widgetTitle, widgetsFor, icon } from "../src/index.ts";
import { LANGS } from "../src/i18n.ts";

const IDS = [
  "heart-rate",
  "steps-ring",
  "sleep-chart",
  "workout-card",
  "history-list",
  "goal-progress",
  "streak",
  "alerts",
  "team-leaderboard",
  "check-in",
  "device-status",
  "packet-log",
  "score-rings",
  "metric-card",
];

describe("WIDGETS", () => {
  it("lists all fourteen in the agreed order", () => {
    expect(WIDGETS.map((w) => w.id)).toEqual(IDS);
  });

  it("uses real icons and real capability ids", () => {
    for (const w of WIDGETS) {
      expect(Object.keys(ICONS), w.id).toContain(w.icon);
      for (const need of w.needs) expect(CAPABILITY_IDS, w.id).toContain(need);
    }
  });

  it("marks only the packet log as developer-facing", () => {
    expect(WIDGETS.filter((w) => w.audience === "developer").map((w) => w.id)).toEqual(["packet-log"]);
  });

  it("has a title in every language", () => {
    for (const w of WIDGETS) for (const lang of LANGS) expect(widgetTitle(w.id, lang)).not.toContain("[missing");
  });
});

describe("widgetsFor", () => {
  it("returns only the widgets that need nothing for an empty device", () => {
    expect(widgetsFor([]).map((w) => w.id)).toEqual([
      "history-list",
      "alerts",
      "check-in",
      "packet-log",
      "score-rings",
      "metric-card",
    ]);
  });

  it("needs every capability a widget lists", () => {
    const ids = widgetsFor(["live_activity", "battery"]).map((w) => w.id);
    expect(ids).toContain("steps-ring");
    expect(ids).toContain("device-status");
    expect(ids).not.toContain("heart-rate");
    expect(ids).not.toContain("streak");
  });

  it("reads a capability map and ignores the unavailable ones", () => {
    const ids = widgetsFor({
      live_heart_rate: { available: true },
      sleep_history: { available: false },
    }).map((w) => w.id);
    expect(ids).toContain("heart-rate");
    expect(ids).toContain("workout-card");
    expect(ids).not.toContain("sleep-chart");
  });

  it("keeps the registry order", () => {
    const all = widgetsFor(CAPABILITY_IDS).map((w) => w.id);
    expect(all).toEqual(IDS);
  });
});

describe("icon", () => {
  it("wraps the svg in a decorative span by default", () => {
    const el = icon("heart", { size: 24 });
    expect(el.tagName).toBe("SPAN");
    expect(el.querySelector("svg")).not.toBeNull();
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.style.width).toBe("24px");
  });

  it("is an image with a name when a label is given", () => {
    const el = icon("heart", { label: "heart" });
    expect(el.getAttribute("role")).toBe("img");
    expect(el.getAttribute("aria-label")).toBe("heart");
  });
});
