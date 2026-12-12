// What a feature module is. A module never builds bytes: it asks the session for commands by
// name (or the live hub for a measurement) and reads decoded values. Add a module by creating
// `src/modules/<id>/index.ts` that exports a FeatureModule and listing it in `src/modules/index.ts`.

import type { CapabilityId } from "@moq1/sdk";
import type { Brand } from "../brand";
import type { CapabilityView, Target } from "../device";
import type { LiveHub } from "../live";
import type { Session } from "../session";
import type { HistoryStore } from "../store";
import type { TodayPrefs } from "../today/prefs";
import type { DeviceInfo, WebhookClient } from "../webhook";
import type { WorkoutController } from "../workout";

export interface ModuleContext {
  session: Session;
  brand: Brand;
  target: Target;
  capabilities: Record<CapabilityId, CapabilityView>;
  /** Live measurements: one at a time, shared by every module. */
  hub: LiveHub;
  /** The running (or last finished) workout; it outlives tab switches. */
  workouts: WorkoutController;
  /** Saved workouts and sleep nights. */
  store: HistoryStore;
  /** The brand's webhook (it may be unconfigured) and its outbox. */
  webhook: WebhookClient;
  /** Is sharing with the webhook switched on by the user? Reads the state only (no side effects);
   *  `onChange` fires when the consent changes and returns an unsubscribe. */
  sharing: { allowed(): boolean; onChange(cb: () => void): () => void };
  /** Who the data comes from, as the webhook reports it. */
  device: DeviceInfo;
  /** What the person chose on the Today screen (card order, goals, alert limits), kept on this device. */
  prefs: TodayPrefs;
}

export interface FeatureModule {
  /** Matches a name in `brand.json` `features`. */
  id: string;
  title: string;
  /** The module is shown only when every one of these is available on the connected device. */
  requires: readonly CapabilityId[];
  mount(el: HTMLElement, ctx: ModuleContext): void;
  unmount(): void;
  /** The language changed: draw the module's words again from what it already knows. It must not
   *  send anything to the band, and must keep timers and in-progress work as they are. A module
   *  without it is unmounted and mounted again on a language change. */
  relabel?(): void;
}
