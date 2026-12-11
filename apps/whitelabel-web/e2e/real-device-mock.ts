// A mocked navigator.bluetooth whose one "nearby device" is a twin that runs in the page (the app's
// own in-browser twin). The app's whole Web Bluetooth path runs against it: the chooser, the GATT
// connection, the services and characteristics of the specs, notifications, and a link that drops.
// No radio is touched. The services it offers are the ones the app itself asks for (they come from
// the SDK through the app's scan options), so nothing protocol-shaped is written here.

export interface MockOptions {
  name?: string;
  /** requestDevice rejects with an error of this name (NotFoundError = the chooser was closed). */
  reject?: string;
  /** Leave Web Bluetooth out of the browser altogether. */
  absent?: boolean;
  /** Report the page as not a secure context. */
  insecure?: boolean;
  /** Which 16-bit service the unit advertises: FE00 (band, the default) or FEE7 (ring). */
  advertise?: "band" | "ring";
  /** Leave `watchAdvertisements` out, as most Chrome builds do without the flag. */
  noWatch?: boolean;
  /** Fake text returned for every plain-text read (firmware, hardware): a made-up model code, as real units have. */
  versionText?: string;
  /** getDevices exists: it lists the unit (`known`) or nothing (`knownEmpty`). */
  known?: boolean;
  knownEmpty?: boolean;
  /** The remembered unit's GATT connect fails (it is not reachable). */
  knownFails?: boolean;
}

export interface MockHandle {
  requests: unknown[];
  getDevicesCalls: number[];
  connected(): boolean;
  /** Drop the link and keep refusing to come back (the band walked away). */
  drop(): void;
}

/** Runs in the page before its scripts. It must not use anything from this module's scope. */
export function installMock(opts: MockOptions): void {
  const w = window as unknown as Record<string, unknown>;
  if (opts.insecure) Object.defineProperty(window, "isSecureContext", { configurable: true, get: () => false });
  if (opts.absent) {
    Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => undefined });
    return;
  }

  interface Host {
    write(uuid: string, data: ArrayLike<number>): void;
    read(uuid: string): ArrayLike<number>;
    addNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
  }
  type Listener = (ev: { target: unknown }) => void;

  const err = (name: string) => Object.assign(new Error(name), { name });
  const listeners = new Map<string, Listener[]>();
  const chars = new Map<string, Record<string, unknown>>();
  const gone: (() => void)[] = [];
  const requests: unknown[] = [];
  let connected = false;
  let dead = false;
  let viaKnown = false;
  const getDevicesCalls: number[] = [];
  let host: Host | null = null;
  let services: Set<string> | null = null;

  const load = async (): Promise<Host> => {
    if (host) return host;
    // the page's own modules, served by the dev server (the same instances the app uses)
    const twinPath = "/src/transport/twin-host.ts";
    const indexPath = "/src/transport/index.ts";
    const twin = (await import(/* @vite-ignore */ twinPath)) as { ownHost(id: string): Promise<Host> };
    const index = (await import(/* @vite-ignore */ indexPath)) as {
      mergedRequestOptions(): { filters: unknown[]; optionalServices: string[] };
    };
    // after connecting the unit exposes what the app declared as optional (6e40fff0, de5bf728, 180a):
    // not what it advertised
    services = new Set(index.mergedRequestOptions().optionalServices.map((s) => s.toLowerCase()));
    const found = await twin.ownHost("band-qc-01");
    found.addNotifyListener((out) => {
      if (!connected) return;
      const uuid = out.charUuid.toLowerCase();
      const data = Uint8Array.from(out.data);
      queueMicrotask(() => {
        const ch = chars.get(uuid);
        if (!ch || !connected) return;
        ch.value = new DataView(data.buffer);
        for (const fn of listeners.get(uuid) ?? []) fn({ target: ch });
      });
    });
    host = found;
    return found;
  };

  const characteristic = (uuid: string) => {
    let ch = chars.get(uuid);
    if (ch) return ch;
    ch = {
      properties: { writeWithoutResponse: false },
      readValue: async () => {
        if (!connected || !host) throw err("NetworkError");
        let bytes = Uint8Array.from(host.read(uuid));
        // the unit's version texts hold a model code: swap every plain-text read for the fake text
        const text = new TextDecoder().decode(bytes);
        if (opts.versionText !== undefined && /^[\x20-\x7e]{3,}$/.test(text)) bytes = new TextEncoder().encode(opts.versionText);
        return new DataView(bytes.buffer);
      },
      writeValueWithResponse: async (value: Uint8Array) => {
        if (!connected || !host) throw err("NetworkError");
        host.write(uuid, Uint8Array.from(value));
      },
      startNotifications: async () => undefined,
      addEventListener: (_type: string, fn: Listener) => {
        listeners.set(uuid, [...(listeners.get(uuid) ?? []), fn]);
      },
    };
    chars.set(uuid, ch);
    return ch;
  };

  const server = {
    get connected() {
      return connected;
    },
    connect: async () => {
      await load();
      // a real GATT connect takes a while; the unit's advertisement is heard meanwhile
      await new Promise((r) => setTimeout(r, 120));
      if (dead || (opts.knownFails && viaKnown)) throw err("NetworkError");
      connected = true;
      return server;
    },
    disconnect: () => {
      connected = false;
    },
    getPrimaryService: async (uuid: string) => {
      if (!services?.has(uuid.toLowerCase())) throw err("NotFoundError");
      return { getCharacteristic: async (c: string) => characteristic(c.toLowerCase()) };
    },
  };

  // What a real unit puts on the air (seen on hardware): manufacturer data (company 0x1234, payload
  // starting fe e7) and a 16-bit service (FE00 for a band, FEE7 for a ring). Never the platform service.
  const base = "-0000-1000-8000-00805f9b34fb";
  const advUuids = [(opts.advertise === "ring" ? "0000fee7" : "0000fe00") + base];
  const advMfr = new Map<number, DataView>([[0x1234, new DataView(Uint8Array.from([0xfe, 0xe7, 1, 2, 3, 4, 0xab, 0xcd]).buffer)]]);
  type AdvListener = (ev: { uuids: string[]; manufacturerData: Map<number, DataView> }) => void;
  const advListeners: AdvListener[] = [];
  // like the browser's chooser: every part of one filter has to fit (its services AND its manufacturer data)
  const fits = (filter: Record<string, unknown>): boolean => {
    const svc = filter.services as string[] | undefined;
    if (svc && !svc.every((s) => advUuids.includes(s.toLowerCase()))) return false;
    const mfrs = filter.manufacturerData as { companyIdentifier: number; dataPrefix: ArrayLike<number> }[] | undefined;
    if (mfrs) {
      const ok = mfrs.some((m) => {
        const raw = advMfr.get(m.companyIdentifier);
        if (!raw) return false;
        const bytes = new Uint8Array(raw.buffer);
        return Array.from(m.dataPrefix).every((x, i) => bytes[i] === x);
      });
      if (!ok) return false;
    }
    return Boolean(svc || mfrs);
  };

  const device: Record<string, unknown> = {
    name: opts.name ?? "band_0001",
    gatt: server,
    addEventListener: (type: string, fn: () => void) => {
      if (type === "advertisementreceived") advListeners.push(fn as unknown as AdvListener);
      else gone.push(fn);
    },
    removeEventListener: (type: string, fn: () => void) => {
      if (type === "advertisementreceived") {
        const j = advListeners.indexOf(fn as unknown as AdvListener);
        if (j >= 0) advListeners.splice(j, 1);
        return;
      }
      const i = gone.indexOf(fn);
      if (i >= 0) gone.splice(i, 1);
    },
  };
  if (!opts.noWatch) {
    // Chrome's call, flag-dependent: the unit's advertisement arrives a moment later
    device.watchAdvertisements = async () => {
      setTimeout(() => {
        for (const fn of [...advListeners]) fn({ uuids: advUuids, manufacturerData: advMfr });
      }, 30);
    };
  }

  const bluetooth = {
    requestDevice: async (options: unknown) => {
      // kept as plain data (byte arrays become number arrays) so the tests can read them back
      requests.push(JSON.parse(JSON.stringify(options, (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v))));
      if (opts.reject) throw err(opts.reject);
      // like the browser's chooser: the unit is listed only when its advertisement fits one filter
      const filters = ((options as { filters?: Record<string, unknown>[] }).filters ?? []) as Record<string, unknown>[];
      if (!filters.some(fits)) throw err("NotFoundError");
      viaKnown = false;
      return device;
    },
    getAvailability: async () => true,
    ...(opts.known || opts.knownEmpty
      ? {
          // devices this site was allowed before: the unit, when `known`; using one skips the chooser
          getDevices: async () => {
            getDevicesCalls.push(1);
            if (!opts.known) return [];
            viaKnown = true;
            return [device];
          },
        }
      : {}),
  };
  Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  w.__bt = {
    requests,
    getDevicesCalls,
    connected: () => connected,
    drop: () => {
      dead = true;
      connected = false;
      for (const fn of [...gone]) fn();
    },
  } satisfies MockHandle;
}
