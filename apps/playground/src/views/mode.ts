import type { ViewMode } from "./types.ts";

/** What the page knows about the device it runs on. Unknown values are left undefined. */
export interface ModeEnv {
  webgl: boolean;
  /** navigator.deviceMemory in GB (Chromium only). */
  deviceMemory?: number;
  hardwareConcurrency?: number;
  coarsePointer: boolean;
  viewportWidth: number;
}

/** Pure. "2d" for no WebGL, weak devices and phones; otherwise "3d". */
export function chooseMode(env: ModeEnv): ViewMode {
  if (!env.webgl) return "2d";
  if (env.deviceMemory !== undefined && env.deviceMemory < 4) return "2d";
  if (env.hardwareConcurrency !== undefined && env.hardwareConcurrency <= 2) return "2d";
  if (env.coarsePointer && env.viewportWidth < 900) return "2d";
  return "3d";
}

export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function detectEnv(): ModeEnv {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    webgl: hasWebGL(),
    deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined,
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0
        ? nav.hardwareConcurrency
        : undefined,
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    viewportWidth: window.innerWidth,
  };
}
