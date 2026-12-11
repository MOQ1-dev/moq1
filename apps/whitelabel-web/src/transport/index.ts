// Builds the transports from SDK data. Everything protocol-shaped (scan filters, which service
// holds which characteristic) comes from the specs through the SDK.

import { DEVICE_IDS, PLATFORM_IDS, PLATFORMS, deviceSpec, platformSpec, requestDeviceOptions } from "@moq1/sdk";
import { InBrowserTransport } from "./inbrowser";
import { SimTransport, type SimOptions } from "./sim";
import { ownHost } from "./twin-host";
import { parentHost, twinSourceOf } from "./twin-source";
import type { Transport, TransportKind } from "./types";
import { kindRequestOptions } from "./known";
import { WebBluetoothTransport, type BtDevice, type WebBluetoothOptions } from "./webbluetooth";

export * from "./types";
export { brandKind, findKnownDevice, kindRequestOptions, standKind } from "./known";
export { backoffDelay, DEFAULT_BACKOFF } from "./backoff";
export { SimTransport } from "./sim";
export { InBrowserTransport, type TwinHostLike } from "./inbrowser";
export { twinSourceOf, deviceFromSearch, isEmbedded, type TwinSource } from "./twin-source";
export { WebBluetoothTransport, isWebBluetoothSupported, failureOf, webBluetooth, type BtDevice } from "./webbluetooth";

/** Scan options that find a device of any platform in the registry: every platform's filters (by
 *  service or by manufacturer data), without repeats, and the union of the optional services. */
export function mergedRequestOptions(): WebBluetoothOptions["requestOptions"] {
  const filters: WebBluetoothOptions["requestOptions"]["filters"] = [];
  const seen = new Set<string>();
  const optional = new Set<string>();
  for (const id of PLATFORM_IDS) {
    const options = requestDeviceOptions(id);
    for (const filter of options.filters) {
      const key = JSON.stringify(filter, (_k, v: unknown) => (v instanceof Uint8Array ? [...v] : v));
      if (seen.has(key)) continue;
      seen.add(key);
      filters.push(filter);
    }
    for (const uuid of options.optionalServices) optional.add(uuid);
  }
  return { filters, optionalServices: [...optional] };
}

/** Which service holds a characteristic, over every platform and device spec. */
export function serviceLookup(): (charUuid: string) => string | undefined {
  const map = new Map<string, string>();
  const specs = [...PLATFORM_IDS.map((id) => platformSpec(id)), ...DEVICE_IDS.map((id) => deviceSpec(id))];
  for (const spec of specs) {
    for (const svc of spec.gatt.services) {
      for (const ch of svc.characteristics) map.set(ch.uuid.toLowerCase(), svc.uuid.toLowerCase());
    }
  }
  return (uuid) => map.get(uuid.toLowerCase());
}

/** Where this page is and how it was built: the address and `VITE_TWIN` (the hosted build). */
export interface TransportEnv {
  search: string;
  build: string | undefined;
}

export function pageEnv(): TransportEnv {
  return { search: globalThis.location?.search ?? "", build: import.meta.env.VITE_TWIN as string | undefined };
}

/** What the real device's connect depends on: the brand's device (a brand made for one device gets the
 *  chooser of that kind only; none keeps the filters of every platform) and a device this site was
 *  allowed before, to connect to directly. */
export interface RealOptions {
  brandDevice?: string;
  known?: BtDevice;
}

/** The simulated band: this page's own twin, the embedding page's twin, or the Python twin over
 *  WebSocket (see twin-source.ts). The real band is Web Bluetooth. */
export function createTransport(kind: TransportKind, sim?: SimOptions, env: TransportEnv = pageEnv(), real: RealOptions = {}): Transport {
  if (kind === "sim") {
    const source = twinSourceOf(env.search, env.build);
    if (source.kind === "parent") return new InBrowserTransport({ host: async () => parentHost() });
    if (source.kind === "browser") return new InBrowserTransport({ host: () => ownHost(source.deviceId) });
    return new SimTransport(sim);
  }
  return new WebBluetoothTransport({
    requestOptions: kindRequestOptions(real.brandDevice) ?? mergedRequestOptions(),
    ...(real.known ? { known: real.known } : {}),
    platforms: PLATFORM_IDS.map((id) => ({ id, services: PLATFORMS[id].scan.services })),
    serviceOf: serviceLookup(),
  });
}
