// A placeholder module: registered so gating and navigation work, filled in later.

import type { CapabilityId } from "@moq1/sdk";
import { fill, h } from "../dom";
import type { FeatureModule } from "./types";

export function stubModule(id: string, title: string, requires: readonly CapabilityId[], text: string): FeatureModule {
  let host: HTMLElement | null = null;
  return {
    id,
    title,
    requires,
    mount(el) {
      host = el;
      fill(el, h("section", { class: "card", "data-testid": `module-${id}` }, h("h2", {}, title), h("p", { class: "muted" }, text)));
    },
    unmount() {
      host?.replaceChildren();
      host = null;
    },
  };
}
