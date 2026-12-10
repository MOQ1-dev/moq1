// The rules for switching from the twin to a real device, with no DOM in them so they are easy to
// test: whether this page can use Web Bluetooth at all (and if not, why), and what the app does
// when the real device does not work out (it goes back to the twin, and says so).

import type { TransportState } from "./transport/types";

/** Why the real-device control is, or is not, offered:
 *  - `yes`: the browser has Web Bluetooth and the page is a secure context;
 *  - `insecure`: the page is not served over https or from localhost (browsers hide Web Bluetooth there);
 *  - `no-bluetooth`: this browser has no Web Bluetooth (firefox, safari, most embedded views). */
export type RealSupport = "yes" | "insecure" | "no-bluetooth";

export interface SupportEnv {
  /** `navigator.bluetooth`, whatever it is (or nothing). */
  bluetooth: unknown;
  /** `window.isSecureContext`. */
  secure: boolean | undefined;
}

export function realSupport(env: SupportEnv): RealSupport {
  // An insecure page has no `navigator.bluetooth` either: the secure-context reason is the useful one.
  if (env.secure === false) return "insecure";
  const requestDevice = (env.bluetooth as { requestDevice?: unknown } | null | undefined)?.requestDevice;
  return typeof requestDevice === "function" ? "yes" : "no-bluetooth";
}

/** The support of the page this code runs in. */
export function pageRealSupport(): RealSupport {
  const nav = globalThis.navigator as { bluetooth?: unknown } | undefined;
  return realSupport({ bluetooth: nav?.bluetooth, secure: globalThis.isSecureContext });
}

/** Why the app went back to the twin:
 *  - `cancelled`: the browser's chooser was closed (a quiet note, not an error);
 *  - `failed`: the link could not be made (refused, out of range, the device lacked a service);
 *  - `lost`: the link was up, dropped, and the reconnect attempts gave up. */
export type FallbackReason = "cancelled" | "failed" | "lost";

export interface Fallback {
  reason: FallbackReason;
  /** The browser's own words for what went wrong, when it gave any (shown as data). */
  detail?: string;
}

/** What to do with a state change of the real transport: `null` while all is well or still being
 *  tried again, a fallback once the transport has given up. */
export function fallbackOf(state: TransportState, wasConnected: boolean): Fallback | null {
  if (state.status !== "failed") return null;
  if (state.failure === "cancelled" && !wasConnected) return { reason: "cancelled" };
  const detail = state.reason && state.reason.length > 0 ? state.reason : undefined;
  return { reason: wasConnected ? "lost" : "failed", ...(detail ? { detail } : {}) };
}
