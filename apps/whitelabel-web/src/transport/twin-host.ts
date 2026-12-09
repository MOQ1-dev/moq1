// The app's own in-browser twin (`?twin=browser` and the hosted build). The twin code is a lazy
// chunk: a page that talks to the Python twin or to a real band never downloads it.
//
// The recordings of every device in the repo are found at build time (`import.meta.glob`, as raw
// text, loaded lazily per file) and only the chosen device's files are fetched. The host is made
// once per page and shared by every transport that asks for it, so switching between the
// simulated and the real band never leaves a second host ticking.

import type { DeviceId } from "@moq1/sdk";
import { msg } from "../i18n";
import type { TwinHostLike } from "./inbrowser";
import { TransportError } from "./types";

/** Repo-root relative: devices/<category>/<id>/recordings/<name>.jsonl, read as text. */
const RECORDING_FILES = import.meta.glob("../../../../devices/*/*/recordings/*.jsonl", {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

const RECORDING_PATH = /devices\/[^/]+\/([^/]+)\/recordings\/([^/]+)\.jsonl$/;

/** Loaders of the recordings of one device, by recording name. */
export function recordingLoaders(deviceId: string, files: Record<string, () => Promise<string>> = RECORDING_FILES): Record<string, () => Promise<string>> {
  const out: Record<string, () => Promise<string>> = {};
  for (const [file, load] of Object.entries(files)) {
    const m = RECORDING_PATH.exec(file);
    if (m && m[1] === deviceId) out[m[2] as string] = load;
  }
  return out;
}

/** The recording played, looped, from the start: what `moq1 demo` does. */
export const IDLE_RECORDING = "resting";

let own: { deviceId: string; host: Promise<TwinHostLike> } | null = null;

async function makeHost(deviceId: DeviceId): Promise<TwinHostLike> {
  try {
    const { createTwinHost } = await import("@moq1/twin");
    const loaders = recordingLoaders(deviceId);
    const recordings: Record<string, string> = {};
    for (const [name, load] of Object.entries(loaders)) recordings[name] = await load();
    const host = createTwinHost(deviceId, { seed: 1, recordings });
    host.start();
    if (IDLE_RECORDING in recordings) host.play(IDLE_RECORDING, 1.0, true);
    return host;
  } catch (err) {
    throw new TransportError("twin", msg("err.twinStartFailed", { error: err instanceof Error ? err.message : String(err) }));
  }
}

/** This page's own twin for a device (made on the first call). */
export function ownHost(deviceId: DeviceId): Promise<TwinHostLike> {
  if (own && own.deviceId === deviceId) return own.host;
  // a host of another device is ours (this function made it), so it is ours to stop
  void own?.host.then((old) => (old as { stop?: () => void }).stop?.(), () => undefined);
  const host = makeHost(deviceId);
  own = { deviceId, host };
  host.catch(() => {
    if (own?.host === host) own = null; // a failed start can be tried again
  });
  return host;
}
