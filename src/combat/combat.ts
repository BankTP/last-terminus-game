import * as THREE from 'three';
import { terrainHeight } from '../world/ground';
import { HULL_X0, HULL_X1, HULL_Z, roomAt, type RoomId } from '../ship/layout';
import type { Ship } from '../ship/ship';
import type { ShipSim } from '../sim/shipSim';
import type { CrewMember } from '../crew/crew';
import { UPGRADE_EFFECTS } from '../game/economy';

/**
 * Auto-battle (GDD): turrets fire on their own; the player wins through crew placement,
 * the steam split and speed. Enemies come from port, starboard and the rear.
 * Everything here lives in the ship's frame: the ship sits at the origin facing +X and
 * the ground scrolls, so an enemy's x changes by (its ground speed − ship speed).
 */

export const COMBAT = {
  rustmite: { hp: 10, speed: 9, bite: 2, hullBite: 0.3, scrap: 1 },
  buggy: { hp: 40, speedMult: 1.1, shotDamage: 5, roomDamage: 8, shotEvery: 3, range: 26, scrap: 8 },
  normalSpeed: 6.5,
  turret: { range: 32, interval: 0.8, damage: 4, hit: 0.8, gunnerHit: 0.92, pressureUse: 1, minPressure: 5 },
  evade: { manned: 0.1, navigator: 0.2, boost: 0.1 },
  blast: { cost: 35, cooldown: 15, radius: 4.5 },
  escapeLag: 40,
} as const;

type Kind = 'rustmite' | 'buggy';

interface Enemy {
  kind: Kind;
  hp: number;
  mesh: THREE.Group;
  x: number;
  z: number;
  state: 'approach' | 'latched' | 'dead' | 'escaped';
  /** Latch point on the hull (ship-local XZ) for rustmites; station-keeping spot for buggies. */
  tx: number;
  tz: number;
  room: RoomId | null;
  shotTimer: number;
  phase: number;
  spawnDelay: number;
}

export interface CombatCallbacks {
  onKill: (kind: Kind, at: THREE.Vector3) => void;
  onShot?: (friendly: boolean) => void;
  onShipHit: (room: RoomId | null) => void;
  onEvade: () => void;
  onBlast: () => void;
  onEscape: () => void;
}

const flat = (c: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.8, ...extra });

const MITE_SHELL = flat(0x5c6b3a, { metalness: 0.3 });
const MITE_LEG = flat(0x2a2620);
const MITE_EYE = flat(0xff6a2a, { emissive: 0xff4a10, emissiveIntensity: 1.5 });
const BUGGY_BODY = flat(0x7a3b22, { metalness: 0.3 });
const BUGGY_DARK = flat(0x2b2724);
const BUGGY_SKIN = flat(0xc28d68);

function makeRustmite(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), MITE_SHELL);
  body.scale.set(1.3, 0.55, 1);
  body.position.y = 0.32;
  body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), MITE_SHELL);
  head.position.set(0.5, 0.3, 0);
  g.add(head);
  for (const z of [-0.08, 0.08]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 4, 3), MITE_EYE);
    eye.position.set(0.66, 0.36, z);
    g.add(eye);
  }
  for (let i = 0; i < 6; i++) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.5), MITE_LEG);
    const side = i < 3 ? -1 : 1;
    leg.position.set(-0.25 + (i % 3) * 0.25, 0.18, side * 0.38);
    leg.rotation.x = side * 0.5;
    leg.userData.leg = i;
    g.add(leg);
  }
  return g;
}

function makeBuggy(): THREE.Group {
  const g = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 1.5), BUGGY_BODY);
  chassis.position.y = 0.75;
  chassis.castShadow = true;
  g.add(chassis);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.35, 1.3), BUGGY_DARK);
  nose.position.set(1.3, 0.7, 0);
  nose.rotation.z = -0.25;
  g.add(nose);
  const cage = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 1.3), BUGGY_DARK);
  cage.position.set(-0.2, 1.35, 0);
  g.add(cage);
  for (const [x, z] of [
    [0.9, 0.8],
    [0.9, -0.8],
    [-0.9, 0.8],
    [-0.9, -0.8],
  ]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.35, 8), BUGGY_DARK);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, 0.42, z);
    w.castShadow = true;
    w.userData.wheel = true;
    g.add(w);
  }
  // Raider with a rifle on the back.
  const rider = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.6, 6), flat(0x4a3a2e));
  rider.position.set(-0.9, 1.35, 0);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), BUGGY_SKIN);
  head.position.set(-0.9, 1.78, 0);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.08), BUGGY_DARK);
  gun.position.set(-0.6, 1.55, 0);
  gun.userData.gun = true;
  g.add(rider, head, gun);
  return g;
}

export class Tracers {
  readonly lines: THREE.LineSegments;
  private readonly life: number[] = [];
  private readonly pos: Float32Array;
  private next = 0;
  constructor(max: number, color: number) {
    this.pos = new Float32Array(max * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    this.lines.frustumCulled = false;
    for (let i = 0; i < max; i++) this.life.push(0);
  }
  add(a: THREE.Vector3, b: THREE.Vector3): void {
    const i = this.next;
    this.next = (this.next + 1) % this.life.length;
    this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    this.life[i] = 0.09;
  }
  update(dt: number): void {
    for (let i = 0; i < this.life.length; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) this.pos.fill(0, i * 6, i * 6 + 6);
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

export class Combat {
  readonly group = new THREE.Group();
  private enemies: Enemy[] = [];
  private readonly turretCooldown = { turretL: 0, turretR: 0 };
  private readonly turretFiring = { turretL: false, turretR: false };
  private readonly friendly = new Tracers(24, 0xffd27a);
  private readonly hostile = new Tracers(16, 0xff5a3a);
  blastCooldown = 0;
  /** 0..1: how close the raiders are to giving up the chase (GDD chase gauge). */
  chaseGauge = 0;
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();

  constructor(
    private readonly ship: Ship,
    private readonly sim: ShipSim,
    private readonly cb: CombatCallbacks,
  ) {
    this.group.add(this.friendly.lines, this.hostile.lines);
  }

  get active(): boolean {
    return this.enemies.some((e) => e.state === 'approach' || e.state === 'latched');
  }

  get raidersActive(): boolean {
    return this.enemies.some((e) => e.kind === 'buggy' && e.state === 'approach');
  }

  get latchedCount(): number {
    return this.enemies.filter((e) => e.state === 'latched').length;
  }

  get aliveCount(): number {
    return this.enemies.filter((e) => e.state === 'approach' || e.state === 'latched').length;
  }

  /** True while a turret is shooting this frame (draws pressure). */
  firing(id: 'turretL' | 'turretR'): boolean {
    return this.turretFiring[id];
  }

  spawnSwarm(count: number): void {
    for (let i = 0; i < count; i++) {
      // Mostly from the sides, some from the rear.
      const r = Math.random();
      let x: number;
      let z: number;
      let tx: number;
      let tz: number;
      if (r < 0.25) {
        x = -30 - Math.random() * 6;
        z = (Math.random() - 0.5) * 8;
        tx = HULL_X0 - 0.3;
        tz = THREE.MathUtils.clamp(z, -HULL_Z + 0.5, HULL_Z - 0.5);
      } else {
        const side = r < 0.62 ? -1 : 1;
        x = -8 + Math.random() * 22;
        z = side * (26 + Math.random() * 8);
        tx = HULL_X0 + 0.8 + Math.random() * (HULL_X1 - HULL_X0 - 1.6);
        tz = side * (HULL_Z + 0.35);
      }
      const room = roomAt(THREE.MathUtils.clamp(tx, HULL_X0 + 0.1, HULL_X1 - 0.1), THREE.MathUtils.clamp(tz, -HULL_Z + 0.1, HULL_Z - 0.1))?.id ?? null;
      this.add('rustmite', x, z, tx, tz, room, i * 0.45);
    }
  }

  spawnRaiders(count: number): void {
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.add('buggy', -16 - i * 5, side * 10, -1 + i * 3, side * (10 + Math.random() * 3), null, i * 1.2);
    }
  }

  steamBlast(): boolean {
    if (this.blastCooldown > 0 || this.sim.pressure < COMBAT.blast.cost) return false;
    this.sim.pressure -= COMBAT.blast.cost;
    this.blastCooldown = COMBAT.blast.cooldown;
    for (const e of this.enemies) {
      if (e.state === 'latched' || (e.state === 'approach' && e.kind === 'rustmite' && this.distToHull(e) < COMBAT.blast.radius)) {
        this.kill(e);
      }
    }
    this.cb.onBlast();
    return true;
  }

  canBlast(): boolean {
    return this.blastCooldown <= 0 && this.sim.pressure >= COMBAT.blast.cost;
  }

  clear(): void {
    for (const e of this.enemies) this.group.remove(e.mesh);
    this.enemies = [];
    this.chaseGauge = 0;
  }

  /**
   * @param turretMult fire-rate multiplier from the steam split (1 = balanced)
   */
  update(dt: number, shipSpeed: number, distance: number, crew: CrewMember[], gear: number, turretMult: number): void {
    this.blastCooldown = Math.max(0, this.blastCooldown - dt);
    this.turretFiring.turretL = false;
    this.turretFiring.turretR = false;
    if (dt <= 0) {
      this.friendly.update(0);
      this.hostile.update(0);
      return;
    }
    const buggySpeed = COMBAT.normalSpeed * COMBAT.buggy.speedMult;
    let anyRaider = false;

    for (const e of this.enemies) {
      if (e.state === 'dead' || e.state === 'escaped') continue;
      if (e.spawnDelay > 0) {
        e.spawnDelay -= dt;
        e.mesh.visible = false;
        continue;
      }
      e.mesh.visible = true;
      e.phase += dt;

      if (e.kind === 'rustmite') {
        if (e.state === 'approach') {
          const dx = e.tx - e.x;
          const dz = e.tz - e.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.6) {
            e.state = 'latched';
          } else {
            const sp = COMBAT.rustmite.speed;
            e.x += ((dx / d) * sp - shipSpeed) * dt;
            e.z += (dz / d) * sp * dt;
            e.mesh.rotation.y = Math.atan2(-dz, dx);
          }
          // Out-run: left far behind.
          if (e.x < -COMBAT.escapeLag - 5) e.state = 'escaped';
        }
        if (e.state === 'latched') {
          e.x = e.tx;
          e.z = e.tz;
          if (e.room) this.sim.damageRoom(e.room, COMBAT.rustmite.bite * dt);
          this.sim.damageHull(COMBAT.rustmite.hullBite * dt);
        }
        // Scuttle animation.
        const speed = e.state === 'latched' ? 30 : 22;
        for (const c of e.mesh.children) {
          if (c.userData.leg !== undefined) c.rotation.y = Math.sin(e.phase * speed + c.userData.leg) * 0.5;
        }
      } else {
        anyRaider = true;
        // Station-keeping: try to sit at (tx, tz) but never faster than the buggy can go.
        const want = shipSpeed + 1.6 * (e.tx - e.x);
        const vx = THREE.MathUtils.clamp(want, 0, buggySpeed) - shipSpeed;
        e.x += vx * dt;
        e.z += THREE.MathUtils.clamp(e.tz - e.z, -4 * dt, 4 * dt);
        e.mesh.rotation.y = 0;
        for (const c of e.mesh.children) if (c.userData.wheel) c.rotation.y -= (buggySpeed * dt) / 0.42;
        // Shoot when in range.
        e.shotTimer -= dt;
        const dist = Math.hypot(e.x, e.z);
        if (e.shotTimer <= 0 && dist < COMBAT.buggy.range) {
          e.shotTimer = COMBAT.buggy.shotEvery * (0.85 + Math.random() * 0.3);
          this.buggyShoot(e, crew, gear);
        }
        if (e.x < -COMBAT.escapeLag) e.state = 'escaped';
      }

      // Place the mesh in the world (ship frame), on the ground or on the hull.
      if (e.state === 'latched') {
        this.v.set(e.x, 3.6 + Math.sin(e.phase * 3) * 0.2, e.z);
        this.ship.body.localToWorld(this.v);
        e.mesh.position.copy(this.v);
        e.mesh.rotation.set(0, e.z > HULL_Z ? Math.PI / 2 : e.z < -HULL_Z ? -Math.PI / 2 : 0, 0);
      } else if (e.state === 'approach') {
        e.mesh.position.set(e.x, terrainHeight(distance + e.x, e.z), e.z);
      }
      if (e.state === 'escaped') e.mesh.visible = false;
    }
    // Chase gauge (GDD): fills while the ship out-runs the raiders, drains while it doesn't.
    // Full gauge, or leaving them far behind, ends the chase.
    if (anyRaider) {
      const rate = (shipSpeed - buggySpeed) / buggySpeed;
      this.chaseGauge = THREE.MathUtils.clamp(this.chaseGauge + (rate > 0 ? rate * 0.35 : rate * 0.15) * dt, 0, 1);
      if (this.chaseGauge >= 1) {
        for (const e of this.enemies) if (e.kind === 'buggy' && e.state === 'approach') e.state = 'escaped';
        this.cb.onEscape();
      }
    } else {
      this.chaseGauge = 0;
    }
    this.updateTurrets(dt, crew, turretMult);
    this.friendly.update(dt);
    this.hostile.update(dt);

    // Drop finished enemies.
    this.enemies = this.enemies.filter((e) => {
      if (e.state === 'dead' || e.state === 'escaped') {
        this.group.remove(e.mesh);
        return false;
      }
      return true;
    });
  }

  private updateTurrets(dt: number, crew: CrewMember[], turretMult: number): void {
    for (const id of ['turretL', 'turretR'] as const) {
      this.turretCooldown[id] = Math.max(0, this.turretCooldown[id] - dt);
      // Gunners keep shooting while they patch a damaged turret room, at half rate.
      const gunner = crew.find((c) => c.room === id && c.atPost && (c.activity === 'working' || c.activity === 'repairing'));
      if (!gunner) continue;
      const eff = this.sim.roomEfficiency(id);
      if (eff <= 0 || this.sim.pressure < COMBAT.turret.minPressure) continue;
      const turret = this.ship.hull.turrets[id];
      turret.getWorldPosition(this.v);
      const side = id === 'turretR' ? 1 : -1;
      // Arc: own side plus the rear.
      let best: Enemy | null = null;
      let bestD = Infinity;
      for (const e of this.enemies) {
        if (e.state !== 'approach' && e.state !== 'latched') continue;
        if (e.spawnDelay > 0) continue;
        const inArc = e.z * side > -1 || e.x < HULL_X0;
        if (!inArc) continue;
        const d = Math.hypot(e.x - this.v.x, e.z - this.v.z);
        if (d > COMBAT.turret.range) continue;
        // Prefer things on the hull, then the nearest.
        const score = e.state === 'latched' ? d - 100 : d;
        if (score < bestD) {
          bestD = score;
          best = e;
        }
      }
      if (!best) continue;
      this.turretFiring[id] = true;
      this.sim.pressure = Math.max(0, this.sim.pressure - COMBAT.turret.pressureUse * turretMult * dt);
      // Aim: barrel points along local ±Z at rotation 0.
      const local = this.w.copy(best.mesh.position);
      turret.parent!.worldToLocal(local);
      const aim = side > 0 ? Math.atan2(local.x, local.z) : Math.atan2(-local.x, -local.z);
      let diff = aim - turret.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      turret.rotation.y += diff * Math.min(1, dt * 10);

      if (this.turretCooldown[id] > 0) continue;
      const isGunner = gunner.role === 'gunner';
      const rate = (isGunner ? 1.25 : 1) * turretMult * eff * (gunner.activity === 'repairing' ? 0.5 : 1);
      this.turretCooldown[id] = COMBAT.turret.interval / Math.max(0.2, rate);
      let hitChance = isGunner ? COMBAT.turret.gunnerHit : COMBAT.turret.hit;
      if (best.state === 'latched') hitChance *= 0.6;
      const muzzle = this.v.clone();
      muzzle.y += 0.4;
      const target = best.mesh.position.clone();
      target.y += best.kind === 'buggy' ? 1 : 0.3;
      if (Math.random() < hitChance) {
        best.hp -= COMBAT.turret.damage * (this.sim.has('turrets') ? UPGRADE_EFFECTS.turretDamage : 1);
        if (best.hp <= 0) this.kill(best);
      } else {
        target.x += (Math.random() - 0.5) * 3;
        target.z += (Math.random() - 0.5) * 3;
      }
      this.friendly.add(muzzle, target);
      this.cb.onShot?.(true);
    }
  }

  private buggyShoot(e: Enemy, crew: CrewMember[], gear: number): void {
    const from = e.mesh.position.clone();
    from.y += 1.55;
    const to = new THREE.Vector3(THREE.MathUtils.randFloat(HULL_X0 + 1, HULL_X1 - 1), 4, Math.sign(e.z) * HULL_Z);
    // Evasion from the bridge (navigator better) and from boosting.
    const bridge = crew.filter((c) => c.room === 'bridge' && c.atPost);
    let evade = 0;
    if (bridge.length && this.sim.roomHp.bridge > 0) {
      evade = bridge.some((c) => c.role === 'navigator') ? COMBAT.evade.navigator : COMBAT.evade.manned;
      evade *= this.sim.roomEfficiency('bridge');
    }
    if (gear === 2) evade += COMBAT.evade.boost;
    const toWorld = to.clone();
    this.ship.body.localToWorld(toWorld);
    if (Math.random() < evade) {
      toWorld.y += 3;
      toWorld.x -= 4;
      this.hostile.add(from, toWorld);
      this.cb.onShot?.(false);
      this.cb.onEvade();
      return;
    }
    this.hostile.add(from, toWorld);
    this.cb.onShot?.(false);
    this.sim.damageHull(COMBAT.buggy.shotDamage);
    const room = roomAt(to.x, THREE.MathUtils.clamp(to.z, -HULL_Z + 0.1, HULL_Z - 0.1))?.id ?? null;
    if (room) this.sim.damageRoom(room, COMBAT.buggy.roomDamage);
    this.cb.onShipHit(room);
  }

  private kill(e: Enemy): void {
    e.state = 'dead';
    this.cb.onKill(e.kind, e.mesh.position.clone());
  }

  private distToHull(e: Enemy): number {
    const cx = THREE.MathUtils.clamp(e.x, HULL_X0, HULL_X1);
    const cz = THREE.MathUtils.clamp(e.z, -HULL_Z, HULL_Z);
    return Math.hypot(e.x - cx, e.z - cz);
  }

  private add(kind: Kind, x: number, z: number, tx: number, tz: number, room: RoomId | null, delay: number): void {
    const mesh = kind === 'rustmite' ? makeRustmite() : makeBuggy();
    mesh.visible = false;
    this.group.add(mesh);
    this.enemies.push({
      kind,
      hp: kind === 'rustmite' ? COMBAT.rustmite.hp : COMBAT.buggy.hp,
      mesh,
      x,
      z,
      state: 'approach',
      tx,
      tz,
      room,
      shotTimer: 1.5 + Math.random() * 1.5,
      phase: Math.random() * 10,
      spawnDelay: delay,
    });
  }

  /** Screen-edge markers: world positions of enemies that are alive. */
  positions(): THREE.Vector3[] {
    return this.enemies.filter((e) => e.state === 'approach' && e.spawnDelay <= 0).map((e) => e.mesh.position);
  }
}
