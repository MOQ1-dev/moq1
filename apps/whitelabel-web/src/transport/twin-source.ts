// Which twin the simulated band talks to. Three sources:
//
//   parent     ?twin=parent       the page that embeds the app owns the twin (window.parent.moq1Playground)
//   browser    ?twin=browser      the app creates its own twin in this page; also the default of the
//              or the hosted build (VITE_TWIN=browser)
//   websocket  (nothing)          the Python twin over the dev server's /twin proxy (local development)
//
// Pure rules live here; making a host (a lazy chunk) is in twin-host.ts.

import { DEVICES, DEVICE_IDS, type DeviceId } from "@moq1/sdk";
import { msg } from "../i18n";
import type { TwinHostLike } from "./inbrowser";
import { TransportError } from "./types";

export type TwinSource = { kind: "websocket" } | { kind: "parent" } | { kind: "browser"; deviceId: DeviceId };

/** What the embedding page puts on its window before it loads the app. */
export interface PlaygroundHandle {
  host: TwinHostLike;
  deviceId?: string;
}

/** The device an in-browser twin should simulate: `?device=` if it is in the SDK registry, else the
 *  first band of the registry, else the first device. */
export function deviceFromSearch(search: string): DeviceId {
  const asked = new URLSearchParams(search).get("device");
  const known = DEVICE_IDS.find((id) => id === asked);
  if (known) return known;
  return DEVICE_IDS.find((id) => DEVICES[id].category === "band") ?? (DEVICE_IDS[0] as DeviceId);
}

/** Choose the source from the address (`?twin=`) and the build (`VITE_TWIN`). */
export function twinSourceOf(search: string, build: string | undefined): TwinSource {
  const asked = new URLSearchParams(search).get("twin");
  if (asked === "parent") return { kind: "parent" };
  if (asked === "browser" || build === "browser") return { kind: "browser", deviceId: deviceFromSearch(search) };
  return { kind: "websocket" };
}

/** `?embed=1`: the app runs inside another page, which owns the band source and the device. */
export function isEmbedded(search: string): boolean {
  return new URLSearchParams(search).get("embed") === "1";
}

function isHostLike(value: unknown): value is TwinHostLike {
  if (typeof value !== "object" || value === null) return false;
  const host = value as Record<string, unknown>;
  return (
    typeof host.deviceId === "string" &&
    typeof host.write === "function" &&
    typeof host.read === "function" &&
    typeof host.addNotifyListener === "function" &&
    typeof host.removeNotifyListener === "function" &&
    typeof host.addLinkListener === "function" &&
    typeof host.removeLinkListener === "function" &&
    typeof host.twin === "object" &&
    host.twin !== null
  );
}

/** The host the embedding page published, or a translated failure. Never falls back to another source. */
export function parentHost(win: { parent?: unknown } = globalThis as { parent?: unknown }): TwinHostLike {
  let handle: unknown;
  try {
    const parent = win.parent as { moq1Playground?: unknown } | null | undefined;
    if (parent && parent !== (win as unknown)) handle = parent.moq1Playground;
  } catch {
    handle = undefined; // another origin: the property cannot be read
  }
  const host = (handle as Partial<PlaygroundHandle> | undefined)?.host;
  if (!isHostLike(host)) throw new TransportError("twin", msg("err.twinParentMissing"));
  return host;
}
