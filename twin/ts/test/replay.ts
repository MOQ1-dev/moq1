// Replays a golden vector (see README.md, "Golden vectors") on the TypeScript twin and returns, per
// step, what the twin produced in the same compact form the Python generator stores.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hexToBytes, type DeviceId } from "@moq1/sdk";
import { createTwinHost, hexText, parseNaiveIso, type HostEvent, type Outgoing, type TwinHost } from "../src/index";

const here = path.dirname(fileURLToPath(import.meta.url));
export const VECTORS = path.join(here, "vectors");
const DEVICES = path.resolve(here, "../../../devices");

export interface Step {
  t: number;
  op: string;
  char?: string;
  h?: number;
  field?: string;
  value?: unknown;
  name?: string | null;
  on?: boolean;
  params?: Record<string, unknown>;
  speed?: number;
  loop?: boolean;
  msg?: Record<string, unknown>;
  key?: string;
}

export interface Expected {
  out?: [string, number][];
  ret?: number;
  error?: string;
  ev?: unknown[];
  snapshot?: Record<string, unknown>;
}

export interface Vector {
  format: number;
  device: string;
  scenario: string;
  seed: number;
  base: string;
  recordings: string[];
  log_columns: string[];
  hexes: string[];
  steps: Step[];
  expected: Expected[];
  log: unknown[][];
}

export function vectorFiles(device: string): string[] {
  const dir = path.join(VECTORS, device);
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
}

export function vectorDevices(): string[] {
  return readdirSync(VECTORS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

export function loadVector(device: string, file: string): Vector {
  return JSON.parse(readFileSync(path.join(VECTORS, device, file), "utf-8")) as Vector;
}

/** The JSONL text of the recordings of a device (devices/<category>/<id>/recordings). */
export function loadRecordings(device: string, names: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const category = readdirSync(DEVICES).find((c) => existsSync(path.join(DEVICES, c, device)));
  if (category === undefined) return out;
  for (const name of names) {
    out[name] = readFileSync(path.join(DEVICES, category, device, "recordings", `${name}.jsonl`), "utf-8");
  }
  return out;
}

export interface Replayed {
  /** What each step produced, with packets as hex text. */
  steps: Record<string, unknown>[];
  /** Every packet-log record as published in log events, in the stored column order. */
  logEvents: unknown[][];
  /** The packet log at the end, in the stored column order. */
  log: unknown[][];
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function changed(cur: Record<string, unknown>, prev: Record<string, unknown> | null): Record<string, unknown> {
  if (prev === null) return { ...cur };
  return Object.fromEntries(Object.entries(cur).filter(([k, v]) => !same(prev[k], v)));
}

function row(host: TwinHost, r: { ts: string; direction: string; char_uuid: string; hex: string; command: string | null; kind: string | null; summary: string; unknown_fields: string[]; note: string | null }): unknown[] {
  const ref = r.char_uuid === "" ? "" : (host.twin.codec.charByUuid(r.char_uuid)?.ref ?? r.char_uuid);
  return [r.ts, r.direction, ref, r.hex, r.command, r.kind, r.summary, r.unknown_fields, r.note];
}

export function replay(v: Vector, recordings: Record<string, string>): Replayed {
  let tMs = 0;
  const baseMs = parseNaiveIso(v.base);
  const host = createTwinHost(v.device as DeviceId, {
    seed: v.seed,
    hostNow: () => baseMs + tMs,
    monotonic: () => tMs / 1000,
    recordings,
  });
  const outs: Outgoing[] = [];
  const events: HostEvent[] = [];
  host.addNotifyListener((o) => outs.push(o));
  host.subscribe((e) => events.push(e));
  const cref = (uuid: string): string => host.twin.codec.charByUuid(uuid)?.ref ?? uuid;
  const uuidOf = (ref: string): string => host.twin.codec.chars.get(ref)?.uuid ?? ref;

  let prevState: Record<string, unknown> | null = null;
  let prevSnap: Record<string, unknown> | null = null;
  const logEvents: unknown[][] = [];
  const steps: Record<string, unknown>[] = [];

  v.steps.forEach((step, i) => {
    tMs = Math.round(step.t * 1000);
    outs.length = 0;
    events.length = 0;
    const result: Record<string, unknown> = {};
    try {
      switch (step.op) {
        case "write":
          host.write(uuidOf(step.char as string), hexToBytes(v.hexes[step.h as number] as string));
          break;
        case "read":
          result.ret = hexText(host.read(uuidOf(step.char as string)));
          break;
        case "pump":
          host.pump();
          break;
        case "set":
          host.setField(step.field as string, step.value);
          break;
        case "fault":
          host.fault(step.name as string, step.on as boolean, step.params);
          break;
        case "play":
          host.play(step.name as string | null, step.speed ?? 1.0, step.loop ?? false);
          break;
        case "control":
          host.handleControl(step.msg as Record<string, unknown>);
          break;
        case "config":
          (host.link.config as unknown as Record<string, unknown>)[step.key as string] = step.value;
          break;
        default:
          throw new Error(`unknown op ${step.op}`);
      }
    } catch (e) {
      result.error = `${(e as Error).name}: ${(e as Error).message}`;
    }
    if (outs.length > 0) result.out = outs.map((o) => [cref(o.charUuid), hexText(o.data)]);
    const packed: unknown[] = [];
    for (const ev of events) {
      if (ev.type === "log") {
        const last = packed[packed.length - 1] as unknown[] | undefined;
        if (last !== undefined && last[0] === "log") (last[1] as number) += 1;
        else packed.push(["log", 1]);
        logEvents.push(row(host, ev.record));
      } else if (ev.type === "state") {
        const cur = ev as unknown as Record<string, unknown>;
        packed.push(["state", changed(cur, prevState)]);
        prevState = { ...cur };
      } else if (ev.type === "fault") {
        packed.push(["fault", ev.name, ev.on, ev.params]);
      } else {
        packed.push(["event", ev.kind, ev.detail]);
      }
    }
    if (packed.length > 0) result.ev = packed;
    if ("snapshot" in (v.expected[i] as Expected)) {
      const cur = host.snapshot() as unknown as Record<string, unknown>;
      result.snapshot = changed(cur, prevSnap);
      prevSnap = cur;
    }
    steps.push(result);
  });
  return { steps, logEvents, log: host.twin.log.records.map((r) => row(host, r)) };
}

/** Packet numbers in an expectation turned into hex text, to compare with what a replay gives. */
export function resolve(v: Vector, e: Expected): Record<string, unknown> {
  const out: Record<string, unknown> = { ...e };
  if (e.out) out.out = e.out.map(([c, h]) => [c, v.hexes[h]]);
  if (e.ret !== undefined) out.ret = v.hexes[e.ret];
  return out;
}

export function resolveLog(v: Vector): unknown[][] {
  return v.log.map((r) => r.map((x, i) => (i === 3 ? v.hexes[x as number] : x)));
}
