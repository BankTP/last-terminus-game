import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import { PALETTE } from './palette';
import { IsoCamera } from './scene/camera';
import { createLighting } from './scene/lighting';
import { Ground } from './world/ground';
import { PuffSystem } from './world/particles';
import { Ship } from './ship/ship';
import { ROOMS, ROOM_BY_ID, type RoomId } from './ship/layout';
import { CrewManager } from './crew/crewManager';
import { ShipSim, TUNING } from './sim/shipSim';
import { Hud } from './ui/hud';
import { CrewBar } from './ui/crewBar';
import { RoomLabels } from './ui/roomLabels';
import { loadSave, writeSave } from './save';

// Speed gears from the GDD: economy / normal / boost (units are metres per second).
const GEAR_SPEEDS = [4, 6.5, 10] as const;

const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.sky);
// Soft studio reflections so metal (brass, iron) doesn't render black.
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;
// Camera sits ~120 units from its target; fog fades the far edges of the ground.
scene.fog = new THREE.Fog(PALETTE.fog, 125, 200);

const iso = new IsoCamera(renderer.domElement);
createLighting(scene);

const ground = new Ground();
scene.add(ground.group);

const ship = new Ship();
scene.add(ship.root);

const smoke = new PuffSystem(PALETTE.smoke, 160, 0.5);
const dust = new PuffSystem(0xa8825a, 140, 1.4);
const steam = new PuffSystem(0xf2efe8, 120, 1.2);
scene.add(smoke.mesh, dust.mesh, steam.mesh);

// --- State ---------------------------------------------------------------------
const save = loadSave();
const state = {
  distance: save.distance,
  speed: 0,
  gear: save.gear,
  paused: false,
  cutaway: save.cutaway,
  exteriorAlpha: save.cutaway ? 0 : 1,
};
if (!save.headlight) ship.toggleHeadlight();

const crew = new CrewManager(save.crew);
for (const c of crew.crew) ship.hull.interior.add(c.mesh);

let burstQueued = false;
let ventQueued = false;
const sim = new ShipSim({
  onBurst: () => {
    burstQueued = true;
    toast('หม้อไอน้ำระเบิด! ห้องเสียหาย', 3);
  },
  onVent: () => {
    ventQueued = true;
  },
});
sim.load(save.sim);

// Short-lived messages shown with the warnings.
const toasts: { text: string; until: number }[] = [];
let clockTime = 0;
function toast(text: string, seconds = 2): void {
  toasts.push({ text, until: clockTime + seconds });
}

// --- UI ------------------------------------------------------------------------
const hud = new Hud({
  onGear: (g) => setGear(g),
  onVent: () => vent(),
  onPreset: (i) => crew.applyPreset(i),
});
hud.setGear(state.gear);

const crewBar = new CrewBar(crew, {
  onSelect: (c) => crew.select(crew.selected === c ? null : c),
  onDrop: (c, x, y) => {
    crew.select(c);
    const room = pickRoom(x, y);
    if (room) sendSelectedTo(room);
  },
});
const roomLabels = new RoomLabels();

function setGear(g: number): void {
  state.gear = THREE.MathUtils.clamp(g, 0, GEAR_SPEEDS.length - 1);
  hud.setGear(state.gear);
}

function vent(): void {
  if (!sim.manualVent(crew.crew)) {
    if (sim.crewIn(crew.crew, 'boiler').length === 0) toast('ต้องมีคนอยู่ในห้องหม้อไอน้ำถึงจะระบายไอได้');
  }
}

function sendSelectedTo(room: RoomId): void {
  const c = crew.selected;
  if (!c) return;
  if (!crew.assign(c, room)) toast(`${ROOM_BY_ID[room].name} เต็มแล้ว`);
}

// --- Picking ---------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const floorMeshes = [...ship.hull.floors.values()];
const crewHits = crew.crew.map((c) => c.hitTarget);

function rayAt(clientX: number, clientY: number): void {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, iso.camera);
}

function pickRoom(clientX: number, clientY: number): RoomId | null {
  rayAt(clientX, clientY);
  const hit = raycaster.intersectObjects(floorMeshes, false)[0];
  return (hit?.object.userData.roomId as RoomId | undefined) ?? null;
}

function pickCrew(clientX: number, clientY: number): string | null {
  rayAt(clientX, clientY);
  const hit = raycaster.intersectObjects(crewHits, false)[0];
  return (hit?.object.userData.crewId as string | undefined) ?? null;
}

let hoverRoom: RoomId | null = null;
let downAt: { x: number; y: number } | null = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) downAt = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !downAt) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  downAt = null;
  if (moved > 6) return;
  const crewId = pickCrew(e.clientX, e.clientY);
  if (crewId) {
    const c = crew.byId(crewId)!;
    crew.select(crew.selected === c ? null : c);
    return;
  }
  const room = pickRoom(e.clientX, e.clientY);
  if (room && crew.selected) sendSelectedTo(room);
  else crew.select(null);
});
canvas.addEventListener('pointermove', (e) => {
  hoverRoom = crew.selected && state.exteriorAlpha < 0.5 ? pickRoom(e.clientX, e.clientY) : null;
  canvas.style.cursor = pickCrew(e.clientX, e.clientY) || hoverRoom ? 'pointer' : 'default';
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      setGear(state.gear + 1);
      break;
    case 'KeyS':
    case 'ArrowDown':
      setGear(state.gear - 1);
      break;
    case 'Space':
      e.preventDefault();
      state.paused = !state.paused;
      hud.setPaused(state.paused);
      break;
    case 'KeyL':
      ship.toggleHeadlight();
      break;
    case 'KeyF':
      iso.recenter();
      break;
    case 'KeyC':
      state.cutaway = !state.cutaway;
      break;
    case 'KeyV':
      vent();
      break;
    case 'Digit1':
    case 'Digit2':
    case 'Digit3':
      crew.applyPreset(Number(e.code.slice(-1)) - 1);
      break;
    case 'Escape':
      crew.select(null);
      break;
  }
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  iso.resize(window.innerWidth, window.innerHeight);
});

// --- Main loop ---------------------------------------------------------------------
const timer = new THREE.Timer();
timer.connect(document);
const tmp = new THREE.Vector3();
const up = new THREE.Vector3();
let smokeTimer = 0;
let dustTimer = 0;
let saveTimer = 0;

function frame(): void {
  timer.update();
  const realDt = Math.min(timer.getDelta(), 0.1);
  const dt = state.paused ? 0 : realDt;
  clockTime += realDt;

  // Without anyone on the bridge the ship can only crawl along in economy.
  const manned = sim.bridgeManned(crew.crew);
  const effGear = manned ? state.gear : 0;
  const target = GEAR_SPEEDS[effGear] * sim.powerFactor();
  state.speed += (target - state.speed) * Math.min(1, dt * 0.7);
  const shift = state.speed * dt;
  state.distance += shift;

  crew.update(dt);
  sim.update(dt, crew.crew, effGear, shift);

  ground.update(state.distance);
  ship.update(dt, state.speed, state.distance);
  ship.root.updateMatrixWorld();

  // Cutaway: hide roof and near walls when toggled on or zoomed in close.
  const wantCut = state.cutaway || iso.zoom > 1.9;
  state.exteriorAlpha = THREE.MathUtils.clamp(state.exteriorAlpha + (wantCut ? -1 : 1) * realDt * 3, 0, 1);
  ship.hull.setExteriorOpacity(state.exteriorAlpha);

  // Room tints: hover target and damage flash.
  const flash = (Math.sin(clockTime * 10) + 1) / 2;
  for (const r of ROOMS) {
    const dmg = 1 - sim.roomHp[r.id] / 100;
    ship.hull.setRoomTint(r.id, hoverRoom === r.id, sim.roomFlash[r.id] > 0 ? Math.max(dmg, 0.5) : dmg, flash);
  }
  // Furnace door glows with the fire.
  const doorMat = ship.hull.furnaceDoor.material as THREE.MeshStandardMaterial;
  doorMat.emissiveIntensity = sim.stokeRate > 0 ? 1.6 + Math.sin(clockTime * 12) * 0.4 + sim.pressure / 60 : 0.4;

  // Smoke: denser at higher speeds and when the fire is stoked.
  smokeTimer -= dt;
  if (smokeTimer <= 0) {
    smokeTimer = sim.stokeRate > 0 ? 0.09 - effGear * 0.02 : 0.35;
    for (const top of ship.stackTops) {
      top.getWorldPosition(tmp);
      smoke.emit(tmp, {
        life: 3.2,
        size: 0.5 + effGear * 0.15,
        growth: 1.8,
        vel: new THREE.Vector3(-0.6, 3.2, 0.5),
        jitter: 0.7,
      });
    }
  }
  // Dust kicked up behind the tracks, proportional to speed.
  dustTimer -= dt * state.speed;
  if (dustTimer <= 0) {
    dustTimer = 0.9;
    for (const rear of ship.trackRears) {
      rear.getWorldPosition(tmp);
      dust.emit(tmp, {
        life: 1.4,
        size: 0.45,
        growth: 1.2,
        vel: new THREE.Vector3(0.3, 1.1, (Math.random() - 0.5) * 1.5),
        jitter: 0.6,
      });
    }
  }
  // Steam from the relief valve while venting; a big cloud on a burst.
  if (ventQueued || burstQueued) {
    ship.hull.ventPoint.getWorldPosition(tmp);
    const n = burstQueued ? 40 : 12;
    for (let i = 0; i < n; i++) {
      up.set((Math.random() - 0.5) * 3, 4 + Math.random() * 3, (Math.random() - 0.5) * 3);
      steam.emit(tmp, { life: burstQueued ? 2.2 : 1.3, size: burstQueued ? 0.9 : 0.5, growth: 2, vel: up, jitter: 1.5 });
    }
    if (burstQueued) iso.shake(1.2);
    ventQueued = burstQueued = false;
  }
  if (sim.venting > 0 && dt > 0 && Math.random() < 0.5) {
    ship.hull.ventPoint.getWorldPosition(tmp);
    steam.emit(tmp, { life: 1, size: 0.35, growth: 1.4, vel: up.set(0, 5, 0), jitter: 1 });
  }
  smoke.update(dt, shift);
  dust.update(dt, shift);
  steam.update(dt, shift);

  // Warnings.
  const warnings: { text: string; info?: boolean }[] = [];
  if (sim.pressure > TUNING.dangerPressure) warnings.push({ text: 'แรงดันเกิน! กด V ระบายไอ' });
  if (sim.fuel <= 0) warnings.push({ text: 'เชื้อเพลิงหมด' });
  if (!manned) warnings.push({ text: 'ไม่มีคนขับที่สะพาน จำกัดความเร็วระดับประหยัด' });
  if (sim.stokeRate === 0 && sim.pressure < 40 && sim.fuel > 0) warnings.push({ text: 'ไม่มีคนตักถ่าน แรงดันกำลังตก' });
  for (let i = toasts.length - 1; i >= 0; i--) if (toasts[i].until < clockTime) toasts.splice(i, 1);
  for (const t of toasts) warnings.push({ text: t.text, info: true });
  if (crew.selected) warnings.push({ text: `เลือก ${crew.selected.name} แล้ว คลิกห้องเพื่อส่งไป`, info: true });

  iso.update(realDt);
  hud.update(realDt, {
    distance: state.distance,
    speed: state.speed,
    hull: sim.hull,
    fuel: sim.fuel,
    pressure: sim.pressure,
    stoke: sim.stokeRate,
    drain: sim.drainRate,
    canVent: sim.canVent(crew.crew),
    warnings,
  });
  crewBar.update();
  roomLabels.update(
    ship.body,
    iso.camera,
    (id) => ({ crew: sim.crewIn(crew.crew, id).length, slots: ROOM_BY_ID[id].slots.length, hp: sim.roomHp[id] }),
    1 - state.exteriorAlpha,
  );
  renderer.render(scene, iso.camera);

  saveTimer += dt;
  if (saveTimer > 2) {
    saveTimer = 0;
    writeSave({
      distance: state.distance,
      gear: state.gear,
      headlight: ship.headlight.visible,
      cutaway: state.cutaway,
      sim: sim.snapshot(),
      crew: crew.save(),
    });
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Handy for debugging and balancing from the console.
Object.assign(window, { game: { sim, crew, state, TUNING } });
