import * as THREE from 'three';
import { PALETTE } from '../palette';
import { fbm2, rng } from '../noise';

/**
 * The ship stays at the origin and the world scrolls past it (GDD tech note).
 * Ground is a ring of chunks laid along +X; a chunk that scrolls off the back
 * is moved to the front and regenerated from its new world position, so the
 * terrain is seamless and deterministic for a given distance.
 */

const CHUNK_LEN = 32; // along X (travel direction)
const CHUNK_WIDTH = 170; // along Z
const SEG_X = 12;
const SEG_Z = 56;
const CHUNK_COUNT = 8;
const BEHIND_LIMIT = -CHUNK_LEN * 3.5; // recycle once a chunk's far edge passes this

const ROCKS_PER_CHUNK = 34;
const TREES_PER_CHUNK = 10;
const SCRAP_PER_CHUNK = 7;

/** Terrain height at a world position (worldX = distance-space X). */
export function terrainHeight(worldX: number, z: number): number {
  const az = Math.abs(z);
  // Flatten a corridor where the ship drives; terrain rises toward the sides.
  const corridor = THREE.MathUtils.smoothstep(az, 5, 22);
  const broad = (fbm2(worldX * 0.025, z * 0.025, 4) - 0.45) * 9;
  const detail = (fbm2(worldX * 0.12 + 50, z * 0.12, 2) - 0.5) * 0.9;
  return broad * (0.08 + corridor * 0.92) + detail * (0.25 + corridor * 0.75);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _cA = new THREE.Color(PALETTE.ground);
const _cB = new THREE.Color(PALETTE.groundDark);
const _cC = new THREE.Color(0xa77a4c);
const _c = new THREE.Color();

class Chunk {
  readonly group = new THREE.Group();
  startX = 0;
  private readonly geo: THREE.PlaneGeometry;
  private readonly rocks: THREE.InstancedMesh;
  private readonly trees: THREE.InstancedMesh;
  private readonly scrap: THREE.InstancedMesh;

  constructor(
    groundMat: THREE.Material,
    shared: { rockGeo: THREE.BufferGeometry; treeGeo: THREE.BufferGeometry; scrapGeo: THREE.BufferGeometry },
    mats: { rock: THREE.Material; tree: THREE.Material; scrap: THREE.Material },
  ) {
    this.geo = new THREE.PlaneGeometry(CHUNK_LEN, CHUNK_WIDTH, SEG_X, SEG_Z);
    this.geo.rotateX(-Math.PI / 2);
    this.geo.translate(CHUNK_LEN / 2, 0, 0); // local X runs 0..CHUNK_LEN
    this.geo.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(this.geo.attributes.position.count * 3), 3),
    );
    const mesh = new THREE.Mesh(this.geo, groundMat);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    this.rocks = new THREE.InstancedMesh(shared.rockGeo, mats.rock, ROCKS_PER_CHUNK);
    this.trees = new THREE.InstancedMesh(shared.treeGeo, mats.tree, TREES_PER_CHUNK);
    this.scrap = new THREE.InstancedMesh(shared.scrapGeo, mats.scrap, SCRAP_PER_CHUNK);
    for (const im of [this.rocks, this.trees, this.scrap]) {
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false; // instances span the chunk; bounding sphere of the base geo is wrong
      this.group.add(im);
    }
  }

  regenerate(startX: number): void {
    this.startX = startX;
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const col = this.geo.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const z = pos.getZ(i);
      const wx = startX + lx;
      const h = terrainHeight(wx, z);
      pos.setY(i, h);
      const t = fbm2(wx * 0.06 + 13, z * 0.06 - 7, 2);
      _c.copy(_cB).lerp(_cA, THREE.MathUtils.clamp(t * 1.6 - 0.2, 0, 1));
      if (h > 1.8) _c.lerp(_cC, Math.min(1, (h - 1.8) * 0.3));
      col.setXYZ(i, _c.r, _c.g, _c.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();

    const rand = rng(Math.floor(startX / CHUNK_LEN) * 7919 + 17);
    const pickZ = (minAbs: number): number => {
      const side = rand() < 0.5 ? -1 : 1;
      return side * (minAbs + rand() * (CHUNK_WIDTH / 2 - minAbs - 4));
    };

    for (let i = 0; i < ROCKS_PER_CHUNK; i++) {
      const lx = rand() * CHUNK_LEN;
      const z = pickZ(8);
      const big = rand() < 0.15 ? 2.2 : 1;
      const sx = (0.5 + rand() * 1.4) * big;
      _s.set(sx, (0.35 + rand() * 0.9) * big, sx * (0.6 + rand() * 0.6));
      _e.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6);
      _p.set(lx, terrainHeight(startX + lx, z) + _s.y * 0.25, z);
      this.rocks.setMatrixAt(i, _m.compose(_p, _q.setFromEuler(_e), _s));
    }
    this.rocks.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < TREES_PER_CHUNK; i++) {
      const lx = rand() * CHUNK_LEN;
      const z = pickZ(10);
      const sc = 0.7 + rand() * 0.8;
      _s.set(sc, sc * (0.8 + rand() * 0.6), sc);
      _e.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
      _p.set(lx, terrainHeight(startX + lx, z) - 0.2, z);
      this.trees.setMatrixAt(i, _m.compose(_p, _q.setFromEuler(_e), _s));
    }
    this.trees.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < SCRAP_PER_CHUNK; i++) {
      const lx = rand() * CHUNK_LEN;
      const z = pickZ(9);
      _s.set(0.8 + rand() * 2.2, 0.5 + rand() * 1.2, 0.6 + rand() * 1.4);
      _e.set((rand() - 0.5) * 0.9, rand() * Math.PI * 2, (rand() - 0.5) * 0.9);
      _p.set(lx, terrainHeight(startX + lx, z) + 0.1, z);
      this.scrap.setMatrixAt(i, _m.compose(_p, _q.setFromEuler(_e), _s));
    }
    this.scrap.instanceMatrix.needsUpdate = true;
  }
}

export class Ground {
  readonly group = new THREE.Group();
  private readonly chunks: Chunk[] = [];
  private readonly groundMat: THREE.MeshStandardMaterial;
  private readonly ash = new THREE.Color(0.5, 0.52, 0.56);
  private readonly ashGlow = new THREE.Color(0.17, 0.165, 0.16);
  private readonly white = new THREE.Color(1, 1, 1);

  constructor() {
    const groundMat = (this.groundMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.95,
      metalness: 0,
    }));

    // A dead tree: tapered trunk with two stubby branches, merged into one geometry.
    const trunk = new THREE.CylinderGeometry(0.12, 0.3, 3.2, 5).translate(0, 1.6, 0);
    const b1 = new THREE.CylinderGeometry(0.05, 0.12, 1.4, 4)
      .rotateZ(0.9)
      .translate(0.45, 2.3, 0);
    const b2 = new THREE.CylinderGeometry(0.05, 0.1, 1.1, 4)
      .rotateX(-0.8)
      .translate(0, 2.7, 0.35);
    const treeGeo = mergeSimple([trunk, b1, b2]);

    const shared = {
      rockGeo: new THREE.DodecahedronGeometry(1, 0),
      treeGeo,
      scrapGeo: new THREE.BoxGeometry(1, 1, 1),
    };
    const flat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...extra });
    const mats = {
      rock: flat(PALETTE.rock),
      tree: flat(PALETTE.deadwood),
      scrap: flat(PALETTE.scrap, { metalness: 0.4, roughness: 0.7 }),
    };

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const c = new Chunk(groundMat, shared, mats);
      c.regenerate(BEHIND_LIMIT + i * CHUNK_LEN);
      this.chunks.push(c);
      this.group.add(c.group);
    }
  }

  /** 0 = rust plains, 1 = ash desert: tints the ground (vertex colours multiply this). */
  setAsh(t: number): void {
    // Vertex colours are rust orange; darken and add a flat grey to read as ash.
    this.groundMat.color.copy(this.white).lerp(this.ash, t);
    this.groundMat.emissive.copy(this.ashGlow).multiplyScalar(t);
  }

  /** Position chunks for the given travelled distance and recycle ones behind the ship. */
  update(distance: number): void {
    let maxStart = -Infinity;
    for (const c of this.chunks) maxStart = Math.max(maxStart, c.startX);
    for (const c of this.chunks) {
      if (c.startX + CHUNK_LEN - distance < BEHIND_LIMIT) {
        maxStart += CHUNK_LEN;
        c.regenerate(maxStart);
      }
      c.group.position.x = c.startX - distance;
    }
  }
}

/** Merge non-indexed copies of simple geometries (position + normal only). */
function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = geos.map((g) => g.toNonIndexed());
  let count = 0;
  for (const g of parts) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
