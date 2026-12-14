import { ROOMS, type RoomId } from '../ship/layout';
import type { CrewMember } from '../crew/crew';
import { UPGRADE_EFFECTS, type UpgradeId } from '../game/economy';

/**
 * Ship systems simulation: steam pressure, fuel, room damage and repair.
 * Starting numbers come from the GDD table and are meant to be tuned.
 */
export const TUNING = {
  pressureMax: 100,
  dangerPressure: 90,
  stokePerCrew: 4, // pressure/s per crew shovelling (GDD: +4/s)
  specialtyBonus: 1.25, // crew working in their own specialty room
  engineDrain: [1.4, 2, 3.2], // pressure/s by gear (GDD: engine −2/s at normal)
  pressureForFullSpeed: 25,
  fuelMax: 100,
  // GDD: 1 fuel per "10 distance" at normal speed; one GDD unit = 5 m here (tuned in step 6
  // so the starting 60 barely covers the detour and buying fuel at Station A matters).
  fuelPerMetre: 0.02,
  fuelGearMult: [0.7, 1, 1.6],
  engineerFuelSaving: 0.85,
  engineerTarget: 82, // engineers keep pressure around here
  autoVentAt: 87,
  autoVentTo: 72,
  manualVentAmount: 30,
  manualVentCooldown: 3,
  burstDamage: 30,
  burstHullDamage: 5,
  burstPressureAfter: 35,
  repairPerSec: 6,
  workshopHullRepair: 0.3, // hull/s per workshop crew
} as const;

export interface SimEvents {
  onBurst?: () => void;
  onVent?: (auto: boolean) => void;
}

export interface ShipSimState {
  pressure: number;
  fuel: number;
  hull: number;
  scrap: number;
  cogs: number;
  relic: number;
  upgrades: UpgradeId[];
  roomHp: Record<RoomId, number>;
}

export class ShipSim {
  pressure = 50;
  fuel = 60;
  hull = 100;
  scrap = 0;
  cogs = 200; // GDD starting Cogs
  relic = 0;
  readonly upgrades = new Set<UpgradeId>();
  readonly roomHp = Object.fromEntries(ROOMS.map((r) => [r.id, 100])) as Record<RoomId, number>;
  /** Seconds a room keeps flashing after taking damage. */
  readonly roomFlash = Object.fromEntries(ROOMS.map((r) => [r.id, 0])) as Record<RoomId, number>;
  ventCooldown = 0;
  venting = 0; // seconds of visible venting left
  stokeRate = 0; // last computed, for the HUD
  drainRate = 0;

  constructor(private readonly events: SimEvents = {}) {}

  load(s: Partial<ShipSimState>): void {
    if (typeof s.pressure === 'number') this.pressure = s.pressure;
    if (typeof s.fuel === 'number') this.fuel = s.fuel;
    if (typeof s.hull === 'number') this.hull = s.hull;
    if (typeof s.scrap === 'number') this.scrap = s.scrap;
    if (typeof s.cogs === 'number') this.cogs = s.cogs;
    if (typeof s.relic === 'number') this.relic = s.relic;
    if (Array.isArray(s.upgrades)) for (const u of s.upgrades) this.upgrades.add(u);
    if (s.roomHp) for (const r of ROOMS) if (typeof s.roomHp[r.id] === 'number') this.roomHp[r.id] = s.roomHp[r.id];
  }

  snapshot(): ShipSimState {
    return {
      pressure: this.pressure,
      fuel: this.fuel,
      hull: this.hull,
      scrap: this.scrap,
      cogs: this.cogs,
      relic: this.relic,
      upgrades: [...this.upgrades],
      roomHp: { ...this.roomHp },
    };
  }

  /** Crew at their post in a room (walking crew do not count). */
  has(u: UpgradeId): boolean {
    return this.upgrades.has(u);
  }

  get hullMax(): number {
    return this.has('armour') ? UPGRADE_EFFECTS.armourHullMax : 100;
  }

  /** All hull damage goes through here so armour plating can soften it. */
  damageHull(amount: number): void {
    const mult = this.has('armour') ? UPGRADE_EFFECTS.armourDamage : 1;
    this.hull = Math.max(0, this.hull - amount * mult);
  }

  crewIn(crew: CrewMember[], room: RoomId): CrewMember[] {
    return crew.filter((c) => c.room === room && c.atPost);
  }

  roomEfficiency(room: RoomId): number {
    const hp = this.roomHp[room];
    return hp <= 0 ? 0 : 0.3 + 0.7 * (hp / 100);
  }

  bridgeManned(crew: CrewMember[]): boolean {
    return this.crewIn(crew, 'bridge').length > 0 && this.roomHp.bridge > 0;
  }

  engineerInBoiler(crew: CrewMember[]): boolean {
    return this.crewIn(crew, 'boiler').some((c) => c.role === 'engineer');
  }

  canVent(crew: CrewMember[]): boolean {
    return this.ventCooldown <= 0 && this.crewIn(crew, 'boiler').length > 0;
  }

  /** Speed multiplier from available steam (0..1). */
  powerFactor(): number {
    return Math.min(1, this.pressure / TUNING.pressureForFullSpeed);
  }

  manualVent(crew: CrewMember[]): boolean {
    if (!this.canVent(crew)) return false;
    this.pressure = Math.max(0, this.pressure - TUNING.manualVentAmount);
    this.ventCooldown = TUNING.manualVentCooldown;
    this.venting = 1.2;
    this.events.onVent?.(false);
    return true;
  }

  /** @param engineMult engine share of the steam split (1 = balanced) */
  update(dt: number, crew: CrewMember[], gear: number, metresTravelled: number, engineMult = 1): void {
    if (dt <= 0) return;
    this.ventCooldown = Math.max(0, this.ventCooldown - dt);
    this.venting = Math.max(0, this.venting - dt);
    for (const r of ROOMS) this.roomFlash[r.id] = Math.max(0, this.roomFlash[r.id] - dt);

    // Crew at post either repair their room (if damaged) or work it.
    for (const c of crew) {
      if (!c.atPost) continue;
      if (this.roomHp[c.room] < 100) {
        c.activity = 'repairing';
        const rate = TUNING.repairPerSec * (c.role === 'mechanic' ? 1.5 : 1);
        this.roomHp[c.room] = Math.min(100, this.roomHp[c.room] + rate * dt);
      } else {
        c.activity = c.room === 'cargo' ? 'idle' : 'working';
      }
    }

    // Boiler: shovelling raises pressure while there is fuel.
    let stoke = 0;
    if (this.fuel > 0) {
      for (const c of this.crewIn(crew, 'boiler')) {
        if (c.activity !== 'working') continue;
        if (c.role === 'engineer') {
          // Engineers regulate the fire: they ease off as pressure nears the danger zone.
          const ease = Math.max(0, Math.min(1, (TUNING.engineerTarget - this.pressure) / 10));
          stoke += TUNING.stokePerCrew * TUNING.specialtyBonus * ease;
        } else {
          stoke += TUNING.stokePerCrew; // everyone else shovels flat out
        }
      }
      stoke *= this.roomEfficiency('boiler') * (this.has('boiler') ? UPGRADE_EFFECTS.boilerStoke : 1);
    }
    const drain = TUNING.engineDrain[gear] * engineMult * (metresTravelled > 0 ? 1 : 0.2);
    this.stokeRate = stoke;
    this.drainRate = drain;
    // Without anyone stoking the fire cools and pressure bleeds off slowly too.
    const leak = stoke === 0 ? 0.5 : 0;
    this.pressure = Math.max(0, Math.min(TUNING.pressureMax, this.pressure + (stoke - drain - leak) * dt));

    // Fuel burns with distance, by gear; an engineer at the boiler saves some.
    const fuelMult =
      TUNING.fuelGearMult[gear] *
      (this.engineerInBoiler(crew) ? TUNING.engineerFuelSaving : 1) *
      (this.has('boiler') ? UPGRADE_EFFECTS.boilerFuel : 1);
    this.fuel = Math.max(0, this.fuel - metresTravelled * TUNING.fuelPerMetre * fuelMult);

    // Engineers vent automatically before the danger zone.
    if (this.engineerInBoiler(crew) && this.pressure >= TUNING.autoVentAt) {
      this.pressure = TUNING.autoVentTo;
      this.venting = 1.0;
      this.events.onVent?.(true);
    }

    // Over the danger line the boiler may burst; certain at the cap.
    if (this.pressure > TUNING.dangerPressure) {
      const over = (this.pressure - TUNING.dangerPressure) / (TUNING.pressureMax - TUNING.dangerPressure);
      const chancePerSec = this.pressure >= TUNING.pressureMax ? 2 : over * 0.25;
      if (Math.random() < chancePerSec * dt) this.burst();
    }

    // Workshop crew patch the hull.
    const shop = this.crewIn(crew, 'workshop').filter((c) => c.activity === 'working');
    if (shop.length && this.hull < 100) {
      const rate = shop.reduce((s, c) => s + (c.role === 'mechanic' ? TUNING.specialtyBonus : 1), 0);
      this.hull = Math.min(this.hullMax, this.hull + rate * TUNING.workshopHullRepair * this.roomEfficiency('workshop') * dt);
    }
  }

  damageRoom(room: RoomId, amount: number): void {
    this.roomHp[room] = Math.max(0, this.roomHp[room] - amount);
    this.roomFlash[room] = 2.5;
  }

  private burst(): void {
    this.damageRoom('boiler', TUNING.burstDamage);
    this.damageHull(TUNING.burstHullDamage);
    this.pressure = TUNING.burstPressureAfter;
    this.venting = 2;
    this.events.onBurst?.();
  }
}
