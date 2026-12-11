// The shared twin of one device: one TwinHost that both halves of the page use. This file is loaded
// on demand (it pulls in the twin, the SDK and the recordings), so the page shell shows first.

import { deviceSpec, type Confidence, type DeviceId } from "@moq1/sdk";

// The real-band chunk (realband.ts) takes the SDK from here. Since two lazy chunks share it, the
// bundler puts the SDK in a chunk of its own (`registry-*`), which scripts/check-size.mjs counts
// with the twin chunk; it still loads with the twin, before anything else needs it.
export { createCodec, deviceSpec, measuresFor, platformOf, requestDeviceOptions } from "@moq1/sdk";
import { createTwinHost, type TwinHost } from "@moq1/twin";
import { startAppLink, type AppLink } from "./applink.ts";
import { confidenceLookup } from "./confidence.ts";

/** What the page puts at `window.moq1Playground`: the shared twin (the e2e tests and a white-label app
 *  opened with `?twin=parent` in a frame of this page find it there). */
export interface PlaygroundHandle {
  host: TwinHost;
  deviceId: string;
}

export interface Session extends PlaygroundHandle {
  /** The lowest spec confidence of a command's fields (null when the packet matched no command). */
  confidenceOf: (command: string | null) => Confidence | null;
  /** The app config preview's link to the twin over the spec's bytes (see applink.ts). */
  appLink: AppLink;
  /** Stop the preview's link and the tick loop. The host is not used after this. */
  dispose(): void;
}

/** Recording texts of every device, loaded one file at a time on demand. */
const RECORDING_LOADERS = import.meta.glob("../../../devices/*/*/recordings/*.jsonl", {
  query: "?raw",
  import: "default",
});

export async function loadRecordings(deviceId: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const marker = `/${deviceId}/recordings/`;
  await Promise.all(
    Object.entries(RECORDING_LOADERS).map(async ([path, load]) => {
      const at = path.indexOf(marker);
      if (at < 0) return;
      const name = path.slice(at + marker.length).replace(/\.jsonl$/, "");
      out[name] = (await load()) as string;
    }),
  );
  return out;
}

/**
 * Create and start the twin of `deviceId`: seed 1, the device's recordings, and the "resting"
 * recording looped when the device has one (what `moq1 demo` does).
 */
export async function createSession(deviceId: string): Promise<Session> {
  const recordings = await loadRecordings(deviceId);
  const host = createTwinHost(deviceId, { seed: 1, recordings });
  host.start();
  if ("resting" in recordings) host.play("resting", 1, true);
  // the app config preview connects at once, as an app does when it finds its band
  const appLink = startAppLink(host, deviceId);
  return {
    host,
    deviceId,
    confidenceOf: confidenceLookup(deviceSpec(deviceId as DeviceId)),
    appLink,
    dispose: () => {
      appLink.stop();
      host.stop();
    },
  };
}
