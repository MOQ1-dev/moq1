// The 3D view. Loaded with a dynamic import() so three.js never reaches the 2D path.
import {
  AdditiveBlending,
  Box3,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Scene,
  SphereGeometry,
  Spherical,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildBand } from "./band.ts";
import { ledBrightness } from "./beat.ts";
import { buildRing, RING_RADIUS, RING_THICKNESS } from "./ring.ts";
import type { Renderer, Side, ViewState } from "./types.ts";
import {
  cradleTarget,
  ledOn,
  liftTarget,
  STATUS_COLORS,
  statusBrightness,
  statusLed,
  wearTarget,
} from "./visuals.ts";

const GREEN = 0x55ff55;
const TARGET_SIZE = 2; // the device's longest side, in scene units
const CAMERA_DISTANCE = 6.4;
const KEY_STEP = Math.PI / 12; // 15 degrees per arrow key

/** Where the camera sits for each side, as polar angle (from +Y) and azimuth (from +Z). */
const SIDE_VIEWS: Record<"band" | "ring", Record<Side, { phi: number; theta: number }>> = {
  // front: from above, a little to the side, so the pod's top and its LED edge show;
  // back: from below, looking up through the loop at the pod's back.
  band: { front: { phi: Math.PI * 0.3, theta: 0.55 }, back: { phi: Math.PI * 0.8, theta: 0.55 } },
  // ring: the sensor window is on the inner surface, at the bottom of the hole; "back" looks
  // down into the hole at it.
  ring: { front: { phi: Math.PI * 0.42, theta: 0.9 }, back: { phi: Math.PI * 0.24, theta: 0 } },
};

export interface ThreeViewOptions {
  category: string;
  /** The user turned the device over (drag or keys): report the side now facing the camera. */
  onSide?: (side: Side) => void;
  /** Called when the browser drops the WebGL context; the caller switches to 2D. */
  onContextLost?: () => void;
}

function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const obj = o as Mesh & Sprite;
    obj.geometry?.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats as Material[]) {
      for (const v of Object.values(m)) {
        if (v && typeof v === "object" && (v as { isTexture?: boolean }).isTexture) {
          (v as { dispose(): void }).dispose();
        }
      }
      m.dispose();
    }
  });
}

function glowTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(120,255,120,1)");
    grad.addColorStop(0.3, "rgba(85,255,85,0.45)");
    grad.addColorStop(1, "rgba(85,255,85,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export async function createThreeView(stage: HTMLElement, opts: ThreeViewOptions): Promise<Renderer> {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  if (!renderer.getContext()) {
    renderer.dispose();
    throw new Error("no WebGL context");
  }
  // Anything that throws after this point frees what was made so far.
  const cleanups: Array<() => void> = [];
  try {
    return build(stage, opts, renderer, cleanups);
  } catch (err) {
    for (const c of cleanups.reverse()) {
      try {
        c();
      } catch {
        // keep freeing the rest
      }
    }
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    throw err;
  }
}

function build(
  stage: HTMLElement,
  opts: ThreeViewOptions,
  renderer: WebGLRenderer,
  cleanups: Array<() => void>,
): Renderer {
  const isRing = opts.category === "ring";
  const canvas = renderer.domElement;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", isRing ? "3D ring" : "3D band");
  const onLost = (e: Event) => {
    e.preventDefault();
    opts.onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  cleanups.push(() => canvas.removeEventListener("webglcontextlost", onLost));

  const scene = new Scene();
  cleanups.push(() => disposeTree(scene));
  const rig = new Group();
  scene.add(rig);

  // Studio lighting: a soft room for reflections (the metal pod needs one), plus a key and a rim.
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envMap = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  scene.environment = envMap;
  cleanups.push(() => envMap.dispose());
  scene.add(new HemisphereLight(0xeef4ff, 0x30343a, 1.4));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 4);
  scene.add(key);
  const fill = new DirectionalLight(0xffffff, 1.0);
  fill.position.set(-3, -4, 3); // lights the back of the pod when the camera looks up at it
  scene.add(fill);
  const rim = new DirectionalLight(0x55ffff, 0.8);
  rim.position.set(-4, 2, -3);
  scene.add(rim);

  const views = SIDE_VIEWS[isRing ? "ring" : "band"];
  const camera = new PerspectiveCamera(35, 1, 0.1, 50);
  const target = new Vector3(0, 0, 0);
  const sph = new Spherical(CAMERA_DISTANCE, views.front.phi, views.front.theta);
  camera.position.setFromSpherical(sph).add(target);
  camera.lookAt(target);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enablePan = false;
  controls.enableZoom = false; // do not take over page scrolling
  controls.enableDamping = true;
  controls.minPolarAngle = Math.PI * 0.06;
  controls.maxPolarAngle = Math.PI * 0.94; // low enough to look up at the back of the pod
  controls.autoRotate = false; // [front]/[back] and dragging move it; nothing moves on its own
  cleanups.push(() => controls.dispose());
  canvas.style.touchAction = "pan-y"; // vertical swipes still scroll the page

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  // --- the device
  const lifter = new Group();
  rig.add(lifter);
  const fit = new Group();
  lifter.add(fit);
  const glow = glowTexture();
  cleanups.push(() => glow.dispose());
  let disposed = false;

  let ledMat: MeshStandardMaterial;
  let pdMat: MeshStandardMaterial | null = null;
  let statusMat: MeshStandardMaterial | null = null;
  let strapMats: MeshStandardMaterial[] = [];
  let sensorLocal: Vector3;
  let sensorOn = "unknown";
  let limbRadius: number;
  let limbY = 0;
  let scale: number;

  if (isRing) {
    const ring = buildRing();
    fit.add(ring.group);
    scale = TARGET_SIZE / (ring.radius * 2);
    fit.scale.setScalar(scale);
    sensorLocal = new Vector3(ring.ledPosition.x, ring.ledPosition.y, ring.ledPosition.z);
    // a single emissive dot on the inner window
    ledMat = new MeshStandardMaterial({ color: 0x0b2a0b, emissive: GREEN, emissiveIntensity: 0.05 });
    const dot = new Mesh(new SphereGeometry(0.04, 16, 12), ledMat);
    dot.position.copy(sensorLocal);
    ring.group.add(dot);
    limbRadius = 0.78;
    // On the inner surface: closer to the axis than the inside of the ring.
    if (Math.hypot(sensorLocal.x, sensorLocal.y) < RING_RADIUS - RING_THICKNESS / 2) sensorOn = "inner-surface";
  } else {
    const band = buildBand();
    fit.add(band.group);
    const raw = new Box3().setFromObject(band.group);
    const rawSize = raw.getSize(new Vector3());
    scale = TARGET_SIZE / Math.max(rawSize.x, rawSize.y, rawSize.z);
    fit.scale.setScalar(scale);
    fit.position.copy(raw.getCenter(new Vector3())).multiplyScalar(-scale);
    ledMat = band.ledMaterial;
    pdMat = band.photodiodeMaterial;
    statusMat = band.statusMaterial;
    strapMats = band.strapMaterials;
    sensorLocal = band.sensorCenter;
    limbRadius = band.wrist.radius * scale;
    limbY = band.wrist.centerY * scale + fit.position.y;
    // On the pod's back: at the back face's height and inside the pod's outline.
    const s = sensorLocal;
    if (
      Math.abs(s.y - band.podMin.y) < 0.03 &&
      s.x > band.podMin.x && s.x < band.podMax.x &&
      s.z > band.podMin.z && s.z < band.podMax.z
    ) sensorOn = "pod-back";
  }
  canvas.setAttribute("data-sensor", sensorOn);
  if (!isRing) canvas.setAttribute("data-status-led", "pod-side-edge");
  lifter.updateMatrixWorld(true);
  const deviceBox = new Box3().setFromObject(fit);
  const deviceSize = deviceBox.getSize(new Vector3());

  // Glow and a small green light at the sensor window, shining towards the skin.
  const sensorWorld = sensorLocal.clone().multiplyScalar(scale).add(fit.position);
  const glowMat = new SpriteMaterial({
    map: glow,
    color: 0xffffff,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: 0,
  });
  const glowSprite = new Sprite(glowMat);
  glowSprite.scale.setScalar(isRing ? 0.45 : 0.6);
  const toward = isRing ? 1 : -1; // the ring's window looks up into the hole; the pod's back looks down
  glowSprite.position.copy(sensorWorld).add(new Vector3(0, 0.04 * toward, 0));
  lifter.add(glowSprite);
  // short reach: it tints the skin under the window, not the strap further down
  const ledLight = new PointLight(GREEN, 0, 0.8, 2);
  ledLight.position.copy(sensorWorld).add(new Vector3(0, 0.12 * toward, 0));
  lifter.add(ledLight);

  // Wrist (band) or finger (ring): translucent and stylised. It fades when the device is not worn.
  const skinMat = new MeshStandardMaterial({
    color: 0x7fc8c8,
    roughness: 0.9,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const skin = new Mesh(new CapsuleGeometry(limbRadius, 2.6, 8, 32), skinMat);
  skin.rotation.x = Math.PI / 2;
  skin.position.y = limbY;
  rig.add(skin);

  // Charging pad under the device, with a glowing ring that pulses while charging.
  const halfH = deviceSize.y / 2;
  const padR = deviceSize.x * 0.6;
  const padMat = new MeshStandardMaterial({ color: 0x15170a, roughness: 0.5, transparent: true, opacity: 0 });
  const pad = new Mesh(new CylinderGeometry(padR, padR, 0.08, 48), padMat);
  const padY = -halfH - 0.045;
  pad.position.y = padY;
  rig.add(pad);
  const padRingMat = new MeshBasicMaterial({ color: 0xffff55, transparent: true, opacity: 0 });
  const padRing = new Mesh(new TorusGeometry(padR - 0.1, 0.025, 8, 64), padRingMat);
  padRing.rotation.x = Math.PI / 2;
  padRing.position.y = padY + 0.045;
  rig.add(padRing);

  stage.appendChild(canvas);

  // --- turning: [front]/[back], drag, arrow keys
  // A turn runs for TURN_S seconds from where the camera is to the goal, then stops exactly there.
  const TURN_S = 0.7;
  let goal: { phi: number; theta: number } | null = null;
  let from = { phi: 0, theta: 0 };
  let turnT = 0;
  let reported: Side = "front";
  const sideNow = (): Side => {
    const dirY = camera.position.y - controls.target.y;
    if (isRing) return controls.getPolarAngle() < (views.front.phi + views.back.phi) / 2 ? "back" : "front";
    return dirY < 0 ? "back" : "front";
  };
  const report = () => {
    const s = sideNow();
    if (s !== reported) {
      reported = s;
      opts.onSide?.(s);
    }
  };
  const placeCamera = (phi: number, theta: number) => {
    sph.set(CAMERA_DISTANCE, phi, theta);
    sph.makeSafe();
    camera.position.setFromSpherical(sph).add(controls.target);
    camera.lookAt(controls.target);
    controls.update();
  };
  const turnTo = (phi: number, theta: number, animate: boolean) => {
    const p = Math.min(controls.maxPolarAngle, Math.max(controls.minPolarAngle, phi));
    if (!animate || reducedQuery.matches) {
      goal = null;
      placeCamera(p, theta);
    } else {
      from = { phi: controls.getPolarAngle(), theta: controls.getAzimuthalAngle() };
      let dTheta = theta - from.theta;
      dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta)); // the short way round
      goal = { phi: p, theta: from.theta + dTheta };
      turnT = 0;
    }
    canvas.setAttribute("data-turning", String(goal !== null));
    kick();
  };

  let dragging = false;
  const onStart = () => {
    goal = null; // the hand wins over an animation
    canvas.setAttribute("data-turning", "false");
    dragging = true;
    canvas.classList.add("dragging");
  };
  const onEnd = () => {
    dragging = false;
    canvas.classList.remove("dragging");
    report();
  };
  const onChange = () => {
    // During a drag and while it coasts (damping); not during a [front]/[back] turn, which
    // already set the side it is heading to.
    if (dragging || !goal) report();
    kick();
  };
  controls.addEventListener("start", onStart);
  controls.addEventListener("end", onEnd);
  controls.addEventListener("change", onChange);
  cleanups.push(() => {
    controls.removeEventListener("start", onStart);
    controls.removeEventListener("end", onEnd);
    controls.removeEventListener("change", onChange);
  });

  const onKey = (e: KeyboardEvent) => {
    let dPhi = 0;
    let dTheta = 0;
    if (e.key === "ArrowLeft") dTheta = -KEY_STEP;
    else if (e.key === "ArrowRight") dTheta = KEY_STEP;
    else if (e.key === "ArrowUp") dPhi = -KEY_STEP;
    else if (e.key === "ArrowDown") dPhi = KEY_STEP;
    else return;
    e.preventDefault();
    const base = goal ?? { phi: controls.getPolarAngle(), theta: controls.getAzimuthalAngle() };
    turnTo(base.phi + dPhi, base.theta + dTheta, false);
    report();
  };
  canvas.addEventListener("keydown", onKey);
  cleanups.push(() => canvas.removeEventListener("keydown", onKey));

  // Animated values, eased toward their targets.
  let state: ViewState | null = null;
  let wear = 0;
  let cradle = 0;
  let lift = 0;
  const liftHeight = 1.3;
  const skinOpacity = 0.26;
  const statusColor = new Color();

  const resize = () => {
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    // Keep the whole device in view on narrow stages by widening the field of view.
    const baseHalf = Math.tan((35 * Math.PI) / 360);
    camera.fov = (2 * Math.atan(baseHalf * Math.max(1, 1.5 / aspect)) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    renderOnce();
  };

  let last = performance.now();
  const startedAt = last;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const k = 1 - Math.exp(-dt * 6);
    const s = state;
    if (s) {
      wear += (wearTarget(s) - wear) * k;
      cradle += (cradleTarget(s) - cradle) * k;
      lift += (liftTarget(s) - lift) * k;
    }
    if (goal) {
      turnT = Math.min(1, turnT + dt / TURN_S);
      const e = smooth(turnT);
      placeCamera(from.phi + (goal.phi - from.phi) * e, from.theta + (goal.theta - from.theta) * e);
      if (turnT >= 1) {
        goal = null;
        canvas.setAttribute("data-turning", "false");
      }
    }
    lifter.position.y = lift * liftHeight;
    skinMat.opacity = skinOpacity * wear;
    skin.visible = wear > 0.01;
    padMat.opacity = 0.9 * cradle;
    pad.visible = cradle > 0.01;
    const t = (now - startedAt) / 1000;
    padRingMat.opacity = cradle * (0.55 + 0.45 * Math.sin(t * 4));
    padRing.visible = cradle > 0.01;

    // Looking at the back through the loop: fade the strap so the pod's back shows.
    if (strapMats.length) {
      const dirY = (camera.position.y - controls.target.y) / CAMERA_DISTANCE;
      const ghost = smooth((0.1 - dirY) / 0.45);
      for (const m of strapMats) {
        m.opacity = 1 - 0.75 * ghost;
        m.depthWrite = ghost < 0.05;
      }
    }

    const b = s && ledOn(s) ? ledBrightness(t, s.heart_rate, reducedQuery.matches) : 0;
    ledMat.emissiveIntensity = 0.05 + 2.4 * b;
    if (pdMat) pdMat.emissiveIntensity = 0.5 * b;
    glowMat.opacity = 0.9 * b;
    ledLight.intensity = 2.5 * b;

    if (statusMat && s) {
      const led = statusLed(s);
      statusColor.set(STATUS_COLORS[led]);
      statusMat.emissive.copy(statusColor);
      statusMat.emissiveIntensity = 0.1 + 2.2 * statusBrightness(led, t, reducedQuery.matches);
    }

    controls.update();
    renderer.render(scene, camera);
  };

  let raf = 0;
  let onScreen = true;
  const shouldRun = () => onScreen && !document.hidden && !disposed;
  const loop = () => {
    if (!shouldRun()) {
      raf = 0;
      return;
    }
    // `raf` stays set while drawing, so a "change" from the controls inside the frame does not
    // start a second loop or reset the clock. The clock is performance.now(), never behind `last`.
    frame(Math.max(last, performance.now()));
    raf = requestAnimationFrame(loop);
  };
  function kick() {
    if (!raf && shouldRun()) {
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
  }
  function renderOnce() {
    if (!disposed) renderer.render(scene, camera);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  const io = new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    if (onScreen) kick();
  });
  io.observe(stage);
  document.addEventListener("visibilitychange", kick);
  resize();
  kick();

  return {
    update(s: ViewState) {
      state = s;
      kick();
    },
    setSide(side: Side, animate: boolean) {
      reported = side;
      const v = views[side];
      turnTo(v.phi, v.theta, animate);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", kick);
      for (const c of cleanups.reverse()) c(); // controls, listeners, scene resources, textures
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
