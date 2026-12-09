import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * The band, drawn entirely in code (no model file). The layout follows the maker's photos:
 * - one brushed-metal pod with no screen, sitting on top of the wrist (+Y up, arm along Z);
 * - the pod's long axis runs along the strap (X); a status LED and a button sit on one long side
 *   edge (the face looking along +Z);
 * - every sensor is on the BACK of the pod (the face looking down, -Y, against the skin): a
 *   round window with six green LEDs in a ring around a central photodiode, and two gold
 *   charging pins next to it;
 * - the strap is perforated silicone with a buckle and carries no electronics.
 * Sizes are proportions read off the photos, not measurements.
 */
export const POD = { length: 1.0, thickness: 0.2, width: 0.5 } as const;
const STRAP_IN = 0.74; // inner radius of the strap loop
const STRAP_T = 0.05; // strap thickness
const STRAP_W = 0.44; // strap width, along the arm
const POD_BACK_Y = 0.6; // the pod's back face (towards the wrist)
const WINDOW = { x: -0.06, r: 0.15 } as const; // sensor window centre along the pod, radius
const LED_RING_R = 0.085;

export interface BandBuild {
  group: Group;
  /** The strap's materials: the view fades them when the camera looks at the back through the loop. */
  strapMaterials: MeshStandardMaterial[];
  /** The six heart-rate LEDs (one shared material) and the photodiode in the middle. */
  ledMaterial: MeshStandardMaterial;
  photodiodeMaterial: MeshStandardMaterial;
  /** The side status LED. */
  statusMaterial: MeshStandardMaterial;
  /** Centre of the sensor window on the pod's back face, in the group's space. */
  sensorCenter: Vector3;
  /** The pod's box in the group's space: min/max corners. */
  podMin: Vector3;
  podMax: Vector3;
  /** Wrist: a circle (in XY) through which the arm runs along Z. */
  wrist: { centerY: number; radius: number };
}

/** Rounded-rectangle cross-section (radius, height) for the lathe. */
function strapProfile(): Vector2[] {
  const r0 = STRAP_IN;
  const r1 = STRAP_IN + STRAP_T;
  const h = STRAP_W / 2;
  const c = 0.02;
  const pts: Vector2[] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + (i / 4) * (Math.PI / 2);
      pts.push(new Vector2(cx + Math.cos(a) * c, cy + Math.sin(a) * c));
    }
  };
  corner(r1 - c, -h + c, -Math.PI / 2);
  corner(r1 - c, h - c, 0);
  corner(r0 + c, h - c, Math.PI / 2);
  corner(r0 + c, -h + c, Math.PI);
  pts.push(pts[0].clone());
  return pts;
}

/** A point on the strap's outer surface at lathe angle `phi` (0 = bottom of the loop). */
function strapPoint(phi: number, radius: number, z: number): Vector3 {
  // The lathe spins around Y; the group turns it so the axis is Z: (r sin, h, r cos) -> (r sin, -r cos, h).
  return new Vector3(radius * Math.sin(phi), -radius * Math.cos(phi), z);
}

export function buildBand(): BandBuild {
  const group = new Group();

  // --- strap: a loop around the wrist, open at the top where the pod sits
  const strapMat = new MeshStandardMaterial({
    color: 0x161719,
    roughness: 0.8,
    metalness: 0,
    side: DoubleSide,
    transparent: true,
  });
  const rMid = STRAP_IN + STRAP_T / 2;
  const gap = Math.asin(0.4 / rMid); // the strap ends tuck under the pod's ends
  const strapGeo = new LatheGeometry(strapProfile(), 96, Math.PI + gap, 2 * Math.PI - 2 * gap);
  const strap = new Mesh(strapGeo, strapMat);
  strap.rotation.x = Math.PI / 2;
  group.add(strap);

  // perforations: dark ovals on the outside, two rows, not where the buckle sits
  const holeMat = new MeshStandardMaterial({ color: 0x050505, roughness: 1, transparent: true });
  const holeGeo = new CircleGeometry(0.026, 14);
  // `phi` is measured from the top of the loop (lathe angle pi).
  for (let phi = gap + 0.3; phi < 2 * Math.PI - gap - 0.2; phi += 0.2) {
    if (Math.abs(phi - Math.PI) < 0.45) continue; // the buckle
    for (const z of [-0.09, 0.09]) {
      const p = strapPoint(Math.PI + phi, STRAP_IN + STRAP_T + 0.002, z);
      const n = new Vector3(p.x, p.y, 0).normalize();
      const hole = new Mesh(holeGeo, holeMat);
      hole.position.copy(p);
      hole.lookAt(p.clone().add(n));
      hole.scale.set(1.4, 0.9, 1);
      group.add(hole);
    }
  }

  // buckle: a metal frame on the bottom of the loop
  const buckleMat = new MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.35, metalness: 0.9, transparent: true });
  const by = -(STRAP_IN + STRAP_T + 0.015);
  const bars: Array<[number, number, number, number, number, number]> = [
    [0.022, 0.025, 0.52, -0.1, by, 0],
    [0.022, 0.025, 0.52, 0.1, by, 0],
    [0.2, 0.025, 0.022, 0, by, -0.25],
    [0.2, 0.025, 0.022, 0, by, 0.25],
  ];
  for (const [w, h, d, x, y, z] of bars) {
    const bar = new Mesh(new BoxGeometry(w, h, d), buckleMat);
    bar.position.set(x, y, z);
    group.add(bar);
  }

  // --- pod: black brushed metal, no screen
  const podMat = new MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.34, metalness: 0.78 });
  const podY = POD_BACK_Y + POD.thickness / 2;
  const pod = new Mesh(new RoundedBoxGeometry(POD.length, POD.thickness, POD.width, 4, 0.06), podMat);
  pod.position.set(0, podY, 0);
  group.add(pod);
  const podMin = new Vector3(-POD.length / 2, POD_BACK_Y, -POD.width / 2);
  const podMax = new Vector3(POD.length / 2, POD_BACK_Y + POD.thickness, POD.width / 2);

  // --- the pod's back face (y = POD_BACK_Y, looking down at the wrist)
  const back = new Group();
  back.position.set(0, POD_BACK_Y, 0);
  group.add(back);
  const backPlate = new Mesh(
    new BoxGeometry(POD.length - 0.1, 0.004, POD.width - 0.08),
    new MeshStandardMaterial({ color: 0x141518, roughness: 0.55, metalness: 0.2 }),
  );
  backPlate.position.y = -0.002;
  back.add(backPlate);

  // sensor window: dark glass disc with a thin rim
  const win = new Mesh(
    new CylinderGeometry(WINDOW.r, WINDOW.r, 0.012, 48),
    new MeshStandardMaterial({ color: 0x040806, roughness: 0.08, metalness: 0.3 }),
  );
  win.position.set(WINDOW.x, -0.008, 0);
  back.add(win);
  const rim = new Mesh(
    new TorusGeometry(WINDOW.r + 0.004, 0.008, 8, 48),
    new MeshStandardMaterial({ color: 0x55575c, roughness: 0.3, metalness: 0.9 }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(WINDOW.x, -0.012, 0);
  back.add(rim);

  // six green LEDs in a ring, and the photodiode in the middle
  const ledMat = new MeshStandardMaterial({ color: 0x0c2a0c, emissive: 0x55ff55, emissiveIntensity: 0.05 });
  const ledGeo = new BoxGeometry(0.022, 0.008, 0.034);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const led = new Mesh(ledGeo, ledMat);
    led.position.set(WINDOW.x + Math.cos(a) * LED_RING_R, -0.016, Math.sin(a) * LED_RING_R);
    led.rotation.y = -a;
    back.add(led);
  }
  const pdMat = new MeshStandardMaterial({ color: 0x1a1c22, emissive: 0x55ff55, emissiveIntensity: 0, roughness: 0.3 });
  const pd = new Mesh(new BoxGeometry(0.036, 0.006, 0.036), pdMat);
  pd.position.set(WINDOW.x, -0.016, 0);
  back.add(pd);

  // two gold charging pins in a small dark well, along the pod from the window
  const well = new Mesh(
    new BoxGeometry(0.07, 0.006, 0.16),
    new MeshStandardMaterial({ color: 0x08080a, roughness: 0.6 }),
  );
  well.position.set(0.3, -0.004, 0);
  back.add(well);
  const pinMat = new MeshStandardMaterial({ color: 0xd9b25a, roughness: 0.25, metalness: 1 });
  for (const z of [-0.035, 0.035]) {
    const pin = new Mesh(new CylinderGeometry(0.018, 0.018, 0.014, 20), pinMat);
    pin.position.set(0.3, -0.009, z);
    back.add(pin);
  }

  // --- the long side edge (+Z): status LED and button
  const statusMat = new MeshStandardMaterial({ color: 0x111111, emissive: 0xff5555, emissiveIntensity: 0.1 });
  const status = new Mesh(new CylinderGeometry(0.016, 0.016, 0.01, 16), statusMat);
  status.rotation.x = Math.PI / 2;
  status.position.set(0.3, podY, POD.width / 2 + 0.003);
  group.add(status);
  const button = new Mesh(
    new RoundedBoxGeometry(0.16, 0.06, 0.03, 2, 0.012),
    new MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.5, metalness: 0.6 }),
  );
  button.position.set(-0.05, podY, POD.width / 2 + 0.004);
  group.add(button);

  // The wrist touches the pod's back and the bottom of the strap.
  const radius = (POD_BACK_Y + STRAP_IN) / 2;
  return {
    group,
    strapMaterials: [strapMat, holeMat, buckleMat],
    ledMaterial: ledMat,
    photodiodeMaterial: pdMat,
    statusMaterial: statusMat,
    sensorCenter: new Vector3(WINDOW.x, POD_BACK_Y - 0.016, 0),
    podMin,
    podMax,
    wrist: { centerY: POD_BACK_Y - radius, radius },
  };
}
