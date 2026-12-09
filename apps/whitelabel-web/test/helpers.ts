import { createCodec, deviceSpec, DEVICE_IDS, type Codec, type Decoded, type FieldValues } from "@moq1/sdk";
import { BaseTransport } from "../src/transport/base";
import type { WebSocketLike } from "../src/transport/sim";
import type { ConnectionInfo } from "../src/transport/types";

/** The first device of the registry (tests must not name a device). */
export function firstDeviceCodec(): Codec {
  return createCodec(deviceSpec(DEVICE_IDS[0] as (typeof DEVICE_IDS)[number]));
}

// --- fake WebSocket: a scripted twin

export interface FakeTwin {
  device: string;
  /** Make the next sockets fail to open. */
  refuse: boolean;
}

export class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = [];
  static twin: FakeTwin = { device: "dev-1", refuse: false };

  static reset(): void {
    FakeWebSocket.instances = [];
    FakeWebSocket.twin = { device: "dev-1", refuse: false };
  }

  static ble(): FakeWebSocket[] {
    return FakeWebSocket.instances.filter((w) => w.url.endsWith("/ble"));
  }

  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (FakeWebSocket.twin.refuse) {
        this.readyState = 3;
        this.onerror?.({});
        this.onclose?.({});
        return;
      }
      this.readyState = 1;
      this.onopen?.({});
      // like a real socket, the first message comes in a later task, after the client attached handlers
      void flush(10).then(() => {
        if (this.readyState !== 1) return;
        if (url.endsWith("/control")) this.serverSend({ type: "state", device: FakeWebSocket.twin.device });
        else this.serverSend({ op: "link", up: true, reason: "" });
      });
    });
  }

  send(data: string): void {
    if (this.readyState !== 1) throw new Error("socket is not open");
    const msg = JSON.parse(data) as Record<string, unknown>;
    this.sent.push(msg);
    queueMicrotask(() => {
      if (msg.op === "subscribe") this.serverSend({ op: "subscribed", char: msg.char });
      else if (msg.op === "read") this.serverSend({ op: "read", char: msg.char, hex: "41 42" });
    });
  }

  close(code?: number, reason?: string): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  serverSend(obj: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }

  /** The twin drops the link: says so, then closes with 1001. */
  serverDrop(reason = "fault"): void {
    this.serverSend({ op: "link", up: false, reason });
    this.readyState = 3;
    this.onclose?.({ code: 1001, reason });
  }
}

/** Let queued microtasks run. */
export async function flush(times = 8): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

// --- fake transport + band for session tests

export type BandReply = (request: Decoded) => Uint8Array[] | undefined | Promise<Uint8Array[] | undefined>;

/** An in-memory transport. A written request is decoded with the SDK codec and the `reply`
 *  function returns the packets the "band" answers with. */
export class FakeTransport extends BaseTransport {
  readonly kind = "sim" as const;
  writes: { char: string; request: Decoded }[] = [];
  subscribedChars: string[] = [];
  reads = new Map<string, Uint8Array>();
  reply: BandReply = () => undefined;

  constructor(private readonly codec: Codec) {
    super();
  }

  async connect(): Promise<ConnectionInfo> {
    this.setState({ status: "connected" });
    this.setLink(true);
    return { kind: "sim" };
  }
  disconnect(): void {
    this.setState({ status: "disconnected" });
  }
  async write(char: string, bytes: Uint8Array): Promise<void> {
    const request = this.codec.decode(bytes, { char });
    this.writes.push({ char, request });
    const packets = await this.reply(request);
    // answers arrive after the write call returned, as on a real link
    queueMicrotask(() => {
      for (const p of packets ?? []) this.emitNotify(this.notifyCharFor(request), p);
    });
  }
  async read(char: string): Promise<Uint8Array> {
    const v = this.reads.get(char);
    if (!v) throw new Error(`nothing to read at ${char}`);
    return v;
  }
  async subscribe(char: string): Promise<void> {
    this.subscribedChars.push(char);
  }

  private notifyCharFor(request: Decoded): string {
    return this.codec.notifyCharacteristic(this.codec.framingOf(request.command)).uuid;
  }

  // test helpers
  notify(char: string, bytes: Uint8Array): void {
    this.emitNotify(char, bytes);
  }
  drop(reason = "lost"): void {
    this.setLink(false, reason);
  }
  restore(): void {
    this.setLink(true);
  }
}

export function chunks(bytes: Uint8Array, size = 20): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
  return out;
}

export function respond(codec: Codec, command: string, values: FieldValues = {}, kind?: string): Uint8Array {
  return codec.encodeResponse(command, values, kind);
}

/** A one-night sleep answer (23:00 to 07:00), built by the SDK codec from field values. */
export function sleepExample(codec: Codec = firstDeviceCodec()): Uint8Array {
  return codec.encodeResponse("sleep_history", {
    day_count: 1,
    days: [
      {
        days_ago: 0,
        day_bytes: 12,
        sleep_start: 1380,
        sleep_end: 420,
        stages: [
          { stage: "light", minutes: 60 },
          { stage: "deep", minutes: 90 },
          { stage: "rem", minutes: 60 },
          { stage: "awake", minutes: 10 },
        ],
      },
    ],
  });
}
