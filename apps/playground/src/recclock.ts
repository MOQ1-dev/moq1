// The recording position as text. One function for the "recording" live value and the recording
// status line, both drawn from the same snapshot in the same frame, so they always agree.

export interface RecordingPosition {
  name: string | null;
  position_s: number;
  duration_s: number;
}

/**
 * The position to show. The twin's snapshot stops at the end of the recording even when it loops
 * (it never wraps), so a looping recording would sit at "30:00/30:00" for ever. For a loop the page
 * works out the wrapped position itself from the raw elapsed recording time.
 */
export function shownPosition(r: { position_s: number; duration_s: number }, loop: boolean, elapsedS: number | null): number {
  if (!loop || elapsedS === null || !(r.duration_s > 0) || !Number.isFinite(elapsedS)) return r.position_s;
  return Math.max(0, elapsedS) % r.duration_s;
}

/** m:ss in whole seconds (rounded down, never negative), so the text keeps a steady width. */
export function clock(seconds: number): string {
  const t = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** "resting 0:53/30:00". */
export function recordingClock(r: RecordingPosition): string {
  return `${r.name ?? ""} ${clock(r.position_s)}/${clock(r.duration_s)}`.trim();
}
