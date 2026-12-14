import * as THREE from 'three';
import {
  FLOOR_Y,
  ROLE_INFO,
  ROOM_BY_ID,
  routeBetween,
  type CrewDef,
  type Role,
  type RoomId,
} from '../ship/layout';

const WALK_SPEED = 1.7; // units per second inside the ship
const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a77c, flatShading: true, roughness: 0.8 });
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 });

export type CrewActivity = 'walking' | 'working' | 'repairing' | 'idle';

/** One crew member: a simple low-poly figure that walks door to door between rooms. */
export class CrewMember {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  readonly mesh = new THREE.Group();
  /** Room the crew member is assigned to (their destination). */
  room: RoomId;
  slot = 0;
  activity: CrewActivity = 'idle';
  /** 0..100; at 0 the crew member dies for good (GDD permadeath). */
  health = 100;
  /** Hazard exposure while on the ground, 0..100+. */
  exposure = 0;
  /** True while away from the ship on a landing; position is then driven by the landing. */
  onGround = false;
  /** Walking out to the deploy ramp; the landing takes over when the path ends. */
  exiting = false;
  /** Carrying a load back to the ship (landing). */
  carrying = false;
  private readonly figure = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly load: THREE.Mesh;
  private path: THREE.Vector2[] = [];
  private phase = Math.random() * 10;
  private facing = 0;

  constructor(def: CrewDef, room: RoomId, slot: number) {
    this.id = def.id;
    this.name = def.name;
    this.role = def.role;
    this.room = room;
    this.slot = slot;
    const info = ROLE_INFO[def.role];
    const flat = (c: number) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.8 });

    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.5, 6), flat(0x2e2a26));
    legs.position.y = 0.25;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.55, 6), flat(info.shirt));
    body.position.y = 0.76;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), skinMat);
    head.position.y = 1.18;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.16, 6), flat(info.hat));
    hat.position.y = 1.34;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 8), flat(info.hat));
    brim.position.y = 1.27;
    const armGeo = new THREE.BoxGeometry(0.09, 0.45, 0.09).translate(0, -0.2, 0);
    this.armL = new THREE.Mesh(armGeo, flat(info.shirt));
    this.armR = new THREE.Mesh(armGeo, flat(info.shirt));
    this.armL.position.set(0, 0.98, 0.26);
    this.armR.position.set(0, 0.98, -0.26);
    for (const m of [legs, body, head, hat, brim, this.armL, this.armR]) {
      m.castShadow = true;
      this.figure.add(m);
    }
    // Load carried on the back during landings.
    this.load = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.45), flat(0x8a5a32));
    this.load.position.set(-0.3, 0.95, 0);
    this.load.visible = false;
    this.load.castShadow = true;
    this.figure.add(this.load);
    this.mesh.add(this.figure);

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 16), ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.16;
    this.ring.visible = false;
    this.mesh.add(this.ring);

    // Invisible, generous hit box for clicking.
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.5, 0.7), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.75;
    hit.userData.crewId = this.id;
    this.mesh.add(hit);

    const [sx, sz] = ROOM_BY_ID[room].slots[slot];
    this.mesh.position.set(sx, FLOOR_Y + 0.12, sz);
  }

  get hitTarget(): THREE.Object3D {
    return this.mesh.children[this.mesh.children.length - 1];
  }

  get atPost(): boolean {
    return this.path.length === 0 && !this.onGround && !this.exiting;
  }

  private suit: THREE.Group | null = null;

  /** Protective suit Lv2: a breathing mask and an air tank. */
  setSuit(on: boolean): void {
    if (on && !this.suit) {
      const dark = new THREE.MeshStandardMaterial({ color: 0x2b2a28, flatShading: true, roughness: 0.6 });
      const brass = new THREE.MeshStandardMaterial({ color: 0xc9a352, flatShading: true, metalness: 0.8, roughness: 0.35 });
      this.suit = new THREE.Group();
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.26), dark);
      mask.position.set(0.15, 1.15, 0);
      const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 6), brass);
      filter.rotation.z = Math.PI / 2;
      filter.position.set(0.25, 1.1, 0);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.45, 6), brass);
      tank.position.set(-0.25, 0.85, 0);
      this.suit.add(mask, filter, tank);
      this.figure.add(this.suit);
    }
    if (this.suit) this.suit.visible = on;
  }

  setSelected(sel: boolean): void {
    this.ring.visible = sel;
  }

  /** Walk to a slot in another (or the same) room. */
  assign(room: RoomId, slot: number): void {
    const fromRoom = this.currentRoom();
    this.room = room;
    this.slot = slot;
    const route = routeBetween(fromRoom, room).map(([x, z]) => new THREE.Vector2(x, z));
    const [sx, sz] = ROOM_BY_ID[room].slots[slot];
    this.path = [...route, new THREE.Vector2(sx, sz)];
  }

  /** Walk an explicit list of ship-local points (used to leave the ship). */
  setPath(points: [number, number][]): void {
    this.path = points.map(([x, z]) => new THREE.Vector2(x, z));
  }

  get pathDone(): boolean {
    return this.path.length === 0;
  }

  /** Face a direction (radians, same convention as walking) — used on the ground. */
  face(angle: number): void {
    this.facing = angle;
  }

  /** The room the figure is standing in right now (may differ from `room` while walking). */
  currentRoom(): RoomId {
    const x = this.mesh.position.x;
    const z = this.mesh.position.z;
    for (const r of Object.values(ROOM_BY_ID)) {
      if (x >= r.x0 - 0.05 && x <= r.x1 + 0.05 && z >= r.z0 - 0.05 && z <= r.z1 + 0.05) return r.id;
    }
    return this.room;
  }

  update(dt: number): void {
    this.phase += dt;
    const p = this.mesh.position;
    if (this.path.length && !this.onGround) {
      this.activity = 'walking';
      const next = this.path[0];
      const dx = next.x - p.x;
      const dz = next.y - p.z;
      const d = Math.hypot(dx, dz);
      const step = WALK_SPEED * dt;
      if (d <= step) {
        p.x = next.x;
        p.z = next.y;
        this.path.shift();
      } else {
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
      }
      if (d > 0.01) this.facing = Math.atan2(-dz, dx);
    }
    // Turn smoothly toward the walking direction, or toward the room's work object when at post.
    let targetFacing = this.facing;
    if (!this.path.length && !this.onGround && !this.exiting) targetFacing = this.workFacing();
    let diff = targetFacing - this.figure.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.figure.rotation.y += diff * Math.min(1, dt * 8);

    this.load.visible = this.carrying;
    const t = this.phase;
    if (this.activity === 'walking') {
      this.figure.position.y = Math.abs(Math.sin(t * 9)) * 0.06;
      this.armL.rotation.z = Math.sin(t * 9) * 0.6;
      this.armR.rotation.z = -Math.sin(t * 9) * 0.6;
      this.figure.rotation.z = 0;
    } else if (this.activity === 'working' || this.activity === 'repairing') {
      // Shovelling / hammering: lean and swing both arms.
      const s = Math.sin(t * (this.activity === 'repairing' ? 10 : 5));
      this.figure.position.y = 0;
      this.figure.rotation.z = -0.12 - s * 0.1;
      this.armL.rotation.z = 0.9 + s * 0.6;
      this.armR.rotation.z = 0.9 + s * 0.6;
    } else {
      this.figure.position.y = Math.sin(t * 2) * 0.01;
      this.figure.rotation.z = 0;
      this.armL.rotation.z = 0.05;
      this.armR.rotation.z = 0.05;
    }
  }

  private workFacing(): number {
    // Face toward the room's main fixture.
    switch (this.room) {
      case 'boiler':
        return Math.PI; // toward the furnace (-X)
      case 'bridge':
        return 0; // toward the helm (+X)
      case 'turretL':
        return Math.PI / 2; // port side (-Z)
      case 'turretR':
        return -Math.PI / 2;
      case 'workshop':
        return -Math.PI / 2; // bench along +Z wall
      default:
        return Math.PI * 0.75;
    }
  }
}
