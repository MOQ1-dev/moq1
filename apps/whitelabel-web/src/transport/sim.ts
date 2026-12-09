// The simulated band: the twin's WebSocket transport (/ble for bytes, /control for which device
// the twin runs). The wire format is documented in twin/transports/README.md.
//
// The twin only accepts its own Origin, so the browser connects to this app's own server at
// "/twin/..." and the Vite dev or preview server forwards it (see vite.config.ts).

import { bytesToHex, hexToBytes } from "@moq1/sdk";
import { msg, type Message } from "../i18n";
import { BaseTransport } from "./base";
import { backoffDelay, DEFAULT_BACKOFF, type BackoffOptions } from "./backoff";
import { TransportError, type ConnectionInfo } from "./types";

export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}
export type WebSocketCtor = new (url: string) => WebSocketLike;

const SOCKET_OPEN = 1;

export interface SimOptions {
  /** Base URL of the twin proxy, without a trailing slash. Default: this page's origin + "/twin". */
  baseUrl?: string;
  WebSocketCtor?: WebSocketCtor;
  backoff?: BackoffOptions;
  /** How long to wait for a socket to open or a request to be answered. */
  timeoutMs?: number;
}

interface Waiter {
  resolve: (value: Uint8Array | undefined) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function defaultBaseUrl(): string {
  const loc = globalThis.location;
  const scheme = loc.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${loc.host}/twin`;
}

function openSocket(Ctor: WebSocketCtor, url: string, timeoutMs: number): Promise<WebSocketLike> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let ws: WebSocketLike | undefined;
    const fail = (why: Message) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        // already closed
      }
      reject(new TransportError("unreachable", why));
    };
    const timer = setTimeout(() => fail(msg("err.openTimeout", { url })), timeoutMs);
    try {
      ws = new Ctor(url);
    } catch (err) {
      fail(msg("err.openFailed", { url, error: String(err) }));
      return;
    }
    ws.onopen = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ws as WebSocketLike);
    };
    ws.onerror = () => fail(msg("err.openUnreachable", { url }));
    ws.onclose = () => fail(msg("err.openClosed", { url }));
  });
}

function parse(data: unknown): Record<string, unknown> | undefined {
  if (typeof data !== "string") return undefined;
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export class SimTransport extends BaseTransport {
  readonly kind = "sim" as const;
  private readonly base: string;
  private readonly Ctor: WebSocketCtor;
  private readonly backoff: BackoffOptions;
  private readonly timeoutMs: number;
  private ws: WebSocketLike | null = null;
  private wantOpen = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly subscribed = new Set<string>();
  private readonly reads = new Map<string, Waiter[]>();
  private readonly subscribing = new Map<string, Waiter[]>();

  constructor(options: SimOptions = {}) {
    super();
    this.base = options.baseUrl ?? defaultBaseUrl();
    this.Ctor = options.WebSocketCtor ?? (globalThis.WebSocket as unknown as WebSocketCtor);
    this.backoff = options.backoff ?? DEFAULT_BACKOFF;
    this.timeoutMs = options.timeoutMs ?? 4000;
  }

  async connect(): Promise<ConnectionInfo> {
    this.disconnect();
    this.wantOpen = true;
    this.attempt = 0;
    this.setState({ status: "connecting" });
    try {
      const device = await this.readTwinDevice();
      this.ident = device ? { deviceId: device } : {};
      await this.openBle();
    } catch (err) {
      this.wantOpen = false;
      const message = err instanceof Error ? err.message : String(err);
      this.setState({ status: "failed", failure: "unreachable", reason: message });
      throw err instanceof TransportError ? err : new TransportError("unreachable", message);
    }
    this.setState({ status: "connected" });
    this.setLink(true);
    return { kind: "sim", name: this.ident.deviceId };
  }

  disconnect(): void {
    const was = this.wantOpen || this.ws !== null;
    this.wantOpen = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // already closed
      }
    }
    this.failPending(new TransportError("unreachable", msg("err.disconnected")));
    if (was) {
      this.setState({ status: "disconnected" });
      this.setLink(false, "disconnected");
    }
  }

  async write(charUuid: string, bytes: Uint8Array): Promise<void> {
    this.openSocketOrThrow().send(JSON.stringify({ op: "write", char: charUuid, hex: bytesToHex(bytes) }));
  }

  read(charUuid: string): Promise<Uint8Array> {
    const ws = this.openSocketOrThrow();
    return this.wait<Uint8Array>(this.reads, charUuid, () =>
      ws.send(JSON.stringify({ op: "read", char: charUuid })),
    );
  }

  async subscribe(charUuid: string): Promise<void> {
    this.subscribed.add(charUuid);
    if (this.ws && this.ws.readyState === SOCKET_OPEN) await this.sendSubscribe(this.ws, charUuid);
  }

  // --- internals

  private openSocketOrThrow(): WebSocketLike {
    if (!this.ws || this.ws.readyState !== SOCKET_OPEN) {
      throw new TransportError("unreachable", msg("err.simNotConnected"));
    }
    return this.ws;
  }

  private wait<T extends Uint8Array | undefined>(
    table: Map<string, Waiter[]>,
    key: string,
    send: () => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter = {
        resolve: resolve as Waiter["resolve"],
        reject,
        timer: setTimeout(() => {
          const list = table.get(key) ?? [];
          const at = list.indexOf(waiter);
          if (at >= 0) list.splice(at, 1);
          reject(new TransportError("unreachable", msg("err.noTwinAnswer", { key })));
        }, this.timeoutMs),
      };
      const list = table.get(key) ?? [];
      list.push(waiter);
      table.set(key, list);
      try {
        send();
      } catch (err) {
        clearTimeout(waiter.timer);
        list.splice(list.indexOf(waiter), 1);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private settle(table: Map<string, Waiter[]>, key: string, value: Uint8Array | undefined): void {
    const waiter = table.get(key)?.shift();
    if (!waiter) return;
    clearTimeout(waiter.timer);
    waiter.resolve(value);
  }

  private failPending(err: Error): void {
    for (const table of [this.reads, this.subscribing]) {
      for (const list of table.values()) {
        for (const waiter of list.splice(0)) {
          clearTimeout(waiter.timer);
          waiter.reject(err);
        }
      }
    }
  }

  private async sendSubscribe(ws: WebSocketLike, char: string): Promise<void> {
    await this.wait<undefined>(this.subscribing, char, () => ws.send(JSON.stringify({ op: "subscribe", char })));
  }

  /** The twin's /control socket says which device spec it runs: that is the device identity. */
  private async readTwinDevice(): Promise<string | undefined> {
    const ws = await openSocket(this.Ctor, `${this.base}/control`, this.timeoutMs);
    return new Promise((resolve) => {
      const done = (value: string | undefined) => {
        clearTimeout(timer);
        ws.onmessage = ws.onclose = ws.onerror = null;
        try {
          ws.close();
        } catch {
          // already closed
        }
        resolve(value);
      };
      const timer = setTimeout(() => done(undefined), this.timeoutMs);
      ws.onmessage = (ev) => {
        const msg = parse(ev.data);
        if (msg?.type === "state") done(typeof msg.device === "string" ? msg.device : undefined);
      };
      ws.onclose = () => done(undefined);
      ws.onerror = () => done(undefined);
    });
  }

  private async openBle(): Promise<void> {
    const ws = await openSocket(this.Ctor, `${this.base}/ble`, this.timeoutMs);
    if (!this.wantOpen) {
      ws.close(); // disconnect() was called while this socket was opening
      throw new TransportError("unreachable", msg("err.disconnected"));
    }
    this.ws = ws;
    ws.onmessage = (ev) => this.onMessage(ev.data);
    ws.onclose = (ev) => this.onClosed(ws, ev.reason);
    ws.onerror = () => {
      // a close event follows
    };
    try {
      for (const char of this.subscribed) await this.sendSubscribe(ws, char);
    } catch (err) {
      ws.onclose = null;
      this.ws = null;
      try {
        ws.close();
      } catch {
        // already closed
      }
      throw err;
    }
  }

  private onMessage(data: unknown): void {
    const msg = parse(data);
    if (!msg) return;
    const char = typeof msg.char === "string" ? msg.char : "";
    switch (msg.op) {
      case "notify":
      case "read": {
        let bytes: Uint8Array;
        try {
          bytes = hexToBytes(String(msg.hex ?? ""));
        } catch {
          return;
        }
        if (msg.op === "notify") this.emitNotify(char, bytes);
        else this.settle(this.reads, char, bytes);
        return;
      }
      case "subscribed":
        this.settle(this.subscribing, char, undefined);
        return;
      case "link":
        // The twin says the link is going down and then closes the socket. "Up" is reported by
        // this class itself, once the new socket is open and subscriptions are restored.
        if (msg.up === false) this.setLink(false, typeof msg.reason === "string" ? msg.reason : undefined);
        return;
      case "error": {
        const text = String(msg.message ?? "twin error");
        console.warn(`twin: ${text}`);
        for (const list of this.reads.values()) {
          const waiter = list.shift();
          if (waiter) {
            clearTimeout(waiter.timer);
            waiter.reject(new TransportError("gatt", text));
            break;
          }
        }
        return;
      }
      default:
        return;
    }
  }

  private onClosed(ws: WebSocketLike, reason?: string): void {
    if (this.ws !== ws) return;
    this.ws = null;
    const why = reason || "link closed";
    this.failPending(new TransportError("unreachable", why));
    this.setLink(false, why);
    if (this.wantOpen) this.scheduleReconnect(why);
    else this.setState({ status: "disconnected", reason: why });
  }

  private scheduleReconnect(reason: string): void {
    if (!this.wantOpen || this.timer) return;
    this.attempt += 1;
    this.setState({ status: "reconnecting", attempt: this.attempt, reason });
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.wantOpen) return;
      this.openBle().then(
        () => {
          if (!this.wantOpen) return;
          this.attempt = 0;
          this.setState({ status: "connected" });
          this.setLink(true);
        },
        () => this.scheduleReconnect(reason),
      );
    }, backoffDelay(this.attempt, this.backoff));
  }
}
