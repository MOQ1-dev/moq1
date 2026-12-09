// @moq1/twin: the MOQ1 device twin in TypeScript. It runs the same specs as the Python twin and
// produces the same bytes; see README.md for how that is proven.

import { deviceSpec, type DeviceId } from "@moq1/sdk";
import { Twin, type Outgoing } from "./engine";
import { TwinHost } from "./host";
import { DeviceState } from "./state";

export * from "./codec-ext";
export * from "./engine";
export * from "./faults";
export * from "./host";
export * from "./packetlog";
export * from "./py";
export * from "./recordings";
export * from "./state";
export * from "./time";

export type { Outgoing };

export interface CreateTwinHostOptions {
  /** Seed of the generated history and of the fault link. Default 0, like `moq1 twin`. */
  seed?: number;
  /** The host's wall-clock time as naive milliseconds (the UTC fields are the wall-clock
   *  fields). Default: the local time of this machine. */
  hostNow?: () => number;
  /** Recordings by name: the JSONL text of each (the Python twin reads them from the device's
   *  `recordings` folder). */
  recordings?: Record<string, string>;
  /** Seconds on a clock that only goes forward. Default performance.now() / 1000. */
  monotonic?: () => number;
}

/** A twin host for a device of the registry: the merged spec from the SDK, a seeded device state
 *  and the host around them. Nothing is started; call `host.start()` or `host.pump()`. */
export function createTwinHost(deviceId: DeviceId | string, opts: CreateTwinHostOptions = {}): TwinHost {
  const seed = opts.seed ?? 0;
  const spec = deviceSpec(deviceId as DeviceId);
  if (spec === undefined) throw new Error(`no device ${JSON.stringify(deviceId)} in the SDK registry`);
  const state = DeviceState.seeded(seed, 7, opts.hostNow);
  const twin = new Twin(spec, { state, monotonic: opts.monotonic });
  return new TwinHost(twin, { seed, recordings: opts.recordings, monotonic: opts.monotonic });
}
