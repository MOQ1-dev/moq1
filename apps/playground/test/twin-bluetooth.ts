// A mocked navigator.bluetooth whose one "nearby device" is a twin host: the real-band code runs its
// Web Bluetooth path (chooser, GATT connect, services, characteristics, notifications) against the
// twin, with no radio. The services and characteristics it offers are the ones of the device spec.

import { DEVICES, deviceSpec, platformOf, scanFilter, type DeviceId } from "@moq1/sdk";
import type { TwinHost } from "@moq1/twin";
import type {
  BluetoothLike,
  BtAdvertisement,
  BtCharacteristic,
  BtDevice,
  BtServer,
  BtService,
  RequestFilter,
  RequestOptions,
} from "../src/realband/link.ts";

export interface FakeOptions {
  name?: string;
  /** requestDevice rejects with an error of this name (NotFoundError = the chooser was closed). */
  rejectWith?: string;
  /** Leave this service out of the GATT server (to test "the band lacks a service of the spec"). */
  withoutService?: string;
  available?: boolean;
  /** Advertise the platform service too, as the twin does. Default: advertise like a real unit
   *  (manufacturer data and the category's 16-bit service only). */
  advertiseUart?: boolean;
  /** Which kind the unit advertises (default: the kind of the device spec the mock was made with). */
  advertiseKind?: "band" | "ring";
  /** The unit answers `watchAdvertisements` with its advertisement (default: the browser has none). */
  watch?: boolean;
  /** `getDevices` exists and lists the unit, as for a device this site was allowed before. */
  known?: boolean;
  /** `getDevices` exists and lists nothing. */
  knownEmpty?: boolean;
  /** The id the browser gives the unit. */
  id?: string;
}

/** What a unit puts on the air: service UUIDs and manufacturer data by company id. */
export interface Advertisement {
  uuids: string[];
  manufacturerData: Map<number, Uint8Array>;
}

/** The advertisement of a device, built from the SDK's scan data: the category's 16-bit service and
 *  the manufacturer data (the spec's prefix, then six more bytes). Never the platform service,
 *  unless asked. */
export function advertisementOf(deviceId: DeviceId, withUart = false, kind?: string): Advertisement {
  const scan = scanFilter(platformOf(deviceId));
  const category = kind ?? DEVICES[deviceId].category;
  const uuids = scan.categoryServices.filter((c) => c.category === category).map((c) => c.uuid);
  if (withUart) uuids.push(...scan.services);
  const manufacturerData = new Map<number, Uint8Array>();
  for (const m of scan.manufacturerData) manufacturerData.set(m.companyIdentifier, Uint8Array.from([...m.dataPrefix, 1, 2, 3, 4, 0xab, 0xcd]));
  return { uuids, manufacturerData };
}

/** Would the browser's chooser list a unit with this advertisement for this filter? Like the
 *  browser's, every part of one filter has to fit (its services AND its manufacturer data). */
export function filterFits(filter: RequestFilter, adv: Advertisement): boolean {
  const services = filter.services ?? [];
  if (!services.every((s) => adv.uuids.includes(s.toLowerCase()))) return false;
  if (!filter.manufacturerData) return services.length > 0;
  return filter.manufacturerData.some((m) => {
    const bytes = adv.manufacturerData.get(m.companyIdentifier);
    return bytes !== undefined && m.dataPrefix.every((x, i) => bytes[i] === x);
  });
}

function domError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

export interface FakeBluetooth extends BluetoothLike {
  requests: RequestOptions[];
  /** Drop the GATT link, as when the band walks out of range. */
  drop(): void;
  connected(): boolean;
  writes: string[];
}

export function twinBluetooth(host: TwinHost, deviceId: DeviceId, opts: FakeOptions = {}): FakeBluetooth {
  const spec = deviceSpec(deviceId);
  const listeners = new Map<string, ((ev: { target: unknown }) => void)[]>();
  const chars = new Map<string, { value?: DataView } & BtCharacteristic>();
  const gone: (() => void)[] = [];
  const writes: string[] = [];
  let connected = false;

  host.addNotifyListener((out) => {
    const uuid = out.charUuid.toLowerCase();
    if (!connected) return;
    const data = Uint8Array.from(out.data);
    queueMicrotask(() => {
      const ch = chars.get(uuid);
      if (!ch || !connected) return;
      ch.value = new DataView(data.buffer);
      for (const fn of listeners.get(uuid) ?? []) fn({ target: ch });
    });
  });

  const characteristic = (uuid: string): { value?: DataView } & BtCharacteristic => {
    const key = uuid.toLowerCase();
    let ch = chars.get(key);
    if (ch) return ch;
    ch = {
      properties: { writeWithoutResponse: false },
      readValue: async () => {
        if (!connected) throw domError("NetworkError");
        const bytes = Uint8Array.from(host.read(key));
        return new DataView(bytes.buffer);
      },
      writeValueWithResponse: async (value: BufferSource) => {
        if (!connected) throw domError("NetworkError");
        const bytes = value instanceof Uint8Array ? value : new Uint8Array(value as ArrayBuffer);
        writes.push(key);
        host.write(key, bytes);
      },
      startNotifications: async () => undefined,
      addEventListener: (_type, fn) => {
        const list = listeners.get(key) ?? [];
        list.push(fn);
        listeners.set(key, list);
      },
    };
    chars.set(key, ch);
    return ch;
  };

  const server: BtServer = {
    get connected() {
      return connected;
    },
    connect: async () => {
      connected = true;
      return server;
    },
    disconnect: () => {
      connected = false;
    },
    getPrimaryService: async (uuid: string): Promise<BtService> => {
      const svc = spec.gatt.services.find((s) => s.uuid.toLowerCase() === uuid.toLowerCase());
      if (!svc || svc.uuid.toLowerCase() === opts.withoutService?.toLowerCase()) throw domError("NotFoundError");
      return {
        getCharacteristic: async (c: string) => {
          if (!svc.characteristics.some((x) => x.uuid.toLowerCase() === c.toLowerCase())) throw domError("NotFoundError");
          return characteristic(c);
        },
      };
    },
  };

  const advertisement = advertisementOf(deviceId, opts.advertiseUart === true, opts.advertiseKind);
  const adListeners: ((ev: BtAdvertisement) => void)[] = [];
  const device: BtDevice = {
    ...(opts.id ? { id: opts.id } : {}),
    name: opts.name ?? "twin behind a mock",
    gatt: server,
    ...(opts.watch
      ? {
          watchAdvertisements: async () => {
            queueMicrotask(() => {
              for (const fn of [...adListeners]) {
                fn({ uuids: advertisement.uuids, manufacturerData: new Map([...advertisement.manufacturerData].map(([k, v]) => [k, new DataView(v.buffer)])) });
              }
            });
          },
        }
      : {}),
    addEventListener: ((type: string, fn: (ev: never) => void) => {
      if (type === "advertisementreceived") adListeners.push(fn as (ev: BtAdvertisement) => void);
      else gone.push(fn as () => void);
    }) as BtDevice["addEventListener"],
    removeEventListener: ((type: string, fn: (ev: never) => void) => {
      const list = type === "advertisementreceived" ? (adListeners as unknown[]) : (gone as unknown[]);
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    }) as BtDevice["removeEventListener"],
  };

  const requests: RequestOptions[] = [];
  return {
    ...(opts.known || opts.knownEmpty ? { getDevices: async () => (opts.known ? [device] : []) } : {}),
    requests,
    writes,
    connected: () => connected,
    drop: () => {
      connected = false;
      for (const fn of [...gone]) fn();
    },
    requestDevice: async (options: RequestOptions) => {
      requests.push(options);
      if (opts.rejectWith) throw domError(opts.rejectWith);
      // like the browser's chooser: a unit is listed only when its advertisement fits a filter
      if ("filters" in options && !options.filters.some((f) => filterFits(f, advertisement))) throw domError("NotFoundError");
      return device;
    },
    getAvailability: async () => opts.available ?? true,
  };
}
