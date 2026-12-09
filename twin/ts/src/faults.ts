// Fault injection between a transport and the twin engine. Port of twin/core/faults.py.
//
// FaultyLink wraps a Twin and applies, with a seeded RNG and caller-supplied (virtual) time:
// latency and jitter, MTU limits, packet loss in both directions, disconnects (on demand or at a
// random rate), and the state faults low battery, not worn and charging. Every fault event is
// written to the twin's packet log (direction `fault`).
//
// Usage: link.send(char, data, now) for app writes; link.poll(now) runs the engine, streams and
// timers and returns the notifications due at `now`.

import { FixedFraming, type FieldValues } from "@moq1/sdk";
import { charByUuid, edgeCasesOf } from "./codec-ext";
import type { Outgoing, Twin } from "./engine";
import { KeyError, PyRandom, ValueError, floatRepr, hexText, repr } from "./py";

export const ATT_OVERHEAD = 3; // ATT payload = mtu - 3
export const DEFAULT_MTU = 23;

export class FaultConfig {
  latencyMs = 0.0;
  jitterMs = 0.0;
  mtu = DEFAULT_MTU;
  disconnectRatePerMin = 0.0;
  packetLossIn = 0.0; // probability, app to device
  packetLossOut = 0.0; // probability, device to app
  reconnectAfterS = 1.0;
  chargePctPerMin = 1.0;
  chargingLinkDrop = true; // only used when the spec has a "charging starts" edge case
}

/** Numbers of a fault, by name. Everything is a float in the Python twin except `mtu`. */
export type FaultParams = Record<string, number>;

/** A binary min-heap ordered by (time, sequence), like heapq on (time, seq, ...) tuples. */
class TimedQueue<T extends { t: number; seq: number }> {
  private readonly items: T[] = [];

  private before(a: T, b: T): boolean {
    return a.t < b.t || (a.t === b.t && a.seq < b.seq);
  }

  push(item: T): void {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.before(items[i] as T, items[parent] as T)) break;
      [items[i], items[parent]] = [items[parent] as T, items[i] as T];
      i = parent;
    }
  }

  peek(): T | undefined {
    return this.items[0];
  }

  pop(): T {
    const items = this.items;
    const top = items[0] as T;
    const last = items.pop() as T;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && this.before(items[l] as T, items[smallest] as T)) smallest = l;
        if (r < items.length && this.before(items[r] as T, items[smallest] as T)) smallest = r;
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest] as T, items[i] as T];
        i = smallest;
      }
    }
    return top;
  }

  clear(): void {
    this.items.length = 0;
  }
}

interface QueuedWrite {
  t: number;
  seq: number;
  charUuid: string;
  data: Uint8Array;
}

interface QueuedOut {
  t: number;
  seq: number;
  out: Outgoing;
}

export class FaultyLink {
  readonly twin: Twin;
  config: FaultConfig;
  readonly rng: PyRandom;
  charging = false;
  private readonly writes = new TimedQueue<QueuedWrite>();
  private readonly outs = new TimedQueue<QueuedOut>();
  private seq = 0;
  private lastIn = 0.0;
  private lastOut = 0.0;
  private lastPoll: number | null = null;
  private now = 0.0;
  private reconnectAt: number | null = null;
  private readonly saved = new Map<string, number | boolean>();
  private chargeAcc = 0.0;

  constructor(twin: Twin, config?: FaultConfig, seed = 0) {
    this.twin = twin;
    this.config = config ?? new FaultConfig();
    this.rng = new PyRandom(seed);
  }

  // --- logging

  private log(kind: string, detail: [string, string][] = []): void {
    const rec = this.twin.record("fault", "", new Uint8Array(0));
    rec.command = kind;
    rec.summary = `fault ${kind} ${detail.map(([k, v]) => `${k}=${v}`).join(" ")}`;
    rec.note = "fault injected";
  }

  // --- helpers

  private payload(): number {
    return this.config.mtu - ATT_OVERHEAD;
  }

  private isFixed(charUuid: string, notify: boolean): boolean {
    const codec = this.twin.codec;
    const ch = charByUuid(codec, charUuid);
    for (const f of Object.values(codec.framings)) {
      const ref = notify ? f.notifyRef : f.writeRef;
      if (ch !== undefined && ref === ch.ref) return f instanceof FixedFraming;
    }
    return true;
  }

  private delay(): number {
    const c = this.config;
    const jitter = c.jitterMs ? this.rng.uniform(-c.jitterMs, c.jitterMs) : 0.0;
    return Math.max(0.0, c.latencyMs + jitter) / 1000.0;
  }

  private pushWrite(now: number, charUuid: string, data: Uint8Array): void {
    const t = Math.max(now + this.delay(), this.lastIn); // the link keeps order
    this.lastIn = t;
    this.seq += 1;
    this.writes.push({ t, seq: this.seq, charUuid, data });
  }

  private pushOut(now: number, out: Outgoing): void {
    const t = Math.max(now + this.delay(), this.lastOut);
    this.lastOut = t;
    this.seq += 1;
    this.outs.push({ t, seq: this.seq, out });
  }

  private outbound(out: Outgoing, now: number): void {
    if (this.rng.random() < this.config.packetLossOut) {
      this.log("packet_loss", [
        ["direction", "out"],
        ["hex", hexText(out.data)],
      ]);
      return;
    }
    const size = this.payload();
    if (out.data.length <= size) {
      this.pushOut(now, out);
    } else if (this.isFixed(out.charUuid, true)) {
      this.log("mtu_drop", [
        ["direction", "out"],
        ["mtu", String(this.config.mtu)],
        ["length", String(out.data.length)],
      ]);
    } else {
      // variable-length framing: chunk at mtu - 3
      for (let i = 0; i < out.data.length; i += size) {
        this.pushOut(now, { charUuid: out.charUuid, data: out.data.slice(i, i + size) });
      }
    }
  }

  private linkDown(): void {
    this.writes.clear();
    this.outs.clear();
    this.lastIn = this.lastOut = 0.0;
  }

  // --- app side

  /** An app write. It reaches the engine after the latency, unless lost or refused. */
  send(charUuid: string, input: ArrayLike<number>, now: number): void {
    this.now = now;
    const data = Uint8Array.from(input);
    if (!this.twin.linkUp) {
      this.log("write_dropped", [["reason", "link down"]]);
      return;
    }
    if (data.length > this.payload()) {
      this.log("mtu_drop", [
        ["direction", "in"],
        ["mtu", String(this.config.mtu)],
        ["length", String(data.length)],
      ]);
      return;
    }
    if (this.rng.random() < this.config.packetLossIn) {
      this.log("packet_loss", [
        ["direction", "in"],
        ["hex", hexText(data)],
      ]);
      return;
    }
    this.pushWrite(now, charUuid, data);
  }

  /** Advance time: reconnects, random disconnects, charging, writes, streams, delivery. */
  poll(now: number): Outgoing[] {
    const twin = this.twin;
    const cfg = this.config;
    const dt = this.lastPoll === null ? 0.0 : Math.max(0.0, now - this.lastPoll);
    this.lastPoll = this.now = now;
    if (!twin.linkUp) {
      if (this.reconnectAt === null) {
        this.reconnectAt = now + cfg.reconnectAfterS;
        this.linkDown();
      } else if (now >= this.reconnectAt) {
        twin.reconnect();
        this.reconnectAt = null;
        this.log("reconnected");
      }
    }
    const pDrop = 1 - Math.exp((-cfg.disconnectRatePerMin * dt) / 60);
    const mayDrop = twin.linkUp && cfg.disconnectRatePerMin > 0 && dt > 0;
    if (mayDrop && this.rng.random() < pDrop) this.disconnect(now, "random");
    if (this.charging) {
      this.chargeAcc += (cfg.chargePctPerMin * dt) / 60;
      const whole = Math.trunc(this.chargeAcc);
      if (whole) {
        this.chargeAcc -= whole;
        twin.state.battery = Math.min(100, twin.state.battery + whole);
      }
    }
    for (;;) {
      const next = this.writes.peek();
      if (next === undefined || !(next.t <= now) || !twin.linkUp) break;
      const { charUuid, data } = this.writes.pop();
      for (const out of twin.handleWrite(charUuid, data)) this.outbound(out, now);
    }
    if (twin.linkUp) {
      for (const out of twin.tick(now)) this.outbound(out, now);
    } else {
      this.linkDown();
      if (this.reconnectAt === null) this.reconnectAt = now + cfg.reconnectAfterS; // e.g. after a reboot
    }
    const delivered: Outgoing[] = [];
    for (;;) {
      const next = this.outs.peek();
      if (next === undefined || !(next.t <= now)) break;
      delivered.push(this.outs.pop().out);
    }
    return delivered;
  }

  // --- faults

  disconnect(at: number | null = null, reason = "injected"): void {
    const now = at === null ? this.now : at;
    this.log("disconnect", [["reason", reason]]);
    this.twin.dropLink(`fault: ${reason}`);
    this.linkDown();
    this.reconnectAt = now + this.config.reconnectAfterS;
  }

  private specHasEdgeCase(text: string): boolean {
    const spec = this.twin.spec;
    const cases = [...edgeCasesOf(spec)];
    for (const cmd of spec.commands ?? []) cases.push(...edgeCasesOf(cmd));
    return cases.some((c) => String(c.when ?? "").toLowerCase().includes(text));
  }

  /** Emit a battery device report if the spec has a `device_report` with a battery kind. */
  private reportBattery(): void {
    const codec = this.twin.codec;
    const notif = codec.notifications.get("device_report");
    if (notif === undefined || !this.twin.linkUp) return;
    const kind = (notif.response?.packets ?? []).find((p) => p.kind === "battery");
    if (kind === undefined) return;
    const state = this.twin.state;
    const mapping: FieldValues = { level: state.battery, charging: state.charging };
    const values: FieldValues = {};
    for (const f of kind.fields) if (f.name in mapping) values[f.name] = mapping[f.name];
    this.outbound(this.twin.send("device_report", values, "battery"), this.now);
  }

  /** Turn a fault on. Names: latency, mtu, packet_loss, disconnect, low_battery, not_worn,
   *  charging. Parameters are floats except `mtu`, which the log text shows as an int. */
  inject(name: string, params: FaultParams = {}): void {
    const cfg = this.config;
    const state = this.twin.state;
    if (name === "latency") {
      cfg.latencyMs = params.latency_ms ?? 200.0;
      cfg.jitterMs = params.jitter_ms ?? 0.0;
    } else if (name === "mtu") {
      if (params.mtu === undefined) throw new KeyError("mtu");
      cfg.mtu = Math.trunc(params.mtu);
    } else if (name === "packet_loss") {
      const p = params.p;
      cfg.packetLossIn = params.loss_in ?? (p !== undefined ? p : 0.0);
      cfg.packetLossOut = params.loss_out ?? (p !== undefined ? p : 0.0);
    } else if (name === "disconnect") {
      if ("rate_per_min" in params) {
        cfg.disconnectRatePerMin = Number(params.rate_per_min);
      } else {
        this.disconnect(params.now ?? null);
        return;
      }
    } else if (name === "low_battery") {
      if (!this.saved.has("battery")) this.saved.set("battery", state.battery);
      state.battery = 5;
      state.locked.add("battery");
      this.reportBattery();
    } else if (name === "not_worn") {
      if (!this.saved.has("worn")) this.saved.set("worn", state.worn);
      state.worn = false;
      state.locked.add("worn");
    } else if (name === "charging") {
      if (!this.saved.has("charging")) this.saved.set("charging", state.charging);
      state.charging = this.charging = true;
      state.locked.add("charging");
      if (cfg.chargingLinkDrop && this.specHasEdgeCase("charging starts")) {
        this.disconnect(null, "charging starts");
      }
    } else {
      throw new ValueError(`unknown fault ${repr(name)}`);
    }
    this.log("inject", [
      ["name", name],
      ...Object.entries(params).map(([k, v]): [string, string] => [k, k === "mtu" ? String(v) : floatRepr(v)]),
    ]);
  }

  clear(name: string): void {
    const cfg = this.config;
    const state = this.twin.state;
    if (name === "latency") {
      cfg.latencyMs = cfg.jitterMs = 0.0;
    } else if (name === "mtu") {
      cfg.mtu = DEFAULT_MTU;
    } else if (name === "packet_loss") {
      cfg.packetLossIn = cfg.packetLossOut = 0.0;
    } else if (name === "disconnect") {
      cfg.disconnectRatePerMin = 0.0;
    } else if (name === "low_battery") {
      // never lower a battery that charging raised while the fault was on
      const saved = this.saved.get("battery");
      this.saved.delete("battery");
      state.battery = Math.max(typeof saved === "number" ? saved : state.battery, state.battery);
      state.locked.delete("battery");
    } else if (name === "not_worn") {
      const saved = this.saved.get("worn");
      this.saved.delete("worn");
      state.worn = typeof saved === "boolean" ? saved : true;
      state.locked.delete("worn");
    } else if (name === "charging") {
      state.charging = this.charging = false;
      this.saved.delete("charging");
      state.locked.delete("charging");
    } else {
      throw new ValueError(`unknown fault ${repr(name)}`);
    }
    this.log("clear", [["name", name]]);
  }
}
