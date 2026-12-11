// Demo saves live in localStorage (GDD tech note). Versioned so later steps can migrate or reset.
const KEY = 'last-terminus/save';
const VERSION = 1;

export interface SaveData {
  distance: number;
  gear: number;
  headlight: boolean;
}

const DEFAULTS: SaveData = { distance: 0, gear: 1, headlight: true };

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as { v?: number; data?: Partial<SaveData> };
    if (parsed.v !== VERSION || !parsed.data) return { ...DEFAULTS };
    return { ...DEFAULTS, ...parsed.data };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, data }));
  } catch {
    // Storage can be unavailable (private mode, sandboxed iframe); the demo still runs.
  }
}
