import * as THREE from 'three';

/**
 * Orthographic camera at a classic isometric angle (45° yaw, ~35° pitch).
 * Mouse wheel zooms, right-drag pans over the ground plane, F recenters.
 */
export class IsoCamera {
  readonly camera: THREE.OrthographicCamera;
  readonly target = new THREE.Vector3(0, 3.5, 0);
  private readonly offset: THREE.Vector3;
  private readonly viewSize = 34; // world units visible vertically at zoom 1
  private zoomGoal = 1.35;
  private panning = false;
  private lastPointer = new THREE.Vector2();
  private readonly home = new THREE.Vector3(0, 3.5, 0);
  private shakeAmt = 0;

  constructor(private readonly dom: HTMLElement) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
    const pitch = Math.atan(1 / Math.SQRT2); // true isometric
    const yaw = Math.PI / 4;
    const dist = 120;
    this.offset = new THREE.Vector3(
      Math.cos(pitch) * Math.sin(yaw) * dist,
      Math.sin(pitch) * dist,
      Math.cos(pitch) * Math.cos(yaw) * dist,
    );
    this.camera.zoom = this.zoomGoal;
    this.resize(window.innerWidth, window.innerHeight);
    this.bindInput();
    this.apply();
  }

  resize(w: number, h: number): void {
    const aspect = w / h;
    const half = this.viewSize / 2;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.updateProjectionMatrix();
  }

  get zoom(): number {
    return this.camera.zoom;
  }

  /** Brief screen shake (boiler bursts, hits). */
  shake(amount: number): void {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  /** Ease to a zoom level (e.g. pull back for the landing). */
  setZoom(z: number): void {
    this.zoomGoal = THREE.MathUtils.clamp(z, 0.45, 3.2);
  }

  recenter(): void {
    this.target.copy(this.home);
  }

  update(dt: number): void {
    const z = this.camera.zoom;
    const next = z + (this.zoomGoal - z) * Math.min(1, dt * 10);
    if (Math.abs(next - z) > 1e-4) {
      this.camera.zoom = next;
      this.camera.updateProjectionMatrix();
    }
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2);
    this.apply();
  }

  private apply(): void {
    this.camera.position.copy(this.target).add(this.offset);
    this.camera.lookAt(this.target);
    if (this.shakeAmt > 0) {
      const a = this.shakeAmt * this.shakeAmt;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a;
    }
  }

  private bindInput(): void {
    this.dom.addEventListener('contextmenu', (e) => e.preventDefault());
    this.dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0015);
        this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * factor, 0.45, 3.2);
      },
      { passive: false },
    );
    this.dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 2) return;
      this.panning = true;
      this.lastPointer.set(e.clientX, e.clientY);
      this.dom.setPointerCapture(e.pointerId);
    });
    this.dom.addEventListener('pointerup', (e) => {
      if (e.button !== 2) return;
      this.panning = false;
      this.dom.releasePointerCapture(e.pointerId);
    });
    this.dom.addEventListener('pointermove', (e) => {
      if (!this.panning) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer.set(e.clientX, e.clientY);
      this.pan(dx, dy);
    });
  }

  /** Pan along the ground plane so the point under the cursor follows the mouse. */
  private pan(dxPx: number, dyPx: number): void {
    const cam = this.camera;
    const unitsPerPx = (cam.top - cam.bottom) / cam.zoom / this.dom.clientHeight;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const forward = new THREE.Vector3(-this.offset.x, 0, -this.offset.z).normalize();
    right.y = 0;
    right.normalize();
    // Screen-up maps to a longer ground distance because of the camera pitch.
    const pitchScale = 1 / Math.sin(Math.atan(1 / Math.SQRT2));
    this.target.addScaledVector(right, -dxPx * unitsPerPx);
    this.target.addScaledVector(forward, dyPx * unitsPerPx * pitchScale);
    this.target.x = THREE.MathUtils.clamp(this.target.x, -40, 40);
    this.target.z = THREE.MathUtils.clamp(this.target.z, -40, 40);
  }
}
