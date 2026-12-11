// What the real-device chooser asks for when the brand is made for one device, and how a device this
// site was allowed before is found again. Everything comes from the SDK (the scan data and the stand
// name map): no UUID, id or byte is written here.

import { DEVICES, DEVICE_IDS, PLATFORMS, STAND_NAMES, requestDeviceOptions, standSuffix, type DeviceId } from "@moq1/sdk";
import type { BtDevice, BluetoothLike, RequestOptionsLike } from "./webbluetooth";

export function isDeviceId(id: string | undefined): id is DeviceId {
  return id !== undefined && (DEVICE_IDS as readonly string[]).includes(id);
}

/** The chooser's options for a brand made for one device: ONE filter that needs the device's
 *  category service AND the platform's manufacturer data, so the chooser lists only that kind
 *  (bands for a band brand, rings for a ring brand). The rule (a 16-bit service per kind, the same
 *  manufacturer data on all) comes from hardware day: one band and two rings. Null when the brand has
 *  no device (or one the registry does not know): the caller keeps the filters of every platform. */
export function kindRequestOptions(deviceId: string | undefined): RequestOptionsLike | null {
  if (!isDeviceId(deviceId)) return null;
  const info = DEVICES[deviceId];
  const scan = PLATFORMS[info.platform].scan;
  const service = scan.categoryServices.find((c) => c.category === info.category);
  if (!service) return null;
  const filter = {
    services: [service.uuid],
    manufacturerData: scan.manufacturerData.map((m) => ({
      companyIdentifier: m.companyIdentifier,
      dataPrefix: Uint8Array.from(m.dataPrefix),
    })),
  };
  // a platform with no manufacturer data keeps the service alone
  const one = filter.manufacturerData.length > 0 ? filter : { services: filter.services };
  return { filters: [one], optionalServices: [...requestDeviceOptions(info.platform).optionalServices] };
}

/** The kind (band or ring) of the brand's device, for words and for matching; null for "any". */
export function brandKind(deviceId: string | undefined): string | null {
  return isDeviceId(deviceId) ? DEVICES[deviceId].category : null;
}

/** The kind the stand name map gives an advertised name (by its last 4 hex digits), or null. */
export function standKind(name: string | undefined): string | null {
  const suffix = standSuffix(name);
  if (suffix === null) return null;
  return STAND_NAMES.find((d) => d.suffix !== "" && d.suffix.toUpperCase() === suffix)?.category ?? null;
}

/** A device this site was allowed before, of the brand's kind (any kind when the brand has none), for
 *  "reconnect to ...": the operating system may still hold its link (a mac keeps a band connected as
 *  a bluetooth input device after a session, so it stops advertising and the chooser finds nothing).
 *  Never blocks and never throws: no `getDevices`, no match or an error all mean `null`. */
export async function findKnownDevice(bluetooth: BluetoothLike | undefined, deviceId: string | undefined): Promise<BtDevice | null> {
  if (typeof bluetooth?.getDevices !== "function") return null;
  try {
    const kind = brandKind(deviceId);
    const devices = await bluetooth.getDevices();
    return devices.find((d) => d.gatt && (kind === null || standKind(d.name) === kind)) ?? null;
  } catch {
    return null;
  }
}
