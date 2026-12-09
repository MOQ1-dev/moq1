// Test helpers: a synthetic spec (not any real device) proves the runtime is generic, and
// small utilities shared by the tests.

import { bytesToHex, hexToBytes } from "../src/runtime/bytes";
import type { CommandSpec, FieldSpec, Spec } from "../src/runtime/types";

export function field(
  name: string,
  offset: number,
  type: FieldSpec["type"],
  extra: Partial<FieldSpec> = {},
): FieldSpec {
  return { name, offset, type, confidence: "community", source: ["test"], ...extra };
}

export function command(
  name: string,
  id: number,
  request: FieldSpec[],
  response: FieldSpec[] | null,
  extra: Partial<CommandSpec> = {},
): CommandSpec {
  return {
    name,
    id,
    confidence: "community",
    request: { fields: request },
    response: response ? { fields: response } : { none: true },
    ...extra,
  };
}

/** A made-up device: 12-byte fixed packets, big-endian by default, sum8 in the last byte. */
export function syntheticSpec(
  commands: CommandSpec[],
  notifications: CommandSpec[] = [],
  checksumAlgorithm = "sum8",
): Spec {
  return {
    id: "synthetic-01",
    default_framing: "main",
    framings: {
      main: {
        kind: "fixed",
        packet_length: 12,
        command_offset: 0,
        payload: { offset: 1, length: 10 },
        padding: 0,
        byte_order: "big",
        write: "svc.write",
        notify: "svc.notify",
        checksum: { algorithm: checksumAlgorithm, offset: 11, covers: [0, 10] },
      },
    },
    commands,
    notifications,
    gatt: {
      services: [
        {
          name: "svc",
          uuid: "00000000-0000-4000-8000-000000000001",
          characteristics: [
            { name: "write", uuid: "00000000-0000-4000-8000-000000000002", role: "write" },
            { name: "notify", uuid: "00000000-0000-4000-8000-000000000003", role: "notify" },
          ],
        },
      ],
    },
  };
}

/** Make a packet's last byte the sum8 checksum of the bytes before it. */
export function withChecksum(bytes: number[]): Uint8Array {
  const out = Uint8Array.from(bytes);
  let sum = 0;
  for (let i = 0; i < out.length - 1; i++) sum += out[i] as number;
  out[out.length - 1] = sum % 256;
  return out;
}

/** Make decoded values comparable with the JSON vectors: bytes become hex text. */
export function plain(value: unknown): unknown {
  if (value instanceof Uint8Array) return bytesToHex(value);
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

/** Names of the `bytes` fields anywhere in a command's layouts (the vectors show them as hex). */
export function bytesFieldNames(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const n of node) bytesFieldNames(n, out);
  } else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (o.type === "bytes" && typeof o.name === "string") out.add(o.name);
    for (const v of Object.values(o)) bytesFieldNames(v, out);
  }
  return out;
}

/** The inverse of `plain` for encoding: hex text in the named fields becomes bytes again. */
export function unplain(value: unknown, bytesNames: Set<string>, key?: string): unknown {
  if (typeof value === "string" && key !== undefined && bytesNames.has(key)) {
    return hexToBytes(value);
  }
  if (Array.isArray(value)) return value.map((v) => unplain(v, bytesNames));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, unplain(v, bytesNames, k)]),
    );
  }
  return value;
}

/** Small deterministic random numbers (mulberry32) for the fuzz tests. */
export function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 1831565813) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
