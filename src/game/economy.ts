/**
 * Station economy for the demo (GDD prices and sample upgrades).
 * Station A teaches buying fuel; Station B buys scrap at double price and has the shipyard.
 */

export type StationId = 'A' | 'B';
export type UpgradeId = 'turrets' | 'boiler' | 'armour' | 'suits';

export interface Prices {
  fuelBuy: number; // Cogs per unit
  scrapSell: number;
  relicSell: number;
  repairPerHull: number;
  repairPerRoomHp: number;
}

export const PRICES: Record<StationId, Prices> = {
  A: { fuelBuy: 3, scrapSell: 2, relicSell: 40, repairPerHull: 2, repairPerRoomHp: 0.5 },
  B: { fuelBuy: 3, scrapSell: 4, relicSell: 40, repairPerHull: 2, repairPerRoomHp: 0.5 },
};

export const STATION_INFO: Record<StationId, { name: string; blurb: string; shipyard: boolean }> = {
  A: {
    name: 'สถานี A · ชุมทางสนิม',
    blurb: 'สถานีการค้าเล็กๆ ที่ปลายทุ่งสนิม เติมเชื้อเพลิงให้พอก่อนออกเดินทาง อู่ต่อยานที่นี่ปิดซ่อมอยู่',
    shipyard: false,
  },
  B: {
    name: 'สถานี B · ป้อมทองเหลือง',
    blurb: 'ป้อมการค้าบนขอบทะเลทรายเถ้า รับซื้อเศษเหล็กราคาดี และมีอู่ต่อยานเปิดให้บริการ',
    shipyard: true,
  },
};

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  effect: string;
  cogs: number;
  scrap: number;
  relic: number;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'turrets', name: 'ป้อมปืนลำกล้องคู่', effect: 'ป้อมยิงแรงขึ้น 50%', cogs: 150, scrap: 20, relic: 0 },
  { id: 'boiler', name: 'หม้อไอน้ำ Lv2', effect: 'แรงดันขึ้นเร็วขึ้น 25% และประหยัดเชื้อเพลิง 15%', cogs: 120, scrap: 15, relic: 0 },
  { id: 'armour', name: 'แผ่นเกราะตัวยาน', effect: 'ตัวยานสูงสุด 130 และรับความเสียหายน้อยลง 20%', cogs: 100, scrap: 0, relic: 1 },
  { id: 'suits', name: 'ชุดป้องกัน Lv2', effect: 'ค่า exposure ขึ้นช้าลง 40% อยู่บนพื้นได้นานขึ้น', cogs: 120, scrap: 0, relic: 0 },
];

export const UPGRADE_EFFECTS = {
  turretDamage: 1.5,
  boilerStoke: 1.25,
  boilerFuel: 0.85,
  armourHullMax: 130,
  armourDamage: 0.8,
  suitExposure: 0.6,
} as const;
