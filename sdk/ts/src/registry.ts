// Hand-written. Convenience over the generated data: codecs per device, capability queries,
// scan options and device identification. One app works with every device in the registry.

import { CAPABILITIES, type Capability, type CapabilityId, CAPABILITY_IDS } from "./generated/capabilities";
import type { DeviceCommands } from "./generated/commands";
import {
  DEVICE_IDS,
  DEVICES,
  PLATFORMS,
  type DeviceId,
  type DeviceInfo,
  type PlatformId,
  type PlatformInfo,
  type ScanFilter,
} from "./generated/devices";
import { MEASURES, type Measure } from "./generated/measures";
import { DEVICE_SPECS, PLATFORM_SPECS } from "./generated/specs";
import { Codec } from "./runtime/codec";
import type { FieldValues, Spec } from "./runtime/types";

/** The merged spec of a device (as generated data). */
export function deviceSpec(id: DeviceId): Spec {
  return DEVICE_SPECS[id];
}

/** The spec of a platform (shared framing, UUIDs and common commands). */
export function platformSpec(id: PlatformId): Spec {
  return PLATFORM_SPECS[id];
}

/** A codec whose `encode` knows the command names and request fields of one device. */
export interface DeviceCodec<D extends DeviceId> extends Omit<Codec, "encodeRequest"> {
  /** Request bytes: fills fixed values and the checksum; fields left out are written as zero. */
  encode<C extends Extract<keyof DeviceCommands[D], string>>(
    command: C,
    fields?: DeviceCommands[D][C],
  ): Uint8Array;
}

/** Create the codec of a device in the registry. */
export function createDeviceCodec<D extends DeviceId>(id: D): DeviceCodec<D> {
  const codec = new Codec(deviceSpec(id));
  const typed = Object.create(codec) as DeviceCodec<D>;
  typed.encode = (command, fields) => codec.encodeRequest(command, (fields ?? {}) as FieldValues);
  return typed;
}

/** All capabilities of a device, available or not (with the reason). */
export function deviceCapabilities(id: DeviceId): Record<CapabilityId, Capability> {
  return CAPABILITIES[id];
}

/** The capability ids the device offers. */
export function availableCapabilities(id: DeviceId): CapabilityId[] {
  return CAPABILITY_IDS.filter((c) => CAPABILITIES[id][c].available);
}

/** Does the device offer this capability? */
export function hasCapability(id: DeviceId, capability: CapabilityId): boolean {
  return CAPABILITIES[id][capability].available;
}

/** The measures a device offers: only those whose commands exist in its merged spec, in
 *  catalogue order, each with its confidence (the lowest of what it relies on) and `verified`. */
export function measuresFor(id: DeviceId): readonly Measure[] {
  return MEASURES[id];
}

export function platformOf(id: DeviceId): PlatformId {
  return DEVICES[id].platform;
}

export function platformInfo(id: PlatformId): PlatformInfo {
  return PLATFORMS[id];
}

/** The scan filter of a platform: services the device advertises and the extra services to
 *  declare up front. */
export function scanFilter(platform: PlatformId): ScanFilter {
  return PLATFORMS[platform].scan;
}

/** One Web Bluetooth `requestDevice` filter: by service, by manufacturer data, or (a category
 *  filter) both at once. */
export type RequestDeviceFilter =
  | { services: string[]; manufacturerData?: { companyIdentifier: number; dataPrefix: Uint8Array }[] }
  | { manufacturerData: { companyIdentifier: number; dataPrefix: Uint8Array }[] };

/** Options for a Web Bluetooth `requestDevice` call that finds devices of a platform: the
 *  platform service (the twin advertises it), the manufacturer data and each category service
 *  (what real units advertise), and every service as optional so it can be used once
 *  connected, whichever filter matched.
 *
 *  With a `category` ("band" or "ring") it returns exactly ONE filter: that category's 16-bit
 *  service together with the platform's manufacturer data rule, both in the same advertisement,
 *  so the picker lists only that kind of device. The rule comes from one band and two rings on
 *  the hardware day: all three advertised the manufacturer data, the band the FE00 service and
 *  both rings FEE7. A category the platform has no service for gives no filter that can match,
 *  so it throws instead of falling back to a wider one. */
export function requestDeviceOptions(
  platform: PlatformId,
  category?: string,
): {
  filters: RequestDeviceFilter[];
  optionalServices: string[];
} {
  const scan = PLATFORMS[platform].scan;
  if (category !== undefined) {
    const service = scan.categoryServices.find((c) => c.category === category);
    if (!service) throw new Error(`platform ${platform} has no ${category} service in its scan filter`);
    return {
      filters: [
        {
          services: [service.uuid],
          manufacturerData: scan.manufacturerData.map((m) => ({
            companyIdentifier: m.companyIdentifier,
            dataPrefix: Uint8Array.from(m.dataPrefix),
          })),
        },
      ],
      optionalServices: [...scan.optionalServices],
    };
  }
  const filters: RequestDeviceFilter[] = [{ services: [...scan.services] }];
  for (const m of scan.manufacturerData) {
    filters.push({
      manufacturerData: [{ companyIdentifier: m.companyIdentifier, dataPrefix: Uint8Array.from(m.dataPrefix) }],
    });
  }
  for (const c of scan.categoryServices) filters.push({ services: [c.uuid] });
  return { filters, optionalServices: [...scan.optionalServices] };
}

/** The registry's devices of one category on one platform, in id order. */
export function devicesOfCategory(platform: PlatformId, category: string): DeviceId[] {
  return DEVICE_IDS.filter((id) => DEVICES[id].platform === platform && DEVICES[id].category === category);
}

/** What a scan saw of one device: advertised service UUIDs (any case) and manufacturer data by
 *  company id (as Web Bluetooth's `advertisementreceived` event gives them). */
export interface AdvertisementInput {
  serviceUuids?: readonly string[];
  manufacturerData?: ReadonlyMap<number, DataView | Uint8Array | ArrayLike<number>>;
}

export interface AdvertisementMatch {
  readonly platform: PlatformId;
  readonly matchedBy: readonly ("service" | "manufacturerData" | "categoryService")[];
  /** The category the advertised 16-bit service names; null when none did. */
  readonly category: string | null;
  /** The registry's devices of that category. */
  readonly devices: readonly DeviceId[];
}

function bytesOf(v: DataView | Uint8Array | ArrayLike<number>): ArrayLike<number> {
  return v instanceof DataView ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v;
}

/** Match one advertisement against the platforms' scan filters (or only `platform`); null when
 *  nothing matches. The category comes from the advertised 16-bit service alone. */
export function matchAdvertisement(input: AdvertisementInput, platform?: PlatformId): AdvertisementMatch | null {
  const uuids = new Set((input.serviceUuids ?? []).map((u) => u.toLowerCase()));
  for (const pid of Object.keys(PLATFORMS) as PlatformId[]) {
    if (platform && pid !== platform) continue;
    const scan = PLATFORMS[pid].scan;
    const by: ("service" | "manufacturerData" | "categoryService")[] = [];
    if (scan.services.some((u) => uuids.has(u))) by.push("service");
    const mfr = scan.manufacturerData.some((f) => {
      const raw = input.manufacturerData?.get(f.companyIdentifier);
      if (!raw) return false;
      const b = bytesOf(raw);
      return b.length >= f.dataPrefix.length && f.dataPrefix.every((x, i) => b[i] === x);
    });
    if (mfr) by.push("manufacturerData");
    const cats = [...new Set(scan.categoryServices.filter((c) => uuids.has(c.uuid)).map((c) => c.category))];
    if (cats.length > 0) by.push("categoryService");
    if (by.length === 0) continue;
    const category = cats.length === 1 ? cats[0] : null;
    return { platform: pid, matchedBy: by, category, devices: category ? devicesOfCategory(pid, category) : [] };
  }
  return null;
}

/** What an app learned about a connected device. */
export interface IdentifyInput {
  /** Advertised or GAP device name. */
  name?: string;
  /** Hardware revision text read from the Device Information service. */
  hardwareRevision?: string;
  /** Restrict to one platform (the one whose scan filter found the device). */
  platform?: PlatformId;
}

export interface IdentifyMatch {
  readonly device: DeviceId;
  readonly matchedBy: readonly ("name" | "hardwareRevision")[];
}

/** Devices whose identify rules match, best first (more rules matched, then id order). A device
 *  with no identify rules never matches: the spec has no source for them. Prefixes are matched
 *  case-sensitively. An empty list means "unknown device of this platform". */
export function identifyDevice(input: IdentifyInput): IdentifyMatch[] {
  const out: IdentifyMatch[] = [];
  for (const id of DEVICE_IDS) {
    const info: DeviceInfo = DEVICES[id];
    if (input.platform && info.platform !== input.platform) continue;
    const rules = info.identify;
    if (!rules) continue;
    const by: ("name" | "hardwareRevision")[] = [];
    if (input.name !== undefined && rules.namePrefixes.some((p) => input.name?.startsWith(p))) {
      by.push("name");
    }
    if (
      input.hardwareRevision !== undefined &&
      rules.hardwareRevisionPrefixes.some((p) => input.hardwareRevision?.startsWith(p))
    ) {
      by.push("hardwareRevision");
    }
    if (by.length > 0) out.push({ device: id, matchedBy: by });
  }
  return out.sort((a, b) => b.matchedBy.length - a.matchedBy.length || a.device.localeCompare(b.device));
}
