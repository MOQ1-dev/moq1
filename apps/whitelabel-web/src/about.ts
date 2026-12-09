// The "about this app" screen: a list of sections, each a heading, a few paragraphs and maybe one
// link. Add a section by adding one entry to `aboutSections`; the shell draws whatever the list
// holds. The list is plain data, so it needs no DOM to test.

import type { Brand } from "./brand";
import { t } from "./i18n";

export interface AboutSection {
  /** Stable id, used for the `data-testid` of the section. */
  id: string;
  heading: string;
  /** One paragraph per entry. */
  paragraphs: string[];
  /** A link the user opens (it is never fetched by the app). */
  link?: { href: string; text: string };
}

/** The sections, in order. `platformName` is the platform's display name ("MOQ1.dev"). */
export function aboutSections(brand: Brand, platformName: string): AboutSection[] {
  return [
    {
      id: "app",
      heading: brand.name,
      paragraphs: [t("aboutApp.builtOn", { name: platformName })],
    },
    {
      id: "wellness",
      heading: t("aboutApp.wellnessHeading"),
      paragraphs: [t("aboutApp.wellness")],
    },
    {
      id: "receives",
      heading: t("aboutApp.receivesHeading"),
      paragraphs: [t("aboutApp.receives")],
    },
    {
      id: "disclaimer",
      heading: t("aboutApp.disclaimerHeading"),
      paragraphs: [t("aboutApp.disclaimer")],
    },
    {
      id: "privacy-policy",
      heading: t("aboutApp.policyHeading"),
      paragraphs: [t("aboutApp.policy")],
      link: { href: brand.privacyPolicy, text: t("aboutApp.policyLink") },
    },
    {
      id: "licenses",
      heading: t("aboutApp.licensesHeading"),
      paragraphs: [t("aboutApp.licenses")],
    },
  ];
}
