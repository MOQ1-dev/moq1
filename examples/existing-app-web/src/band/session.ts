// Collects heart-rate readings while a band workout is running and reduces them to what the app
// stores: minutes and an average. Pure logic, no device or storage code.

export interface FinishedSession {
  minutes: number;
  /** Mean of the readings, rounded to a whole bpm, or null when no reading arrived. */
  avgBpm: number | null;
  /** How many readings the average is based on. */
  samples: number;
}

export class WorkoutSession {
  private readonly bpms: number[] = [];
  private lastAt: string | null = null;

  constructor(
    private readonly startedAt: Date,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Add a reading. The band repeats its last value; a reading with the same timestamp is one
   *  sample, so the average is not weighted by how often a packet is repeated. */
  add(bpm: number, at: string | null): void {
    if (!Number.isFinite(bpm) || bpm <= 0 || bpm > 255) return;
    if (at !== null && at === this.lastAt) return;
    this.lastAt = at;
    this.bpms.push(bpm);
  }

  get samples(): number {
    return this.bpms.length;
  }

  finish(): FinishedSession {
    const ms = this.now().getTime() - this.startedAt.getTime();
    const minutes = Math.max(1, Math.round(ms / 60_000));
    const avgBpm = this.bpms.length === 0 ? null : Math.round(this.bpms.reduce((a, b) => a + b, 0) / this.bpms.length);
    return { minutes, avgBpm, samples: this.bpms.length };
  }
}
