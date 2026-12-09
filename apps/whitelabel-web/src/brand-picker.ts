// A compact brand chooser for the hosted app and the embedded app: the default brand plus the
// example brands (their ids come from the build, see vite.brands-plugin.ts). The brand is applied
// when the page starts, so choosing one writes `?brand=` into the address and reloads; every other
// parameter (`lang`, `twin`, `device`, `embed`) stays.

import { BRAND_IDS } from "virtual:moq1-brands";
import { BRAND_ID_PATTERN } from "./brand";
import { h } from "./dom";
import { t } from "./i18n";

/** The address that shows `brand` (an example id, or "" for the default brand). */
export function brandUrl(href: string, brand: string): string {
  const url = new URL(href);
  if (brand && BRAND_ID_PATTERN.test(brand)) url.searchParams.set("brand", brand);
  else url.searchParams.delete("brand");
  return url.toString();
}

export function brandPicker(): HTMLElement {
  const current = new URLSearchParams(location.search).get("brand") ?? "";
  const select = h(
    "select",
    {
      "data-testid": "brand-picker",
      "aria-label": t("brand.pickerLabel"),
      title: t("brand.pickerLabel"),
      onchange: () => location.assign(brandUrl(location.href, select.value)),
    },
    h("option", { value: "", selected: current === "" }, t("brand.pickerDefault")),
    ...BRAND_IDS.map((id) => h("option", { value: id, selected: id === current }, id)),
  );
  return h("div", { class: "brand-picker" }, select);
}
