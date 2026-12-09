import "./views.css";
import { MoveHint } from "./hint.ts";
import { Overlay } from "./overlay.ts";
import { chooseMode, detectEnv } from "./mode.ts";
import { TwoDView } from "./two-d.ts";
import {
  INITIAL_STATE,
  type DeviceView,
  type DeviceViewOptions,
  type Renderer,
  type Side,
  type ViewLabel,
  type ViewMode,
  type ViewState,
} from "./types.ts";
import { labelFor } from "./visuals.ts";

export { chooseMode } from "./mode.ts";
export type { ModeEnv } from "./mode.ts";
export type {
  DeviceView,
  DeviceViewOptions,
  Side,
  ViewLabel,
  ViewMode,
  ViewState,
} from "./types.ts";

/** Keys that move the drawing (arrows turn the 3D view; arrows, Enter and Space flip the 2D one). */
const MOVE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " "]);

/**
 * Create a device view in `container`: a drawing (3D or 2D), the [front]/[back] control, the
 * "you can move this" hint and the shared readout.
 * Sets `data-view` ("3d" | "2d"), `data-side` ("front" | "back") and `data-bpm` on the container.
 * If 3D cannot start (no WebGL) the view falls back to 2D by itself.
 */
export async function createDeviceView(container: HTMLElement, opts: DeviceViewOptions): Promise<DeviceView> {
  container.classList.add("mq-view");
  const stage = document.createElement("div");
  stage.className = "mq-stage";
  const overlay = new Overlay(opts.labels);
  container.replaceChildren(stage, overlay.root);

  let labels = opts.labels;
  const l = (k: ViewLabel) => labelFor(labels, k);

  // [front] / [back]
  const sides = document.createElement("div");
  sides.className = "mq-sides";
  sides.setAttribute("role", "group");
  const sideButtons = {} as Record<Side, HTMLButtonElement>;
  for (const s of ["front", "back"] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("data-testid", `side-${s}`);
    b.addEventListener("click", () => pickSide(s, true));
    sideButtons[s] = b;
    sides.appendChild(b);
  }
  stage.appendChild(sides);
  const hint = new MoveHint(stage);

  let state: ViewState = { ...INITIAL_STATE };
  let renderer: Renderer | null = null;
  let mode: ViewMode = "2d";
  let side: Side = "front";
  let disposed = false;
  let generation = 0; // guards against overlapping setMode calls

  const applyLabels = () => {
    sides.setAttribute("aria-label", l("side"));
    sideButtons.front.textContent = l("front");
    sideButtons.back.textContent = l("back");
    sideButtons.front.setAttribute("aria-label", l("front_aria"));
    sideButtons.back.setAttribute("aria-label", l("back_aria"));
    hint.setText(l(mode === "3d" ? "hint_3d" : "hint_2d"));
  };

  const showSide = (s: Side) => {
    side = s;
    container.setAttribute("data-side", s);
    sideButtons.front.setAttribute("aria-pressed", String(s === "front"));
    sideButtons.back.setAttribute("aria-pressed", String(s === "back"));
  };

  /** From the buttons or the API: tell the drawing. */
  function pickSide(s: Side, animate: boolean) {
    if (disposed) return;
    showSide(s);
    renderer?.setSide(s, animate);
  }

  /** From the drawing itself (a drag or a flip): only reflect it. */
  const onSide = (s: Side) => {
    if (!disposed && s !== side) showSide(s);
  };

  // The first drag, touch or arrow key on the drawing hides the hint's words.
  const onPointer = (e: PointerEvent) => {
    if (!(e.target instanceof Element) || !e.target.closest(".mq-sides")) hint.dismiss();
  };
  const onKey = (e: KeyboardEvent) => {
    if (MOVE_KEYS.has(e.key) && e.target instanceof Element && !e.target.closest(".mq-sides")) hint.dismiss();
  };
  stage.addEventListener("pointerdown", onPointer);
  stage.addEventListener("keydown", onKey);

  const show = (m: ViewMode, r: Renderer) => {
    renderer?.dispose();
    renderer = r;
    mode = m;
    container.setAttribute("data-view", m);
    // The drawing is focusable and described by the hint (it names the keys too).
    const target = stage.querySelector<HTMLElement | SVGElement>("canvas, svg.mq-svg");
    if (target) {
      target.setAttribute("tabindex", "0");
      target.setAttribute("aria-describedby", hint.textId);
    }
    stage.appendChild(sides); // keep the control and the hint above the drawing
    stage.appendChild(hint.root);
    applyLabels();
    r.setSide(side, false);
    r.update(state);
  };

  const make2d = () => new TwoDView(stage, opts.category, onSide);

  const start = async (wanted: ViewMode): Promise<void> => {
    const gen = ++generation;
    let next: Renderer;
    let actual: ViewMode = wanted;
    if (wanted === "3d") {
      try {
        const { createThreeView } = await import("./three-view.ts");
        next = await createThreeView(stage, {
          category: opts.category,
          onSide,
          // A lost WebGL context cannot be drawn on: switch to 2D.
          onContextLost: () => {
            if (!disposed && mode === "3d") void start("2d");
          },
        });
        if (disposed || gen !== generation) {
          next.dispose();
          return;
        }
      } catch (err) {
        if (disposed || gen !== generation) return;
        console.warn("3D view unavailable, using the 2D view:", err);
        actual = "2d";
        next = make2d();
      }
    } else {
      next = make2d();
    }
    show(actual, next);
  };

  const first: ViewMode =
    opts.mode === "3d" || opts.mode === "2d" ? opts.mode : chooseMode(detectEnv());

  overlay.update(state);
  container.setAttribute("data-bpm", String(state.heart_rate));
  showSide("front");
  applyLabels();
  await start(first);

  return {
    get mode() {
      return mode;
    },
    get side() {
      return side;
    },
    update(s: ViewState) {
      state = s;
      container.setAttribute("data-bpm", String(Math.round(s.heart_rate)));
      overlay.update(s);
      renderer?.update(s);
    },
    async setMode(m: ViewMode) {
      if (disposed || m === mode) return;
      await start(m);
    },
    setSide(s: Side) {
      pickSide(s, true);
    },
    setLabels(next) {
      if (disposed) return;
      labels = next;
      overlay.setLabels(next);
      applyLabels();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stage.removeEventListener("pointerdown", onPointer);
      stage.removeEventListener("keydown", onKey);
      renderer?.dispose();
      renderer = null;
      hint.dispose();
      overlay.dispose();
      stage.remove();
      container.removeAttribute("data-view");
      container.removeAttribute("data-side");
      container.removeAttribute("data-bpm");
    },
  };
}
