import { describe, expect, it } from "vitest";
import { INITIAL_STATE, type ViewState } from "../src/views/types.ts";
import {
  batteryColor,
  batteryFill,
  cradleTarget,
  heartText,
  labelFor,
  ledOn,
  liftTarget,
  statusBrightness,
  statusLed,
  wearTarget,
} from "../src/views/visuals.ts";
import { hintSeen, markHintSeen, otherSide } from "../src/views/hint.ts";

const base: ViewState = { ...INITIAL_STATE, heart_rate: 72, worn: true, link_up: true, battery: 80 };

describe("ledOn", () => {
  it("is on when worn, linked and heart rate is above 0", () => {
    expect(ledOn(base)).toBe(true);
  });
  it("is off when not worn, link down or heart rate 0", () => {
    expect(ledOn({ ...base, worn: false })).toBe(false);
    expect(ledOn({ ...base, link_up: false })).toBe(false);
    expect(ledOn({ ...base, heart_rate: 0 })).toBe(false);
  });
});

describe("battery", () => {
  it("clamps and rounds the fill", () => {
    expect(batteryFill(-5)).toBe(0);
    expect(batteryFill(140)).toBe(100);
    expect(batteryFill(55.6)).toBe(56);
    expect(batteryFill(Number.NaN)).toBe(0);
  });
  it("picks green, yellow and red", () => {
    expect(batteryColor(80)).toBe("#55ff55");
    expect(batteryColor(30)).toBe("#ffff55");
    expect(batteryColor(15)).toBe("#ff5555");
    expect(batteryColor(0)).toBe("#ff5555");
  });
});

describe("heartText", () => {
  it("shows the rounded rate while pulsing and dashes otherwise", () => {
    expect(heartText({ ...base, heart_rate: 71.6 })).toBe("72");
    expect(heartText({ ...base, worn: false })).toBe("--");
  });
});

describe("labels", () => {
  it("defaults to English and takes overrides", () => {
    expect(labelFor(undefined, "not_worn")).toBe("not worn");
    expect(labelFor({ not_worn: "nao usado" }, "not_worn")).toBe("nao usado");
    expect(labelFor({ not_worn: "nao usado" }, "charging")).toBe("charging");
  });
});

describe("pose targets", () => {
  it("worn: wrist shown, no lift, no cradle", () => {
    expect(wearTarget(base)).toBe(1);
    expect(liftTarget(base)).toBe(0);
    expect(cradleTarget(base)).toBe(0);
  });
  it("not worn: wrist fades and the device lifts off", () => {
    const s = { ...base, worn: false };
    expect(wearTarget(s)).toBe(0);
    expect(liftTarget(s)).toBe(1);
  });
  it("charging: cradle shown instead of the wrist, device stays down", () => {
    const s = { ...base, worn: false, charging: true };
    expect(cradleTarget(s)).toBe(1);
    expect(wearTarget(s)).toBe(0);
    expect(liftTarget(s)).toBe(0);
  });
});

describe("status LED on the side edge", () => {
  it("charging wins, then the link", () => {
    expect(statusLed({ ...base, charging: true, link_up: false })).toBe("charging");
    expect(statusLed(base)).toBe("link");
    expect(statusLed({ ...base, link_up: false })).toBe("off");
  });
  it("stays in 0..1 and is steady under reduced motion", () => {
    for (const led of ["charging", "link", "off"] as const) {
      for (let t = 0; t < 5; t += 0.37) {
        const b = statusBrightness(led, t, false);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
      }
      expect(statusBrightness(led, 0.3, true)).toBe(statusBrightness(led, 1.7, true));
    }
  });
});

describe("front / back and the move hint", () => {
  it("flips between the two sides", () => {
    expect(otherSide("front")).toBe("back");
    expect(otherSide("back")).toBe("front");
  });
  it("works without sessionStorage (node has none)", () => {
    expect(hintSeen()).toBe(false);
    expect(() => markHintSeen()).not.toThrow();
  });
});
