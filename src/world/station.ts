import * as THREE from 'three';
import { MATS, box, cyl, mat } from '../ship/parts';
import { terrainHeight } from './ground';

/**
 * A trading station beside the route, built from primitives. It sits on the far
 * (port) side so it never hides the ship, with a pier and a crane reaching toward
 * the track where the ship stops.
 */
export class Station {
  readonly group = new THREE.Group();
  private readonly crane: THREE.Group;
  private t = 0;

  constructor(
    public at: number,
    readonly variant: 'A' | 'B',
  ) {
    const g = this.group;
    const accent = variant === 'A' ? MATS.rust : mat(0x3f6b6e, { metalness: 0.3 });
    // Platform on stilts.
    g.add(box(26, 1.4, 12, MATS.ironDark, 0, 3.2, -18));
    for (const x of [-11, -4, 4, 11]) for (const z of [-23, -13]) g.add(cyl(0.35, 0.45, 3.2, MATS.iron, 6).translateX(x).translateY(1.6).translateZ(z));
    // Pier toward the track.
    g.add(box(6, 0.5, 7, MATS.wood, 0, 3.6, -9.5));
    g.add(box(6.2, 0.15, 0.15, MATS.brass, 0, 4.3, -6.1));
    // Buildings.
    const buildings: [number, number, number, number, number][] = [
      [-8, 4.5, 6, 5, 6],
      [-1, 6.5, 5, 9, 6],
      [6.5, 4, 6, 4, 6],
    ];
    const lit = mat(0xffc36b, { emissive: 0xff9a2e, emissiveIntensity: 1.3 });
    for (const [x, h, w, hh, d] of buildings) {
      g.add(box(w, hh, d, x === -1 ? accent : MATS.iron, x, 3.9 + hh / 2, -19));
      g.add(box(w + 0.3, 0.25, d + 0.3, MATS.brass, x, 3.9 + hh, -19));
      for (let i = 0; i < Math.floor(w / 1.6); i++) {
        const win = box(0.7, 0.6, 0.08, lit, x - w / 2 + 1 + i * 1.6, 3.9 + hh * 0.6, -19 + d / 2 + 0.05);
        win.castShadow = false;
        g.add(win);
      }
      void h;
    }
    // Dome and tower on the tall building.
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), MATS.brass);
    dome.position.set(-1, 13.15, -19);
    dome.castShadow = true;
    g.add(dome);
    g.add(cyl(0.5, 0.6, 6, MATS.ironDark, 8).translateX(9).translateY(10).translateZ(-21));
    // Water tower.
    g.add(cyl(1.6, 1.6, 2.4, MATS.wood, 10).translateX(-11).translateY(11).translateZ(-15));
    g.add(cyl(0.2, 0.2, 4, MATS.iron, 5).translateX(-11).translateY(7.9).translateZ(-15));
    // Crane over the pier.
    this.crane = new THREE.Group();
    this.crane.position.set(3.5, 4.6, -10);
    this.crane.add(box(0.5, 6, 0.5, accent, 0, 3, 0));
    const arm = box(9, 0.4, 0.4, MATS.brass, 3.5, 6, 0);
    this.crane.add(arm);
    this.crane.add(box(0.05, 3, 0.05, MATS.ironDark, 7.5, 4.5, 0));
    this.crane.add(box(1.0, 0.8, 1.0, MATS.wood, 7.5, 2.8, 0));
    this.crane.rotation.y = Math.PI / 2;
    g.add(this.crane);
    // Banner sign.
    g.add(box(4, 1.2, 0.1, variant === 'A' ? MATS.rust : accent, -8, 10.6, -15.9));
  }

  update(dt: number, distance: number): void {
    this.t += dt;
    const x = this.at - distance;
    this.group.visible = x > -120 && x < 140;
    this.group.position.set(x, terrainHeight(this.at, -18) * 0.6, 0);
    // Crane slowly swings back and forth.
    this.crane.rotation.y = Math.PI / 2 + Math.sin(this.t * 0.25) * 0.5;
  }
}
