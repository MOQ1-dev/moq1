// The long-lived objects of one connected session: the live hub and the workout controller.
// They outlive tab switches, so a workout keeps running while the user looks at another module.

import type { Brand } from "./brand";
import { LiveHub } from "./live";
import type { Session } from "./session";
import type { HistoryStore } from "./store";
import type { DeviceInfo, WebhookClient } from "./webhook";
import { WorkoutController } from "./workout";

export interface Services {
  hub: LiveHub;
  workouts: WorkoutController;
  /** Finish a running workout, stop the measurement and drop every listener. */
  dispose(): void;
}

export function createServices(session: Session, brand: Brand, store: HistoryStore, webhook: WebhookClient, device: DeviceInfo): Services {
  const hub = new LiveHub(session, { keepaliveMs: brand.live.keepaliveSec * 1000 });
  const workouts = new WorkoutController({
    hub,
    session,
    maxHr: brand.workout.maxHr,
    save: (summary) => store.addWorkout(summary),
  });
  // a finished workout goes to the webhook (when the brand has one that wants it)
  workouts.on("finished", (summary) => void webhook.workoutFinished(summary, device));
  return {
    hub,
    workouts,
    dispose() {
      workouts.dispose();
      hub.dispose();
    },
  };
}
