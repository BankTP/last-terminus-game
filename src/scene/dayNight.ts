import * as THREE from 'three';
import { PALETTE } from '../palette';
import type { Lighting } from './lighting';

/**
 * Day and night (in the demo per the GDD): the sun swings round and changes colour,
 * the sky and fog darken, and lamps matter more at night. One full day lasts
 * DAY_LENGTH seconds of travel; the run starts in the morning.
 */
export const DAY_LENGTH = 420;
const START = 0.12; // morning

const SKY_DAY = new THREE.Color(PALETTE.sky);
const SKY_DUSK = new THREE.Color(0xc0643a);
const SKY_NIGHT = new THREE.Color(0x1c2134);
const SUN_DAY = new THREE.Color(PALETTE.sun);
const SUN_DUSK = new THREE.Color(0xff9a5a);
const MOON = new THREE.Color(0x8fa6d8);

export class DayNight {
  /** 0..1 through the day; 0.5 is noon, 0/1 is midnight. */
  time: number;
  /** 0 = full day, 1 = deep night. */
  night = 0;
  readonly sky = new THREE.Color();
  readonly fog = new THREE.Color();

  constructor(
    private readonly light: Lighting,
    saved: number | null,
  ) {
    this.time = saved ?? START + 0.13;
  }

  update(dt: number, ashTint: THREE.Color, ash: number): void {
    this.time = (this.time + dt / DAY_LENGTH) % 1;
    // Sun height: -1 at midnight, +1 at noon.
    const h = -Math.cos(this.time * Math.PI * 2);
    this.night = THREE.MathUtils.clamp((0.15 - h) / 0.45, 0, 1);
    const dusk = THREE.MathUtils.clamp(1 - Math.abs(h - 0.05) / 0.3, 0, 1);

    // Sun direction sweeps across the sky; at night the "sun" is a dim blue moon.
    const a = this.time * Math.PI * 2;
    this.light.sun.position.set(-Math.sin(a) * 40, 20 + Math.max(0.2, Math.abs(h)) * 35, 25);
    this.light.sun.color.copy(SUN_DAY).lerp(SUN_DUSK, dusk).lerp(MOON, this.night);
    this.light.sun.intensity = THREE.MathUtils.lerp(2.4, 0.5, this.night);
    this.light.hemi.intensity = THREE.MathUtils.lerp(1.1, 0.35, this.night);

    this.sky.copy(SKY_DAY).lerp(SKY_DUSK, dusk * 0.7).lerp(SKY_NIGHT, this.night).lerp(ashTint, ash * 0.6 * (1 - this.night));
    this.fog.copy(this.sky);
  }

  get isNight(): boolean {
    return this.night > 0.6;
  }

  /** Clock text for the HUD, e.g. 06:30. */
  clock(): string {
    const mins = Math.floor(this.time * 24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }
}
