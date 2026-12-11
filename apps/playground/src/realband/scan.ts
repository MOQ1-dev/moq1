// What the real-band panel asks the browser for, all from the device spec through the SDK (taken from
// the twin chunk, see session.ts): the scan options, which service holds a characteristic, and which
// kind of device (band or ring) a name or an advertisement says.

import {
  DEVICES,
  STAND_NAMES,
  devicesOfCategory,
  matchAdvertisement,
  platformOf,
  requestDeviceOptions,
  scanFilter,
  standSuffix,
  type DeviceId,
} from "@moq1/sdk";
import { deviceSpec } from "../session.ts";
import type { BtAdvertisement, BtDevice, RequestFilter, RequestOptions } from "./link.ts";

/** Which service of the device's spec holds a characteristic. */
export function serviceLookup(deviceId: DeviceId): (charUuid: string) => string | undefined {
  const map = new Map<string, string>();
  for (const svc of deviceSpec(deviceId).gatt.services) {
    for (const ch of svc.characteristics) map.set(ch.uuid.toLowerCase(), svc.uuid.toLowerCase());
  }
  return (uuid) => map.get(uuid.toLowerCase());
}

/** The chooser's filter for one kind of device: ONE filter that needs the category's 16-bit service
 *  AND the platform's manufacturer data, so a band's chooser lists only bands and a ring's only
 *  rings. The rule (FE00 on a band, FEE7 on a ring, the same manufacturer data on all) comes from
 *  hardware day: one band and two rings. The platform's own service is not in it: real units do not
 *  advertise it. */
export function kindFilter(deviceId: DeviceId): RequestFilter | null {
  const scan = scanFilter(platformOf(deviceId));
  const service = scan.categoryServices.find((c) => c.category === DEVICES[deviceId].category);
  if (!service) return null;
  const filter: RequestFilter = { services: [service.uuid] };
  if (scan.manufacturerData.length > 0) {
    filter.manufacturerData = scan.manufacturerData.map((m) => ({
      companyIdentifier: m.companyIdentifier,
      dataPrefix: Uint8Array.from(m.dataPrefix),
    }));
  }
  return filter;
}

/** The chooser's options for the picked device's kind, or every nearby device with all the spec's
 *  services declared up front (the "list every nearby device" box, for when the filter finds nothing
 *  on a real unit). */
export function scanOptions(deviceId: DeviceId, everyDevice: boolean): RequestOptions {
  const base = requestDeviceOptions(platformOf(deviceId));
  if (!everyDevice) {
    const filter = kindFilter(deviceId);
    // a platform with no category service keeps the platform's own filters
    return filter ? { filters: [filter], optionalServices: base.optionalServices } : base;
  }
  const services = new Set<string>(base.optionalServices);
  for (const f of base.filters) if ("services" in f) for (const s of f.services) services.add(s);
  for (const svc of deviceSpec(deviceId).gatt.services) services.add(svc.uuid.toLowerCase());
  return { acceptAllDevices: true, optionalServices: [...services] };
}

/** The kind the stand name map gives a name (by its 4-hex suffix), or null when it is not listed. */
export function standCategory(name: string | undefined): string | null {
  const suffix = standSuffix(name);
  if (suffix === null) return null;
  return STAND_NAMES.find((d) => d.suffix !== "" && d.suffix.toUpperCase() === suffix)?.category ?? null;
}

/** The kind an advertisement says (its 16-bit service), or null. */
export function advertisedCategory(ad: BtAdvertisement): string | null {
  return matchAdvertisement({ serviceUuids: ad.uuids, manufacturerData: ad.manufacturerData })?.category ?? null;
}

/** The kind of a unit: the names map wins, then what its advertisement said. */
export function kindOf(name: string | undefined, advertised: string | null): string | null {
  return standCategory(name) ?? advertised;
}

/** The first device of a kind on the same platform as `deviceId`, or null. */
export function deviceOfKind(deviceId: DeviceId, kind: string): DeviceId | null {
  return devicesOfCategory(platformOf(deviceId), kind)[0] ?? null;
}

/** Kinds learned from advertisements in this tab (device id to kind): lets a unit with no entry in
 *  the names map be offered again. Never stored. */
const remembered = new Map<string, string>();

export function remember(id: string | undefined, kind: string | null): void {
  if (id && kind) remembered.set(id, kind);
}

/** A device this site was allowed before whose kind matches the picked device's, for "reconnect to
 *  ...": the OS may still hold its link (a mac keeps a band connected as a bluetooth input device
 *  after a session, so it stops advertising and the chooser finds nothing). Looks only; never blocks
 *  the caller, and every missing or failing API means "none". */
export async function knownDevice(
  bluetooth: { getDevices?(): Promise<BtDevice[]> },
  deviceId: DeviceId,
): Promise<BtDevice | null> {
  if (typeof bluetooth.getDevices !== "function") return null;
  try {
    const kind = DEVICES[deviceId].category;
    const devices = await bluetooth.getDevices();
    return devices.find((d) => d.gatt && (standCategory(d.name) ?? (d.id ? remembered.get(d.id) : undefined)) === kind) ?? null;
  } catch {
    return null;
  }
}
