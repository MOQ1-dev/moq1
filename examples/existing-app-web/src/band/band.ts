// Band connection for the "My activity" page: live heart rate and battery from band-qc-01.
//
// No protocol bytes live here. Characteristic UUIDs, command ids, packet layout and checksums come
// from the MOQ1 SDK (generated from the device spec). This file only decides WHEN to send a command
// and WHAT to do with a decoded value.
//
// Today the only transport is the device twin over WebSocket, so every value is simulated.

import {
  bytesToHex,
  createDeviceCodec,
  deviceCapabilities,
  hasCapability,
  hexToBytes,
  type Confidence,
  type Decoded,
} from "@moq1/sdk";

export const DEVICE = "band-qc-01" as const;

export type LinkState = "idle" | "connecting" | "connected" | "reconnecting" | "stopped";
export type ReadingSource = "twin" | "real";

export interface BandSnapshot {
  link: LinkState;
  /** Latest heart rate in beats per minute, or null when there is no current reading. */
  bpm: number | null;
  /** ISO 8601 UTC time of that reading. */
  bpmAt: string | null;
  /** Why there is no heart rate while the link is up: the band says it is not worn, or an error. */
  hrProblem: "not_worn" | "error" | null;
  /** Battery percent, or null when not yet known. */
  battery: number | null;
  charging: boolean | null;
  /** Where the numbers come from. The twin is a simulator. */
  source: ReadingSource;
  /** Number of reconnects since start(), for display and tests. */
  reconnects: number;
}

/** The minimal WebSocket surface this module uses (so tests can pass a fake). */
export interface BandSocket {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

export interface BandOptions {
  /** The twin's /ble endpoint: `ws://${location.host}/twin/ble` from a page behind the dev proxy. */
  url: string;
  socketFactory?: (url: string) => BandSocket;
  /** Waits between reconnect attempts; the last value repeats. */
  reconnectDelaysMs?: readonly number[];
  /** How often to ask for the battery while connected. */
  batteryPollMs?: number;
  /** How often to send the keep-alive that holds a live measurement (the spec cites 20 s). */
  keepAliveMs?: number;
  /** A reading older than this is dropped from the snapshot. */
  staleMs?: number;
  source?: ReadingSource;
  now?: () => Date;
}

const OPEN = 1;
const BATTERY_REPLY_WAIT_MS = 2000;

type Listener = (snapshot: BandSnapshot) => void;

export class Band {
  private readonly codec = createDeviceCodec(DEVICE);
  private readonly writeUuid = this.codec.characteristic("uart.write").uuid.toLowerCase();
  private readonly notifyUuid = this.codec.characteristic("uart.notify").uuid.toLowerCase();
  private readonly opts: Required<Omit<BandOptions, "socketFactory">> & Pick<BandOptions, "socketFactory">;
  private listeners = new Set<Listener>();
  private socket: BandSocket | null = null;
  private stopped = true;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private batteryTimer: ReturnType<typeof setInterval> | undefined;
  private keepAliveTimer: ReturnType<typeof setInterval> | undefined;
  private staleTimer: ReturnType<typeof setTimeout> | undefined;
  private batteryWaitTimer: ReturnType<typeof setTimeout> | undefined;
  private waitingForBattery = false;
  private heartRateStarted = false;
  private state: BandSnapshot;
  /** Packets that failed to decode (bad checksum, unknown command). Exposed for tests and logs. */
  badPackets = 0;
  /** Spec items with confidence "unknown" that the live heart rate relies on. */
  readonly unknownFields: readonly string[] = deviceCapabilities(DEVICE).live_heart_rate.unknownFields;
  /** Lowest-known confidence of the heart-rate capability, from the spec. */
  readonly confidence: Confidence = deviceCapabilities(DEVICE).live_heart_rate.confidence;

  constructor(options: BandOptions) {
    if (!hasCapability(DEVICE, "live_heart_rate")) throw new Error(`${DEVICE} cannot stream heart rate`);
    this.opts = {
      reconnectDelaysMs: [500, 1000, 2000, 5000],
      batteryPollMs: 30_000,
      keepAliveMs: 20_000,
      staleMs: 15_000,
      source: "twin",
      now: () => new Date(),
      ...options,
    };
    this.state = {
      link: "idle",
      bpm: null,
      bpmAt: null,
      hrProblem: null,
      battery: null,
      charging: null,
      source: this.opts.source,
      reconnects: 0,
    };
  }

  get snapshot(): BandSnapshot {
    return this.state;
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.update({ link: "connecting", reconnects: 0 });
    this.open();
  }

  /** Stop the live measurement, close the link and do not reconnect. */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    const socket = this.socket;
    if (socket && socket.readyState === OPEN) {
      this.write(socket, this.codec.encode("realtime_stop", { data_type: "heart_rate" }));
    }
    this.teardown();
    socket?.close();
    this.socket = null;
    this.update({ link: "stopped", bpm: null, bpmAt: null, hrProblem: null });
  }

  // --- connection

  private open(): void {
    const make = this.opts.socketFactory ?? ((u: string) => new WebSocket(u) as unknown as BandSocket);
    let socket: BandSocket;
    try {
      socket = make(this.opts.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.attempt = 0;
      this.update({ link: "connected" });
      socket.send(JSON.stringify({ op: "subscribe", char: this.notifyUuid }));
    };
    socket.onmessage = (ev) => {
      if (this.socket === socket) this.onMessage(socket, String(ev.data));
    };
    socket.onerror = () => {
      /* the close event follows; handled there */
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.onLinkLost();
    };
  }

  private onLinkLost(): void {
    this.teardown();
    if (this.stopped) return;
    // A reading from before the drop is not current any more.
    this.update({ link: "reconnecting", bpm: null, bpmAt: null, hrProblem: null });
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const delays = this.opts.reconnectDelaysMs;
    const wait = delays[Math.min(this.attempt, delays.length - 1)] ?? 1000;
    this.attempt += 1;
    this.update({ link: "reconnecting" });
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this.stopped) return;
      this.update({ reconnects: this.state.reconnects + 1 });
      this.open();
    }, wait);
  }

  private teardown(): void {
    clearInterval(this.batteryTimer);
    clearInterval(this.keepAliveTimer);
    clearTimeout(this.staleTimer);
    clearTimeout(this.batteryWaitTimer);
    this.waitingForBattery = false;
    this.heartRateStarted = false;
  }

  // --- messages

  private onMessage(socket: BandSocket, text: string): void {
    let msg: { op?: string; char?: string; hex?: string; up?: boolean };
    try {
      msg = JSON.parse(text) as typeof msg;
    } catch {
      this.badPackets += 1;
      return;
    }
    if (msg.op === "subscribed") {
      this.beginSession(socket);
    } else if (msg.op === "notify" && msg.char?.toLowerCase() === this.notifyUuid && msg.hex) {
      this.onPacket(socket, msg.hex);
    } else if (msg.op === "link" && msg.up === false) {
      // The twin closes the socket right after; the close handler reconnects.
      this.update({ bpm: null, bpmAt: null });
    }
  }

  /** Commands go one at a time (the spec's vendor note): battery first, then live heart rate. */
  private beginSession(socket: BandSocket): void {
    if (hasCapability(DEVICE, "battery")) {
      this.waitingForBattery = true;
      this.write(socket, this.codec.encode("battery"));
      this.batteryWaitTimer = setTimeout(() => this.startHeartRate(socket), BATTERY_REPLY_WAIT_MS);
    } else {
      this.startHeartRate(socket);
    }
  }

  private startHeartRate(socket: BandSocket): void {
    this.waitingForBattery = false;
    clearTimeout(this.batteryWaitTimer);
    if (this.heartRateStarted || this.socket !== socket) return;
    this.heartRateStarted = true;
    this.write(socket, this.codec.encode("realtime_start", { data_type: "heart_rate", action: "start" }));
    this.keepAliveTimer = setInterval(() => {
      if (this.socket === socket && socket.readyState === OPEN) {
        this.write(socket, this.codec.encode("realtime_keepalive"));
      }
    }, this.opts.keepAliveMs);
    this.batteryTimer = setInterval(() => {
      if (this.socket === socket && socket.readyState === OPEN) {
        this.write(socket, this.codec.encode("battery"));
      }
    }, this.opts.batteryPollMs);
  }

  private onPacket(socket: BandSocket, hex: string): void {
    let packet: Decoded;
    try {
      packet = this.codec.decode(hexToBytes(hex), { char: "uart.notify" });
    } catch {
      // Wrong length, bad checksum or an unknown command: ignore it, keep the link.
      this.badPackets += 1;
      return;
    }
    if (packet.command === "battery") {
      this.setBattery(packet.fields);
      if (this.waitingForBattery) this.startHeartRate(socket);
    } else if (packet.command === "device_report" && packet.kind === "battery") {
      this.setBattery(packet.fields);
    } else if (packet.command === "realtime_start") {
      this.setHeartRate(packet.fields);
    }
  }

  private setBattery(fields: Decoded["fields"]): void {
    const level = fields.level;
    if (typeof level !== "number" || level < 0 || level > 100) return;
    this.update({ battery: level, charging: typeof fields.charging === "boolean" ? fields.charging : null });
  }

  private setHeartRate(fields: Decoded["fields"]): void {
    // data_type must be heart_rate; error_code has confidence "unknown" in the spec, so anything
    // other than "ok" is treated as "no reading" rather than trusted.
    if (fields.data_type !== "heart_rate") return;
    const { error_code: code, value } = fields;
    if (code === "ok" && typeof value === "number" && value > 0) {
      this.update({ bpm: value, bpmAt: this.opts.now().toISOString(), hrProblem: null });
      clearTimeout(this.staleTimer);
      this.staleTimer = setTimeout(() => this.update({ bpm: null, bpmAt: null }), this.opts.staleMs);
    } else if (code === "ok") {
      // 0 means "no reading yet" in the spec.
      this.update({ bpm: null, bpmAt: null, hrProblem: null });
    } else {
      this.update({ bpm: null, bpmAt: null, hrProblem: code === "not_worn" ? "not_worn" : "error" });
    }
  }

  // --- helpers

  private write(socket: BandSocket, bytes: Uint8Array): void {
    try {
      socket.send(JSON.stringify({ op: "write", char: this.writeUuid, hex: bytesToHex(bytes) }));
    } catch {
      /* the link is going down; the close handler deals with it */
    }
  }

  private update(patch: Partial<BandSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }
}
