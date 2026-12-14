// Demo saves live in localStorage (GDD tech note). Versioned so later steps can migrate or reset.
import type { ShipSimState } from './sim/shipSim';
import type { CrewSave } from './crew/crewManager';

const KEY = 'last-terminus/save';
const VERSION = 3;

export interface SaveData {
  distance: number;
  gear: number;
  headlight: boolean;
  cutaway: boolean;
  sim: Partial<ShipSimState>;
  crew: CrewSave | null;
  phase: 'start' | 'travel' | 'landed' | 'arrived' | 'lost';
  dead: string[];
  won: boolean;
  muted: boolean;
  bloom: boolean;
  dayTime: number | null;
  branch: 'shortcut' | 'detour' | null;
  eventsDone: string[];
  split: number;
}

const DEFAULTS: SaveData = {
  distance: 0,
  gear: 1,
  headlight: true,
  cutaway: true,
  sim: {},
  crew: null,
  phase: 'start',
  branch: null,
  eventsDone: [],
  dead: [],
  won: false,
  muted: false,
  bloom: true,
  dayTime: null,
  split: 0.5,
};

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw) as { v?: number; data?: Partial<SaveData> };
    if (!parsed.data) return structuredClone(DEFAULTS);
    // Saves from before the route existed (v1/v2) start the demo over from Station A.
    if (parsed.v !== VERSION) return structuredClone(DEFAULTS);
    return { ...structuredClone(DEFAULTS), ...parsed.data };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, data }));
  } catch {
    // Storage can be unavailable (private mode, sandboxed iframe); the demo still runs.
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
