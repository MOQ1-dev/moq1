// Which device spec describes the connected band, and what it can do. Everything comes from the
// SDK registry, so a new device spec needs no change here.

import {
  CAPABILITY_IDS,
  DEVICES,
  DEVICE_IDS,
  PLATFORMS,
  PLATFORM_IDS,
  createCodec,
  deviceCapabilities,
  deviceSpec,
  devicesOfCategory,
  displayName,
  identifyDevice,
  platformSpec,
  type CapabilityId,
  type Codec,
  type Confidence,
  type DeviceId,
  type PlatformId,
} from "@moq1/sdk";
import { msg, t, type Message } from "./i18n";
import { CMD } from "./names";
import type { Transport, TransportIdentity, TransportKind } from "./transport/types";

export type Resolution =
  | { kind: "device"; deviceId: DeviceId; platform: PlatformId; via: "twin" | "identify" | "sole-device" | "picked" }
  /** Several devices of the platform fit: ask the user. */
  | { kind: "pick"; platform: PlatformId; candidates: DeviceId[]; preferred?: DeviceId }
  /** Platform known, device not: only platform-level commands are used. */
  | { kind: "platform"; platform: PlatformId; note: Message }
  | { kind: "none"; note: Message };

/** What the app needs to work with a device or, failing that, a platform. */
export interface Target {
  deviceId?: DeviceId;
  platform: PlatformId;
}

function isDevice(id: string | undefined): id is DeviceId {
  return id !== undefined && (DEVICE_IDS as readonly string[]).includes(id);
}

/** The candidate the picker starts on: the brand's device when it is one of them, else the first. */
export function defaultCandidate(candidates: readonly string[], preferred?: string): string | undefined {
  return preferred !== undefined && candidates.includes(preferred) ? preferred : candidates[0];
}

function isPlatform(id: string | undefined): id is PlatformId {
  return id !== undefined && (PLATFORM_IDS as readonly string[]).includes(id);
}

/** Decide which device spec to use. Simulated: the device the twin runs. Real: the identify rules
 *  of the specs; if nothing matches, the platform's only device, else the user picks. */
export function resolveDevice(kind: TransportKind, identity: TransportIdentity, brandDevice?: string): Resolution {
  const platform = isPlatform(identity.platform)
    ? identity.platform
    : PLATFORM_IDS.length === 1
      ? PLATFORM_IDS[0]
      : undefined;

  if (kind === "sim" && isDevice(identity.deviceId)) {
    return { kind: "device", deviceId: identity.deviceId, platform: DEVICES[identity.deviceId].platform, via: "twin" };
  }
  if (!platform) {
    return {
      kind: "none",
      note: kind === "sim" && identity.deviceId ? msg("device.simUnknown", { id: identity.deviceId }) : msg("device.noPlatform"),
    };
  }
  if (kind === "sim") {
    return {
      kind: "platform",
      platform,
      note: identity.deviceId ? msg("device.simUnknownRegenerate", { id: identity.deviceId }) : msg("device.simNoId"),
    };
  }
  const [best] = identifyDevice({ name: identity.name, hardwareRevision: identity.hardwareRevision, platform });
  if (best) return { kind: "device", deviceId: best.device, platform, via: "identify" };
  const devices = PLATFORMS[platform].devices;
  if (devices.length === 1 && devices[0]) {
    return { kind: "device", deviceId: devices[0], platform, via: "sole-device" };
  }
  if (devices.length > 1) {
    // the advertisement named a category: start the picker on a device of it (still a pick, not a guess)
    // when the brand/config device already has that category keep it, else the first device of it
    const ofCategory: readonly string[] = identity.category ? devicesOfCategory(platform, identity.category) : [];
    const preferred = (brandDevice !== undefined && ofCategory.includes(brandDevice) ? brandDevice : ofCategory[0]) as DeviceId | undefined;
    return { kind: "pick", platform, candidates: [...devices], ...(preferred ? { preferred } : {}) };
  }
  return { kind: "platform", platform, note: msg("device.platformOnly", { platform }) };
}

/** The name to show for a connected real device: its friendly name from the stand name map (or
 *  `moq1 band · XXXX`), never the advertised name. The category is the one the advertisement named,
 *  else the category of the device the app resolved. Undefined when there is nothing to show yet. */
export function shownDeviceName(identity: TransportIdentity, resolution: Resolution | null): string | undefined {
  if (identity.name === undefined) return undefined;
  const category =
    identity.category ?? (resolution?.kind === "device" ? DEVICES[resolution.deviceId].category : undefined);
  return displayName(identity.name, category);
}

export function targetOf(resolution: Resolution): Target | undefined {
  if (resolution.kind === "device") return { deviceId: resolution.deviceId, platform: resolution.platform };
  if (resolution.kind === "platform") return { platform: resolution.platform };
  return undefined;
}

export function codecFor(target: Target): Codec {
  return createCodec(target.deviceId ? deviceSpec(target.deviceId) : platformSpec(target.platform));
}

export interface CapabilityView {
  available: boolean;
  confidence: Confidence;
  commands: readonly string[];
  notifications: readonly string[];
  /** Fields the capability relies on whose own confidence is unknown (dotted paths). Not set for a
   *  platform-only target: there everything is unknown anyway. */
  unknownFields?: readonly string[];
  reason?: string;
}

/** What the target can do. For a known device: the generated capability map. For a platform only:
 *  a capability is available when the platform spec has every command and notification it needs
 *  (taken from a device of the platform), with confidence `unknown` because the device itself is. */
export function capabilityMap(target: Target): Record<CapabilityId, CapabilityView> {
  if (target.deviceId) return deviceCapabilities(target.deviceId);
  const spec = platformSpec(target.platform);
  const commands = new Set(spec.commands.map((c) => c.name));
  const notifications = new Set(spec.notifications.map((n) => n.name));
  const donor = PLATFORMS[target.platform].devices[0];
  const out = {} as Record<CapabilityId, CapabilityView>;
  for (const id of CAPABILITY_IDS) {
    const reference = donor ? deviceCapabilities(donor)[id] : undefined;
    if (!reference) {
      out[id] = { available: false, confidence: "unknown", commands: [], notifications: [], reason: t("device.noSpec") };
      continue;
    }
    const missing = [
      ...reference.commands.filter((c) => !commands.has(c)),
      ...reference.notifications.filter((n) => !notifications.has(n)),
    ];
    out[id] =
      missing.length === 0
        ? { available: true, confidence: "unknown", commands: reference.commands, notifications: reference.notifications }
        : {
            available: false,
            confidence: "unknown",
            commands: reference.commands,
            notifications: reference.notifications,
            reason: t("device.platformLacks", { missing: missing.join(", ") }),
          };
  }
  return out;
}

/** The transport's identity, plus the hardware revision text when the platform can read it
 *  (used by the identify rules). A failed read just leaves it out. */
export async function readIdentity(transport: Transport): Promise<TransportIdentity> {
  const identity = transport.identity();
  if (transport.kind !== "ble" || !isPlatform(identity.platform) || identity.hardwareRevision) return identity;
  const codec = createCodec(platformSpec(identity.platform));
  if (!codec.commands.has(CMD.hardware)) return identity;
  try {
    const bytes = await transport.read(codec.characteristicOf(CMD.hardware).uuid);
    const text = codec.decodeRead(CMD.hardware, bytes).fields.version;
    return typeof text === "string" ? { ...identity, hardwareRevision: text } : identity;
  } catch {
    return identity;
  }
}

/** Label for the UI. */
export function describeTarget(target: Target): string {
  return target.deviceId ?? t("device.unknown", { platform: target.platform });
}
