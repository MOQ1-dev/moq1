// The one place that owns the codec and the transport. It
// - subscribes to every notify characteristic of the spec and decodes every packet,
// - reassembles big-data chunks and assembles multi-packet answers,
// - routes an answer to the request waiting for it (by command name) and everything else to events,
// - sends one request at a time (the spec says a second command before the first answer fails),
// - tracks the conditions the UI warns about (low battery, band not worn),
// - repeats the start-up reads after a reconnect.

import type { Assembled, Assembler, Codec, Decoded, ErrorAnswer, FieldValues, Reassembler } from "@moq1/sdk";
import { Emitter, type Unsubscribe } from "./emitter";
import { AppError } from "./errors";
import { CMD, LIVE_ERROR } from "./names";
import { batteryOf, clockValues, liveOf, type BatteryReading } from "./readings";
import type { Transport } from "./transport";

/** Battery level at or below which the UI shows a low-battery banner. */
export const LOW_BATTERY_PERCENT = 15;

export interface Conditions {
  battery?: BatteryReading;
  lowBattery: boolean;
  notWorn: boolean;
}

export interface DeviceTexts {
  firmware?: string;
  hardware?: string;
}

interface Events {
  packet: Decoded;
  /** Device-initiated notifications (the spec's `notifications`). */
  report: Decoded;
  /** Answers of stream commands (live measurements). */
  stream: Decoded;
  conditions: Conditions;
  info: DeviceTexts;
  link: { up: boolean; reason?: string };
  warning: string;
  /** An answer with the spec's error flag set on its command byte (never decoded). */
  errorAnswer: ErrorAnswer;
}

export class RequestTimeout extends AppError {
  constructor(command: string, ms: number) {
    super("err.noAnswer", { command, ms });
    this.name = "RequestTimeout";
  }
}

type Answer = { decoded: Decoded } | { assembled: Assembled };

interface Pending {
  command: string;
  asm?: Assembler;
  resolve: (a: Answer) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  promise: Promise<Answer>;
}

export interface RequestOptions {
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 4000;
const ASSEMBLED_TIMEOUT_MS = 10000;

export class Session {
  private readonly events = new Emitter<Events>();
  private readonly unsubs: Unsubscribe[] = [];
  private readonly reassemblers = new Map<string, Reassembler>();
  private chain: Promise<unknown> = Promise.resolve();
  private pending: Pending | null = null;
  private current: Conditions = { lowBattery: false, notWorn: false };
  private texts: DeviceTexts = {};
  private supportFieldsValue: FieldValues | undefined;
  private closed = false;
  private linkUp = true;

  constructor(
    readonly transport: Transport,
    readonly codec: Codec,
  ) {}

  on<K extends keyof Events>(event: K, handler: (value: Events[K]) => void): Unsubscribe {
    return this.events.on(event, handler);
  }

  /** False from the moment the link drops until the session has set itself up again. */
  isLinkUp(): boolean {
    return this.linkUp;
  }

  conditions(): Conditions {
    return { ...this.current };
  }

  deviceTexts(): DeviceTexts {
    return { ...this.texts };
  }

  /** The decoded answer to the start-up set_time (it lists which features the device has), or
   *  undefined when the device has not answered it (yet). */
  supportFields(): FieldValues | undefined {
    return this.supportFieldsValue;
  }

  /** Subscribe to the spec's notify characteristics and run the start-up reads. */
  async start(): Promise<void> {
    this.unsubs.push(
      this.transport.onNotify((char, bytes) => this.onNotify(char, bytes)),
      this.transport.onLink((up, reason) => this.onLink(up, reason)),
    );
    for (const framing of Object.values(this.codec.framings)) {
      if (!framing.notifyRef) continue;
      await this.transport.subscribe(this.codec.notifyCharacteristic(framing).uuid);
    }
    await this.init();
  }

  dispose(): void {
    this.closed = true;
    for (const off of this.unsubs.splice(0)) off();
    this.failPending(new AppError("err.sessionClosed"));
    this.events.clear();
  }

  /** Send a command and wait for its single answer. Resolves to `undefined` for commands that
   *  have no answer, or whose answers stream in (they arrive as `stream` events). */
  async request(name: string, values: FieldValues = {}, options: RequestOptions = {}): Promise<Decoded | undefined> {
    const answer = await this.enqueue(() => this.exec(name, values, false, options));
    return answer && "decoded" in answer ? answer.decoded : undefined;
  }

  /** Send a command whose answer is several packets and wait for all of them. */
  async requestAssembled(name: string, values: FieldValues = {}, options: RequestOptions = {}): Promise<Assembled> {
    const answer = await this.enqueue(() => this.exec(name, values, true, options));
    if (!answer || !("assembled" in answer)) throw new AppError("err.notMultiPacket", { command: name });
    return answer.assembled;
  }

  // --- start-up

  private async init(): Promise<void> {
    const has = (name: string) => this.codec.commands.has(name);
    const steps: [string, FieldValues][] = [
      [CMD.setTime, clockValues(new Date())],
      [CMD.battery, {}],
      [CMD.firmware, {}],
      [CMD.hardware, {}],
    ];
    for (const [name, values] of steps) {
      if (!has(name)) continue;
      try {
        const d = await this.request(name, values);
        if (d && name === CMD.setTime) this.supportFieldsValue = d.fields;
        if (d && name === CMD.firmware) this.setTexts({ firmware: String(d.fields.version ?? "") });
        if (d && name === CMD.hardware) this.setTexts({ hardware: String(d.fields.version ?? "") });
      } catch (err) {
        this.events.emit("warning", `${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private setTexts(patch: DeviceTexts): void {
    this.texts = { ...this.texts, ...patch };
    this.events.emit("info", this.deviceTexts());
  }

  // --- requests

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async exec(name: string, values: FieldValues, assembled: boolean, options: RequestOptions): Promise<Answer | undefined> {
    if (this.closed) throw new AppError("err.sessionClosed");
    const codec = this.codec;
    const cmd = codec.command(name);
    const timeoutMs = options.timeoutMs ?? (assembled ? ASSEMBLED_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
    if (cmd.transport === "gatt-read") {
      const bytes = await this.withTimeout(name, timeoutMs, this.transport.read(codec.characteristicOf(name).uuid));
      return { decoded: codec.decodeRead(name, bytes) };
    }
    const packet = codec.encodeRequest(name, values);
    const writeChar = codec.writeCharacteristic(codec.framingOf(name)).uuid;
    const response = cmd.response ?? {};
    if (response.none || response.stream || (!response.fields && !response.packets)) {
      await this.transport.write(writeChar, packet);
      return undefined;
    }
    const pending = this.openPending(name, assembled ? codec.assembler(name) : undefined, timeoutMs);
    try {
      await this.transport.write(writeChar, packet);
    } catch (err) {
      this.closePending(pending, err instanceof Error ? err : new Error(String(err)));
      throw err;
    }
    return pending.promise;
  }

  private withTimeout<T>(name: string, ms: number, work: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new RequestTimeout(name, ms)), ms);
      work.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }

  private openPending(command: string, asm: Assembler | undefined, ms: number): Pending {
    let resolve!: Pending["resolve"];
    let reject!: Pending["reject"];
    const promise = new Promise<Answer>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => undefined); // the caller handles it; this only avoids an "unhandled" report
    const pending: Pending = {
      command,
      asm,
      resolve,
      reject,
      promise,
      timer: setTimeout(() => this.closePending(pending, new RequestTimeout(command, ms)), ms),
    };
    this.pending = pending;
    return pending;
  }

  private closePending(pending: Pending, error?: Error, answer?: Answer): void {
    clearTimeout(pending.timer);
    if (this.pending === pending) this.pending = null;
    if (error) pending.reject(error);
    else if (answer) pending.resolve(answer);
  }

  private failPending(error: Error): void {
    if (this.pending) this.closePending(this.pending, error);
  }

  // --- notifications

  private onLink(up: boolean, reason?: string): void {
    if (!up) {
      this.linkUp = false;
      this.failPending(reason ? new AppError("err.linkLostReason", { reason }) : new AppError("err.linkLost"));
      this.reassemblers.clear();
      this.clearStale();
      this.events.emit("link", { up, reason });
      return;
    }
    // Back again: the start-up reads give a fresh battery level and set the clock, then tell the
    // modules (they restart whatever they had running).
    this.clearStale();
    void this.init().finally(() => {
      this.linkUp = true;
      if (!this.closed) this.events.emit("link", { up: true });
    });
  }

  /** A condition learned from a live reading (band not worn) says nothing once the link is
   *  gone or has just come back: forget it. The last battery level stays until a new one comes. */
  private clearStale(): void {
    if (!this.current.notWorn) return;
    this.current = { ...this.current, notWorn: false };
    this.events.emit("conditions", this.conditions());
  }

  private onNotify(char: string, bytes: Uint8Array): void {
    const framing = this.codec.framingForNotify(char);
    if (!framing) return;
    let messages: Uint8Array[];
    if (framing.kind === "length-prefixed") {
      let reassembler = this.reassemblers.get(framing.name);
      if (!reassembler) {
        reassembler = this.codec.reassembler(framing.name);
        this.reassemblers.set(framing.name, reassembler);
      }
      try {
        messages = reassembler.feed(bytes);
      } catch (err) {
        this.reassemblers.delete(framing.name);
        this.events.emit("warning", `dropped a damaged big-data message: ${String(err)}`);
        return;
      }
    } else {
      messages = [bytes];
    }
    for (const message of messages) this.onMessage(char, message);
  }

  private onMessage(char: string, message: Uint8Array): void {
    const flagged = this.codec.errorAnswer(message, { char });
    if (flagged) {
      // The spec's error flag on a command byte: the packet is not a normal answer, so it is
      // never decoded. It is a warning and an event; what to do about it is up to the listener.
      this.events.emit("warning", `error answer to ${flagged.command ?? `command id ${flagged.id}`}`);
      this.events.emit("errorAnswer", flagged);
      return;
    }
    let d: Decoded;
    try {
      d = this.codec.decode(message, { char });
    } catch (err) {
      this.events.emit("warning", `ignored an undecodable packet: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    this.track(d);
    this.events.emit("packet", d);
    const pending = this.pending;
    if (pending && pending.command === d.command) {
      if (pending.asm) {
        try {
          if (pending.asm.feed(message)) this.closePending(pending, undefined, { assembled: pending.asm.result() });
        } catch (err) {
          this.closePending(pending, err instanceof Error ? err : new Error(String(err)));
        }
      } else {
        this.closePending(pending, undefined, { decoded: d });
      }
      return;
    }
    if (this.codec.notifications.has(d.command)) this.events.emit("report", d);
    else if (this.codec.command(d.command).response?.stream) this.events.emit("stream", d);
    else this.events.emit("warning", `unexpected ${d.command} packet`);
  }

  /** Update the conditions the UI warns about from any packet. */
  private track(d: Decoded): void {
    const next: Conditions = { ...this.current };
    const battery = batteryOf(d);
    if (battery) {
      next.battery = battery;
      next.lowBattery = battery.level <= LOW_BATTERY_PERCENT;
    }
    const live = liveOf(d);
    if (live) next.notWorn = live.error === LIVE_ERROR.notWorn;
    if (
      next.lowBattery !== this.current.lowBattery ||
      next.notWorn !== this.current.notWorn ||
      next.battery?.level !== this.current.battery?.level ||
      next.battery?.charging !== this.current.battery?.charging
    ) {
      this.current = next;
      this.events.emit("conditions", this.conditions());
    }
  }
}
