/**
 * The demo route from the GDD: Station A → Node 1 (Rust Plains, first Rustmite swarm)
 * → Node 2 (resource point, landing) → Node 3 (fork: Ash Desert shortcut with raiders,
 * or a longer safe detour) → Station B. Positions are absolute metres along the drive.
 */

export type Branch = 'shortcut' | 'detour' | null;

export interface RouteNode {
  id: 'A' | 'N1' | 'N2' | 'N3' | 'B';
  name: string;
  at: number;
}

export type EventKind = 'swarm' | 'raiders' | 'landing' | 'fork' | 'arrive';

export interface RouteEvent {
  id: string;
  kind: EventKind;
  at: number;
  /** Swarm size or raider count. */
  size?: number;
  branch?: Branch; // only on that branch
  title: string;
}

const N1 = 600;
const N2 = 1100;
const N3 = 1500;
export const SHORTCUT_LEN = 700;
export const DETOUR_LEN = 1200;

export function routeNodes(branch: Branch): RouteNode[] {
  const end = N3 + (branch === 'detour' ? DETOUR_LEN : SHORTCUT_LEN);
  return [
    { id: 'A', name: 'สถานี A', at: 0 },
    { id: 'N1', name: 'ทุ่งสนิม', at: N1 },
    { id: 'N2', name: 'จุดทรัพยากร', at: N2 },
    { id: 'N3', name: 'ทางแยก', at: N3 },
    { id: 'B', name: 'สถานี B', at: end },
  ];
}

export function routeEnd(branch: Branch): number {
  return routeNodes(branch)[4].at;
}

export const ROUTE_EVENTS: RouteEvent[] = [
  { id: 'swarm1', kind: 'swarm', at: 380, size: 7, title: 'ฝูง Rustmite!' },
  { id: 'landing', kind: 'landing', at: N2, title: 'จุดทรัพยากร' },
  { id: 'fork', kind: 'fork', at: N3 - 20, title: 'ทางแยก' },
  { id: 'raiders', kind: 'raiders', at: N3 + 160, size: 2, branch: 'shortcut', title: 'โจรไล่ตาม!' },
  { id: 'swarm2', kind: 'swarm', at: N3 + 520, size: 8, branch: 'detour', title: 'ฝูง Rustmite!' },
  { id: 'arrive', kind: 'arrive', at: Infinity, title: 'ถึงสถานี B' },
];

/** Ash Desert stretch on the shortcut: heat hazard, grey ground. */
export const ASH_START = N3 + 60;
export const ASH_END = N3 + SHORTCUT_LEN - 80;

export function inAsh(distance: number, branch: Branch): boolean {
  return branch === 'shortcut' && distance > ASH_START && distance < ASH_END;
}

/** Smooth 0..1 blend for the biome tint around the Ash Desert edges. */
export function ashBlend(distance: number, branch: Branch): number {
  if (branch !== 'shortcut') return 0;
  const edge = 60;
  if (distance < ASH_START - edge || distance > ASH_END + edge) return 0;
  if (distance < ASH_START) return 1 - (ASH_START - distance) / edge;
  if (distance > ASH_END) return 1 - (distance - ASH_END) / edge;
  return 1;
}
