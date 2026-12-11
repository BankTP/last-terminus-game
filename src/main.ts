import * as THREE from 'three';
import './style.css';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PALETTE } from './palette';
import { IsoCamera } from './scene/camera';
import { createLighting } from './scene/lighting';
import { Ground } from './world/ground';
import { PuffSystem } from './world/particles';
import { Ship } from './ship/ship';
import { Hud } from './ui/hud';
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
scene.add(smoke.mesh, dust.mesh);

const save = loadSave();
const state = {
  distance: save.distance,
  speed: 0,
  gear: save.gear,
  paused: false,
};
if (!save.headlight) ship.toggleHeadlight();

const hud = new Hud({
  onGear: (g) => setGear(g),
});
hud.setGear(state.gear);

function setGear(g: number): void {
  state.gear = THREE.MathUtils.clamp(g, 0, GEAR_SPEEDS.length - 1);
  hud.setGear(state.gear);
}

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
  }
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  iso.resize(window.innerWidth, window.innerHeight);
});

// --- Main loop ---------------------------------------------------------------
const timer = new THREE.Timer();
timer.connect(document);
const tmp = new THREE.Vector3();
let smokeTimer = 0;
let dustTimer = 0;
let saveTimer = 0;

function frame(): void {
  timer.update();
  const realDt = Math.min(timer.getDelta(), 0.1);
  const dt = state.paused ? 0 : realDt;

  // Ease toward the gear's target speed: heavy ship, slow to change.
  const target = GEAR_SPEEDS[state.gear];
  state.speed += (target - state.speed) * Math.min(1, dt * 0.7);
  const shift = state.speed * dt;
  state.distance += shift;

  ground.update(state.distance);
  ship.update(dt, state.speed, state.distance);
  ship.root.updateMatrixWorld();

  // Smoke: denser and darker-looking (bigger) at higher speeds.
  smokeTimer -= dt;
  if (smokeTimer <= 0) {
    smokeTimer = 0.09 - state.gear * 0.02;
    for (const top of ship.stackTops) {
      top.getWorldPosition(tmp);
      smoke.emit(tmp, {
        life: 3.2,
        size: 0.55 + state.gear * 0.15,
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
  smoke.update(dt, shift);
  dust.update(dt, shift);

  iso.update(realDt);
  hud.update(realDt, state.distance, state.speed);
  renderer.render(scene, iso.camera);

  saveTimer += dt;
  if (saveTimer > 2) {
    saveTimer = 0;
    writeSave({ distance: state.distance, gear: state.gear, headlight: ship.headlight.visible });
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
