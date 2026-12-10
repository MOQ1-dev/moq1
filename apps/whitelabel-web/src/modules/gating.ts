// Which modules show: the brand offers it AND the device supports every capability it needs.

import type { CapabilityId } from "@moq1/sdk";
import type { CapabilityView } from "../device";
import { t } from "../i18n";
import type { FeatureModule } from "./types";

export interface HiddenModule {
  id: string;
  title: string;
  reason: string;
}

export interface Gated {
  enabled: FeatureModule[];
  hidden: HiddenModule[];
}

export function gateModules(
  modules: readonly FeatureModule[],
  brandFeatures: readonly string[],
  capabilities: Record<CapabilityId, CapabilityView>,
): Gated {
  const enabled: FeatureModule[] = [];
  const hidden: HiddenModule[] = [];
  for (const module of modules) {
    if (!brandFeatures.includes(module.id)) {
      hidden.push({ id: module.id, title: module.title, reason: t("gate.notInBrand") });
      continue;
    }
    const missing = module.requires.filter((cap) => !capabilities[cap]?.available);
    if (missing.length > 0) {
      const why = missing.map((cap) => `${cap}: ${capabilities[cap]?.reason ?? t("cap.notAvailable")}`).join("; ");
      hidden.push({ id: module.id, title: module.title, reason: t("gate.notOnDevice", { why }) });
      continue;
    }
    enabled.push(module);
  }
  // the order of the brand's `features` is the order on screen (first occurrence wins)
  enabled.sort((a, b) => brandFeatures.indexOf(a.id) - brandFeatures.indexOf(b.id));
  return { enabled, hidden };
}
