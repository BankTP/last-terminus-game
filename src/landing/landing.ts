import * as THREE from 'three';
import { terrainHeight } from '../world/ground';
import { FLOOR_Y, HULL_Z, routeBetween } from '../ship/layout';
import { MATS, box, cyl, mat } from '../ship/parts';
import { Tracers } from '../combat/combat';
import { rng } from '../noise';
import type { Ship } from '../ship/ship';
import type { ShipSim } from '../sim/shipSim';
import type { CrewManager } from '../crew/crewManager';
import type { CrewMember } from '../crew/crew';
import { UPGRADE_EFFECTS } from '../game/economy';

/**
 * Landing / scavenging (GDD): the ship stops, a team walks down the ramp, scavengers
 * fetch resources in the order the player clicked and carry them back; guards escort
 * and shoot. Exposure limits time on the ground, noise brings waves of Rustmites,
 * and everyone has to walk back before the ship can leave.
 */

export const LANDING = {
  walkSpeed: 2.3,
  carrySpeed: 1.7,
  exposureSeconds: 90, // basic suit lasts ~90 s (GDD)
  overExposureDamage: 3, // health/s once exposure is past the limit
  waveEvery: 30, // noise units per wave; noise rises 1/s plus gathering
  gatherNoise: 3,
  mite: { hp: 10, speed: 3.2, bite: 6 },
  guard: { range: 9, interval: 0.7, damage: 5, guardBonus: 1.5 },
  turret: { range: 16, interval: 0.9, damage: 4, hit: 0.85 },
  boilerFuelPerSec: 0.03, // keeping pressure up while parked (GDD)
} as const;

export type ResourceKind = 'scrap' | 'fuel' | 'relic';

interface ResourceNode {
  id: number;
  kind: ResourceKind;
  pos: THREE.Vector3;
  amount: number;
  reserved: number;
  perTrip: number;
  gatherTime: number;
  mesh: THREE.Group;
  baseScale: number;
}

type Job = 'idle' | 'toNode' | 'gather' | 'toRamp' | 'escort' | 'return';

interface Member {
  c: CrewMember;
  isGuard: boolean;
  job: Job;
  node: ResourceNode | null;
  timer: number;
  cooldown: number;
}

interface Mite {
  mesh: THREE.Group;
  hp: number;
  phase: number;
}

export interface LandingCallbacks {
  onGather: (kind: ResourceKind, amount: number) => void;
  onDeath: (c: CrewMember) => void;
  onWave: (n: number, size: number) => void;
  onShot?: () => void;
  onKill?: (at: THREE.Vector3) => void;
}

const RESOURCE_INFO: Record<ResourceKind, { name: string; amount: number; perTrip: number; gather: number }> = {
  scrap: { name: 'เศษเหล็ก', amount: 9, perTrip: 3, gather: 2 },
  fuel: { name: 'น้ำมันดิบ', amount: 15, perTrip: 5, gather: 3 },
  relic: { name: 'Relic', amount: 1, perTrip: 1, gather: 4 },
};

export function resourceName(k: ResourceKind): string {
  return RESOURCE_INFO[k].name;
}

function makeNodeMesh(kind: ResourceKind, r: () => number): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'scrap') {
    for (let i = 0; i < 6; i++) {
      const b = box(0.5 + r() * 0.9, 0.3 + r() * 0.5, 0.4 + r() * 0.8, i % 2 ? MATS.rust : MATS.iron);
      b.position.set((r() - 0.5) * 1.6, 0.25 + (i > 3 ? 0.4 : 0), (r() - 0.5) * 1.6);
      b.rotation.set(r() * 0.6, r() * 3, r() * 0.6);
      g.add(b);
    }
  } else if (kind === 'fuel') {
    const oil = mat(0x1d1a18, { roughness: 0.4, metalness: 0.2 });
    for (let i = 0; i < 4; i++) {
      const d = cyl(0.3, 0.3, 0.8, oil, 8);
      d.position.set((i % 2) * 0.7 - 0.35, 0.4, Math.floor(i / 2) * 0.7 - 0.35);
      g.add(d);
    }
    // Small derrick frame.
    for (const [x, z] of [
      [-0.6, -0.6],
      [0.6, -0.6],
      [0, 0.7],
    ]) {
      const leg = box(0.1, 2.6, 0.1, MATS.wood, x * 0.6 + 1.2, 1.3, z * 0.6);
      leg.rotation.z = -x * 0.15;
      g.add(leg);
    }
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.1, 10), oil);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(1.2, 0.04, 0);
    g.add(pool);
  } else {
    const glow = mat(0x3ad6c8, { emissive: 0x1fb8aa, emissiveIntensity: 1.6, metalness: 0.5 });
    const crate = box(0.9, 0.7, 0.7, mat(0x3a3f44, { metalness: 0.6, roughness: 0.4 }), 0, 0.35, 0);
    g.add(crate);
    const strip = box(0.92, 0.1, 0.72, glow, 0, 0.5, 0);
    strip.castShadow = false;
    g.add(strip);
    const light = new THREE.PointLight(0x3ad6c8, 6, 6, 1.5);
    light.position.y = 1.2;
    g.add(light);
    // Wreck around it.
    const wreck = box(2.4, 0.8, 1.4, MATS.rust, -1.2, 0.3, 0.8);
    wreck.rotation.set(0.2, 0.6, 0.15);
    g.add(wreck);
  }
  return g;
}

function makeMite(): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: 0x5c6b3a, flatShading: true, roughness: 0.8, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 0), shell);
  body.scale.set(1.3, 0.55, 1);
  body.position.y = 0.28;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18, 0), shell);
  head.position.set(0.45, 0.27, 0);
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 4, 3),
    new THREE.MeshStandardMaterial({ color: 0xff6a2a, emissive: 0xff4a10, emissiveIntensity: 1.5 }),
  );
  eye.position.set(0.6, 0.32, 0);
  g.add(body, head, eye);
  return g;
}

export class Landing {
  readonly group = new THREE.Group();
  active = false;
  recalled = false;
  noise = 0;
  wave = 0;
  readonly gathered: Record<ResourceKind, number> = { scrap: 0, fuel: 0, relic: 0 };
  readonly nodes: ResourceNode[] = [];
  queue: number[] = [];
  private members: Member[] = [];
  private mites: Mite[] = [];
  private readonly tracers = new Tracers(16, 0xffd27a);
  private readonly ramp: THREE.Mesh;
  private readonly turretCooldown = { turretL: 0, turretR: 0 };
  private distance = 0;
  /** Ground point at the foot of the ramp, and the ship-local exit inside the workshop. */
  readonly rampFoot = new THREE.Vector3();
  private readonly exitLocal: [number, number] = [-5.4, HULL_Z - 0.35];
  private readonly v = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly ship: Ship,
    private readonly sim: ShipSim,
    private readonly crew: CrewManager,
    private readonly cb: LandingCallbacks,
  ) {
    this.ramp = box(1.4, 0.12, 3.4, MATS.wood);
    this.ramp.visible = false;
    this.group.add(this.ramp, this.tracers.lines);
    scene.add(this.group);
  }

  get groundCount(): number {
    return this.members.length;
  }

  get allAboard(): boolean {
    return this.members.length === 0;
  }

  /** Seconds left before the most exposed crew member goes over the limit. */
  get exposureLeft(): number {
    let worst = 0;
    for (const m of this.members) if (m.c.onGround) worst = Math.max(worst, m.c.exposure);
    const rate = this.sim.has('suits') ? UPGRADE_EFFECTS.suitExposure : 1;
    return Math.max(0, ((100 - worst) / 100) * (LANDING.exposureSeconds / rate));
  }

  get exposureMax(): number {
    return LANDING.exposureSeconds / (this.sim.has('suits') ? UPGRADE_EFFECTS.suitExposure : 1);
  }

  get nextWaveIn(): number {
    return LANDING.waveEvery - (this.noise % LANDING.waveEvery);
  }

  get enemyCount(): number {
    return this.mites.length;
  }

  begin(distance: number, team: CrewMember[]): void {
    this.active = true;
    this.recalled = false;
    this.distance = distance;
    this.noise = 0;
    this.wave = 0;
    this.queue = [];
    this.gathered.scrap = this.gathered.fuel = this.gathered.relic = 0;

    // Ramp from the workshop wall down to the ground on the near (starboard) side.
    const top = new THREE.Vector3(this.exitLocal[0], FLOOR_Y, HULL_Z + 0.2);
    this.ship.body.localToWorld(top);
    this.rampFoot.set(top.x, terrainHeight(distance + top.x, HULL_Z + 3.4), HULL_Z + 3.4);
    this.ramp.position.copy(top).add(this.rampFoot).multiplyScalar(0.5);
    this.ramp.lookAt(this.rampFoot);
    this.ramp.visible = true;

    this.spawnNodes(distance);

    for (const c of team) {
      if (c.onGround || c.exiting) continue;
      this.crew.select(null);
      const route = routeBetween(c.currentRoom(), 'workshop');
      c.setPath([...route, this.exitLocal]);
      c.exiting = true;
      this.members.push({ c, isGuard: c.role === 'guard', job: 'idle', node: null, timer: 0, cooldown: 0 });
    }
  }

  recall(): void {
    this.recalled = true;
    for (const m of this.members) if (m.c.onGround) m.job = 'return';
  }

  /** Toggle a resource node in the gather queue (click order = priority). */
  toggleQueue(id: number): void {
    const i = this.queue.indexOf(id);
    if (i >= 0) this.queue.splice(i, 1);
    else this.queue.push(id);
  }

  nodeMeshes(): THREE.Object3D[] {
    return this.nodes.filter((n) => n.amount > 0).map((n) => n.mesh);
  }

  end(): void {
    this.active = false;
    this.ramp.visible = false;
    for (const n of this.nodes) this.group.remove(n.mesh);
    this.nodes.length = 0;
    for (const m of this.mites) this.group.remove(m.mesh);
    this.mites = [];
    this.queue = [];
  }

  update(dt: number): void {
    if (!this.active || dt <= 0) {
      this.tracers.update(0);
      return;
    }
    // Keep the boiler warm while parked.
    this.sim.fuel = Math.max(0, this.sim.fuel - LANDING.boilerFuelPerSec * dt);

    // Noise rises with time; every threshold brings a bigger wave.
    if (this.members.some((m) => m.c.onGround)) {
      this.noise += dt;
      const due = Math.floor(this.noise / LANDING.waveEvery);
      if (due > this.wave) {
        this.wave = due;
        const size = 1 + this.wave * 2;
        this.spawnWave(size);
        this.cb.onWave(this.wave, size);
      }
    }

    for (const m of [...this.members]) this.updateMember(m, dt);
    this.updateMites(dt);
    this.updateTurrets(dt);
    this.tracers.update(dt);

    for (const n of this.nodes) {
      const s = n.amount > 0 ? n.baseScale * (0.45 + 0.55 * (n.amount / RESOURCE_INFO[n.kind].amount)) : 0;
      n.mesh.scale.setScalar(Math.max(0.001, s));
      n.mesh.visible = n.amount > 0;
    }
  }

  // --- Crew on the ground ----------------------------------------------------------

  private updateMember(m: Member, dt: number): void {
    const c = m.c;
    if (c.exiting) {
      if (!c.pathDone) return; // still walking inside the ship
      // Step out onto the ramp foot.
      c.exiting = false;
      c.onGround = true;
      c.mesh.removeFromParent();
      this.group.add(c.mesh);
      c.mesh.position.copy(this.rampFoot);
      c.mesh.rotation.set(0, 0, 0);
      m.job = this.recalled ? 'return' : 'idle';
    }
    if (!c.onGround) return;

    // Hazard exposure.
    c.exposure += (100 / LANDING.exposureSeconds) * (this.sim.has('suits') ? UPGRADE_EFFECTS.suitExposure : 1) * dt;
    if (c.exposure > 100) c.health -= LANDING.overExposureDamage * dt;
    if (c.health <= 0) {
      this.kill(m);
      return;
    }

    const speed = c.carrying ? LANDING.carrySpeed : LANDING.walkSpeed;
    switch (m.job) {
      case 'idle': {
        if (m.isGuard) {
          m.job = 'escort';
          break;
        }
        const node = this.nextNode();
        if (node) {
          node.reserved += Math.min(node.perTrip, node.amount - node.reserved);
          m.node = node;
          m.job = 'toNode';
        } else {
          this.walkTo(c, this.rampFoot, speed, dt, 1.5);
          c.activity = c.activity === 'walking' ? 'walking' : 'idle';
        }
        break;
      }
      case 'toNode':
        if (!m.node || m.node.amount <= 0) {
          m.job = 'idle';
          break;
        }
        if (this.walkTo(c, m.node.pos, speed, dt, 1.2)) {
          m.job = 'gather';
          m.timer = m.node.gatherTime;
        }
        break;
      case 'gather':
        c.activity = 'working';
        m.timer -= dt;
        if (m.timer <= 0 && m.node) {
          const take = Math.min(m.node.perTrip, m.node.amount);
          m.node.amount -= take;
          m.node.reserved = Math.max(0, m.node.reserved - m.node.perTrip);
          m.timer = take; // remember the load size
          c.carrying = true;
          this.noise += LANDING.gatherNoise;
          m.job = 'toRamp';
        }
        break;
      case 'toRamp':
        if (this.walkTo(c, this.rampFoot, speed, dt, 0.8)) {
          if (c.carrying && m.node) {
            this.gathered[m.node.kind] += m.timer;
            this.cb.onGather(m.node.kind, m.timer);
          }
          c.carrying = false;
          m.node = null;
          m.job = this.recalled ? 'return' : 'idle';
        }
        break;
      case 'escort': {
        // Follow the scavenger furthest from the ship, shoot the nearest mite.
        const ward = this.members
          .filter((o) => !o.isGuard && o.c.onGround)
          .sort((a, b) => b.c.mesh.position.distanceTo(this.rampFoot) - a.c.mesh.position.distanceTo(this.rampFoot))[0];
        const target = ward ? ward.c.mesh.position : this.rampFoot;
        this.walkTo(c, target, LANDING.walkSpeed, dt, 1.8);
        this.guardShoot(m, dt);
        break;
      }
      case 'return':
        if (m.isGuard) this.guardShoot(m, dt);
        if (this.walkTo(c, this.rampFoot, speed, dt, 0.6)) {
          if (c.carrying && m.node) {
            this.gathered[m.node.kind] += m.timer;
            this.cb.onGather(m.node.kind, m.timer);
          }
          if (m.node) m.node.reserved = Math.max(0, m.node.reserved - m.node.perTrip);
          c.carrying = false;
          this.reboard(m);
        }
        break;
    }
  }

  /** Walk toward a point on the ground; true once within `stop` metres. */
  private walkTo(c: CrewMember, to: THREE.Vector3, speed: number, dt: number, stop: number): boolean {
    const p = c.mesh.position;
    const dx = to.x - p.x;
    const dz = to.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d <= stop) {
      if (c.activity === 'walking') c.activity = 'idle';
      return true;
    }
    const step = Math.min(d - stop * 0.5, speed * dt);
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
    p.y = terrainHeight(this.distance + p.x, p.z);
    c.face(Math.atan2(-dz, dx));
    c.activity = 'walking';
    return false;
  }

  private reboard(m: Member): void {
    const c = m.c;
    c.onGround = false;
    c.mesh.removeFromParent();
    this.ship.hull.interior.add(c.mesh);
    c.mesh.position.set(this.exitLocal[0], FLOOR_Y + 0.12, this.exitLocal[1]);
    this.crew.reboard(c);
    this.members.splice(this.members.indexOf(m), 1);
  }

  private kill(m: Member): void {
    this.members.splice(this.members.indexOf(m), 1);
    if (m.node) m.node.reserved = Math.max(0, m.node.reserved - m.node.perTrip);
    this.cb.onDeath(m.c);
  }

  private nextNode(): ResourceNode | null {
    for (const id of this.queue) {
      const n = this.nodes.find((x) => x.id === id);
      if (n && n.amount - n.reserved > 0) return n;
    }
    return null;
  }

  private guardShoot(m: Member, dt: number): void {
    m.cooldown = Math.max(0, m.cooldown - dt);
    if (m.cooldown > 0) return;
    const p = m.c.mesh.position;
    let best: Mite | null = null;
    let bestD: number = LANDING.guard.range;
    for (const mite of this.mites) {
      const d = mite.mesh.position.distanceTo(p);
      if (d < bestD) {
        bestD = d;
        best = mite;
      }
    }
    if (!best) return;
    m.cooldown = LANDING.guard.interval;
    best.hp -= LANDING.guard.damage * (m.c.role === 'guard' ? LANDING.guard.guardBonus : 1);
    const from = p.clone();
    from.y += 1;
    const to = best.mesh.position.clone();
    to.y += 0.3;
    this.tracers.add(from, to);
    this.cb.onShot?.();
    m.c.face(Math.atan2(-(to.z - from.z), to.x - from.x));
    if (best.hp <= 0) this.removeMite(best);
  }

  // --- Mites and turret support ------------------------------------------------------

  private spawnWave(size: number): void {
    for (let i = 0; i < size; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 30 + Math.random() * 6;
      const mesh = makeMite();
      mesh.position.set(Math.cos(a) * r, 0, Math.sin(a) * r + 6);
      this.group.add(mesh);
      this.mites.push({ mesh, hp: LANDING.mite.hp, phase: Math.random() * 10 });
    }
  }

  private updateMites(dt: number): void {
    const targets = this.members.filter((m) => m.c.onGround).map((m) => m.c);
    for (const mite of [...this.mites]) {
      mite.phase += dt;
      const p = mite.mesh.position;
      let target: CrewMember | null = null;
      let best = Infinity;
      for (const c of targets) {
        const d = c.mesh.position.distanceTo(p);
        if (d < best) {
          best = d;
          target = c;
        }
      }
      const goal = target ? target.mesh.position : this.rampFoot;
      const dx = goal.x - p.x;
      const dz = goal.z - p.z;
      const d = Math.hypot(dx, dz);
      if (target && d < 0.7) {
        target.health -= LANDING.mite.bite * dt;
        if (target.health <= 0) {
          const m = this.members.find((x) => x.c === target);
          if (m) this.kill(m);
        }
      } else if (d > 0.5) {
        p.x += (dx / d) * LANDING.mite.speed * dt;
        p.z += (dz / d) * LANDING.mite.speed * dt;
        mite.mesh.rotation.y = Math.atan2(-dz, dx);
      } else if (!target) {
        // Reached an empty ramp: the turrets' problem now, it just waits there.
      }
      p.y = terrainHeight(this.distance + p.x, p.z) + Math.abs(Math.sin(mite.phase * 20)) * 0.05;
    }
  }

  private updateTurrets(dt: number): void {
    for (const id of ['turretL', 'turretR'] as const) {
      this.turretCooldown[id] = Math.max(0, this.turretCooldown[id] - dt);
      if (this.turretCooldown[id] > 0) continue;
      const manned = this.crew.crew.some((c) => c.room === id && c.atPost);
      if (!manned || this.sim.roomEfficiency(id) <= 0 || this.sim.pressure < 5) continue;
      const turret = this.ship.hull.turrets[id];
      turret.getWorldPosition(this.v);
      let best: Mite | null = null;
      let bestD: number = LANDING.turret.range;
      for (const mite of this.mites) {
        const d = Math.hypot(mite.mesh.position.x - this.v.x, mite.mesh.position.z - this.v.z);
        if (d < bestD) {
          bestD = d;
          best = mite;
        }
      }
      if (!best) continue;
      this.turretCooldown[id] = LANDING.turret.interval;
      this.sim.pressure = Math.max(0, this.sim.pressure - 0.5);
      const side = id === 'turretR' ? 1 : -1;
      const local = best.mesh.position.clone();
      turret.parent!.worldToLocal(local);
      turret.rotation.y = side > 0 ? Math.atan2(local.x, local.z) : Math.atan2(-local.x, -local.z);
      const from = this.v.clone();
      from.y += 0.4;
      const to = best.mesh.position.clone();
      to.y += 0.3;
      if (Math.random() < LANDING.turret.hit) {
        best.hp -= LANDING.turret.damage * (this.sim.has('turrets') ? UPGRADE_EFFECTS.turretDamage : 1);
        if (best.hp <= 0) this.removeMite(best);
      } else {
        to.x += (Math.random() - 0.5) * 2;
      }
      this.tracers.add(from, to);
      this.cb.onShot?.();
    }
  }

  private removeMite(m: Mite): void {
    const i = this.mites.indexOf(m);
    if (i < 0) return;
    this.mites.splice(i, 1);
    this.group.remove(m.mesh);
    this.sim.scrap += 1;
    this.cb.onKill?.(m.mesh.position.clone());
  }

  private spawnNodes(distance: number): void {
    const r = rng(Math.floor(distance) + 99);
    const kinds: ResourceKind[] = ['scrap', 'scrap', 'scrap', 'fuel', 'fuel', 'relic'];
    let id = 1;
    for (const kind of kinds) {
      let x = 0;
      let z = 0;
      for (let tries = 0; tries < 30; tries++) {
        // Mostly on the near side of the ship so the camera can see them.
        const a = -0.3 * Math.PI + r() * 1.6 * Math.PI;
        const rad = kind === 'relic' ? 24 + r() * 6 : 9 + r() * 13;
        x = Math.cos(a) * rad * 1.1;
        z = Math.sin(a) * rad * 0.8 + 6;
        const clearOfShip = Math.abs(x) > 11 || Math.abs(z) > 7;
        const clearOfOthers = this.nodes.every((n) => Math.hypot(n.pos.x - x, n.pos.z - z) > 5);
        if (clearOfShip && clearOfOthers) break;
      }
      const info = RESOURCE_INFO[kind];
      const mesh = makeNodeMesh(kind, r);
      const pos = new THREE.Vector3(x, terrainHeight(distance + x, z), z);
      mesh.position.copy(pos);
      mesh.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.userData.nodeId = id;
        }
      });
      this.group.add(mesh);
      this.nodes.push({
        id: id++,
        kind,
        pos,
        amount: info.amount,
        reserved: 0,
        perTrip: info.perTrip,
        gatherTime: info.gather,
        mesh,
        baseScale: 1,
      });
    }
  }
}
