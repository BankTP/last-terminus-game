import * as THREE from 'three';
import { PALETTE } from '../palette';
import { FLOOR_Y } from './layout';
import { terrainHeight } from '../world/ground';
import { MATS, box, cyl } from './parts';
import { buildHull, type HullParts } from './hull';
import { FLOOR_Y as DECK_FLOOR, HULL_X0, HULL_X1, HULL_Z } from './layout';
import type { UpgradeId } from '../game/economy';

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
  readonly hull: HullParts;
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

    // --- Chassis, plough and the room deck ---------------------------------
    const deckY = trackY + TRACK_R + 0.25;
    this.body.add(box(16, 0.5, 8.4, MATS.ironDark, 0, deckY, 0)); // chassis plate
    const plough = box(0.3, 2.6, 7.4, MATS.rust, 8.55, deckY + 0.55, 0);
    plough.rotation.z = 0.55;
    this.body.add(plough);
    for (const side of [-1, 1]) {
      const strut = box(1.6, 0.25, 0.25, MATS.ironDark, 8.0, deckY + 0.9, side * 2.6);
      strut.rotation.z = -0.4;
      this.body.add(strut);
    }
    this.hull = buildHull();
    this.body.add(this.hull.always, this.hull.interior, this.hull.exterior);
    this.stackTops.push(...this.hull.stackTops);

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
    this.furnaceLight.position.set(-1.2, FLOOR_Y + 1.2, 0);
    this.body.add(this.furnaceLight);

    this.layoutPlates();
  }

  private readonly upgradeParts = new Map<UpgradeId, THREE.Object3D[]>();

  /** Upgrades change the ship's shape (GDD: progress you can see). Idempotent. */
  applyUpgrades(owned: Set<UpgradeId>): void {
    for (const id of owned) {
      if (this.upgradeParts.has(id)) continue;
      const parts: THREE.Object3D[] = [];
      if (id === 'turrets') {
        for (const [tid, side] of [
          ['turretL', -1],
          ['turretR', 1],
        ] as const) {
          const t = this.hull.turrets[tid];
          for (const off of [-0.26, 0.26]) {
            const b = cyl(0.11, 0.14, 2.3, MATS.brass, 6);
            b.rotation.x = Math.PI / 2;
            b.position.set(off, 0.35, side * 1.2);
            t.add(b);
            parts.push(b);
          }
          const shield = box(1.3, 0.7, 0.15, MATS.ironDark, 0, 0.45, side * 0.75);
          t.add(shield);
          parts.push(shield);
        }
      } else if (id === 'boiler') {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 6), MATS.brass);
        dome.position.set(-2.5, DECK_FLOOR + 2.45, 0);
        dome.castShadow = true;
        this.hull.interior.add(dome);
        parts.push(dome);
        for (const x of [-3.2, -1.8]) {
          for (const y of [2.6, 4.4]) {
            const ring = cyl(0.5, 0.5, 0.2, MATS.brass, 10);
            ring.position.set(x, DECK_FLOOR + y, -2.75);
            this.hull.always.add(ring);
            parts.push(ring);
          }
        }
      } else if (id === 'armour') {
        // Armoured skirts over both tracks.
        for (const side of [-1, 1]) {
          const skirt = box(HULL_X1 - HULL_X0 + 0.6, 1.1, 0.18, MATS.iron, (HULL_X0 + HULL_X1) / 2, DECK_FLOOR - 0.65, side * (HULL_Z + 1.0));
          this.body.add(skirt);
          parts.push(skirt);
          for (let i = 0; i < 6; i++) {
            const stripe = box(0.25, 1.12, 0.2, MATS.rust, HULL_X0 + 1.2 + i * 2.5, DECK_FLOOR - 0.65, side * (HULL_Z + 1.02));
            this.body.add(stripe);
            parts.push(stripe);
          }
        }
      }
      this.upgradeParts.set(id, parts);
    }
  }

  /** Lamps carry more weight at night: brighter, longer headlight beam. */
  setNight(n: number): void {
    this.headlight.intensity = 40 + n * 90;
    this.headlight.distance = 38 + n * 14;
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
