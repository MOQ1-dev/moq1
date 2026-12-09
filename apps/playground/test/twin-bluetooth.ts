// A mocked navigator.bluetooth whose one "nearby device" is a twin host: the real-band code runs its
// Web Bluetooth path (chooser, GATT connect, services, characteristics, notifications) against the
// twin, with no radio. The services and characteristics it offers are the ones of the device spec.

import { deviceSpec, type DeviceId } from "@moq1/sdk";
import type { TwinHost } from "@moq1/twin";
import type { BluetoothLike, BtCharacteristic, BtDevice, BtServer, BtService, RequestOptions } from "../src/realband/link.ts";

export interface FakeOptions {
  name?: string;
  /** requestDevice rejects with an error of this name (NotFoundError = the chooser was closed). */
  rejectWith?: string;
  /** Leave this service out of the GATT server (to test "the band lacks a service of the spec"). */
  withoutService?: string;
  available?: boolean;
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

  const device: BtDevice = {
    name: opts.name ?? "twin behind a mock",
    gatt: server,
    addEventListener: (_type, fn) => gone.push(fn),
    removeEventListener: (_type, fn) => {
      const i = gone.indexOf(fn);
      if (i >= 0) gone.splice(i, 1);
    },
  };

  const requests: RequestOptions[] = [];
  return {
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
      return device;
    },
    getAvailability: async () => opts.available ?? true,
  };
}
