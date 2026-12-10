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
}

export interface MockHandle {
  requests: unknown[];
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
  let host: Host | null = null;
  let services: Set<string> | null = null;

  const load = async (): Promise<Host> => {
    if (host) return host;
    // the page's own modules, served by the dev server (the same instances the app uses)
    const twinPath = "/src/transport/twin-host.ts";
    const indexPath = "/src/transport/index.ts";
    const twin = (await import(/* @vite-ignore */ twinPath)) as { ownHost(id: string): Promise<Host> };
    const index = (await import(/* @vite-ignore */ indexPath)) as {
      mergedRequestOptions(): { filters: { services: string[] }[]; optionalServices: string[] };
    };
    const options = index.mergedRequestOptions();
    services = new Set([...options.filters.flatMap((f) => f.services), ...options.optionalServices].map((s) => s.toLowerCase()));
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
        return new DataView(Uint8Array.from(host.read(uuid)).buffer);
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
      if (dead) throw err("NetworkError");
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

  const device = {
    name: opts.name ?? "twin behind a mock",
    gatt: server,
    addEventListener: (_type: string, fn: () => void) => gone.push(fn),
    removeEventListener: (_type: string, fn: () => void) => {
      const i = gone.indexOf(fn);
      if (i >= 0) gone.splice(i, 1);
    },
  };

  const bluetooth = {
    requestDevice: async (options: unknown) => {
      requests.push(options);
      if (opts.reject) throw err(opts.reject);
      return device;
    },
    getAvailability: async () => true,
  };
  Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  w.__bt = {
    requests,
    connected: () => connected,
    drop: () => {
      dead = true;
      connected = false;
      for (const fn of [...gone]) fn();
    },
  } satisfies MockHandle;
}
