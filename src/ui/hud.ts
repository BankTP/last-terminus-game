import { PRESETS } from '../ship/layout';

export interface HudCallbacks {
  onGear: (gear: number) => void;
  onVent: () => void;
  onPreset: (index: number) => void;
  onSplit: (turretShare: number) => void;
  onBlast: () => void;
}

export interface HudFrame {
  distance: number;
  speed: number;
  hull: number;
  hullMax: number;
  fuel: number;
  pressure: number;
  stoke: number;
  drain: number;
  canVent: boolean;
  canBlast: boolean;
  scrap: number;
  cogs: number;
  relic: number;
  warnings: { text: string; info?: boolean }[];
}

// Gauge sweep: 0 at -135°, 100 at +135°.
const angleFor = (v: number) => -135 + (v / 100) * 270;
const polar = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [60 + Math.cos(a) * r, 60 + Math.sin(a) * r];
};

export class Hud {
  private readonly $ = (id: string) => document.getElementById(id)!;
  private readonly distanceEl = this.$('hud-distance');
  private readonly speedEl = this.$('hud-speed');
  private readonly pausedEl = this.$('paused');
  private readonly fpsEl = this.$('fps');
  private readonly hullEl = this.$('hud-hull');
  private readonly hullFill = this.$('hud-hull-fill');
  private readonly fuelEl = this.$('hud-fuel');
  private readonly fuelFill = this.$('hud-fuel-fill');
  private readonly needle = this.$('g-needle');
  private readonly gValue = this.$('g-value');
  private readonly gaugePanel = document.querySelector('.gauge-panel')!;
  private readonly stokeEl = this.$('hud-stoke');
  private readonly drainEl = this.$('hud-drain');
  private readonly ventBtn = this.$('vent-btn') as HTMLButtonElement;
  private readonly warningsEl = this.$('warnings');
  private readonly blastBtn = this.$('blast-btn') as HTMLButtonElement;
  private readonly splitEl = this.$('split') as HTMLInputElement;
  private readonly scrapEl = this.$('hud-scrap');
  private readonly cogsEl = this.$('hud-cogs');
  private readonly relicEl = this.$('hud-relic');
  private readonly bannerEl = this.$('banner');
  private bannerUntil = 0;
  private time = 0;
  private readonly gearButtons: HTMLButtonElement[];
  private fpsAccum = 0;
  private fpsFrames = 0;
  private lastWarnings = '';

  constructor(cb: HudCallbacks) {
    this.gearButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#speed-lever button'));
    for (const b of this.gearButtons) b.addEventListener('click', () => cb.onGear(Number(b.dataset.gear)));
    this.ventBtn.addEventListener('click', () => cb.onVent());
    this.blastBtn.addEventListener('click', () => cb.onBlast());
    this.splitEl.addEventListener('input', () => cb.onSplit(Number(this.splitEl.value) / 100));
    // Keep keyboard shortcuts working after touching the slider.
    this.splitEl.addEventListener('change', () => this.splitEl.blur());

    const presets = this.$('presets');
    PRESETS.forEach((p, i) => {
      const b = document.createElement('button');
      b.textContent = `${i + 1} ${p.name}`;
      b.addEventListener('click', () => cb.onPreset(i));
      presets.appendChild(b);
    });

    // Gauge ticks and red zone.
    const ticks = this.$('g-ticks');
    for (let v = 0; v <= 100; v += 10) {
      const [x1, y1] = polar(angleFor(v), 46);
      const [x2, y2] = polar(angleFor(v), v % 50 === 0 ? 38 : 42);
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', String(x1));
      l.setAttribute('y1', String(y1));
      l.setAttribute('x2', String(x2));
      l.setAttribute('y2', String(y2));
      l.setAttribute('class', 'g-tick');
      ticks.appendChild(l);
    }
    const [rx1, ry1] = polar(angleFor(90), 46);
    const [rx2, ry2] = polar(angleFor(100), 46);
    this.$('g-red').setAttribute('d', `M ${rx1} ${ry1} A 46 46 0 0 1 ${rx2} ${ry2}`);
  }

  setGear(gear: number): void {
    for (const b of this.gearButtons) b.classList.toggle('active', Number(b.dataset.gear) === gear);
  }

  setSplit(turretShare: number): void {
    this.splitEl.value = String(Math.round(turretShare * 100));
  }

  /** Big centre text for a few seconds (combat start, arrival). */
  banner(text: string, seconds = 2.5): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.remove('hidden');
    this.bannerUntil = this.time + seconds;
  }

  setPaused(paused: boolean): void {
    this.pausedEl.classList.toggle('hidden', !paused);
  }

  update(dt: number, f: HudFrame): void {
    this.time += dt;
    if (this.time > this.bannerUntil) this.bannerEl.classList.add('hidden');
    this.scrapEl.textContent = Math.floor(f.scrap).toString();
    this.cogsEl.textContent = Math.floor(f.cogs).toString();
    this.relicEl.textContent = Math.floor(f.relic).toString();
    this.blastBtn.disabled = !f.canBlast;
    this.distanceEl.textContent = Math.floor(f.distance).toLocaleString();
    this.speedEl.textContent = (f.speed * 3.6).toFixed(0);
    this.hullEl.textContent = Math.ceil(f.hull).toString();
    this.hullFill.style.width = `${(f.hull / f.hullMax) * 100}%`;
    this.hullEl.parentElement!.classList.toggle('low', f.hull < f.hullMax * 0.3);
    this.fuelEl.textContent = Math.ceil(f.fuel).toString();
    this.fuelFill.style.width = `${f.fuel}%`;
    this.fuelEl.parentElement!.classList.toggle('low', f.fuel < 15);

    this.needle.style.transform = `rotate(${angleFor(f.pressure)}deg)`;
    this.gValue.textContent = Math.round(f.pressure).toString();
    this.gaugePanel.classList.toggle('danger', f.pressure > 90);
    this.stokeEl.textContent = `+${f.stoke.toFixed(1)}`;
    this.drainEl.textContent = `-${f.drain.toFixed(1)}`;
    this.ventBtn.disabled = !f.canVent;

    const key = f.warnings.map((w) => w.text).join('|');
    if (key !== this.lastWarnings) {
      this.lastWarnings = key;
      this.warningsEl.replaceChildren(
        ...f.warnings.map((w) => {
          const d = document.createElement('div');
          d.className = w.info ? 'warn info' : 'warn';
          d.textContent = w.text;
          return d;
        }),
      );
    }

    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsAccum)} fps`;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  }
}
