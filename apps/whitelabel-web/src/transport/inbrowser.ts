// The simulated band with no server: a twin host (from @moq1/twin) that runs in this page, or in
// the parent page when the app is embedded. The transport only moves bytes between the app's
// session layer and the host, like the WebSocket transport does with the Python twin.
//
// The host may come from another window (the Playground owns it and the app runs in an iframe), so
// its typed arrays are not instances of this window's classes: every byte array that crosses the
// boundary, in or out, is copied into this realm.
//
// The transport never owns the host: it attaches listeners and detaches them again, and never
// starts or stops the host.

import { msg } from "../i18n";
import { BaseTransport } from "./base";
import { TransportError, type ConnectionInfo } from "./types";

/** The part of a twin host this transport uses. `TwinHost` from @moq1/twin satisfies it. */
export interface TwinHostLike {
  readonly deviceId: string;
  readonly twin: { readonly linkUp: boolean };
  write(charUuid: string, data: ArrayLike<number>): void;
  read(charUuid: string): ArrayLike<number>;
  addNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
  removeNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
  addLinkListener(fn: (up: boolean, reason: string) => void): void;
  removeLinkListener(fn: (up: boolean, reason: string) => void): void;
}

export interface InBrowserOptions {
  /** The host, or a function that makes or fetches it when the transport connects. */
  host: TwinHostLike | (() => Promise<TwinHostLike>);
}

type NotifyFn = (out: { charUuid: string; data: ArrayLike<number> }) => void;
type LinkFn = (up: boolean, reason: string) => void;

export class InBrowserTransport extends BaseTransport {
  readonly kind = "sim" as const;
  private host: TwinHostLike | null = null;
  private attached: { notify: NotifyFn; link: LinkFn } | null = null;
  private readonly subscribed = new Set<string>();
  private attempt = 0;
  /** Bumped by every connect() and disconnect(): a connect() that finds it changed has been superseded. */
  private token = 0;

  constructor(private readonly options: InBrowserOptions) {
    super();
  }

  async connect(): Promise<ConnectionInfo> {
    this.disconnect(); // detaches any earlier attachment and invalidates an earlier connect()
    const token = ++this.token;
    this.setState({ status: "connecting" });
    const superseded = () => new TransportError("unreachable", msg("err.disconnected"));
    let host: TwinHostLike;
    try {
      host = typeof this.options.host === "function" ? await this.options.host() : this.options.host;
    } catch (err) {
      if (token !== this.token) throw superseded(); // someone else owns the state now
      const failure = err instanceof TransportError ? err : new TransportError("twin", err instanceof Error ? err.message : String(err));
      this.setState({ status: "failed", failure: failure.code, reason: failure.message });
      throw failure;
    }
    // disconnect() or a newer connect() ran while the host was being made: attach nothing
    if (token !== this.token) throw superseded();
    this.host = host;
    this.ident = { deviceId: host.deviceId };
    const notify: NotifyFn = (out) => {
      if (this.attached?.notify !== notify) return;
      const char = out.charUuid.toLowerCase();
      if (!this.subscribed.has(char)) return;
      const bytes = Uint8Array.from(out.data);
      // like a real link, the bytes arrive after the write call has returned
      queueMicrotask(() => {
        if (this.attached?.notify === notify) this.emitNotify(out.charUuid, bytes);
      });
    };
    const link: LinkFn = (up, reason) => {
      // the host calls this from inside its pump: report in a later task, like a real link, so the
      // session never writes back into the host while the host is still stepping
      queueMicrotask(() => {
        if (this.attached?.link !== link) return;
        if (up) {
          this.attempt = 0;
          this.setState({ status: "connected" });
          this.setLink(true);
        } else {
          this.attempt += 1;
          this.setLink(false, reason || undefined);
          this.setState({ status: "reconnecting", attempt: this.attempt, reason: reason || undefined });
        }
      });
    };
    this.attached = { notify, link };
    host.addNotifyListener(notify);
    host.addLinkListener(link);
    if (host.twin.linkUp) {
      this.setState({ status: "connected" });
      this.setLink(true);
    } else {
      this.attempt = 1;
      this.setState({ status: "reconnecting", attempt: 1 });
    }
    return { kind: "sim", name: host.deviceId };
  }

  /** Detach from the host. The host keeps running: it is not ours to stop. */
  disconnect(): void {
    const host = this.host;
    const attached = this.attached;
    const wasConnecting = this.current.status === "connecting";
    this.token += 1;
    this.host = null;
    this.attached = null;
    if (host && attached) {
      host.removeNotifyListener(attached.notify);
      host.removeLinkListener(attached.link);
    }
    if ((host && attached) || wasConnecting) {
      this.attempt = 0;
      this.setState({ status: "disconnected" });
      this.setLink(false, "disconnected");
    }
  }

  async write(charUuid: string, bytes: Uint8Array): Promise<void> {
    const host = this.upHost();
    try {
      host.write(charUuid, Uint8Array.from(bytes));
    } catch (err) {
      throw new TransportError("gatt", err instanceof Error ? err.message : String(err));
    }
  }

  async read(charUuid: string): Promise<Uint8Array> {
    const host = this.upHost();
    try {
      return Uint8Array.from(host.read(charUuid));
    } catch (err) {
      throw new TransportError("gatt", err instanceof Error ? err.message : String(err));
    }
  }

  async subscribe(charUuid: string): Promise<void> {
    this.subscribed.add(charUuid.toLowerCase());
  }

  private upHost(): TwinHostLike {
    if (!this.host || !this.linkUp || !this.host.twin.linkUp) {
      throw new TransportError("unreachable", msg("err.twinLinkDown"));
    }
    return this.host;
  }
}
