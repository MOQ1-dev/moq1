// Shared plumbing of the two transports: listeners, the status, and the "link up/down" edge.

import { Emitter } from "../emitter";
import type {
  ConnectionInfo,
  LinkHandler,
  NotifyHandler,
  StateHandler,
  Transport,
  TransportIdentity,
  TransportKind,
  TransportState,
  Unsub,
} from "./types";

interface Events {
  notify: { char: string; bytes: Uint8Array };
  link: { up: boolean; reason?: string };
  state: TransportState;
}

export abstract class BaseTransport implements Transport {
  abstract readonly kind: TransportKind;
  protected readonly events = new Emitter<Events>();
  protected current: TransportState = { status: "idle", attempt: 0 };
  protected linkUp = false;
  protected ident: TransportIdentity = {};

  abstract connect(): Promise<ConnectionInfo>;
  abstract disconnect(): void;
  abstract write(charUuid: string, bytes: Uint8Array): Promise<void>;
  abstract read(charUuid: string): Promise<Uint8Array>;
  abstract subscribe(charUuid: string): Promise<void>;

  onNotify(cb: NotifyHandler): Unsub {
    return this.events.on("notify", (e) => cb(e.char, e.bytes));
  }

  onLink(cb: LinkHandler): Unsub {
    return this.events.on("link", (e) => cb(e.up, e.reason));
  }

  onState(cb: StateHandler): Unsub {
    return this.events.on("state", cb);
  }

  identity(): TransportIdentity {
    return { ...this.ident };
  }

  state(): TransportState {
    return { ...this.current };
  }

  protected setState(next: Partial<TransportState> & { status: TransportState["status"] }): void {
    this.current = { attempt: 0, ...next };
    this.events.emit("state", this.state());
  }

  /** Emit a link edge only when the state actually changes. */
  protected setLink(up: boolean, reason?: string): void {
    if (this.linkUp === up) return;
    this.linkUp = up;
    this.events.emit("link", { up, reason });
  }

  protected emitNotify(char: string, bytes: Uint8Array): void {
    this.events.emit("notify", { char, bytes });
  }
}
