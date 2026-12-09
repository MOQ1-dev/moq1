// Test helpers. Packets are built with the MOQ1 SDK codec from the spec, never by hand.

import { bytesToHex, createDeviceCodec, hexToBytes } from "@moq1/sdk";
import type { BandSocket } from "../src/band/band";

export const codec = createDeviceCodec("band-qc-01");
export const NOTIFY = codec.characteristic("uart.notify").uuid;
export const WRITE = codec.characteristic("uart.write").uuid;

export class FakeSocket implements BandSocket {
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: { op: string; char?: string; hex?: string }[] = [];

  send(data: string): void {
    this.sent.push(JSON.parse(data) as { op: string; char?: string; hex?: string });
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.({});
  }

  // --- the twin's side
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  /** The twin dropped the link: it says so, then closes. */
  drop(): void {
    this.say({ op: "link", up: false, reason: "disconnect" });
    this.readyState = 3;
    this.onclose?.({});
  }
  say(msg: object): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  notifyBytes(bytes: Uint8Array): void {
    this.say({ op: "notify", char: NOTIFY, hex: bytesToHex(bytes) });
  }
  heartRate(value: number, errorCode: "ok" | "not_worn" | "temporary_error" = "ok"): void {
    this.notifyBytes(
      codec.encodeResponse("realtime_start", { data_type: "heart_rate", error_code: errorCode, value }),
    );
  }
  batteryAnswer(level: number, charging = false): void {
    this.notifyBytes(codec.encodeResponse("battery", { level, charging }));
  }
  batteryReport(level: number, charging = false): void {
    this.notifyBytes(codec.encodeResponse("device_report", { level, charging }, "battery"));
  }

  /** Commands written to the band so far, decoded back with the codec. */
  commands(): { command: string; fields: Record<string, unknown> }[] {
    return this.sent
      .filter((m) => m.op === "write" && m.hex)
      .map((m) => {
        const d = codec.decode(hexToBytes(m.hex as string), { char: "uart.write" });
        return { command: d.command, fields: d.fields };
      });
  }
  names(): string[] {
    return this.commands().map((c) => c.command);
  }
}

/** A socket factory that remembers every socket it made. */
export function socketFactory(): { make: (url: string) => BandSocket; sockets: FakeSocket[] } {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    make: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
  };
}

/** Open a fresh socket the way the twin does: link up, subscribed, battery answered. */
export function bringUp(socket: FakeSocket, battery = 80): void {
  socket.open();
  socket.say({ op: "link", up: true, reason: "" });
  socket.say({ op: "subscribed", char: NOTIFY });
  socket.batteryAnswer(battery);
}
