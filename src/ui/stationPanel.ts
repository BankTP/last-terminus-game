import { PRICES, STATION_INFO, UPGRADES, type StationId, type UpgradeId } from '../game/economy';
import type { ShipSim } from '../sim/shipSim';
import { TUNING } from '../sim/shipSim';
import { ROOMS } from '../ship/layout';

type Tab = 'market' | 'shipyard' | 'repair';

export interface StationCallbacks {
  onLeave: () => void;
  onUpgrade: (id: UpgradeId) => void;
  onChange: () => void;
}

/** Station screen: market, shipyard (upgrades) and quick repair. */
export class StationPanel {
  private readonly $ = (id: string) => document.getElementById(id)!;
  private readonly el = this.$('station');
  private readonly body = this.$('st-body');
  private readonly tabs = this.$('st-tabs');
  private readonly wallet = this.$('st-wallet');
  private readonly note = this.$('st-note');
  private readonly leave = this.$('st-leave') as HTMLButtonElement;
  private station: StationId = 'A';
  private tab: Tab = 'market';

  constructor(
    private readonly sim: ShipSim,
    private readonly cb: StationCallbacks,
  ) {
    this.leave.addEventListener('click', () => cb.onLeave());
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden');
  }

  show(station: StationId, leaveLabel: string, note: string, tab: Tab = 'market'): void {
    this.station = station;
    this.tab = tab;
    const info = STATION_INFO[station];
    this.$('st-name').textContent = info.name;
    this.$('st-blurb').textContent = info.blurb;
    this.leave.textContent = leaveLabel;
    this.note.textContent = note;
    this.el.classList.remove('hidden');
    this.render();
  }

  hide(): void {
    this.el.classList.add('hidden');
  }

  setNote(text: string): void {
    this.note.textContent = text;
  }

  render(): void {
    const s = this.sim;
    this.wallet.innerHTML = '';
    for (const [label, value] of [
      ['Cogs', Math.floor(s.cogs)],
      ['เชื้อเพลิง', `${Math.floor(s.fuel)}/${TUNING.fuelMax}`],
      ['เศษเหล็ก', Math.floor(s.scrap)],
      ['Relic', Math.floor(s.relic)],
      ['ตัวยาน', `${Math.ceil(s.hull)}/${s.hullMax}`],
    ] as const) {
      const line = document.createElement('div');
      line.append(`${label} `);
      const b = document.createElement('b');
      b.textContent = String(value);
      line.appendChild(b);
      this.wallet.appendChild(line);
    }

    const info = STATION_INFO[this.station];
    this.tabs.replaceChildren(
      ...(
        [
          ['market', 'ตลาด', true],
          ['shipyard', info.shipyard ? 'อู่ต่อยาน' : 'อู่ต่อยาน (ปิด)', info.shipyard],
          ['repair', 'ซ่อมด่วน', true],
        ] as [Tab, string, boolean][]
      ).map(([id, label, enabled]) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.disabled = !enabled;
        b.classList.toggle('on', this.tab === id);
        b.addEventListener('click', () => {
          this.tab = id;
          this.render();
        });
        return b;
      }),
    );

    this.body.replaceChildren();
    if (this.tab === 'market') this.renderMarket();
    else if (this.tab === 'shipyard') this.renderShipyard();
    else this.renderRepair();
  }

  private row(title: string, desc: string, cost: string, actions: HTMLButtonElement[]): void {
    const r = document.createElement('div');
    r.className = 'st-row';
    const left = document.createElement('div');
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = title;
    const d = document.createElement('div');
    d.className = 'd';
    d.textContent = desc;
    left.append(t, d);
    if (cost) {
      const c = document.createElement('div');
      c.className = 'cost';
      c.textContent = cost;
      left.appendChild(c);
    }
    const acts = document.createElement('div');
    acts.className = 'st-acts';
    acts.append(...actions);
    r.append(left, acts);
    this.body.appendChild(r);
  }

  private btn(label: string, enabled: boolean, onClick: () => void, cls = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.disabled = !enabled;
    if (cls) b.className = cls;
    b.addEventListener('click', () => {
      onClick();
      this.cb.onChange();
      this.render();
    });
    return b;
  }

  private renderMarket(): void {
    const s = this.sim;
    const p = PRICES[this.station];
    const room = TUNING.fuelMax - s.fuel;
    const buyFuel = (n: number) => {
      const amount = Math.min(n, Math.floor(room), Math.floor(s.cogs / p.fuelBuy));
      s.fuel += amount;
      s.cogs -= amount * p.fuelBuy;
    };
    const fillAmount = Math.min(Math.floor(room), Math.floor(s.cogs / p.fuelBuy));
    this.row('เชื้อเพลิง (ถ่านหิน/น้ำมัน)', 'ใช้สร้างแรงดันไอน้ำ ยิ่งเร่งยิ่งเปลือง', `${p.fuelBuy} Cogs ต่อหน่วย`, [
      this.btn('+10', room >= 1 && s.cogs >= p.fuelBuy, () => buyFuel(10)),
      this.btn(`เติมเต็ม (+${fillAmount})`, fillAmount > 0, () => buyFuel(fillAmount)),
    ]);
    const scrap = Math.floor(s.scrap);
    this.row(
      'ขายเศษเหล็ก',
      this.station === 'A' ? 'สถานีนี้รับซื้อถูก สถานี B ให้ราคาดีกว่าเท่าตัว' : 'ราคาดีที่สุดในแถบนี้ แต่อย่าลืมเก็บไว้อัปเกรดด้วย',
      `${p.scrapSell} Cogs ต่อชิ้น · มี ${scrap}`,
      [
        this.btn('ขาย 5', scrap >= 5, () => {
          s.scrap -= 5;
          s.cogs += 5 * p.scrapSell;
        }),
        this.btn('ขายทั้งหมด', scrap > 0, () => {
          s.cogs += scrap * p.scrapSell;
          s.scrap -= scrap;
        }),
      ],
    );
    const relic = Math.floor(s.relic);
    this.row('ขาย Relic', 'เทคโนโลยีก่อนการล่มสลาย ขายได้ราคาสูง หรือเก็บไว้แลกอัปเกรดตัวยาน', `${p.relicSell} Cogs ต่อชิ้น · มี ${relic}`, [
      this.btn('ขาย 1', relic >= 1, () => {
        s.relic -= 1;
        s.cogs += p.relicSell;
      }),
    ]);
  }

  private renderShipyard(): void {
    const s = this.sim;
    for (const u of UPGRADES) {
      const owned = s.has(u.id);
      const parts = [`${u.cogs} Cogs`];
      if (u.scrap) parts.push(`เศษเหล็ก ${u.scrap}`);
      if (u.relic) parts.push(`Relic ${u.relic}`);
      const afford = s.cogs >= u.cogs && s.scrap >= u.scrap && s.relic >= u.relic;
      this.row(u.name, u.effect, parts.join(' + '), [
        owned
          ? this.btn('ติดตั้งแล้ว', false, () => undefined, 'owned')
          : this.btn('ซื้อและติดตั้ง', afford, () => {
              s.cogs -= u.cogs;
              s.scrap -= u.scrap;
              s.relic -= u.relic;
              s.upgrades.add(u.id);
              // New plating comes fitted: the extra hull is there right away.
              if (u.id === 'armour') s.hull += 30;
              this.cb.onUpgrade(u.id);
            }),
      ]);
    }
  }

  private renderRepair(): void {
    const s = this.sim;
    const p = PRICES[this.station];
    const hullMissing = Math.max(0, s.hullMax - s.hull);
    const roomMissing = ROOMS.reduce((sum, r) => sum + (100 - s.roomHp[r.id]), 0);
    const cost = Math.ceil(hullMissing * p.repairPerHull + roomMissing * p.repairPerRoomHp);
    this.row(
      'ซ่อมด่วนทั้งลำ',
      `ซ่อมตัวยาน ${Math.ceil(hullMissing)} หน่วย และห้องที่เสียหายทั้งหมด โดยไม่ต้องใช้เศษเหล็ก`,
      cost > 0 ? `${cost} Cogs` : 'ยานอยู่ในสภาพดี',
      [
        this.btn('ซ่อม', cost > 0 && s.cogs >= cost, () => {
          s.cogs -= cost;
          s.hull = s.hullMax;
          for (const r of ROOMS) s.roomHp[r.id] = 100;
        }),
      ],
    );
    const hullPts = Math.min(Math.ceil(hullMissing), Math.floor(s.cogs / p.repairPerHull), 10);
    this.row('ปะตัวยาน 10 หน่วย', 'ซ่อมบางส่วนถ้า Cogs ไม่พอ', `${p.repairPerHull} Cogs ต่อหน่วย`, [
      this.btn(`ซ่อม +${hullPts}`, hullPts > 0, () => {
        s.hull = Math.min(s.hullMax, s.hull + hullPts);
        s.cogs -= hullPts * p.repairPerHull;
      }),
    ]);
  }
}
