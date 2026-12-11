import * as THREE from 'three';
import { PALETTE } from '../palette';

export interface Lighting {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
}

export function createLighting(scene: THREE.Scene): Lighting {
  // Hemisphere light gives the warm-sky / teal-shadow split from the art direction.
  const hemi = new THREE.HemisphereLight(PALETTE.sun, PALETTE.shadowFill, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(PALETTE.sun, 2.4);
  sun.position.set(-30, 45, 20);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = sun.shadow.camera;
  s.left = -45;
  s.right = 45;
  s.top = 45;
  s.bottom = -45;
  s.near = 1;
  s.far = 140;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  return { sun, hemi };
}
