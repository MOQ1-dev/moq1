// The automatic-measurement settings commands (heart_rate, spo2, stress, hrv) on the browser twin:
// each switch defaults to on, a write is read back, and a factory reset puts it back. The bytes
// of the exchange are proven against the Python twin in parity.test.ts; this checks the behaviour
// the playground's measurements panel relies on. Also the string seeding of PyRandom (CPython's
// rule), which the seeded stress history uses.

import { describe, expect, it } from "vitest";
import { createTwinHost, naiveMs, type Outgoing, type TwinHost } from "../src/index";
import { PyRandom } from "../src/py";

function rig(device: string): { host: TwinHost; ask: (command: string, values: Record<string, unknown>) => Record<string, unknown> } {
  const host = createTwinHost(device, { hostNow: () => naiveMs(2026, 3, 14, 10, 37, 21), monotonic: () => 0 });
  const outs: Outgoing[] = [];
  host.addNotifyListener((o) => outs.push(o));
  const codec = host.twin.codec;
  const ask = (command: string, values: Record<string, unknown>): Record<string, unknown> => {
    outs.length = 0;
    host.write(host.uartWriteUuid(), codec.encodeRequest(command, values));
    expect(outs.length, `${command} answers once`).toBe(1);
    return codec.decode((outs[0] as Outgoing).data, { direction: "response" }).fields as Record<string, unknown>;
  };
  return { host, ask };
}

describe.each(["band-qc-01", "ring-qc-01"])("on/off settings on %s", (device) => {
  it.each(["spo2_settings", "stress_settings", "hrv_settings"])("%s: on by default, off after a write, back on", (command) => {
    const { ask } = rig(device);
    expect(ask(command, { action: "read", enabled: "off" }).enabled).toBe("on");
    expect(ask(command, { action: "write", enabled: "off" }).enabled).toBe("off");
    expect(ask(command, { action: "read", enabled: "off" }).enabled).toBe("off");
    expect(ask(command, { action: "write", enabled: "on" }).enabled).toBe("on");
    expect(ask(command, { action: "read", enabled: "off" }).enabled).toBe("on");
  });

  it("the switches are independent", () => {
    const { ask } = rig(device);
    ask("stress_settings", { action: "write", enabled: "off" });
    expect(ask("spo2_settings", { action: "read", enabled: "off" }).enabled).toBe("on");
    expect(ask("hrv_settings", { action: "read", enabled: "off" }).enabled).toBe("on");
  });

  it("heart_rate_settings keeps its interval", () => {
    const { ask } = rig(device);
    const first = ask("heart_rate_settings", { action: "read", enabled: "on", interval: 0 });
    expect(first.enabled).toBe("on");
    const back = ask("heart_rate_settings", { action: "write", enabled: "off", interval: 30 });
    expect(back.enabled).toBe("off");
    expect(back.interval).toBe(30);
    expect(ask("heart_rate_settings", { action: "read", enabled: "on", interval: 0 }).interval).toBe(30);
  });

  it("a factory reset turns every switch back on", () => {
    const { host, ask } = rig(device);
    ask("stress_settings", { action: "write", enabled: "off" });
    ask("hrv_settings", { action: "write", enabled: "off" });
    host.twin.state.factoryReset();
    host.twin.resetReportedLive();
    expect(ask("stress_settings", { action: "read", enabled: "off" }).enabled).toBe("on");
    expect(ask("hrv_settings", { action: "read", enabled: "off" }).enabled).toBe("on");
  });

  it("set_time reports the support flags the panel filters on", () => {
    const { ask } = rig(device);
    const answer = ask("set_time", { year: 26, month: 3, day: 14, hour: 10, minute: 37, second: 21 });
    expect(JSON.stringify(answer)).toContain("supports_stress");
  });
});

describe("PyRandom with a string seed", () => {
  it("matches CPython for random.Random('stress-1-0')", () => {
    const r = new PyRandom("stress-1-0");
    expect([0, 1, 2, 3, 4].map(() => r.randint(15, 70))).toEqual([28, 33, 51, 41, 40]);
  });

  it("matches CPython for the empty string and for a long one", () => {
    expect(new PyRandom("").random()).toBe(0.9602256525641875);
    expect(new PyRandom("a".repeat(200)).random()).toBe(0.07279687109241983);
  });
});
