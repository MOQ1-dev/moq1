// The app config preview talks to the twin in the page over the spec's bytes, the way the app it
// configures will talk to a band. The client is the real-band client (realband/client.ts: the SDK codec,
// the start-up reads, the live heart rate with its keep-alive, the device reports); only the pipe
// differs: TwinLink moves bytes to and from the page's TwinHost instead of a radio. Its requests and
// the twin's answers are the rows of the packet log.
//
// What travels as bytes: heart rate, worn, battery, charging, link, steps, calories, distance. Sleep and
// history the preview still reads from the twin directly (the client does not sync them).

import type { Snapshot, TwinHost } from "@moq1/twin";
import { RealBandClient, clockValues, liveOverlay, type RealValues } from "./realband/client.ts";
import type { Link } from "./realband/link.ts";
import type { MeasureAccess } from "./measures/types.ts";
import { createCodec, deviceSpec } from "@moq1/sdk";
import type { Decoded, DeviceId, FieldValues } from "@moq1/sdk";

/** How long a reopen waits for the twin to bring its link back (the twin's own delay is about 1 s). */
const REOPEN_WAIT_MS = 8000;

/** A byte pipe to the page's twin, with the shape of the Web Bluetooth link. */
export class TwinLink implements Link {
  readonly name = "twin";
  private notify: (charUuid: string, bytes: Uint8Array) => void = () => undefined;
  private down: (reason: string) => void = () => undefined;
  private closed = false;
  private readonly onOut = (out: { charUuid: string; data: ArrayLike<number> }) => {
    if (this.closed) return;
    const uuid = out.charUuid.toLowerCase();
    const bytes = Uint8Array.from(out.data);
    // delivered after the write that caused it returns, as a radio would
    queueMicrotask(() => {
      if (!this.closed) this.notify(uuid, bytes);
    });
  };
  private readonly onLink = (up: boolean, reason: string) => {
    if (!up && !this.closed) this.down(reason || "the twin dropped the link");
  };

  constructor(private readonly host: TwinHost) {
    host.addNotifyListener(this.onOut);
    host.addLinkListener(this.onLink);
  }

  onNotify(fn: (charUuid: string, bytes: Uint8Array) => void): void {
    this.notify = fn;
  }

  onDown(fn: (reason: string) => void): void {
    this.down = fn;
  }

  async write(charUuid: string, bytes: Uint8Array): Promise<void> {
    if (this.closed) throw new Error("the link is closed");
    if (!this.host.twin.linkUp) throw new Error("the twin's link is down");
    this.host.write(charUuid, bytes);
  }

  async read(charUuid: string): Promise<Uint8Array> {
    if (this.closed) throw new Error("the link is closed");
    return this.host.read(charUuid);
  }

  async subscribe(): Promise<void> {
    // the twin sends every notification to its listeners; there is nothing to switch on
  }

  /** Resolves once the twin's link is up again (it comes back on its own after a drop). */
  reopen(): Promise<void> {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const look = () => {
        if (this.closed) reject(new Error("the link is closed"));
        else if (this.host.twin.linkUp) resolve();
        else if (Date.now() - started > REOPEN_WAIT_MS) reject(new Error("the twin's link stayed down"));
        else setTimeout(look, 100);
      };
      look();
    });
  }

  close(): void {
    this.closed = true;
    this.host.removeNotifyListener(this.onOut);
    this.host.removeLinkListener(this.onLink);
  }
}

/** What the preview gets from the bytes, as values laid over the twin's snapshot. */
export interface AppLink {
  current(): Partial<Snapshot>;
  /** Called on every change; returns the unsubscribe function. */
  on(fn: (overlay: Partial<Snapshot>) => void): () => void;
  /** What the measurements panel uses: one request over the same client, and the twin's support flags. */
  access: MeasureAccess;
  /** Every packet the app's client decoded (answers and device reports); returns the unsubscribe function. */
  onPacket(fn: (decoded: Decoded) => void): () => void;
  /** Send one command over the app's client, as the app would (e.g. find_device). */
  send(command: string, fields?: FieldValues): Promise<void>;
  stop(): void;
}

export function startAppLink(host: TwinHost, deviceId: string): AppLink {
  const link = new TwinLink(host);
  const client = new RealBandClient(link, createCodec(deviceSpec(deviceId as DeviceId)), { readToday: false });
  let values: RealValues = client.current();
  const listeners = new Set<(overlay: Partial<Snapshot>) => void>();
  const packetListeners = new Set<(decoded: Decoded) => void>();
  client.on((ev) => {
    if (ev.type === "packet") {
      for (const fn of packetListeners) fn(ev.decoded);
      return;
    }
    if (ev.type !== "values") return;
    values = ev.values;
    const overlay = liveOverlay(values);
    for (const fn of listeners) fn(overlay);
  });
  void client.start();
  const access: MeasureAccess = {
    mode: "twin",
    request: async (command, request) => (await client.request(command, request as FieldValues))?.fields,
    // the clock request of the start-up, sent again: its answer carries the support flags
    supportFields: async () => (await client.request("set_time", clockValues(new Date())))?.fields ?? null,
  };
  return {
    access,
    current: () => liveOverlay(values),
    on: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onPacket: (fn) => {
      packetListeners.add(fn);
      return () => packetListeners.delete(fn);
    },
    send: async (command, fields = {}) => {
      await client.request(command, fields);
    },
    stop: () => {
      listeners.clear();
      packetListeners.clear();
      // the twin stops right after this: let go of its listeners now instead of after the client's
      // last request times out; that request may then fail, which is fine
      client.stop().catch(() => undefined);
      link.close();
    },
  };
}
