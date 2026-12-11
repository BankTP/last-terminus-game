import * as THREE from 'three';

/** Red arrows at the screen edge pointing at enemies that are off screen (GDD feedback). */
export class EdgeMarkers {
  private readonly root = document.getElementById('edge-markers')!;
  private readonly pool: HTMLElement[] = [];
  private readonly v = new THREE.Vector3();

  update(points: THREE.Vector3[], camera: THREE.Camera): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const margin = 26;
    let used = 0;
    for (const p of points) {
      this.v.copy(p).project(camera);
      const sx = ((this.v.x + 1) / 2) * w;
      const sy = ((1 - this.v.y) / 2) * h;
      if (sx > 0 && sx < w && sy > 0 && sy < h) continue;
      const cx = w / 2;
      const cy = h / 2;
      const ang = Math.atan2(sy - cy, sx - cx);
      const x = THREE.MathUtils.clamp(sx, margin, w - margin);
      const y = THREE.MathUtils.clamp(sy, margin, h - margin);
      let el = this.pool[used];
      if (!el) {
        el = document.createElement('div');
        el.className = 'edge-marker';
        this.root.appendChild(el);
        this.pool.push(el);
      }
      el.style.display = 'block';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.transform = `translate(-50%, -50%) rotate(${ang}rad)`;
      used++;
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].style.display = 'none';
  }
}
