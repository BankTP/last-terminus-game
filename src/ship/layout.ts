/**
 * Room layout of the starting ship, in ship-local XZ (ship faces +X, +Z is starboard/right).
 * Rooms are axis-aligned rectangles that share walls; crew walk between rooms through
 * door points on those shared walls, so paths are straight lines inside convex rooms.
 */

export type RoomId = 'bridge' | 'turretL' | 'turretR' | 'boiler' | 'workshop' | 'cargo';
export type Role = 'engineer' | 'gunner' | 'mechanic' | 'navigator' | 'guard';

export interface RoomDef {
  id: RoomId;
  name: string; // short Thai label for the HUD
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Work spots; the room holds at most this many crew. */
  slots: [number, number][];
  /** Role that gets the efficiency bonus here (GDD crew table). */
  specialty: Role | null;
  floor: number; // floor colour
}

export const FLOOR_Y = 2.85; // top of the chassis plate
export const WALL_H = 2.6;
export const HULL_X0 = -7.8;
export const HULL_X1 = 7.5;
export const HULL_Z = 3.25;

export const ROOMS: RoomDef[] = [
  {
    id: 'bridge',
    name: 'สะพานเดินเรือ',
    x0: 3.9,
    x1: HULL_X1,
    z0: -HULL_Z,
    z1: HULL_Z,
    slots: [[6.2, 0]],
    specialty: 'navigator',
    floor: 0x6b4a2e,
  },
  {
    id: 'turretL',
    name: 'ป้อมซ้าย',
    x0: 0,
    x1: 3.9,
    z0: -HULL_Z,
    z1: 0,
    slots: [[2.0, -2.2]],
    specialty: 'gunner',
    floor: 0x55514b,
  },
  {
    id: 'turretR',
    name: 'ป้อมขวา',
    x0: 0,
    x1: 3.9,
    z0: 0,
    z1: HULL_Z,
    slots: [[2.0, 2.2]],
    specialty: 'gunner',
    floor: 0x55514b,
  },
  {
    id: 'boiler',
    name: 'หม้อไอน้ำ',
    x0: -3.9,
    x1: 0,
    z0: -HULL_Z,
    z1: HULL_Z,
    slots: [
      [-0.9, 1.3],
      [-0.9, -1.3],
    ],
    specialty: 'engineer',
    floor: 0x4a3f36,
  },
  {
    id: 'workshop',
    name: 'โรงซ่อม',
    x0: HULL_X0,
    x1: -3.9,
    z0: 0,
    z1: HULL_Z,
    slots: [
      [-5.0, 2.0],
      [-6.6, 1.2],
    ],
    specialty: 'mechanic',
    floor: 0x5e5246,
  },
  {
    id: 'cargo',
    name: 'คลังสินค้า',
    x0: HULL_X0,
    x1: -3.9,
    z0: -HULL_Z,
    z1: 0,
    slots: [
      [-4.9, -1.0],
      [-5.9, -1.9],
    ],
    specialty: null,
    floor: 0x6b4a2e,
  },
];

export const ROOM_BY_ID = Object.fromEntries(ROOMS.map((r) => [r.id, r])) as Record<RoomId, RoomDef>;

/** Doors on shared walls: [roomA, roomB, x, z]. */
export const DOORS: [RoomId, RoomId, number, number][] = [
  ['bridge', 'turretL', 3.9, -1.6],
  ['bridge', 'turretR', 3.9, 1.6],
  ['turretL', 'turretR', 1.95, 0],
  ['turretL', 'boiler', 0, -1.6],
  ['turretR', 'boiler', 0, 1.6],
  ['boiler', 'cargo', -3.9, -1.6],
  ['boiler', 'workshop', -3.9, 1.6],
  ['workshop', 'cargo', -5.85, 0],
];

/** Shortest list of door points from one room to another (BFS over the door graph). */
export function routeBetween(from: RoomId, to: RoomId): [number, number][] {
  if (from === to) return [];
  const prev = new Map<RoomId, { room: RoomId; door: [number, number] }>();
  const queue: RoomId[] = [from];
  const seen = new Set<RoomId>([from]);
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const [a, b, x, z] of DOORS) {
      const next = a === cur ? b : b === cur ? a : null;
      if (!next || seen.has(next)) continue;
      seen.add(next);
      prev.set(next, { room: cur, door: [x, z] });
      queue.push(next);
    }
  }
  const path: [number, number][] = [];
  let r: RoomId = to;
  while (r !== from) {
    const p = prev.get(r);
    if (!p) return [];
    path.unshift(p.door);
    r = p.room;
  }
  return path;
}

export function roomAt(x: number, z: number): RoomDef | null {
  for (const r of ROOMS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  return null;
}

export interface CrewDef {
  id: string;
  name: string;
  role: Role;
}

export const ROLE_INFO: Record<Role, { name: string; hat: number; shirt: number }> = {
  engineer: { name: 'วิศวกร', hat: 0xe07b28, shirt: 0x6b4a30 },
  gunner: { name: 'พลปืน', hat: 0xc0392b, shirt: 0x4d4440 },
  mechanic: { name: 'ช่างซ่อม', hat: 0xe0b83a, shirt: 0x3f4f5c },
  navigator: { name: 'นักนำทาง', hat: 0x3a78c0, shirt: 0x5c4a3a },
  guard: { name: 'ผู้คุ้มกัน', hat: 0x6f8f4e, shirt: 0x44473c },
};

export const STARTING_CREW: CrewDef[] = [
  { id: 'c1', name: 'ก้อง', role: 'engineer' },
  { id: 'c2', name: 'เมย์', role: 'gunner' },
  { id: 'c3', name: 'บอส', role: 'mechanic' },
  { id: 'c4', name: 'นุ่น', role: 'navigator' },
  { id: 'c5', name: 'ต้น', role: 'guard' },
];

/** Crew presets on keys 1/2/3 (GDD: travel, combat, repair). */
export const PRESETS: { name: string; rooms: Record<string, RoomId> }[] = [
  {
    name: 'โหมดเดินทาง',
    rooms: { c1: 'boiler', c2: 'turretL', c3: 'workshop', c4: 'bridge', c5: 'cargo' },
  },
  {
    name: 'โหมดรบ',
    rooms: { c1: 'boiler', c2: 'turretL', c3: 'workshop', c4: 'bridge', c5: 'turretR' },
  },
  {
    name: 'โหมดซ่อม',
    rooms: { c1: 'boiler', c2: 'boiler', c3: 'workshop', c4: 'bridge', c5: 'workshop' },
  },
];
