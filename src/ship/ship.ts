import * as THREE from 'three';
import { PALETTE } from '../palette';
import { terrainHeight } from '../world/ground';

/**
 * Exterior of the land ship, built from primitives. The ship faces +X.
 * Step 2 replaces the upper hull with a cutaway of rooms; the chassis,
 * tracks and stacks here are meant to stay.
 */

const TRACK_HALF_LEN = 6.2; // distance from track centre to each end-wheel centre
const TRACK_R = 1.15; // end-wheel radius
const TRACK_Z = 3.35; // track centre offset from ship centreline
const PLATE_SPACING = 0.52;
const STRAIGHT = TRACK_HALF_LEN * 2;
const PERIMETER = STRAIGHT * 2 + Math.PI * 2 * TRACK_R;
const PLATES_PER_TRACK = Math.floor(PERIMETER / PLATE_SPACING);

const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.75, ...extra });

const MATS = {
  iron: mat(PALETTE.iron, { metalness: 0.35, roughness: 0.6 }),
  ironDark: mat(PALETTE.ironDark, { metalness: 0.3, roughness: 0.7 }),
  brass: mat(PALETTE.brass, { metalness: 0.85, roughness: 0.35 }),
  rust: mat(PALETTE.rust, { metalness: 0.3, roughness: 0.8 }),
  canvas: mat(PALETTE.canvas, { roughness: 1 }),
  wood: mat(PALETTE.wood, { roughness: 0.9 }),
  window: mat(0xffc36b, { emissive: 0xff9a2e, emissiveIntensity: 1.4 }),
  lens: mat(0xfff2cc, { emissive: 0xffe3a0, emissiveIntensity: 2 }),
};

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cyl(rt: number, rb: number, h: number, m: THREE.Material, seg = 8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Point on the track loop at arc length s, in track-local (x, y) with the tangent angle. */
function trackPoint(s: number, out: { x: number; y: number; a: number }): void {
  s = ((s % PERIMETER) + PERIMETER) % PERIMETER;
  const arc = Math.PI * TRACK_R;
  if (s < STRAIGHT) {
    // Bottom run, front -> back (moves backward under the ship when s increases).
    out.x = TRACK_HALF_LEN - s;
    out.y = -TRACK_R;
    out.a = Math.PI;
    return;
  }
  s -= STRAIGHT;
  if (s < arc) {
    // Rear wheel, going up.
    const t = s / TRACK_R;
    out.x = -TRACK_HALF_LEN - Math.sin(t) * TRACK_R;
    out.y = -Math.cos(t) * TRACK_R;
    out.a = Math.PI + t;
    return;
  }
  s -= arc;
  if (s < STRAIGHT) {
    // Top run, back -> front.
    out.x = -TRACK_HALF_LEN + s;
    out.y = TRACK_R;
    out.a = 0;
    return;
  }
  s -= STRAIGHT;
  // Front wheel, going down.
  const t = s / TRACK_R;
  out.x = TRACK_HALF_LEN + Math.sin(t) * TRACK_R;
  out.y = Math.cos(t) * TRACK_R;
  out.a = t;
}

export class Ship {
  readonly root = new THREE.Group(); // positioned on terrain each frame
  readonly body = new THREE.Group(); // pitch/roll/vibration
  readonly stackTops: THREE.Object3D[] = [];
  readonly trackRears: THREE.Object3D[] = [];
  readonly headlight: THREE.SpotLight;
  private readonly plates: THREE.InstancedMesh;
  private readonly wheels: THREE.Mesh[] = [];
  private readonly furnaceLight: THREE.PointLight;
  private readonly lensMeshes: THREE.Mesh[] = [];
  private trackS = 0;
  private time = 0;
  private headlightOn = true;

  constructor() {
    this.root.add(this.body);
    const trackY = TRACK_R + 0.05;

    // --- Tracks -------------------------------------------------------------
    const plateGeo = new THREE.BoxGeometry(PLATE_SPACING * 0.86, 0.18, 1.9);
    this.plates = new THREE.InstancedMesh(plateGeo, MATS.ironDark, PLATES_PER_TRACK * 2);
    this.plates.castShadow = true;
    this.plates.receiveShadow = true;
    this.plates.frustumCulled = false;
    this.plates.position.y = trackY;
    this.body.add(this.plates);

    for (const side of [-1, 1]) {
      const z = side * TRACK_Z;
      // Track frame between the wheels.
      this.body.add(box(STRAIGHT, TRACK_R * 1.2, 1.4, MATS.iron, 0, trackY, z));
      // Road wheels: two big end wheels + small ones in between.
      const wheelXs = [-TRACK_HALF_LEN, -3.1, 0, 3.1, TRACK_HALF_LEN];
      for (const wx of wheelXs) {
        const big = Math.abs(wx) === TRACK_HALF_LEN;
        const r = big ? TRACK_R * 0.92 : 0.7;
        const w = cyl(r, r, 1.62, MATS.rust, big ? 10 : 8);
        w.rotation.x = Math.PI / 2;
        w.position.set(wx, big ? trackY : trackY - TRACK_R + r + 0.1, z);
        this.body.add(w);
        this.wheels.push(w);
        // Brass hub so rotation is visible.
        const hub = box(r * 1.3, 0.25, 1.7, MATS.brass);
        w.add(hub);
        hub.rotation.x = -Math.PI / 2;
      }
      const rear = new THREE.Object3D();
      rear.position.set(-TRACK_HALF_LEN - TRACK_R, 0.2, z);
      this.body.add(rear);
      this.trackRears.push(rear);
    }

    // --- Chassis and hull ---------------------------------------------------
    const deckY = trackY + TRACK_R + 0.25;
    this.body.add(box(16, 0.5, 8.4, MATS.ironDark, 0, deckY, 0)); // chassis plate
    this.body.add(box(15.4, 2.6, 6.6, MATS.iron, -0.2, deckY + 1.55, 0)); // lower hull
    this.body.add(box(15.6, 0.22, 6.8, MATS.brass, -0.2, deckY + 2.9, 0)); // brass trim band
    // Rusty armour panels along the sides.
    for (let i = 0; i < 5; i++) {
      for (const side of [-1, 1]) {
        const p = box(2.6, 1.8, 0.15, i % 2 ? MATS.rust : MATS.iron, -6 + i * 2.9, deckY + 1.5, side * 3.36);
        p.rotation.z = (i % 2 ? 0.02 : -0.015) * side;
        this.body.add(p);
      }
    }
    // Sloped plough plate at the front, braced by two struts.
    const plough = box(0.3, 2.6, 7.4, MATS.rust, 8.55, deckY + 0.55, 0);
    plough.rotation.z = 0.55;
    this.body.add(plough);
    for (const side of [-1, 1]) {
      const strut = box(1.6, 0.25, 0.25, MATS.ironDark, 8.0, deckY + 0.9, side * 2.6);
      strut.rotation.z = -0.4;
      this.body.add(strut);
    }

    const upperY = deckY + 3.0;

    // Bridge at the front with lit windows.
    const bridge = new THREE.Group();
    bridge.position.set(4.6, upperY, 0);
    bridge.add(box(4.2, 2.4, 5, MATS.iron, 0, 1.2, 0));
    bridge.add(box(4.6, 0.3, 5.4, MATS.brass, 0, 2.55, 0));
    for (let i = 0; i < 3; i++) {
      const w = box(0.12, 0.7, 1.1, MATS.window, 2.12, 1.5, -1.5 + i * 1.5);
      w.castShadow = false;
      bridge.add(w);
    }
    for (const side of [-1, 1]) {
      const w = box(2.6, 0.7, 0.12, MATS.window, 0.2, 1.5, side * 2.52);
      w.castShadow = false;
      bridge.add(w);
    }
    this.body.add(bridge);

    // Boiler house in the middle with two smokestacks.
    const boiler = new THREE.Group();
    boiler.position.set(-0.6, upperY, 0);
    boiler.add(box(4.6, 2.0, 5.4, MATS.rust, 0, 1.0, 0));
    const tank = cyl(1.5, 1.5, 4.2, MATS.brass, 12);
    tank.rotation.z = Math.PI / 2;
    tank.position.set(0, 2.4, 0);
    boiler.add(tank);
    for (const [sx, sz] of [
      [-0.6, -1.1],
      [0.8, 1.1],
    ]) {
      const stack = cyl(0.45, 0.55, 4.2, MATS.ironDark, 10);
      stack.position.set(sx, 4.4, sz);
      boiler.add(stack);
      const ring = cyl(0.62, 0.62, 0.3, MATS.brass, 10);
      ring.position.set(sx, 6.4, sz);
      boiler.add(ring);
      const top = new THREE.Object3D();
      top.position.set(sx, 6.7, sz);
      boiler.add(top);
      this.stackTops.push(top);
    }
    // Pipes running from boiler to bridge.
    for (const pz of [-1.9, 1.9]) {
      const pipe = cyl(0.16, 0.16, 3.6, MATS.brass, 6);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(2.2, 1.6, pz);
      boiler.add(pipe);
    }
    this.body.add(boiler);

    // Turrets on left and right.
    for (const side of [-1, 1]) {
      const t = new THREE.Group();
      t.position.set(1.8, upperY + 0.3, side * 3.0);
      t.add(cyl(0.9, 1.05, 0.6, MATS.ironDark, 10));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), MATS.iron);
      dome.position.y = 0.3;
      dome.castShadow = true;
      t.add(dome);
      const barrel = cyl(0.13, 0.16, 2.0, MATS.brass, 6);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.65, side * 1.1);
      t.add(barrel);
      t.rotation.y = side * -0.35;
      this.body.add(t);
    }

    // Cargo deck at the back: crates under a tarp.
    const cargo = new THREE.Group();
    cargo.position.set(-5.2, upperY, 0);
    const crateSpots: [number, number, number, number][] = [
      [-1.2, 0.55, -1.6, 1.1],
      [-1.2, 0.55, 0, 1.1],
      [0.2, 0.55, -1.6, 1.1],
      [0.2, 0.55, 1.5, 1.1],
      [-1.2, 0.55, 1.5, 1.1],
      [-0.5, 1.6, -0.8, 1.0],
    ];
    for (const [x, y, z, s] of crateSpots) {
      const c = box(s, s, s, MATS.wood, x, y, z);
      c.rotation.y = (x + z) * 0.3;
      cargo.add(c);
    }
    const tarp = box(1.9, 0.9, 2.4, MATS.canvas, 0.3, 1.5, 0.9);
    tarp.rotation.z = 0.12;
    cargo.add(tarp);
    // Railings.
    for (const side of [-1, 1]) cargo.add(box(4.6, 0.12, 0.12, MATS.brass, -0.4, 1.0, side * 3.1));
    this.body.add(cargo);

    // --- Lights ---------------------------------------------------------------
    for (const side of [-1, 1]) {
      const lamp = cyl(0.4, 0.4, 0.4, MATS.brass, 8);
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(9.0, deckY + 1.9, side * 2.2);
      this.body.add(lamp);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.33, 8), MATS.lens.clone());
      lens.rotation.y = Math.PI / 2;
      lens.position.set(9.21, deckY + 1.9, side * 2.2);
      this.body.add(lens);
      this.lensMeshes.push(lens);
    }
    this.headlight = new THREE.SpotLight(0xffe0a8, 60, 38, 0.42, 0.55, 1.4);
    this.headlight.position.set(9.3, deckY + 1.9, 0);
    this.headlight.target.position.set(24, -1, 0);
    this.body.add(this.headlight, this.headlight.target);

    this.furnaceLight = new THREE.PointLight(PALETTE.lamp, 12, 9, 1.6);
    this.furnaceLight.position.set(-0.6, upperY + 1.4, 3.2);
    this.body.add(this.furnaceLight);

    this.layoutPlates();
  }

  toggleHeadlight(): void {
    this.headlightOn = !this.headlightOn;
    this.headlight.visible = this.headlightOn;
    for (const l of this.lensMeshes) {
      (l.material as THREE.MeshStandardMaterial).emissiveIntensity = this.headlightOn ? 2 : 0;
    }
  }

  /**
   * @param dt seconds (0 while paused)
   * @param speed ground speed in units/s
   * @param distance travelled distance (world X under the ship's centre)
   */
  update(dt: number, speed: number, distance: number): void {
    this.time += dt;
    this.trackS += speed * dt;
    this.layoutPlates();
    for (const w of this.wheels) {
      const r = (w.geometry as THREE.CylinderGeometry).parameters.radiusTop;
      w.rotation.y -= (speed * dt) / r;
    }

    // Sit on the terrain: average height under the tracks, pitch from front/back, roll from sides.
    const hf = (terrainHeight(distance + 6, -TRACK_Z) + terrainHeight(distance + 6, TRACK_Z)) / 2;
    const hb = (terrainHeight(distance - 6, -TRACK_Z) + terrainHeight(distance - 6, TRACK_Z)) / 2;
    const hl = (terrainHeight(distance + 6, TRACK_Z) + terrainHeight(distance - 6, TRACK_Z)) / 2;
    const hr = (terrainHeight(distance + 6, -TRACK_Z) + terrainHeight(distance - 6, -TRACK_Z)) / 2;
    const targetY = Math.max(hf, hb, (hf + hb) / 2);
    const k = Math.min(1, dt * 4);
    this.root.position.y += (targetY - this.root.position.y) * k;
    this.root.rotation.z += (Math.atan2(hf - hb, 12) - this.root.rotation.z) * k;
    this.root.rotation.x += (Math.atan2(hr - hl, TRACK_Z * 2) - this.root.rotation.x) * k;

    // Engine vibration scales with speed.
    const vib = 0.015 + speed * 0.004;
    this.body.position.y = Math.sin(this.time * 31) * vib * 0.6 + Math.sin(this.time * 7.3) * vib;

    // Furnace flicker.
    this.furnaceLight.intensity = 10 + Math.sin(this.time * 13) * 2 + Math.sin(this.time * 29) * 1.5;
  }

  private layoutPlates(): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const axis = new THREE.Vector3(0, 0, 1);
    const pt = { x: 0, y: 0, a: 0 };
    let i = 0;
    for (const side of [-1, 1]) {
      for (let j = 0; j < PLATES_PER_TRACK; j++) {
        trackPoint(this.trackS + j * (PERIMETER / PLATES_PER_TRACK), pt);
        p.set(pt.x, pt.y, side * TRACK_Z);
        q.setFromAxisAngle(axis, pt.a);
        this.plates.setMatrixAt(i++, m.compose(p, q, one));
      }
    }
    this.plates.instanceMatrix.needsUpdate = true;
  }
}
