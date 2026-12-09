import type { Side } from "./types.ts";

const KEY = "moq1.playground.moveHintSeen";
const SVG_NS = "http://www.w3.org/2000/svg";

export function otherSide(side: Side): Side {
  return side === "front" ? "back" : "front";
}

/** True once the visitor has moved a view in this tab. Storage may be blocked: then false. */
export function hintSeen(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function markHintSeen(): void {
  try {
    globalThis.sessionStorage?.setItem(KEY, "1");
  } catch {
    // storage blocked (private mode, sandbox): the hint just shows again next time
  }
}

let counter = 0;

/**
 * The "you can move this" hint in the bottom corner of the stage: a rotate icon and a short
 * text. The text goes away on the first drag or touch (remembered for the tab); the icon stays.
 */
export class MoveHint {
  readonly root = document.createElement("div");
  readonly textId = `mq-hint-${++counter}`;
  private text = document.createElement("span");

  constructor(stage: HTMLElement) {
    this.root.className = "mq-hint";
    this.root.setAttribute("data-testid", "view-hint");
    const icon = document.createElementNS(SVG_NS, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("class", "mq-hint-icon");
    icon.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG_NS, "path");
    // a circular arrow
    p.setAttribute("d", "M20 12a8 8 0 1 1-2.34-5.66 M20 3v5h-5");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    icon.appendChild(p);
    this.text.className = "mq-hint-text";
    this.text.id = this.textId;
    this.text.setAttribute("data-testid", "view-hint-text");
    this.root.append(icon, this.text);
    this.root.setAttribute("data-open", String(!hintSeen()));
    stage.appendChild(this.root);
  }

  setText(text: string): void {
    this.text.textContent = text;
  }

  /** The visitor moved the view: hide the words for good (this tab), keep the icon. */
  dismiss(): void {
    if (this.root.getAttribute("data-open") === "false") return;
    this.root.setAttribute("data-open", "false");
    markHintSeen();
  }

  dispose(): void {
    this.root.remove();
  }
}
