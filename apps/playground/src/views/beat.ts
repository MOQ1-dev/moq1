/** Seconds per beat for a heart rate, with the rate kept in a sane drawing range. */
export function beatPeriod(bpm: number): number {
  const clamped = Math.min(240, Math.max(20, bpm));
  return 60 / clamped;
}

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/**
 * One heartbeat as a brightness curve. `phase` is the position inside a beat (0..1, wraps).
 * Sharp rise to 1 at phase 0.08, quick decay, and a small second bump (the "lub-dub").
 * Always in [0, 1], and about 0 at the start and the end so it loops without a jump.
 */
export function beat(phase: number): number {
  const p = phase - Math.floor(phase);
  const main = p < 0.08 ? smoothstep(p / 0.08) : Math.exp(-(p - 0.08) / 0.1);
  const second = 0.35 * Math.exp(-(((p - 0.34) / 0.05) ** 2));
  return Math.min(1, Math.max(0, main + second));
}

/**
 * LED brightness (0..1) at time `t` seconds. With reduced motion the flash becomes a gentle
 * swell in a narrow band, so the rhythm is still readable without a hard strobe.
 */
export function ledBrightness(t: number, bpm: number, reducedMotion: boolean): number {
  const phase = (t / beatPeriod(bpm)) % 1;
  const b = beat(phase);
  return reducedMotion ? 0.5 + 0.25 * b : 0.12 + 0.88 * b;
}
