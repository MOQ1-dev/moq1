// Simulated touches (host.touch): the spec's device_report button_event reaches the app, "double" is
// two single presses DOUBLE_GAP_S apart, nothing is sent while the link is down. The Python host has
// the same control (tests/test_twin_touch.py).

import { describe, expect, it } from "vitest";
import { createDeviceCodec } from "@moq1/sdk";
import { DOUBLE_GAP_S, HostError, TOUCHES, createTwinHost, naiveMs, type HostEvent, type Outgoing } from "../src/index";

function rig(device: string) {
  let t = 0;
  const base = naiveMs(2026, 3, 14, 10, 37, 21);
  const host = createTwinHost(device, { hostNow: () => base + Math.round(t * 1000), monotonic: () => t });
  const outs: Outgoing[] = [];
  host.addNotifyListener((o) => outs.push(o));
  const events: HostEvent[] = [];
  host.subscribe((e) => events.push(e));
  const codec = createDeviceCodec(device as "band-qc-01");
  const presses = () =>
    outs
      .map((o) => codec.decode(o.data, { direction: "response" }))
      .filter((d) => d.command === "device_report" && d.kind === "button_event")
      .map((d) => d.fields.event);
  return { host, events, presses, at: (s: number) => void (t = s) };
}

describe("host.touch", () => {
  it.each(["band-qc-01", "ring-qc-01"])("sends a single press as a button_event report (%s)", (device) => {
    const { host, presses, events } = rig(device);
    host.touch("single");
    expect(presses()).toEqual(["single"]);
    expect(events.some((e) => e.type === "event" && e.kind === "touch" && e.detail.gesture === "single")).toBe(true);
  });

  it("sends the spec's bytes for a single press", () => {
    const { host } = rig("ring-qc-01");
    const raw: string[] = [];
    host.addNotifyListener((o) => raw.push(Buffer.from(o.data).toString("hex")));
    host.touch("single");
    // the spec's own example: 73 2D 03 ... A3
    expect(raw).toContain("732d03000000000000000000000000a3");
  });

  it("sends a double as two single presses, the second after the gap", () => {
    const { host, presses, at } = rig("ring-qc-01");
    host.touch("double");
    expect(presses()).toEqual(["single"]);
    at(DOUBLE_GAP_S + 0.01);
    host.pump();
    expect(presses()).toEqual(["single", "single"]);
  });

  it("sends a long press", () => {
    const { host, presses } = rig("ring-qc-01");
    host.touch("long_press");
    expect(presses()).toEqual(["long_press"]);
  });

  it("refuses an unknown touch and a link that is down", () => {
    const { host, presses } = rig("ring-qc-01");
    expect(() => host.touch("triple")).toThrow(HostError);
    host.twin.dropLink("test");
    expect(() => host.touch("single")).toThrow(/link is down/);
    expect(presses()).toEqual([]);
  });

  it("drops a pending second press when the link goes down", () => {
    const { host, presses, at } = rig("ring-qc-01");
    host.touch("double");
    host.twin.dropLink("test");
    host.twin.reconnect();
    at(1);
    host.pump();
    expect(presses()).toEqual(["single"]);
  });

  it("takes a touch control message", () => {
    const { host, presses } = rig("band-qc-01");
    host.handleControl({ type: "touch", gesture: "single" });
    expect(presses()).toEqual(["single"]);
    expect(TOUCHES).toEqual(["single", "double", "long_press"]);
  });
});
