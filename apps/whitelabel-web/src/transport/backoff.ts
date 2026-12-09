// Reconnect delays: grow by a factor each attempt, never beyond a cap. No jitter on purpose, so
// the behaviour is easy to test and to reason about (there is one client per band).

export interface BackoffOptions {
  baseMs: number;
  factor: number;
  maxMs: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 600, factor: 2, maxMs: 8000 };

/** Delay before reconnect attempt `attempt` (1 for the first retry). */
export function backoffDelay(attempt: number, options: BackoffOptions = DEFAULT_BACKOFF): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(options.maxMs, options.baseMs * options.factor ** (n - 1));
}
