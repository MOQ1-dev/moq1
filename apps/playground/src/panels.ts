// The contract of the page's lazy side panels opened from the top bar or the device view: device
// controls ([C], controls.ts), the tap game ([G], game.ts) and the capability list ("what this
// device can do", matrix.ts). Each is its own chunk, loaded the first time it opens, closed on load
// so the demo path never sees it. Types only: this file adds no code to the page shell.

import type { Lang } from "./lang.ts";
import type { Session } from "./session.ts";

export interface PanelContext {
  lang: Lang;
  deviceId: string;
  /** The page's twin session now, or null while it starts or switches device. */
  session(): Session | null;
  /** Whether a real unit is connected in the [R] panel right now (taps may come from it). */
  realConnected(): boolean;
  /** The panel's close button: the page switches the panel off and puts focus back on its toggle. */
  onClose(): void;
}

export interface PanelHandle {
  setLang(lang: Lang): void;
  /** The device menu changed. The page calls this after the new session started (session() is new). */
  setDevice(deviceId: string): void;
  dispose(): void;
}

/** Where a button report came from: the page's twin (through the app's client) or a real unit ([R]). */
export type PressSource = "twin" | "real";

export interface GameHandle extends PanelHandle {
  /** A `device_report` `button_event` the app's client decoded; `event` is the field's enum name. */
  press(event: string, source: PressSource): void;
}
