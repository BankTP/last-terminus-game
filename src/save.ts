// Demo saves live in localStorage (GDD tech note). Versioned so later steps can migrate or reset.
import type { ShipSimState } from './sim/shipSim';
import type { CrewSave } from './crew/crewManager';

const KEY = 'last-terminus/save';
const VERSION = 2;

export interface SaveData {
  distance: number;
  gear: number;
  headlight: boolean;
  cutaway: boolean;
  sim: Partial<ShipSimState>;
  crew: CrewSave | null;
}

const DEFAULTS: SaveData = { distance: 0, gear: 1, headlight: true, cutaway: true, sim: {}, crew: null };

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw) as { v?: number; data?: Partial<SaveData> };
    if (!parsed.data) return structuredClone(DEFAULTS);
    // v1 only had distance/gear/headlight; the rest falls back to defaults.
    if (parsed.v !== VERSION && parsed.v !== 1) return structuredClone(DEFAULTS);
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
