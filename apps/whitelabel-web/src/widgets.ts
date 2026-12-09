// The shared widgets (apps/shared/widgets) in this app: the app's language code to the widget's.

import type { Lang as WidgetLang } from "@moq1/widgets";
import { lang } from "./i18n";

const WIDGET_LANG: Record<string, WidgetLang> = { en: "en", pt: "pt-BR", es: "es", fr: "fr" };

/** The widget language for the app's current language (English for a language the widgets lack). */
export function widgetLang(): WidgetLang {
  return WIDGET_LANG[lang()] ?? "en";
}
