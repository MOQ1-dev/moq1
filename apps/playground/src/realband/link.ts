// The real band's radio link over Web Bluetooth (desktop Chrome and Edge). It only moves bytes: the
// scan options and the service of every characteristic come from the SDK (through the caller), so no
// UUID is written here. The protocol itself (framing, checksums, fields) is the SDK codec's job in
// client.ts, the same codec the twin's packets go through.
//
// Nothing here sends anything anywhere but to the band: no server, no storage.

/** Just the parts of the Web Bluetooth API this file uses (TypeScript's DOM lib does not ship it). */
export interface BtCharacteristic {
  readonly properties?: { writeWithoutResponse?: boolean };
  readValue(): Promise<DataView>;
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue?(value: BufferSource): Promise<void>;
  startNotifications(): Promise<unknown>;
  addEventListener(type: "characteristicvaluechanged", listener: (ev: { target: unknown }) => void): void;
}
export interface BtService {
  getCharacteristic(uuid: string): Promise<BtCharacteristic>;
}
export interface BtServer {
  readonly connected: boolean;
  connect(): Promise<BtServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BtService>;
}
/** What an `advertisementreceived` event carries (the parts used here). */
export interface BtAdvertisement {
  uuids?: readonly string[];
  manufacturerData?: ReadonlyMap<number, DataView>;
}
export interface BtDevice {
  readonly id?: string;
  readonly name?: string;
  readonly gatt?: BtServer;
  /** Only in some browsers: absent means "no advertisement to read". */
  watchAdvertisements?(options?: { signal?: AbortSignal }): Promise<void>;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
  addEventListener(type: "advertisementreceived", listener: (ev: BtAdvertisement) => void): void;
  removeEventListener(type: "gattserverdisconnected", listener: () => void): void;
  removeEventListener(type: "advertisementreceived", listener: (ev: BtAdvertisement) => void): void;
}
/** One chooser filter. A filter with a service AND manufacturer data lists only units that
 *  advertise both. */
export interface RequestFilter {
  services?: string[];
  manufacturerData?: { companyIdentifier: number; dataPrefix: Uint8Array }[];
}
/** The category's scan filter, or every nearby device with the spec's services declared up front
 *  (the "list every nearby device" box). */
export type RequestOptions =
  | { filters: RequestFilter[]; optionalServices: string[] }
  | { acceptAllDevices: true; optionalServices: string[] };
export interface BluetoothLike {
  requestDevice(options: RequestOptions): Promise<BtDevice>;
  getAvailability?(): Promise<boolean>;
  /** Devices this site was allowed before (not in every browser). */
  getDevices?(): Promise<BtDevice[]>;
}

/** How long, at most, the link listens for the chosen unit's advertisement. */
export const ADVERTISEMENT_WAIT_MS = 1500;

/** The browser's Web Bluetooth object, when this page may use it (a secure page in a browser that
 *  has the API). Undefined everywhere else: the real-band mode is hidden then. */
export function webBluetooth(): BluetoothLike | undefined {
  const g = globalThis as { isSecureContext?: boolean; navigator?: { bluetooth?: BluetoothLike } };
  if (g.isSecureContext === false) return undefined;
  const bt = g.navigator?.bluetooth;
  return bt && typeof bt.requestDevice === "function" ? bt : undefined;
}

/** What went wrong, in words the panel explains (see i18n.ts `fail_*`). */
export type Failure = "unsupported" | "cancelled" | "denied" | "services" | "lost" | "unknown";

export class LinkError extends Error {
  constructor(
    readonly failure: Failure,
    message: string,
  ) {
    super(message);
    this.name = "LinkError";
  }
}

/** Map a Web Bluetooth error. NotFoundError means "the chooser was closed" only from
 *  `requestDevice`; after it, it means the band lacks a service or characteristic of the spec. */
export function failureOf(err: unknown, phase: "request" | "gatt"): Failure {
  if (err instanceof LinkError) return err.failure;
  const name = typeof err === "object" && err !== null ? (err as { name?: string }).name : undefined;
  if (name === "NotFoundError") return phase === "request" ? "cancelled" : "services";
  if (name === "SecurityError" || name === "NotAllowedError") return "denied";
  if (name === "NetworkError" || name === "InvalidStateError" || name === "NotSupportedError") return "lost";
  return "unknown";
}

/** The byte pipe the client needs. The real one is `WebBluetoothLink`; the tests put the twin behind
 *  a mocked `navigator.bluetooth`, so the same class runs in CI with no radio. */
export interface Link {
  readonly name: string | undefined;
  write(charUuid: string, bytes: Uint8Array): Promise<void>;
  read(charUuid: string): Promise<Uint8Array>;
  subscribe(charUuid: string): Promise<void>;
  onNotify(fn: (charUuid: string, bytes: Uint8Array) => void): void;
  onDown(fn: (reason: string) => void): void;
  /** Try the GATT connection again after a drop (no chooser: the browser remembers the band). */
  reopen(): Promise<void>;
  close(): void;
}

function copyOut(view: DataView): Uint8Array {
  return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
}

export class WebBluetoothLink implements Link {
  private server: BtServer | null = null;
  private readonly chars = new Map<string, BtCharacteristic>();
  private readonly listening = new WeakSet<BtCharacteristic>();
  private readonly subscribed = new Set<string>();
  private notify: (charUuid: string, bytes: Uint8Array) => void = () => undefined;
  private down: (reason: string) => void = () => undefined;
  private closed = false;
  private readonly onGattDown = () => {
    this.server = null;
    this.chars.clear();
    if (!this.closed) this.down(""); // no reason of ours: the panel words the drop itself, in the language and device picked
  };

  private constructor(
    private readonly device: BtDevice,
    private readonly serviceOf: (charUuid: string) => string | undefined,
  ) {
    device.addEventListener("gattserverdisconnected", this.onGattDown);
  }

  /** What the unit's advertisement said it is ("band", "ring"), when it was heard in time. */
  advertised: string | null = null;

  /** Show the browser's device chooser (must run inside a click) and open the GATT connection.
   *  `categoryOf` turns an advertisement into a category; it is listened for in parallel with the
   *  GATT connection and never delays it. */
  static async open(
    bluetooth: BluetoothLike,
    options: RequestOptions,
    serviceOf: (charUuid: string) => string | undefined,
    categoryOf?: (ad: BtAdvertisement) => string | null,
  ): Promise<WebBluetoothLink> {
    let device: BtDevice;
    try {
      device = await bluetooth.requestDevice(options);
    } catch (err) {
      throw new LinkError(failureOf(err, "request"), describe(err));
    }
    return WebBluetoothLink.connectTo(device, serviceOf, categoryOf);
  }

  /** Open the GATT connection of a device this site was allowed before, with no chooser (the
   *  operating system may still hold a link to it, which the browser can use). */
  static async connectTo(
    device: BtDevice,
    serviceOf: (charUuid: string) => string | undefined,
    categoryOf?: (ad: BtAdvertisement) => string | null,
  ): Promise<WebBluetoothLink> {
    const link = new WebBluetoothLink(device, serviceOf);
    const stop = categoryOf ? link.watch(categoryOf) : () => undefined;
    try {
      await link.reopen();
    } catch (err) {
      stop();
      link.close();
      throw err;
    }
    stop();
    return link;
  }

  get name(): string | undefined {
    return this.device.name;
  }

  get id(): string | undefined {
    return this.device.id;
  }

  /** Listen for the unit's advertisement (at most ADVERTISEMENT_WAIT_MS); returns the stop function.
   *  Browsers without `watchAdvertisements` give nothing; every error is ignored. */
  private watch(categoryOf: (ad: BtAdvertisement) => string | null): () => void {
    const device = this.device;
    if (typeof device.watchAdvertisements !== "function") return () => undefined;
    const control = new AbortController();
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        device.removeEventListener("advertisementreceived", onAd);
      } catch {
        // nothing to remove
      }
      try {
        control.abort();
      } catch {
        // already stopped
      }
    };
    const onAd = (ad: BtAdvertisement) => {
      if (done) return;
      try {
        const category = categoryOf(ad);
        if (category) {
          this.advertised = category;
          stop();
        }
      } catch {
        // an odd event: keep listening until the cap
      }
    };
    const timer = setTimeout(stop, ADVERTISEMENT_WAIT_MS);
    try {
      device.addEventListener("advertisementreceived", onAd);
      Promise.resolve(device.watchAdvertisements({ signal: control.signal })).catch(stop);
    } catch {
      stop();
    }
    return stop;
  }

  onNotify(fn: (charUuid: string, bytes: Uint8Array) => void): void {
    this.notify = fn;
  }

  onDown(fn: (reason: string) => void): void {
    this.down = fn;
  }

  async reopen(): Promise<void> {
    const gatt = this.device.gatt;
    if (!gatt) throw new LinkError("services", "the band offers no GATT server");
    try {
      this.server = await gatt.connect();
      this.chars.clear();
      for (const uuid of this.subscribed) await this.start(uuid);
    } catch (err) {
      throw new LinkError(failureOf(err, "gatt"), describe(err));
    }
  }

  async write(charUuid: string, bytes: Uint8Array): Promise<void> {
    const ch = await this.characteristic(charUuid);
    const data = bytes.slice();
    if (ch.properties?.writeWithoutResponse && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(data);
    else if (ch.writeValueWithResponse) await ch.writeValueWithResponse(data);
    else if (ch.writeValue) await ch.writeValue(data);
    else throw new LinkError("services", `characteristic ${charUuid} is not writable`);
  }

  async read(charUuid: string): Promise<Uint8Array> {
    return copyOut(await (await this.characteristic(charUuid)).readValue());
  }

  async subscribe(charUuid: string): Promise<void> {
    this.subscribed.add(charUuid);
    if (this.server?.connected) await this.start(charUuid);
  }

  close(): void {
    this.closed = true;
    this.device.removeEventListener("gattserverdisconnected", this.onGattDown);
    const server = this.server;
    this.server = null;
    this.chars.clear();
    try {
      server?.disconnect();
    } catch {
      // already gone
    }
  }

  private async characteristic(uuid: string): Promise<BtCharacteristic> {
    const cached = this.chars.get(uuid);
    if (cached) return cached;
    const server = this.server;
    if (!server?.connected) throw new LinkError("lost", "the band is not connected");
    const service = this.serviceOf(uuid);
    if (!service) throw new LinkError("services", `no service in the spec holds ${uuid}`);
    let ch: BtCharacteristic;
    try {
      ch = await (await server.getPrimaryService(service)).getCharacteristic(uuid);
    } catch (err) {
      throw new LinkError(failureOf(err, "gatt"), describe(err));
    }
    this.chars.set(uuid, ch);
    return ch;
  }

  private async start(uuid: string): Promise<void> {
    const ch = await this.characteristic(uuid);
    // one listener per characteristic object: a second subscribe must not deliver twice
    if (!this.listening.has(ch)) {
      this.listening.add(ch);
      ch.addEventListener("characteristicvaluechanged", (ev) => {
        const view = (ev.target as { value?: DataView } | null)?.value;
        if (view && !this.closed) this.notify(uuid, copyOut(view));
      });
    }
    await ch.startNotifications();
  }
}

export function describe(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}
