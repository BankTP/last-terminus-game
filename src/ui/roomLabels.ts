import * as THREE from 'three';
import { ROOMS, FLOOR_Y, WALL_H, type RoomId } from '../ship/layout';

export interface RoomLabelInfo {
  crew: number;
  slots: number;
  hp: number;
}

/** Small floating labels over each room, projected from 3D every frame. */
export class RoomLabels {
  private readonly root = document.getElementById('room-labels')!;
  private readonly items = new Map<RoomId, { el: HTMLElement; anchor: THREE.Vector3; cap: HTMLElement; dmg: HTMLElement }>();
  private readonly v = new THREE.Vector3();

  constructor() {
    for (const r of ROOMS) {
      const el = document.createElement('div');
      el.className = 'room-label';
      const name = document.createElement('span');
      name.textContent = r.name;
      const cap = document.createElement('span');
      cap.className = 'cap';
      const dmg = document.createElement('span');
      dmg.className = 'dmg';
      el.append(name, cap, dmg);
      this.root.appendChild(el);
      // Anchor at the room's far corner area so the label does not cover the crew.
      const anchor = new THREE.Vector3((r.x0 + r.x1) / 2, FLOOR_Y + WALL_H * 0.75, r.z0 + 0.3);
      this.items.set(r.id, { el, anchor, cap, dmg });
    }
  }

  update(ship: THREE.Object3D, camera: THREE.Camera, info: (id: RoomId) => RoomLabelInfo, visible: number): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const [id, it] of this.items) {
      this.v.copy(it.anchor);
      ship.localToWorld(this.v);
      this.v.project(camera);
      it.el.style.left = `${((this.v.x + 1) / 2) * w}px`;
      it.el.style.top = `${((1 - this.v.y) / 2) * h}px`;
      it.el.style.opacity = String(visible);
      const i = info(id);
      const cap = `${i.crew}/${i.slots}`;
      if (it.cap.textContent !== cap) it.cap.textContent = cap;
      const dmg = i.hp < 100 ? `⚠ ${Math.floor(i.hp)}%` : '';
      if (it.dmg.textContent !== dmg) it.dmg.textContent = dmg;
      it.el.classList.toggle('full', i.crew >= i.slots);
    }
  }
}
