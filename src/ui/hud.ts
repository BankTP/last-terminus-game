export interface HudCallbacks {
  onGear: (gear: number) => void;
}

export class Hud {
  private readonly distanceEl = document.getElementById('hud-distance')!;
  private readonly speedEl = document.getElementById('hud-speed')!;
  private readonly pausedEl = document.getElementById('paused')!;
  private readonly fpsEl = document.getElementById('fps')!;
  private readonly gearButtons: HTMLButtonElement[];
  private fpsAccum = 0;
  private fpsFrames = 0;

  constructor(cb: HudCallbacks) {
    this.gearButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#speed-lever button'));
    for (const b of this.gearButtons) {
      b.addEventListener('click', () => cb.onGear(Number(b.dataset.gear)));
    }
  }

  setGear(gear: number): void {
    for (const b of this.gearButtons) b.classList.toggle('active', Number(b.dataset.gear) === gear);
  }

  setPaused(paused: boolean): void {
    this.pausedEl.classList.toggle('hidden', !paused);
  }

  update(dt: number, distance: number, speed: number): void {
    this.distanceEl.textContent = Math.floor(distance).toLocaleString();
    this.speedEl.textContent = (speed * 3.6).toFixed(0);
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsAccum)} fps`;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  }
}
