import * as THREE from 'three';
import { MATS, box, cyl, mat } from './parts';
import {
  DOORS,
  FLOOR_Y,
  HULL_X0,
  HULL_X1,
  HULL_Z,
  ROOMS,
  WALL_H,
  type RoomId,
} from './layout';

/**
 * The room deck of the ship, split into three layers:
 * - `always`: far walls, low sills, stacks and turrets that never hide
 * - `interior`: floors, low partitions and room props (and the crew, added by main)
 * - `exterior`: near walls and the roof with its superstructure, which fade out in cutaway view
 */
export interface HullParts {
  always: THREE.Group;
  interior: THREE.Group;
  exterior: THREE.Group;
  floors: Map<RoomId, THREE.Mesh>;
  stackTops: THREE.Object3D[];
  ventPoint: THREE.Object3D;
  furnaceDoor: THREE.Mesh;
  turrets: Record<'turretL' | 'turretR', THREE.Group>;
  /** 1 = exterior fully visible, 0 = full cutaway. */
  setExteriorOpacity(alpha: number): void;
  /** Tint a room's floor: hover highlight and damage. */
  setRoomTint(id: RoomId, hover: boolean, damage: number, flash: number): void;
}

const WALL_T = 0.16;
const PARTITION_H = 0.75;
const DOOR_W = 1.15;
const ROOF_Y = FLOOR_Y + WALL_H;

/** Boxes along a straight wall segment, leaving gaps at door positions. */
function wallWithGaps(
  axis: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  doors: number[],
  height: number,
  m: THREE.Material,
  y0: number,
): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const cuts = [...doors].sort((a, b) => a - b);
  let start = from;
  const pieces: [number, number][] = [];
  for (const d of cuts) {
    pieces.push([start, d - DOOR_W / 2]);
    start = d + DOOR_W / 2;
  }
  pieces.push([start, to]);
  for (const [a, b] of pieces) {
    const len = b - a;
    if (len <= 0.05) continue;
    const mid = (a + b) / 2;
    const mesh =
      axis === 'x'
        ? box(len, height, WALL_T, m, mid, y0 + height / 2, fixed)
        : box(WALL_T, height, len, m, fixed, y0 + height / 2, mid);
    out.push(mesh);
  }
  return out;
}

export function buildHull(): HullParts {
  const always = new THREE.Group();
  const interior = new THREE.Group();
  const exterior = new THREE.Group();
  const floors = new Map<RoomId, THREE.Mesh>();
  const floorMats = new Map<RoomId, THREE.MeshStandardMaterial>();
  const len = HULL_X1 - HULL_X0;
  const midX = (HULL_X0 + HULL_X1) / 2;

  // --- Floors (also the click targets for rooms) ----------------------------
  for (const r of ROOMS) {
    const fm = mat(r.floor, { roughness: 0.9 });
    floorMats.set(r.id, fm);
    const f = box(r.x1 - r.x0 - 0.04, 0.12, r.z1 - r.z0 - 0.04, fm, (r.x0 + r.x1) / 2, FLOOR_Y + 0.06, (r.z0 + r.z1) / 2);
    f.castShadow = false;
    f.userData.roomId = r.id;
    floors.set(r.id, f);
    interior.add(f);
    // Plank / grate lines for texture.
    const lines = Math.floor((r.x1 - r.x0) / 0.6);
    for (let i = 1; i < lines; i++) {
      const l = box(0.04, 0.02, r.z1 - r.z0 - 0.2, MATS.ironDark, r.x0 + i * 0.6, FLOOR_Y + 0.13, (r.z0 + r.z1) / 2);
      l.castShadow = false;
      interior.add(l);
    }
  }

  // --- Low partitions between rooms, with door gaps ---------------------------
  const doorsOn = (pred: (x: number, z: number) => boolean, pick: (x: number, z: number) => number) =>
    DOORS.filter(([, , x, z]) => pred(x, z)).map(([, , x, z]) => pick(x, z));
  const partitions: THREE.Mesh[] = [
    ...wallWithGaps('z', 3.9, -HULL_Z, HULL_Z, doorsOn((x) => x === 3.9, (_x, z) => z), PARTITION_H, MATS.iron, FLOOR_Y),
    ...wallWithGaps('z', 0, -HULL_Z, HULL_Z, doorsOn((x) => x === 0, (_x, z) => z), PARTITION_H, MATS.iron, FLOOR_Y),
    ...wallWithGaps('z', -3.9, -HULL_Z, HULL_Z, doorsOn((x) => x === -3.9, (_x, z) => z), PARTITION_H, MATS.iron, FLOOR_Y),
    ...wallWithGaps('x', 0, 0, 3.9, doorsOn((x, z) => z === 0 && x > 0, (x) => x), PARTITION_H, MATS.iron, FLOOR_Y),
    ...wallWithGaps('x', 0, HULL_X0, -3.9, doorsOn((x, z) => z === 0 && x < 0, (x) => x), PARTITION_H, MATS.iron, FLOOR_Y),
  ];
  for (const p of partitions) interior.add(p);
  // Brass caps on partition tops.
  for (const p of partitions) {
    const g = p.geometry as THREE.BoxGeometry;
    const cap = box(g.parameters.width + 0.04, 0.06, g.parameters.depth + 0.04, MATS.brass);
    cap.position.copy(p.position);
    cap.position.y = FLOOR_Y + PARTITION_H + 0.03;
    cap.castShadow = false;
    interior.add(cap);
  }

  // --- Far walls (port side -Z and stern -X): always visible --------------------
  always.add(box(len, WALL_H, WALL_T, MATS.iron, midX, FLOOR_Y + WALL_H / 2, -HULL_Z - WALL_T / 2));
  always.add(box(WALL_T, WALL_H, HULL_Z * 2, MATS.iron, HULL_X0 - WALL_T / 2, FLOOR_Y + WALL_H / 2, 0));
  for (let i = 0; i < 5; i++) {
    const p = box(2.6, 1.8, 0.15, i % 2 ? MATS.rust : MATS.iron, -6.2 + i * 3.0, FLOOR_Y + 1.2, -HULL_Z - 0.2);
    p.rotation.z = i % 2 ? -0.02 : 0.015;
    always.add(p);
  }
  // Inside of the far walls: pipes and lamps so the cutaway has something to look at.
  const pipe = cyl(0.09, 0.09, len - 0.4, MATS.brass, 6);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(midX, FLOOR_Y + WALL_H - 0.35, -HULL_Z + 0.18);
  always.add(pipe);
  const lampMat = mat(0xffd08a, { emissive: 0xffa040, emissiveIntensity: 1.8 });
  for (const lx of [5.6, 2.0, -2.0, -5.8]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 4), lampMat);
    lamp.position.set(lx, FLOOR_Y + WALL_H - 0.7, -HULL_Z + 0.2);
    always.add(lamp);
  }
  // Low sills on the near sides so rooms still read as enclosed in cutaway.
  always.add(box(len, 0.45, WALL_T, MATS.ironDark, midX, FLOOR_Y + 0.22, HULL_Z + WALL_T / 2));
  always.add(box(WALL_T, 0.45, HULL_Z * 2, MATS.ironDark, HULL_X1 + WALL_T / 2, FLOOR_Y + 0.22, 0));
  always.add(box(len + 0.3, 0.18, HULL_Z * 2 + 0.5, MATS.brass, midX, FLOOR_Y - 0.02, 0)); // brass deck rim

  // --- Room props ------------------------------------------------------------
  // Bridge: helm wheel and a chart console facing forward.
  const console_ = box(0.7, 1.0, 2.6, MATS.iron, 6.95, FLOOR_Y + 0.5, 0);
  interior.add(console_);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 5, 10), MATS.brass);
  wheel.position.set(6.55, FLOOR_Y + 1.25, 0);
  wheel.rotation.y = Math.PI / 2;
  wheel.castShadow = true;
  interior.add(wheel);
  const chart = box(1.2, 0.08, 1.0, mat(0xd8c9a0), 5.0, FLOOR_Y + 0.95, -2.2);
  interior.add(chart, box(1.2, 0.9, 1.0, MATS.wood, 5.0, FLOOR_Y + 0.45, -2.2));

  // Boiler: furnace with a glowing door, a pressure tank and a coal pile.
  interior.add(box(1.8, 1.9, 2.4, MATS.rust, -2.5, FLOOR_Y + 0.95, 0));
  interior.add(box(1.9, 0.2, 2.5, MATS.brass, -2.5, FLOOR_Y + 1.95, 0));
  const furnaceDoor = box(0.06, 0.7, 0.9, mat(0xff8a2a, { emissive: 0xff5a10, emissiveIntensity: 2.2 }), -1.58, FLOOR_Y + 0.6, 0);
  furnaceDoor.castShadow = false;
  interior.add(furnaceDoor);
  const tank = cyl(0.55, 0.55, 2.0, MATS.brass, 10);
  tank.position.set(-3.3, FLOOR_Y + 1.0, 2.55);
  interior.add(tank);
  const coalMat = mat(0x1e1c1a, { roughness: 1 });
  for (let i = 0; i < 6; i++) {
    const c = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 + (i % 3) * 0.06, 0), coalMat);
    c.position.set(-0.55 - (i % 2) * 0.3, FLOOR_Y + 0.2, -0.35 + i * 0.14);
    c.castShadow = true;
    interior.add(c);
  }
  const ventPoint = new THREE.Object3D();
  ventPoint.position.set(-3.3, FLOOR_Y + 2.2, 2.55);
  interior.add(ventPoint);

  // Stacks stand against the far (port) wall so they don't hide the rooms in cutaway;
  // a flue runs back to them from the furnace.
  const stackTops: THREE.Object3D[] = [];
  const flue = box(0.5, 0.5, 1.6, MATS.ironDark, -2.5, FLOOR_Y + 1.7, -2.0);
  interior.add(flue);
  for (const sx of [-3.2, -1.8]) {
    const stack = cyl(0.38, 0.45, 6.6, MATS.ironDark, 10);
    stack.position.set(sx, FLOOR_Y + 3.3, -2.75);
    always.add(stack);
    const ring = cyl(0.52, 0.52, 0.28, MATS.brass, 10);
    ring.position.set(sx, FLOOR_Y + 6.4, -2.75);
    always.add(ring);
    const top = new THREE.Object3D();
    top.position.set(sx, FLOOR_Y + 6.7, -2.75);
    always.add(top);
    stackTops.push(top);
  }

  // Turret rooms: seat, ammo crate and a feed column to the sponson turret.
  const turrets = {} as Record<'turretL' | 'turretR', THREE.Group>;
  for (const [id, side] of [
    ['turretL', -1],
    ['turretR', 1],
  ] as const) {
    interior.add(box(0.6, 0.5, 0.6, MATS.ironDark, 2.0, FLOOR_Y + 0.25, side * 2.75));
    interior.add(box(0.7, 0.6, 0.5, MATS.wood, 3.2, FLOOR_Y + 0.3, side * 0.6));
    interior.add(box(0.5, 0.45, 0.5, MATS.wood, 0.6, FLOOR_Y + 0.22, side * 0.6));
    // Sponson outside the hull wall.
    const sponson = new THREE.Group();
    sponson.position.set(2.0, FLOOR_Y + 1.0, side * (HULL_Z + 0.85));
    sponson.add(cyl(0.95, 1.1, 0.5, MATS.ironDark, 10));
    const ring = cyl(1.0, 1.0, 0.12, MATS.brass, 10);
    ring.position.y = 0.3;
    sponson.add(ring);
    const t = new THREE.Group();
    t.position.y = 0.35;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), MATS.iron);
    dome.castShadow = true;
    t.add(dome);
    const barrel = cyl(0.12, 0.15, 1.9, MATS.brass, 6);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.35, side * 1.05);
    t.add(barrel);
    t.rotation.y = side * -0.35;
    sponson.add(t);
    always.add(sponson);
    turrets[id] = t;
  }

  // Workshop: bench, anvil, scrap bin.
  interior.add(box(2.6, 0.85, 0.6, MATS.wood, -5.8, FLOOR_Y + 0.42, HULL_Z - 0.4));
  interior.add(box(0.5, 0.25, 0.3, MATS.iron, -6.4, FLOOR_Y + 0.98, HULL_Z - 0.4));
  interior.add(box(0.4, 0.6, 0.4, MATS.ironDark, -4.5, FLOOR_Y + 0.3, 0.6));
  interior.add(box(0.8, 0.12, 0.35, MATS.ironDark, -4.5, FLOOR_Y + 0.66, 0.6));
  interior.add(box(0.9, 0.6, 0.9, MATS.rust, -7.2, FLOOR_Y + 0.3, 0.6));

  // Cargo: stacked crates and a barrel.
  const crates: [number, number, number, number][] = [
    [-7.1, 0.5, -2.6, 1.0],
    [-7.1, 0.5, -1.5, 1.0],
    [-6.0, 0.45, -2.7, 0.9],
    [-7.1, 1.45, -2.4, 0.9],
    [-4.6, 0.4, -2.7, 0.8],
  ];
  for (const [x, y, z, s] of crates) {
    const c = box(s, s, s, MATS.wood, x, FLOOR_Y + y, z);
    c.rotation.y = (x + z) * 0.2;
    interior.add(c);
  }
  const barrel = cyl(0.35, 0.35, 0.9, MATS.rust, 8);
  barrel.position.set(-6.9, FLOOR_Y + 0.45, -0.5);
  interior.add(barrel);

  // --- Exterior: near walls and roof (fades in cutaway) -------------------------
  exterior.add(box(len, WALL_H, WALL_T, MATS.iron, midX, FLOOR_Y + WALL_H / 2, HULL_Z + WALL_T / 2));
  exterior.add(box(WALL_T, WALL_H, HULL_Z * 2, MATS.iron, HULL_X1 + WALL_T / 2, FLOOR_Y + WALL_H / 2, 0));
  for (let i = 0; i < 5; i++) {
    if (i === 3) continue; // sponson sits here
    const p = box(2.6, 1.8, 0.15, i % 2 ? MATS.rust : MATS.iron, -6.2 + i * 3.0, FLOOR_Y + 1.3, HULL_Z + 0.24);
    p.rotation.z = i % 2 ? 0.02 : -0.015;
    exterior.add(p);
  }
  exterior.add(box(len + 0.2, 0.3, HULL_Z * 2 + 0.3, MATS.ironDark, midX, ROOF_Y + 0.15, 0)); // roof
  exterior.add(box(len + 0.3, 0.16, HULL_Z * 2 + 0.4, MATS.brass, midX, ROOF_Y + 0.02, 0)); // trim band
  // Bridge cabin with lit windows.
  const cabin = new THREE.Group();
  cabin.position.set(5.6, ROOF_Y + 0.3, 0);
  cabin.add(box(3.0, 1.6, 4.4, MATS.iron, 0, 0.8, 0));
  cabin.add(box(3.4, 0.22, 4.8, MATS.brass, 0, 1.7, 0));
  for (let i = 0; i < 3; i++) {
    const w = box(0.1, 0.55, 1.0, MATS.window, 1.52, 0.95, -1.3 + i * 1.3);
    w.castShadow = false;
    cabin.add(w);
  }
  for (const side of [-1, 1]) {
    const w = box(1.8, 0.55, 0.1, MATS.window, 0.1, 0.95, side * 2.22);
    w.castShadow = false;
    cabin.add(w);
  }
  exterior.add(cabin);
  // Boiler housing on the roof around the stacks.
  exterior.add(box(2.6, 0.8, 1.6, MATS.rust, -2.5, ROOF_Y + 0.7, -2.2));
  // Cargo deck: tarp-covered crates and railings.
  exterior.add(box(1.8, 0.9, 2.2, MATS.canvas, -6.0, ROOF_Y + 0.75, -1.2));
  exterior.add(box(1.0, 1.0, 1.0, MATS.wood, -6.4, ROOF_Y + 0.8, 1.4));
  for (const side of [-1, 1]) exterior.add(box(5.0, 0.1, 0.1, MATS.brass, -5.2, ROOF_Y + 1.0, side * (HULL_Z - 0.1)));

  // Exterior gets its own material copies so fading does not affect the rest of the ship.
  const fadeMats: THREE.MeshStandardMaterial[] = [];
  const cloned = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  exterior.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let c = cloned.get(src);
    if (!c) {
      c = src.clone();
      cloned.set(src, c);
      fadeMats.push(c);
    }
    mesh.material = c;
  });

  const base = new Map<RoomId, THREE.Color>();
  for (const r of ROOMS) base.set(r.id, new THREE.Color(r.floor));
  const tmp = new THREE.Color();
  const hoverCol = new THREE.Color(0xffd27a);
  const damageCol = new THREE.Color(0xd0301a);

  return {
    always,
    interior,
    exterior,
    floors,
    stackTops,
    ventPoint,
    furnaceDoor,
    turrets,
    setExteriorOpacity(alpha: number) {
      exterior.visible = alpha > 0.02;
      for (const m of fadeMats) {
        m.opacity = alpha;
        m.transparent = alpha < 0.99;
        m.depthWrite = alpha > 0.5;
      }
      exterior.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = alpha > 0.5;
      });
    },
    setRoomTint(id, hover, damage, flash) {
      const m = floorMats.get(id)!;
      tmp.copy(base.get(id)!);
      if (damage > 0) tmp.lerp(damageCol, Math.min(0.6, damage * 0.6) * (0.6 + 0.4 * flash));
      m.color.copy(tmp);
      m.emissive.copy(hover ? hoverCol : tmp.setRGB(0, 0, 0));
      m.emissiveIntensity = hover ? 0.18 : 0;
    },
  };
}
