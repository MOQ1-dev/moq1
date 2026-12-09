// The part of the Playground contract the app depends on, in a few lines: one shared TwinHost,
// started, published on window.moq1Playground before the app is loaded in a same-origin iframe.

import { DEVICES, DEVICE_IDS } from "@moq1/sdk";
import { createTwinHost, type TwinHost } from "@moq1/twin";

declare global {
  interface Window {
    moq1Playground?: { host: TwinHost; deviceId: string };
    /** For the test to drive the host. */
    testHost?: TwinHost;
  }
}

const params = new URLSearchParams(location.search);
const asked = params.get("device");
const deviceId = DEVICE_IDS.find((id) => id === asked) ?? DEVICE_IDS.find((id) => DEVICES[id].category === "band") ?? DEVICE_IDS[0];

const host = createTwinHost(deviceId, { seed: 1 });
host.start();
window.moq1Playground = { host, deviceId };
window.testHost = host;

const frame = document.getElementById("app") as HTMLIFrameElement;
frame.src = `/app/?twin=parent&device=${deviceId}&lang=en&embed=1${params.has("brand") ? `&brand=${params.get("brand")}` : ""}`;
