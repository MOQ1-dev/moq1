// The one interface between the app and a band, real or simulated. A transport only moves
// bytes: it knows characteristic UUIDs (given by the caller, taken from the SDK) and nothing
// about commands.

import { translate, type Message } from "../i18n";

export type TransportKind = "sim" | "ble";

export type LinkStatus = "idle" | "connecting" | "connected" | "reconnecting" | "disconnected" | "failed";

export type FailureCode =
  | "unsupported" // no Web Bluetooth in this browser
  | "denied" // permission refused or blocked
  | "cancelled" // the chooser was closed, or no device was found
  | "unreachable" // the simulated band (twin) cannot be reached
  | "twin" // the in-browser twin could not be made, or the embedding page gave none
  | "gatt" // the real band refused or dropped a GATT operation
  | "unknown";

export class TransportError extends Error {
  /** Set when the app worded the error itself: shown in the current language. */
  readonly text?: Message;

  constructor(
    readonly code: FailureCode,
    message: string | Message,
  ) {
    super(typeof message === "string" ? message : translate("en", message.key, message.params));
    this.name = "TransportError";
    if (typeof message !== "string") this.text = message;
  }
}

export interface TransportState {
  status: LinkStatus;
  /** Reconnect attempt number while `reconnecting` (1 for the first retry), else 0. */
  attempt: number;
  reason?: string;
  failure?: FailureCode;
}

export interface TransportIdentity {
  /** Device id the twin says it runs (simulated transport only). */
  deviceId?: string;
  /** Advertised or GAP name (real transport). */
  name?: string;
  /** Hardware revision text, when the app has read it. */
  hardwareRevision?: string;
  /** Platform whose scan filter found the device (real transport). */
  platform?: string;
  /** Category ("band", "ring") the advertisement named, when the browser let the app see one
   *  (real transport). Only a hint for the "which device is this?" step. */
  category?: string;
}

export interface ConnectionInfo {
  kind: TransportKind;
  name?: string;
}

export type NotifyHandler = (charUuid: string, bytes: Uint8Array) => void;
export type LinkHandler = (up: boolean, reason?: string) => void;
export type StateHandler = (state: TransportState) => void;
export type Unsub = () => void;

export interface Transport {
  readonly kind: TransportKind;
  /** Open the link. Rejects with a TransportError (code says why). */
  connect(): Promise<ConnectionInfo>;
  /** Close the link and stop reconnecting. */
  disconnect(): void;
  write(charUuid: string, bytes: Uint8Array): Promise<void>;
  read(charUuid: string): Promise<Uint8Array>;
  /** Start notifications of a characteristic. Remembered: re-applied after a reconnect. */
  subscribe(charUuid: string): Promise<void>;
  onNotify(cb: NotifyHandler): Unsub;
  /** `up=false` when the link is lost, `up=true` once it is back with subscriptions restored. */
  onLink(cb: LinkHandler): Unsub;
  /** Every status change, for the UI (connecting, reconnecting with attempt count, ...). */
  onState(cb: StateHandler): Unsub;
  identity(): TransportIdentity;
  state(): TransportState;
}
