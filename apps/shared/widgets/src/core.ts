import type { IconName } from "../../../../design/generated/icons.ts";
import { h, icon } from "./dom.ts";
import { numberFormat, t, widgetTitle } from "./i18n.ts";
import type { Lang, WidgetHandle, WidgetId } from "./types.ts";

export interface Ctx<P> {
  props: P;
  lang: Lang;
  t(key: string, vars?: Record<string, string | number>): string;
  nf(opts?: Intl.NumberFormatOptions): Intl.NumberFormat;
}

/**
 * The shell every widget shares: a titled tile that redraws its body from the current props and
 * language. Widgets only describe the body, so update and setLang are the same code path.
 */
export function mount<P extends object>(
  id: WidgetId,
  iconName: IconName,
  initial: P,
  opts: { lang: Lang },
  render: (body: HTMLElement, ctx: Ctx<P>) => void,
): WidgetHandle<P> {
  let props: P = { ...initial };
  let lang = opts.lang;
  let alive = true;

  const el = h("div", `moq-w moq-w-${id}`);
  el.dataset.widget = id;
  el.setAttribute("role", "group");

  const draw = () => {
    if (!alive) return;
    // a rebuild would drop keyboard focus from a button, so put it back afterwards
    const active = document.activeElement;
    const focusKey =
      active instanceof HTMLElement && el.contains(active) ? active.dataset.key : undefined;

    const title = widgetTitle(id, lang);
    el.lang = lang;
    el.setAttribute("aria-label", title);

    const head = h("div", "moq-w-head");
    head.append(icon(iconName, { size: 18 }), h("h3", "moq-w-title", title));
    const body = h("div", "moq-w-body");
    render(body, {
      props,
      lang,
      t: (key, vars) => t(lang, key, vars),
      nf: (o) => numberFormat(lang, o),
    });
    el.replaceChildren(head, body);

    if (focusKey) el.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus();
  };

  draw();

  return {
    el,
    update(partial) {
      props = { ...props, ...partial };
      draw();
    },
    setLang(next) {
      lang = next;
      draw();
    },
    destroy() {
      alive = false;
      el.replaceChildren();
      el.remove();
    },
  };
}

/** A line of text that says there is nothing to show yet. */
export function empty(text: string): HTMLElement {
  return h("p", "moq-w-empty", text);
}
