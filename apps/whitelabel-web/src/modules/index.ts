// Every module the app knows, in navigation order. Gating decides which ones show.

import history from "./history";
import integrations from "./integrations";
import live from "./live";
import sleep from "./sleep";
import today from "./today";
import workouts from "./workouts";
import type { FeatureModule } from "./types";

export const ALL_MODULES: readonly FeatureModule[] = [today, live, workouts, sleep, history, integrations];

export { gateModules, type Gated, type HiddenModule } from "./gating";
export type { FeatureModule, ModuleContext } from "./types";
