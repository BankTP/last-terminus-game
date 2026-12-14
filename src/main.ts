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
import { clearSave, loadSave, writeSave, type SaveData } from './save';
import { Combat, COMBAT } from './combat/combat';
import { Station } from './world/station';
import { ROUTE_EVENTS, routeEnd, ashBlend, inAsh, SHORTCUT_LEN, DETOUR_LEN, type Branch } from './game/route';
import { Modal } from './ui/modal';
import { RouteBar } from './ui/routeBar';
import { EdgeMarkers } from './ui/edgeMarkers';
import { Landing } from './landing/landing';
import { LandingPanel } from './ui/landingPanel';
import { StationPanel } from './ui/stationPanel';
import { Sound } from './audio/sound';
import { Post } from './scene/post';
import { DayNight } from './scene/dayNight';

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
const lighting = createLighting(scene);

const ground = new Ground();
scene.add(ground.group);

const ship = new Ship();
scene.add(ship.root);

const smoke = new PuffSystem(PALETTE.smoke, 160, 0.5);
const dust = new PuffSystem(0xa8825a, 140, 1.4);
const steam = new PuffSystem(0xf2efe8, 120, 1.2);
const sparks = new PuffSystem(0xffa040, 120, 2.2);
(sparks.mesh.material as THREE.MeshStandardMaterial).emissive.set(0xff7a20);
(sparks.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 2;
scene.add(sparks.mesh);
const sparkVel = new THREE.Vector3();
function sparkBurst(at: THREE.Vector3, n: number): void {
  for (let i = 0; i < n; i++) {
    sparkVel.set((Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6);
    sparks.emit(at, { life: 0.5, size: 0.14, growth: -0.1, vel: sparkVel, jitter: 1 });
  }
}
scene.add(smoke.mesh, dust.mesh, steam.mesh);

// --- State ---------------------------------------------------------------------
const save = loadSave();
const sound = new Sound(save.muted);
const post = new Post(renderer, scene, iso.camera);
post.enabled = save.bloom;
const dayNight = new DayNight(lighting, save.dayTime);
const state = {
  distance: save.distance,
  speed: 0,
  gear: save.gear,
  paused: false,
  cutaway: save.cutaway,
  exteriorAlpha: save.cutaway ? 0 : 1,
  // A landing in progress isn't saved: reloading puts everyone back aboard.
  phase: (save.phase === 'landed' ? 'travel' : save.phase) as SaveData['phase'],
  landingPending: false,
  won: save.won,
  branch: save.branch as Branch,
  eventsDone: new Set(save.eventsDone),
  split: save.split, // turret share of the steam (0 = all engine, 1 = all guns)
};
const HEAT_DAMAGE = 0.12; // hull/s in the Ash Desert without heat protection (GDD hazard)
if (!save.headlight) ship.toggleHeadlight();

const crew = new CrewManager(save.crew, save.dead);
const dead = new Set(save.dead);
for (const c of crew.crew) ship.hull.interior.add(c.mesh);

let burstQueued = false;
let ventQueued = false;
const sim = new ShipSim({
  onBurst: () => {
    burstQueued = true;
    sound.play('burst');
    toast('หม้อไอน้ำระเบิด! ห้องเสียหาย', 3);
  },
  onVent: () => {
    ventQueued = true;
    sound.play('vent');
  },
});
sim.load(save.sim);

const combat = new Combat(ship, sim, {
  onShot: (friendly) => sound.play(friendly ? 'shot' : 'enemyShot'),
  onKill: (kind, at) => {
    sound.play('kill');
    sparkBurst(at, kind === 'buggy' ? 24 : 8);
    sim.scrap += kind === 'rustmite' ? COMBAT.rustmite.scrap : COMBAT.buggy.scrap;
  },
  onShipHit: () => {
    iso.shake(0.6);
    sound.play('hit');
  },
  onEvade: () => toast('หลบกระสุนได้!', 1.2),
  onBlast: () => {
    blastQueued = true;
    sound.play('blast');
  },
  onEscape: () => hud.banner('หนีโจรพ้นแล้ว!', 2.5),
});
scene.add(combat.group);
let blastQueued = false;

const stationA = new Station(0, 'A');
const stationB = new Station(routeEnd(state.branch), 'B');
scene.add(stationA.group, stationB.group);

const landing = new Landing(scene, ship, sim, crew, {
  onShot: () => sound.play('shot'),
  onKill: (at) => {
    sound.play('kill');
    sparkBurst(at, 8);
  },
  onGather: (kind, amount) => {
    sound.play('gather');
    if (kind === 'scrap') sim.scrap += amount;
    else if (kind === 'fuel') sim.fuel = Math.min(TUNING.fuelMax, sim.fuel + amount);
    else sim.relic += amount;
    toast(`ขนขึ้นยาน: ${kind === 'scrap' ? 'เศษเหล็ก' : kind === 'fuel' ? 'น้ำมัน' : 'Relic'} +${amount}`, 1.5);
  },
  onDeath: (c) => {
    sound.play('death');
    dead.add(c.id);
    crew.remove(c);
    toast(`${c.name} เสียชีวิต`, 4);
    hud.banner(`${c.name} เสียชีวิต`, 2.5);
  },
  onWave: (n, size) => {
    sound.play('alarm');
    hud.banner(`Rustmite ระลอก ${n}!`, 2);
    toast(`ศัตรู ${size} ตัวกำลังมา`, 2.5);
  },
});
const landingPanel = new LandingPanel({
  onDeploy: (team) => {
    landing.begin(state.distance, team);
    landingPanel.showLive();
    iso.recenter();
    iso.setZoom(0.8);
  },
  onSkip: () => leaveLanding(),
  onRecall: () => landing.recall(),
  onDepart: () => leaveLanding(),
});

function leaveLanding(): void {
  landing.end();
  landingPanel.hide();
  state.phase = 'travel';
  iso.setZoom(1.35);
}

const modal = new Modal();
const stationPanel = new StationPanel(sim, {
  onLeave: () => leaveStation(),
  onUpgrade: () => {
    applyUpgradeVisuals();
    if (state.phase === 'arrived' && !state.won) {
      state.won = true;
      stationPanel.setNote('คุณชนะ demo แล้ว จะซื้อของต่อหรือจบก็ได้');
      persist();
      stationPanel.hide();
      showVictory();
    }
  },
  onChange: () => {
    sound.play('coin');
    persist();
  },
});
const routeBar = new RouteBar();
const edgeMarkers = new EdgeMarkers();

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
  onSplit: (v) => {
    state.split = v;
  },
  onBlast: () => blast(),
});
hud.setGear(state.gear);
hud.setSplit(state.split);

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

function blast(): void {
  if (!combat.steamBlast()) {
    if (sim.pressure < COMBAT.blast.cost) toast(`ต้องมีแรงดันอย่างน้อย ${COMBAT.blast.cost}`);
  }
}

function setPaused(p: boolean): void {
  state.paused = p;
  hud.setPaused(p && !modal.open);
}

// --- Route flow: station screens, events, fork, arrival, defeat ---------------------
function restart(): void {
  clearSave();
  location.reload();
}

function showStart(): void {
  stationPanel.show(
    'A',
    'ออกเดินทาง',
    'เป้าหมาย: ไปให้ถึงสถานี B แล้วซื้ออัปเกรด 1 ชิ้น · ต้องมีคนตักถ่าน คนขับ และพลปืน · ตัวยานเหลือ 0 = จบเกม',
  );
}

function showFork(): void {
  setPaused(true);
  modal.show(
    'ทางแยก',
    ['ข้างหน้าแยกเป็นสองทาง เลือกเส้นทางไปสถานี B'],
    [
      {
        label: 'ทางลัด: ทะเลทรายเถ้า',
        sub: `${SHORTCUT_LEN} m · ความร้อนกัดตัวยาน · มีโจรไล่`,
        onClick: () => chooseBranch('shortcut'),
      },
      {
        label: 'ทางอ้อม: ทุ่งสนิม',
        sub: `${DETOUR_LEN} m · กินเชื้อเพลิงมากกว่า · อาจเจอ Rustmite`,
        onClick: () => chooseBranch('detour'),
      },
    ],
  );
}

function chooseBranch(b: Branch): void {
  state.branch = b;
  state.eventsDone.add('fork');
  stationB.at = routeEnd(b);
  setPaused(false);
}

function showArrived(): void {
  stationPanel.show(
    'B',
    'จบ demo',
    state.won ? 'คุณชนะ demo แล้ว จะซื้อของต่อหรือจบก็ได้' : 'ซื้ออัปเกรดที่อู่ต่อยาน 1 ชิ้นเพื่อชนะ demo',
    state.won ? 'market' : 'shipyard',
  );
}

function showVictory(): void {
  sound.play('victory');
  modal.show(
    'ชนะ demo!',
    [
      'ยานของคุณมาถึงสถานี B และได้อัปเกรดชิ้นแรกแล้ว',
      `ระยะทาง ${Math.floor(state.distance).toLocaleString()} m · ลูกเรือรอด ${crew.crew.length}/5 · ตัวยาน ${Math.ceil(sim.hull)}`,
      'ข้างหน้าคือทะเลทรายเถ้าเต็มรูปแบบ ซึ่งต้องมีระบบระบายความร้อนก่อน ในเกมเต็มจะมีภูมิภาคใหม่ให้ไปต่อ',
    ],
    [
      { label: 'อยู่ในสถานีต่อ', onClick: () => showArrived() },
      { label: 'เล่นใหม่ตั้งแต่สถานี A', primary: true, onClick: restart },
    ],
  );
}

function leaveStation(): void {
  if (state.phase === 'start') {
    stationPanel.hide();
    state.phase = 'travel';
    persist();
    return;
  }
  if (state.won) {
    stationPanel.hide();
    showVictory();
    return;
  }
  stationPanel.hide();
  modal.show(
    'ยังไม่ได้อัปเกรด',
    ['เงื่อนไขชนะ demo คือซื้ออัปเกรด 1 ชิ้นที่สถานี B ลองขายเศษเหล็กหรือ Relic ที่ตลาดแล้วกลับไปที่อู่ต่อยาน'],
    [
      { label: 'กลับไปที่สถานี', primary: true, onClick: () => showArrived() },
      { label: 'จบและเริ่มใหม่', onClick: restart },
    ],
  );
}

function applyUpgradeVisuals(): void {
  ship.applyUpgrades(sim.upgrades);
  for (const c of crew.crew) c.setSuit(sim.has('suits'));
}

function showLost(): void {
  modal.show(
    'ยานพัง',
    [`ยานของคุณพังลงหลังเดินทางมา ${Math.floor(state.distance).toLocaleString()} m`, 'ลองจัดลูกเรือและแบ่งไอน้ำใหม่ แล้วออกเดินทางอีกครั้ง'],
    [{ label: 'เริ่มใหม่', primary: true, onClick: restart }],
  );
}

function runEvents(): void {
  if (state.phase !== 'travel') return;
  for (const ev of ROUTE_EVENTS) {
    if (state.eventsDone.has(ev.id)) continue;
    if (ev.branch && ev.branch !== state.branch) continue;
    if (ev.kind === 'arrive' || state.distance < ev.at) continue;
    switch (ev.kind) {
      case 'fork':
        if (!modal.open) showFork();
        return;
      case 'landing':
        state.eventsDone.add(ev.id);
        modal.show(
          'จุดทรัพยากร',
          ['มีกองเศษเหล็ก บ่อน้ำมัน และซากที่อาจมี Relic ลงจอดเก็บของได้ แต่ยิ่งอยู่นาน ศัตรูยิ่งมาเยอะ และชุดพื้นฐานอยู่ข้างนอกได้ราว 90 วินาที'],
          [
            { label: 'ลงจอด', primary: true, onClick: () => (state.landingPending = true) },
            { label: 'ผ่านไป', onClick: () => undefined },
          ],
        );
        return;
      case 'swarm':
        state.eventsDone.add(ev.id);
        // GDD: more enemies at night.
        combat.spawnSwarm(Math.round((ev.size ?? 6) * (dayNight.isNight ? 1.3 : 1)));
        sound.play('alarm');
        hud.banner(ev.title);
        setPaused(true);
        crew.applyPreset(1);
        toast('เปลี่ยนเป็นโหมดรบให้แล้ว · ป้อมยิงเอง · Q พ่นไอน้ำไล่ตัวที่เกาะยาน', 5);
        break;
      case 'raiders':
        state.eventsDone.add(ev.id);
        combat.spawnRaiders((ev.size ?? 2) + (dayNight.isNight ? 1 : 0));
        sound.play('alarm');
        hud.banner(ev.title);
        setPaused(true);
        toast('สู้เพื่อชิงเศษเหล็ก หรือกดเร่ง (W) ให้เร็วกว่าโจรจนหนีพ้น', 5);
        break;
    }
  }
}

applyUpgradeVisuals();
if (state.phase === 'start') showStart();
else if (state.phase === 'arrived') showArrived();
else if (state.phase === 'lost') showLost();

function sendSelectedTo(room: RoomId): void {
  const c = crew.selected;
  if (!c) return;
  if (!crew.assign(c, room)) toast(`${ROOM_BY_ID[room].name} เต็มแล้ว`);
}

// --- Picking ---------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const floorMeshes = [...ship.hull.floors.values()];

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
  const hit = raycaster.intersectObjects(crew.crew.map((c) => c.hitTarget), false)[0];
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
  if (landing.active) {
    rayAt(e.clientX, e.clientY);
    const hit = raycaster.intersectObjects(landing.nodeMeshes(), true)[0];
    const id = hit?.object.userData.nodeId as number | undefined;
    if (id !== undefined) {
      landing.toggleQueue(id);
      return;
    }
  }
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
      if (!modal.open && !stationPanel.open) setPaused(!state.paused);
      break;
    case 'KeyQ':
      blast();
      break;
    case 'KeyM':
      toggleSound();
      break;
    case 'KeyG':
      toggleBloom();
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

// --- Settings: sound and post-processing --------------------------------------------
const soundBtn = document.getElementById('set-sound')!;
const bloomBtn = document.getElementById('set-bloom')!;
function refreshSettings(): void {
  soundBtn.textContent = sound.muted ? 'เสียง: ปิด' : 'เสียง: เปิด';
  soundBtn.classList.toggle('off', sound.muted);
  bloomBtn.textContent = post.enabled ? 'แสงฟุ้ง: เปิด' : 'แสงฟุ้ง: ปิด';
  bloomBtn.classList.toggle('off', !post.enabled);
}
function toggleSound(): void {
  sound.setMuted(!sound.muted);
  refreshSettings();
  persist();
}
function toggleBloom(): void {
  post.enabled = !post.enabled;
  refreshSettings();
  persist();
}
soundBtn.addEventListener('click', toggleSound);
bloomBtn.addEventListener('click', toggleBloom);
refreshSettings();
// A soft click for every UI button.
document.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button')) sound.play('click');
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.resize(window.innerWidth, window.innerHeight);
  iso.resize(window.innerWidth, window.innerHeight);
});

function persist(): void {
  writeSave({
    distance: state.distance,
    gear: state.gear,
    headlight: ship.headlight.visible,
    cutaway: state.cutaway,
    sim: sim.snapshot(),
    crew: crew.save(),
    phase: state.phase,
    branch: state.branch,
    eventsDone: [...state.eventsDone],
    dead: [...dead],
    won: state.won,
    muted: sound.muted,
    bloom: post.enabled,
    dayTime: dayNight.time,
    split: state.split,
  });
}

// --- Main loop ---------------------------------------------------------------------
const timer = new THREE.Timer();
timer.connect(document);
const tmp = new THREE.Vector3();
let nightWarned = false;
const hudClock = document.getElementById('hud-clock')!;
const fogAsh = new THREE.Color(0x9c958c);
let ashWarned = false;
const up = new THREE.Vector3();
let smokeTimer = 0;
let dustTimer = 0;
let saveTimer = 0;

function frame(): void {
  timer.update();
  const realDt = Math.min(timer.getDelta(), 0.1);
  const dt = state.paused || modal.open || stationPanel.open ? 0 : realDt;
  clockTime += realDt;

  // Without anyone on the bridge the ship can only crawl along in economy.
  const manned = sim.bridgeManned(crew.crew);
  const effGear = manned ? state.gear : 0;
  // Steam split: more to the guns means faster fire but a weaker engine (1 = balanced).
  const engineMult = 1.4 - 0.8 * state.split;
  const turretMult = 0.4 + 1.2 * state.split;
  let target = GEAR_SPEEDS[effGear] * sim.powerFactor() * Math.min(1.15, engineMult);
  // Stop at the stations: parked at A before departure, braking into B at the end.
  const end = routeEnd(state.branch);
  if (state.phase !== 'travel' || state.landingPending) target = 0;
  else if (state.branch && state.distance > end - 80) target = Math.min(target, Math.max(1.5, (end - state.distance) * 0.2));
  state.speed += (target - state.speed) * Math.min(1, dt * (target < state.speed ? 1.2 : 0.7));
  let shift = state.speed * dt;
  if (state.branch && state.distance + shift > end) shift = Math.max(0, end - state.distance);
  state.distance += shift;

  crew.update(dt);
  sim.update(dt, crew.crew, effGear, shift, engineMult);
  combat.update(dt, state.speed, state.distance, crew.crew, effGear, turretMult);
  if (inAsh(state.distance, state.branch)) sim.damageHull(HEAT_DAMAGE * dt);
  runEvents();
  if (state.landingPending && state.speed < 0.15) {
    state.landingPending = false;
    state.phase = 'landed';
    state.speed = 0;
    landingPanel.showSetup(crew.crew);
  }
  if (state.phase === 'landed') landing.update(dt);
  // Crew recover slowly aboard; exposure wears off.
  for (const c of crew.crew) {
    if (c.onGround) continue;
    c.health = Math.min(100, c.health + 0.3 * dt);
    c.exposure = Math.max(0, c.exposure - 2 * dt);
  }
  if ((state.phase === 'travel' || state.phase === 'landed') && crew.crew.length === 0) {
    sim.hull = 0;
  }
  if ((state.phase === 'travel' || state.phase === 'landed') && sim.hull <= 0) {
    landing.end();
    landingPanel.hide();
    state.phase = 'lost';
    combat.clear();
    showLost();
  }
  if (state.phase === 'travel' && state.branch && state.distance >= end - 0.5 && !combat.active) {
    state.speed = 0;
    state.phase = 'arrived';
    hud.banner('ถึงสถานี B', 3);
    showArrived();
  }
  stationA.update(dt, state.distance);
  stationB.update(dt, state.distance);
  const ash = ashBlend(state.distance, state.branch);
  ground.setAsh(ash);
  // Time of day moves only while travelling or on the ground, not in stations or menus.
  dayNight.update(state.phase === 'travel' || state.phase === 'landed' ? dt : 0, fogAsh, ash);
  const fog = scene.fog as THREE.Fog;
  fog.color.copy(dayNight.fog);
  fog.near = 125 - dayNight.night * 12;
  fog.far = 200 - dayNight.night * 40;
  (scene.background as THREE.Color).copy(dayNight.sky);
  post.setNight(dayNight.night);
  ship.setNight(dayNight.night);
  if (dayNight.night > 0.5 && !nightWarned) {
    nightWarned = true;
    toast('ค่ำแล้ว ศัตรูจะออกมามากขึ้น · L เปิดปิดไฟหน้า', 4);
  }
  if (dayNight.night < 0.2) nightWarned = false;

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
  if (blastQueued) {
    // Scalding steam all along the hull.
    for (let i = 0; i < 50; i++) {
      tmp.set(THREE.MathUtils.randFloat(-8, 7.5), 3.6, (Math.random() < 0.5 ? -1 : 1) * 3.6);
      ship.body.localToWorld(tmp);
      up.set((Math.random() - 0.5) * 2, 2 + Math.random() * 2, Math.sign(tmp.z) * (2 + Math.random() * 3));
      steam.emit(tmp, { life: 1.2, size: 0.6, growth: 1.8, vel: up, jitter: 1.2 });
    }
    blastQueued = false;
  }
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
  sparks.update(dt, shift);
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
  if (inAsh(state.distance, state.branch)) {
    warnings.push({ text: 'ทะเลทรายเถ้า: ความร้อนกัดกร่อนตัวยาน' });
    if (!ashWarned) {
      ashWarned = true;
      toast('ยานยังไม่มีระบบระบายความร้อน ต้องอัปเกรดที่สถานี', 5);
    }
  }
  if (combat.latchedCount > 0) warnings.push({ text: `Rustmite เกาะยาน ${combat.latchedCount} ตัว! กด Q พ่นไอน้ำ` });
  if (combat.active && !crew.crew.some((c) => (c.room === 'turretL' || c.room === 'turretR') && c.atPost))
    warnings.push({ text: 'ไม่มีคนประจำป้อมปืน' });
  if (landing.active && landing.groundCount > 0 && landing.exposureLeft < 15)
    warnings.push({ text: 'ทีมบนพื้นใกล้เกินขีดจำกัด hazard! เรียกกลับ' });
  if (crew.selected) warnings.push({ text: `เลือก ${crew.selected.name} แล้ว คลิกห้องเพื่อส่งไป`, info: true });

  iso.update(realDt);
  hudClock.textContent = dayNight.clock();
  hud.update(realDt, {
    distance: state.distance,
    speed: state.speed,
    hull: sim.hull,
    hullMax: sim.hullMax,
    fuel: sim.fuel,
    pressure: sim.pressure,
    stoke: sim.stokeRate,
    drain: sim.drainRate,
    canVent: sim.canVent(crew.crew),
    canBlast: combat.canBlast(),
    scrap: sim.scrap,
    cogs: sim.cogs,
    relic: sim.relic,
    warnings,
  });
  crewBar.update();
  routeBar.update(state.distance, state.branch, combat.raidersActive ? combat.chaseGauge : null);
  edgeMarkers.update(combat.positions(), iso.camera);
  landingPanel.update(landing, iso.camera);
  roomLabels.update(
    ship.body,
    iso.camera,
    (id) => ({ crew: sim.crewIn(crew.crew, id).length, slots: ROOM_BY_ID[id].slots.length, hp: sim.roomHp[id] }),
    1 - state.exteriorAlpha,
  );
  sound.update(state.speed, sim.pressure, dt === 0, dayNight.night);
  post.render(scene, iso.camera);

  saveTimer += dt;
  if (saveTimer > 2) {
    saveTimer = 0;
    persist();
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Handy for debugging and balancing from the console.
Object.assign(window, { game: { sim, crew, state, combat, landing, dayNight, sound, TUNING } });
