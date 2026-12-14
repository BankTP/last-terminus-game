import { ROOM_BY_ID, STARTING_CREW, PRESETS, type RoomId } from '../ship/layout';
import { CrewMember } from './crew';

export interface CrewSave {
  [crewId: string]: RoomId;
}

/** Owns the crew and enforces room capacity when assigning. */
export class CrewManager {
  readonly crew: CrewMember[] = [];
  selected: CrewMember | null = null;

  constructor(saved: CrewSave | null, dead: string[] = []) {
    const initial = saved ?? PRESETS[0].rooms;
    for (const def of STARTING_CREW) {
      if (dead.includes(def.id)) continue;
      const want = initial[def.id] ?? 'cargo';
      const room = this.freeSlot(want) !== null ? want : this.anyFreeRoom();
      const c = new CrewMember(def, room, this.freeSlot(room) ?? 0);
      this.crew.push(c);
    }
  }

  byId(id: string): CrewMember | undefined {
    return this.crew.find((c) => c.id === id);
  }

  occupants(room: RoomId): CrewMember[] {
    return this.crew.filter((c) => c.room === room);
  }

  freeSlot(room: RoomId, ignore?: CrewMember): number | null {
    const used = new Set(this.crew.filter((c) => c.room === room && c !== ignore).map((c) => c.slot));
    const slots = ROOM_BY_ID[room].slots;
    for (let i = 0; i < slots.length; i++) if (!used.has(i)) return i;
    return null;
  }

  /** Send a crew member to a room. Returns false when the room is full. */
  assign(c: CrewMember, room: RoomId): boolean {
    if (c.onGround || c.exiting) return false;
    if (c.room === room) return true;
    const slot = this.freeSlot(room, c);
    if (slot === null) return false;
    c.assign(room, slot);
    return true;
  }

  applyPreset(index: number): void {
    const preset = PRESETS[index];
    if (!preset) return;
    // Park everyone in a virtual "unassigned" state first so swaps never block each other.
    // Crew away on a landing keep their place and are left out.
    const targets = this.crew.filter((c) => !c.onGround && !c.exiting).map((c) => ({ c, room: preset.rooms[c.id] ?? c.room }));
    const taken = new Map<RoomId, number>();
    for (const { c, room } of targets) {
      const n = taken.get(room) ?? 0;
      const slots = ROOM_BY_ID[room].slots.length;
      const finalRoom = n < slots ? room : 'cargo';
      const slot = taken.get(finalRoom) ?? 0;
      taken.set(finalRoom, slot + 1);
      if (c.room !== finalRoom || c.slot !== slot) c.assign(finalRoom, slot);
    }
  }

  /** Permanent death (GDD): drop the crew member from the roster. */
  remove(c: CrewMember): void {
    if (this.selected === c) this.select(null);
    c.mesh.removeFromParent();
    const i = this.crew.indexOf(c);
    if (i >= 0) this.crew.splice(i, 1);
  }

  select(c: CrewMember | null): void {
    this.selected?.setSelected(false);
    this.selected = c;
    c?.setSelected(true);
  }

  update(dt: number): void {
    for (const c of this.crew) c.update(dt);
  }

  save(): CrewSave {
    return Object.fromEntries(this.crew.map((c) => [c.id, c.room]));
  }

  /** Back aboard after a landing: return to the old room, or any free one. */
  reboard(c: CrewMember): void {
    const want = this.freeSlot(c.room, c) !== null ? c.room : this.anyFreeRoom(c);
    c.assign(want, this.freeSlot(want, c) ?? 0);
  }

  private anyFreeRoom(ignore?: CrewMember): RoomId {
    for (const id of Object.keys(ROOM_BY_ID) as RoomId[]) if (this.freeSlot(id, ignore) !== null) return id;
    return 'cargo';
  }

}
