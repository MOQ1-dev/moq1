// "What this device measures", worked out from the spec's measure catalogue: three groups, the ones
// the spec marks verified on real hardware, the ones still to be checked on the real device, and the
// ones this device does not have. Medical and sensitive measures (blood pressure, blood sugar,
// lipids, ECG, menstruation) are left out of every group unless the brand turned them on.

import { MEASURES, MEASURE_KEYS, type FieldValues, type Measure, type MeasureKey } from "@moq1/sdk";
import { supportOf } from "../measurements";

export interface MeasureGroups {
  /** The spec marks these verified on a real device. */
  verified: Measure[];
  /** On the device, to be checked on the real one (below verified). */
  unverified: Measure[];
  /** In the catalogue, not on this device. */
  absent: MeasureKey[];
}

/** Which catalogue keys are medical or sensitive, read from the catalogue's own tags (any device
 *  that has the measure says so). */
export function hiddenKeys(): Set<MeasureKey> {
  const out = new Set<MeasureKey>();
  for (const list of Object.values(MEASURES)) {
    for (const m of list) if (m.tags.medical || m.tags.sensitive) out.add(m.key);
  }
  return out;
}

export function groupMeasures(onDevice: readonly Measure[], setTime: FieldValues | undefined, options: { medical: boolean }): MeasureGroups {
  const hidden = options.medical ? new Set<MeasureKey>() : hiddenKeys();
  const present = onDevice.filter((m) => !hidden.has(m.key) && supportOf(m.supportFlag, setTime) !== false);
  const have = new Set(present.map((m) => m.key));
  return {
    verified: present.filter((m) => m.verified),
    unverified: present.filter((m) => !m.verified),
    absent: MEASURE_KEYS.filter((k) => !have.has(k) && !hidden.has(k)),
  };
}
