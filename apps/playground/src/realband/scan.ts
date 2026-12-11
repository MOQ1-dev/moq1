// What the real-band panel asks the browser for, all from the device spec through the SDK (taken from
// the twin chunk, see session.ts): the scan options and which service holds a characteristic.

import type { DeviceId } from "@moq1/sdk";
import { deviceSpec, platformOf, requestDeviceOptions } from "../session.ts";
import type { RequestOptions } from "./link.ts";

/** Which service of the device's spec holds a characteristic. */
export function serviceLookup(deviceId: DeviceId): (charUuid: string) => string | undefined {
  const map = new Map<string, string>();
  for (const svc of deviceSpec(deviceId).gatt.services) {
    for (const ch of svc.characteristics) map.set(ch.uuid.toLowerCase(), svc.uuid.toLowerCase());
  }
  return (uuid) => map.get(uuid.toLowerCase());
}

/** The spec's scan filter, or every nearby device with all the spec's services declared up front
 *  (the "list every nearby device" box, for when the filter finds nothing on a real band). */
export function scanOptions(deviceId: DeviceId, everyDevice: boolean): RequestOptions {
  const base = requestDeviceOptions(platformOf(deviceId));
  if (!everyDevice) return base;
  const services = new Set<string>(base.optionalServices);
  for (const f of base.filters) if ("services" in f) for (const s of f.services) services.add(s);
  for (const svc of deviceSpec(deviceId).gatt.services) services.add(svc.uuid.toLowerCase());
  return { acceptAllDevices: true, optionalServices: [...services] };
}
