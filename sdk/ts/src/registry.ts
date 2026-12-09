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

/** Options for a Web Bluetooth `requestDevice` call that finds devices of a platform. */
export function requestDeviceOptions(platform: PlatformId): {
  filters: { services: string[] }[];
  optionalServices: string[];
} {
  const scan = PLATFORMS[platform].scan;
  return {
    filters: [{ services: [...scan.services] }],
    optionalServices: [...scan.optionalServices],
  };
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
