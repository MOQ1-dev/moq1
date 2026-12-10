// The real band over Web Bluetooth (Chrome on desktop and Android). The app gives this class the
// scan options, the platform scan services and a char-to-service lookup, all taken from the SDK:
// no UUID is written here.

import { msg, translate } from "../i18n";
import { BaseTransport } from "./base";
import { backoffDelay, DEFAULT_BACKOFF, type BackoffOptions } from "./backoff";
import { TransportError, type ConnectionInfo, type FailureCode } from "./types";

// Just the parts of the Web Bluetooth API this file uses (TypeScript's DOM lib does not ship it).
interface BtCharacteristic {
  properties: { writeWithoutResponse: boolean };
  readValue(): Promise<DataView>;
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue?(value: BufferSource): Promise<void>;
  startNotifications(): Promise<unknown>;
  addEventListener(type: "characteristicvaluechanged", listener: (ev: { target: unknown }) => void): void;
}
interface BtService {
  getCharacteristic(uuid: string): Promise<BtCharacteristic>;
}
interface BtServer {
  connected: boolean;
  connect(): Promise<BtServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BtService>;
}
interface BtDevice {
  name?: string;
  gatt?: BtServer;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
  removeEventListener(type: "gattserverdisconnected", listener: () => void): void;
}
export interface BluetoothLike {
  requestDevice(options: {
    filters: { services: string[] }[];
    optionalServices: string[];
  }): Promise<BtDevice>;
}

export interface WebBluetoothOptions {
  requestOptions: { filters: { services: string[] }[]; optionalServices: string[] };
  /** Platforms to try after connecting, to learn which one the device speaks. */
  platforms: readonly { id: string; services: readonly string[] }[];
  /** Service UUID that holds a characteristic UUID (from the specs). */
  serviceOf: (charUuid: string) => string | undefined;
  bluetooth?: BluetoothLike;
  backoff?: BackoffOptions;
  /** Reconnect attempts after a lost link before the transport gives up (state `failed`). */
  maxReconnects?: number;
}

/** About 17 s of trying with the default backoff: long enough for a band that stepped out of range
 *  for a moment, short enough that a visitor is not left looking at a spinner. */
export const DEFAULT_MAX_RECONNECTS = 5;

export function webBluetooth(): BluetoothLike | undefined {
  const nav = globalThis.navigator as { bluetooth?: BluetoothLike } | undefined;
  return nav?.bluetooth;
}

export function isWebBluetoothSupported(): boolean {
  return typeof webBluetooth()?.requestDevice === "function";
}

/** Where an error came from: the device chooser (`request`) or the GATT work after it (`gatt`). */
export type Phase = "request" | "gatt";

/** Map a Web Bluetooth error to what the UI explains to the user. A NotFoundError means "the
 *  user closed the chooser" only from `requestDevice`; from the service or characteristic
 *  lookups it means the band lacks something, which is a GATT failure. */
export function failureOf(err: unknown, phase: Phase): FailureCode {
  if (err instanceof TransportError) return err.code;
  const name = typeof err === "object" && err !== null ? (err as { name?: string }).name : undefined;
  if (name === "NotFoundError") return phase === "request" ? "cancelled" : "gatt";
  if (name === "SecurityError" || name === "NotAllowedError") return "denied";
  if (name === "NetworkError" || name === "InvalidStateError" || name === "NotSupportedError") return "gatt";
  return "unknown";
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}

export class WebBluetoothTransport extends BaseTransport {
  readonly kind = "ble" as const;
  private readonly backoff: BackoffOptions;
  private device: BtDevice | null = null;
  private server: BtServer | null = null;
  private readonly chars = new Map<string, BtCharacteristic>();
  private readonly subscribed = new Set<string>();
  private readonly listening = new WeakSet<BtCharacteristic>();
  private wantOpen = false;
  /** Bumped by every connect() and disconnect(): work started under an older epoch is abandoned. */
  private epoch = 0;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly onGattDisconnected = () => this.lost("the band disconnected");

  constructor(private readonly options: WebBluetoothOptions) {
    super();
    this.backoff = options.backoff ?? DEFAULT_BACKOFF;
  }

  async connect(): Promise<ConnectionInfo> {
    const bluetooth = this.options.bluetooth ?? webBluetooth();
    if (!bluetooth) {
      const message = msg("err.webBluetoothMissing");
      this.setState({ status: "failed", failure: "unsupported", reason: translate("en", message.key) });
      throw new TransportError("unsupported", message);
    }
    this.disconnect();
    const epoch = ++this.epoch;
    this.setState({ status: "connecting" });
    let phase: Phase = "request";
    try {
      // Must run inside a user gesture (a click): the browser shows its device chooser here.
      const device = await bluetooth.requestDevice(this.options.requestOptions);
      if (this.epoch !== epoch) throw new TransportError("cancelled", msg("err.connectionReplaced"));
      phase = "gatt";
      this.device = device;
      this.ident = { name: device.name };
      device.addEventListener("gattserverdisconnected", this.onGattDisconnected);
      this.wantOpen = true;
      await this.openGatt(epoch);
    } catch (err) {
      // Closed or replaced meanwhile: whoever did that owns the state now; touch nothing.
      if (this.epoch !== epoch) throw new TransportError("cancelled", msg("err.connectionReplaced"));
      this.wantOpen = false;
      this.detach();
      const code = failureOf(err, phase);
      this.setState({ status: "failed", failure: code, reason: describe(err) });
      throw err instanceof TransportError ? err : new TransportError(code, describe(err));
    }
    this.attempt = 0;
    this.setState({ status: "connected" });
    this.setLink(true);
    return { kind: "ble", name: this.device?.name };
  }

  disconnect(): void {
    const was = this.wantOpen || this.device !== null;
    this.epoch += 1;
    this.wantOpen = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const server = this.server;
    this.detach();
    try {
      server?.disconnect();
    } catch {
      // already disconnected
    }
    if (was) {
      this.setState({ status: "disconnected" });
      this.setLink(false, "disconnected");
    }
  }

  async write(charUuid: string, bytes: Uint8Array): Promise<void> {
    const ch = await this.characteristic(charUuid);
    const data = bytes.slice();
    if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
      await ch.writeValueWithoutResponse(data);
    } else if (ch.writeValueWithResponse) {
      await ch.writeValueWithResponse(data);
    } else if (ch.writeValue) {
      await ch.writeValue(data);
    } else {
      throw new TransportError("gatt", msg("err.notWritable"));
    }
  }

  async read(charUuid: string): Promise<Uint8Array> {
    const ch = await this.characteristic(charUuid);
    const view = await ch.readValue();
    return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
  }

  async subscribe(charUuid: string): Promise<void> {
    this.subscribed.add(charUuid);
    if (this.server?.connected) await this.startNotifications(charUuid);
  }

  // --- internals

  private detach(): void {
    this.device?.removeEventListener("gattserverdisconnected", this.onGattDisconnected);
    this.device = null;
    this.server = null;
    this.chars.clear();
  }

  private stale(epoch: number): boolean {
    return this.epoch !== epoch || !this.wantOpen;
  }

  /** The transport was closed (or replaced) while a GATT step was running: drop the server we
   *  just got, unless the live session owns that very server, and stop. */
  private abandon(server: BtServer): never {
    if (!this.wantOpen || this.device?.gatt !== server) {
      try {
        server.disconnect();
      } catch {
        // already disconnected
      }
    }
    throw new TransportError("cancelled", msg("err.connectionReplaced"));
  }

  private async openGatt(epoch: number): Promise<void> {
    const gatt = this.device?.gatt;
    if (!gatt) throw new TransportError("gatt", msg("err.noGatt"));
    const server = await gatt.connect();
    if (this.stale(epoch)) this.abandon(server);
    this.server = server;
    this.chars.clear();
    if (!this.ident.platform) {
      const platform = await this.detectPlatform(server);
      if (this.stale(epoch)) this.abandon(server);
      this.ident.platform = platform;
    }
    for (const char of this.subscribed) {
      await this.startNotifications(char);
      if (this.stale(epoch)) this.abandon(server);
    }
  }

  private async detectPlatform(server: BtServer): Promise<string | undefined> {
    for (const platform of this.options.platforms) {
      const service = platform.services[0];
      if (!service) continue;
      try {
        await server.getPrimaryService(service);
        return platform.id;
      } catch {
        // not this platform
      }
    }
    return undefined;
  }

  private async characteristic(uuid: string): Promise<BtCharacteristic> {
    const cached = this.chars.get(uuid);
    if (cached) return cached;
    const server = this.server;
    if (!server?.connected) throw new TransportError("gatt", msg("err.bandNotConnected"));
    const service = this.options.serviceOf(uuid);
    if (!service) throw new TransportError("gatt", msg("err.noService", { uuid }));
    const ch = await (await server.getPrimaryService(service)).getCharacteristic(uuid);
    this.chars.set(uuid, ch);
    return ch;
  }

  private async startNotifications(uuid: string): Promise<void> {
    const ch = await this.characteristic(uuid);
    // One listener per characteristic object: a repeated subscribe must not deliver twice.
    if (!this.listening.has(ch)) {
      this.listening.add(ch);
      ch.addEventListener("characteristicvaluechanged", (ev) => {
        const view = (ev.target as { value?: DataView } | null)?.value;
        if (!view) return;
        this.emitNotify(uuid, new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)));
      });
    }
    await ch.startNotifications();
  }

  private lost(reason: string): void {
    this.chars.clear();
    this.setLink(false, reason);
    if (this.wantOpen) this.scheduleReconnect(reason);
    else this.setState({ status: "disconnected", reason });
  }

  /** Out of attempts: close for good and say it failed, so the app can fall back to the twin. */
  private giveUp(reason: string): void {
    const server = this.server;
    this.wantOpen = false;
    this.epoch += 1;
    this.detach();
    try {
      server?.disconnect();
    } catch {
      // already disconnected
    }
    this.attempt = 0;
    this.setState({ status: "failed", failure: "gatt", reason });
  }

  private scheduleReconnect(reason: string): void {
    if (!this.wantOpen || this.timer) return;
    if (this.attempt >= (this.options.maxReconnects ?? DEFAULT_MAX_RECONNECTS)) {
      this.giveUp(reason);
      return;
    }
    this.attempt += 1;
    this.setState({ status: "reconnecting", attempt: this.attempt, reason });
    const epoch = this.epoch;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.stale(epoch)) return;
      this.openGatt(epoch).then(
        () => {
          if (this.stale(epoch)) return;
          this.attempt = 0;
          this.setState({ status: "connected" });
          this.setLink(true);
        },
        () => {
          if (!this.stale(epoch)) this.scheduleReconnect(reason);
        },
      );
    }, backoffDelay(this.attempt, this.backoff));
  }
}
