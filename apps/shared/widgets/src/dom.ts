import { ICONS, type IconName } from "../../../../design/generated/icons.ts";

/** Make an element with an optional class and text. Text always goes in as textContent. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  cls?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (cls) el.setAttribute("class", cls);
  return el;
}

/**
 * An inline icon: a span around the generated svg. The svg strings are ours (design/generated),
 * the only place a widget uses innerHTML. Decorative unless a label is given.
 */
export function icon(name: IconName, opts: { size?: number; label?: string } = {}): HTMLElement {
  const span = h("span", `moq-icon moq-icon-${name}`);
  span.innerHTML = ICONS[name];
  if (opts.size !== undefined) {
    span.style.width = `${opts.size}px`;
    span.style.height = `${opts.size}px`;
  }
  if (opts.label) {
    span.setAttribute("role", "img");
    span.setAttribute("aria-label", opts.label);
  } else {
    span.setAttribute("aria-hidden", "true");
  }
  return span;
}

/** A value clamped to a fraction between 0 and 1 (0 when the goal is not positive). */
export function fraction(value: number, goal: number): number {
  if (!(goal > 0) || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value / goal));
}

/** progressbar values with the same guard as `fraction`: whole numbers only, and no max or now
 *  when the goal is not a positive finite number or the value is unknown. */
export function setProgressAria(el: Element, value: number | null, goal: number): void {
  el.setAttribute("aria-valuemin", "0");
  if (!(goal > 0) || !Number.isFinite(goal)) return;
  el.setAttribute("aria-valuemax", String(Math.round(goal)));
  if (value === null || !Number.isFinite(value)) return;
  el.setAttribute("aria-valuenow", String(Math.round(Math.min(Math.max(value, 0), goal))));
}
