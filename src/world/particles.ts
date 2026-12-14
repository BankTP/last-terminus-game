import * as THREE from 'three';

/**
 * Pooled low-poly puffs (smoke from the stacks, dust behind the tracks).
 * One InstancedMesh per effect; puffs grow, drift and shrink away.
 */
interface Puff {
  alive: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  size: number;
  growth: number;
  spin: number;
}

export interface EmitOptions {
  life: number;
  size: number;
  growth: number;
  vel: THREE.Vector3;
  jitter: number;
}

export class PuffSystem {
  readonly mesh: THREE.InstancedMesh;
  private readonly puffs: Puff[] = [];
  private cursor = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly e = new THREE.Euler();

  constructor(color: number, max: number, private readonly drag = 0.6) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      flatShading: true,
      roughness: 1,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    for (let i = 0; i < max; i++) {
      this.puffs.push({
        alive: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        size: 1,
        growth: 0,
        spin: 0,
      });
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    }
  }

  emit(at: THREE.Vector3, o: EmitOptions): void {
    const p = this.puffs[this.cursor];
    this.cursor = (this.cursor + 1) % this.puffs.length;
    p.alive = true;
    p.age = 0;
    p.life = o.life * (0.8 + Math.random() * 0.4);
    p.pos.copy(at);
    p.vel.set(
      o.vel.x + (Math.random() - 0.5) * o.jitter,
      o.vel.y + (Math.random() - 0.5) * o.jitter,
      o.vel.z + (Math.random() - 0.5) * o.jitter,
    );
    p.size = o.size * (0.7 + Math.random() * 0.6);
    p.growth = o.growth;
    p.spin = Math.random() * Math.PI * 2;
  }

  /** @param groundShift how far the world scrolled this frame (puffs belong to the world). */
  update(dt: number, groundShift: number): void {
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        continue;
      }
      p.vel.multiplyScalar(damp);
      p.pos.addScaledVector(p.vel, dt);
      p.pos.x -= groundShift;
      const t = p.age / p.life;
      // Grow quickly, then shrink to nothing at the end of life.
      const scale = (p.size + p.growth * t) * Math.min(1, t * 6) * (1 - t * t);
      this.s.setScalar(scale);
      this.e.set(p.spin, p.spin * 0.7 + t, 0);
      this.mesh.setMatrixAt(i, this.m.compose(p.pos, this.q.setFromEuler(this.e), this.s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
