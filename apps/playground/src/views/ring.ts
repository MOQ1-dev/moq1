import {
  BoxGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Vector2,
} from "three";

/**
 * An original, stylised ring drawn entirely in code (no model file, not based on any product).
 * A rounded-rectangle cross-section is spun around an axis with LatheGeometry; the ring is then
 * turned so its axis points along +Z (a finger would run along Z through the hole).
 * Returns the group and the position of the sensor window on the inner surface (inside the
 * hole, at the bottom), which is where the heart-rate LED goes.
 */
export const RING_RADIUS = 1; // centre of the band, from the axis
export const RING_THICKNESS = 0.16;
export const RING_WIDTH = 0.5;

export function ringProfile(): Vector2[] {
  const r0 = RING_RADIUS - RING_THICKNESS / 2;
  const r1 = RING_RADIUS + RING_THICKNESS / 2;
  const h = RING_WIDTH / 2;
  const c = 0.06; // corner rounding
  const pts: Vector2[] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = a0 + (i / 6) * (Math.PI / 2);
      pts.push(new Vector2(cx + Math.cos(a) * c, cy + Math.sin(a) * c));
    }
  };
  // Counter-clockwise loop in (radius, height) space.
  corner(r1 - c, -h + c, -Math.PI / 2); // outer bottom
  corner(r1 - c, h - c, 0); // outer top
  corner(r0 + c, h - c, Math.PI / 2); // inner top
  corner(r0 + c, -h + c, Math.PI); // inner bottom
  pts.push(pts[0].clone());
  return pts;
}

export interface RingBuild {
  group: Group;
  /** Window centre in the group's local space, facing the hole. */
  ledPosition: { x: number; y: number; z: number };
  radius: number;
}

export function buildRing(): RingBuild {
  const group = new Group();
  const bodyMat = new MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.7, metalness: 0.35, side: DoubleSide });
  const body = new Mesh(new LatheGeometry(ringProfile(), 96), bodyMat);
  body.rotation.x = Math.PI / 2; // lathe axis (Y) -> Z
  group.add(body);

  const innerR = RING_RADIUS - RING_THICKNESS / 2;
  const windowMat = new MeshStandardMaterial({ color: 0x0a0f0a, roughness: 0.15, metalness: 0.6 });
  const win = new Mesh(new BoxGeometry(0.3, 0.02, 0.28), windowMat);
  win.position.set(0, -innerR + 0.01, 0);
  group.add(win);

  return {
    group,
    ledPosition: { x: 0, y: -innerR + 0.03, z: 0 },
    radius: RING_RADIUS + RING_THICKNESS / 2,
  };
}
