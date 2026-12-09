export type ViewMode = "3d" | "2d";

/** Which side of the device the view shows: the outside, or the back against the skin. */
export type Side = "front" | "back";

/** Same keys as the twin snapshot. */
export interface ViewState {
  heart_rate: number;
  battery: number;
  charging: boolean;
  worn: boolean;
  link_up: boolean;
  live: string[];
  sleep_stage?: string | null;
}

/** Every word the views show. The page may pass translated text for any of them. */
export type ViewLabel =
  | "charging"
  | "worn"
  | "not_worn"
  | "link_up"
  | "link_down"
  | "bpm"
  | "battery"
  | "readout"
  | "side"
  | "front"
  | "back"
  | "front_aria"
  | "back_aria"
  | "hint_3d"
  | "hint_2d";

export const DEFAULT_LABELS: Record<ViewLabel, string> = {
  charging: "charging",
  worn: "worn",
  not_worn: "not worn",
  link_up: "link up",
  link_down: "link down",
  bpm: "bpm",
  battery: "battery",
  readout: "device readout",
  side: "side",
  front: "[front]",
  back: "[back]",
  front_aria: "show the front",
  back_aria: "show the back, with the sensors",
  hint_3d: "drag to rotate (arrow keys too)",
  hint_2d: "drag or tap to flip",
};

export interface DeviceViewOptions {
  deviceId: string;
  /** "band" | "ring" | other (other categories get the band drawing). */
  category: string;
  mode?: ViewMode | "auto";
  labels?: Partial<Record<ViewLabel, string>>;
}

export interface DeviceView {
  readonly mode: ViewMode;
  readonly side: Side;
  update(state: ViewState): void;
  setMode(mode: ViewMode): Promise<void>;
  setSide(side: Side): void;
  /** Replace the words of the readout (for example after a language change). */
  setLabels(labels: Partial<Record<ViewLabel, string>>): void;
  dispose(): void;
}

/** What each drawing (2D or 3D) implements; the shared overlay lives outside of it. */
export interface Renderer {
  update(state: ViewState): void;
  /** Show the front or the back. `animate` is false for the first draw. */
  setSide(side: Side, animate: boolean): void;
  dispose(): void;
}

export const INITIAL_STATE: ViewState = {
  heart_rate: 0,
  battery: 100,
  charging: false,
  worn: false,
  link_up: false,
  live: [],
  sleep_stage: null,
};
