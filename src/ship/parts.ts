import * as THREE from 'three';
import { PALETTE } from '../palette';

export const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.75, ...extra });

export const MATS = {
  iron: mat(PALETTE.iron, { metalness: 0.35, roughness: 0.6 }),
  ironDark: mat(PALETTE.ironDark, { metalness: 0.3, roughness: 0.7 }),
  brass: mat(PALETTE.brass, { metalness: 0.85, roughness: 0.35 }),
  rust: mat(PALETTE.rust, { metalness: 0.3, roughness: 0.8 }),
  canvas: mat(PALETTE.canvas, { roughness: 1 }),
  wood: mat(PALETTE.wood, { roughness: 0.9 }),
  window: mat(0xffc36b, { emissive: 0xff9a2e, emissiveIntensity: 1.4 }),
  lens: mat(0xfff2cc, { emissive: 0xffe3a0, emissiveIntensity: 2 }),
};

export function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function cyl(rt: number, rb: number, h: number, m: THREE.Material, seg = 8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

