// The capability list ("what this device can do"), its own chunk, loaded the first time it opens. For
// the picked device it lists every capability of the catalogue in three groups: checked on a real
// device (spec confidence verified), to be checked (in the spec, below verified: the confidence word is
// shown as is) and not on this device. Measures that are estimates carry the tag and the disclaimer
// the measurements panel uses. Pure grouping lives in matrix/list.ts.

import { CAPABILITIES, CAPABILITY_IDS, DEVICES, MEASURES, type CapabilityId, type DeviceId } from "@moq1/sdk";
import { h } from "./dom.ts";
import type { Lang } from "./lang.ts";
import type { PanelContext, PanelHandle } from "./panels.ts";
import { capName, xt, type Key } from "./matrix/i18n.ts";
import { countRows, groupRows, listCapabilities, needsDisclaimer, specUrl, type CapabilityRow, type Status } from "./matrix/list.ts";
import "./matrix/matrix.css";

export function createMatrix(root: HTMLElement, ctx: PanelContext): PanelHandle {
  let lang: Lang = ctx.lang;
  let deviceId = ctx.deviceId;
  const body = h("div", { class: "mx-body", "data-testid": "matrix-body" });
  const el = h("section", { class: "mx", "aria-labelledby": "mx-heading", "data-testid": "matrix" }, body);
  root.replaceChildren(el);

  const t = (key: Key, params?: Record<string, string | number>): string => xt(lang, key, params);

  const rowEl = (row: CapabilityRow): HTMLElement => {
    const chipText = row.status === "verified" ? t("chipVerified") : row.status === "absent" ? t("chipAbsent") : (row.confidence ?? "unknown");
    const parts = [
      h("strong", { class: "mx-name" }, capName(lang, row.id)),
      h("code", { class: "mx-id" }, row.id),
      h("span", { class: `mx-chip mx-${row.status}`, "data-testid": "matrix-chip" }, chipText),
    ];
    if (row.estimate) parts.push(h("span", { class: "mx-tag", "data-testid": "matrix-tag-estimate" }, t("tagEstimate")));
    if (row.medical) parts.push(h("span", { class: "mx-tag", "data-testid": "matrix-tag-medical" }, t("tagMedical")));
    if (row.sensitive) parts.push(h("span", { class: "mx-tag", "data-testid": "matrix-tag-sensitive" }, t("tagSensitive")));
    return h("li", { class: "mx-row", "data-testid": "matrix-row", "data-cap": row.id, "data-status": row.status }, ...parts);
  };

  const groupEl = (status: Status, title: Key, rows: readonly CapabilityRow[]): HTMLElement => {
    const list = h("ul", { class: "mx-list" });
    for (const r of rows) list.append(rowEl(r));
    return h(
      "section",
      { class: "mx-group", "data-testid": `matrix-group-${status}` },
      h("h3", {}, `${t(title)} (${rows.length})`),
      rows.length === 0 ? h("p", { class: "mx-note" }, t("empty")) : list,
    );
  };

  const draw = (): void => {
    const id = deviceId as DeviceId;
    const caps = CAPABILITIES[id] ?? {};
    const rows = listCapabilities(CAPABILITY_IDS as readonly CapabilityId[], caps, MEASURES[id] ?? []);
    const groups = groupRows(rows);
    const counts = countRows(rows);
    const category = DEVICES[id]?.category ?? "band";
    const close = h("button", { type: "button", class: "mx-close", "aria-label": t("close"), "data-testid": "matrix-close" }, "[x]");
    close.addEventListener("click", () => ctx.onClose());
    const parts: Node[] = [
      h("header", { class: "mx-head" }, h("h2", { id: "mx-heading" }, t("heading")), close),
      h("p", { class: "mx-note", "data-testid": "matrix-intro" }, t("intro")),
      h("p", { class: "mx-summary", "data-testid": "matrix-summary" }, t("summary", { verified: counts.verified, toCheck: counts.toCheck, absent: counts.absent })),
    ];
    if (needsDisclaimer(rows)) parts.push(h("p", { class: "mx-disclaimer", role: "note", "data-testid": "matrix-disclaimer" }, t("disclaimer")));
    parts.push(
      groupEl("verified", "groupVerified", groups.verified),
      groupEl("to-check", "groupToCheck", groups.toCheck),
      groupEl("absent", "groupAbsent", groups.absent),
      h(
        "p",
        { class: "mx-note", "data-testid": "matrix-spec" },
        t("specLine"),
        h("a", { href: specUrl(category, deviceId), target: "_blank", rel: "noopener", "data-testid": "matrix-spec-link" }, t("specLink")),
      ),
    );
    body.replaceChildren(...parts);
  };
  draw();

  return {
    setLang(next) {
      lang = next;
      draw();
    },
    setDevice(next) {
      if (next === deviceId) return;
      deviceId = next;
      draw();
    },
    dispose: () => root.replaceChildren(),
  };
}
