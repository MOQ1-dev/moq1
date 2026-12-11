// How the measurements panel reaches a device: one request function and the unit's support flags.
// The page gives it the twin's link, or, while the real device panel is connected, that unit's.

/** The decoded set_time answer: bool fields as booleans, a flags field as the list of its set bit names. */
export type SupportFields = Record<string, unknown>;

export interface MeasureAccess {
  /** "twin": the simulated device in this page (switches may write). "real": a connected unit (read only). */
  readonly mode: "twin" | "real";
  /** Send one command and resolve with the fields of its answer (undefined when none came). */
  request(command: string, values: Record<string, unknown>): Promise<Record<string, unknown> | undefined>;
  /** The support flags of the unit, from its set_time answer (null when not known). */
  supportFields(): Promise<SupportFields | null>;
}
