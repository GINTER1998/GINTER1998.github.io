import { demoProfile } from './music.js';
import { buildTrack, initialCar, sampleTrack, startBoost, stepCar } from './track.js?v=20261108-5';
import { RaceScene } from './scene.js?v=20261108-5';

const canvas = document.querySelector('#world');
const track = buildTrack(demoProfile(240));
const car = initialCar(track);
let input = {};
const step = 1 / 120;
let scene;
let ready = false;
let visible = false;
let rendering = false;
let lightsOpen = false;
let camera = 0;
let boostHeld = false;
let previous = 0;
let elapsed = 0;
let accumulator = 0;

function updateCar() {
  stepCar(car, input, step, track);
  if (car.s >= track.length - 8) {
    Object.assign(car, initialCar(track), { speed: car.speed });
    scene.setTrack(track);
  }
}

function render(now) {
  const dt = previous ? Math.min((now - previous) / 1000, .06) : 0;
  previous = now;
  elapsed += dt;
  accumulator += dt;
  while (accumulator >= step) {
    updateCar();
    accumulator -= step;
  }
  scene.render(car, dt, elapsed, sampleTrack(track, car.s).energy, input.brake);
}

function syncRenderer() {
  if (scene) {
    scene.lightsOpen = lightsOpen;
    scene.mode = camera;
  }
  const active = ready && visible;
  if (active === rendering) return;
  rendering = active;
  previous = 0;
  scene.renderer.setAnimationLoop(active ? render : null);
}

window.addEventListener('message', event => {
  if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'ginter-drive-input') return;
  visible = Boolean(event.data.active);
  input = visible ? (event.data.controls ?? {}) : {};
  if (input.boost && !boostHeld) startBoost(car);
  boostHeld = Boolean(input.boost);
  lightsOpen = Boolean(event.data.lightsOpen);
  camera = event.data.camera ?? 0;
  syncRenderer();
});

try {
  scene = new RaceScene(canvas);
  scene.setTrack(track);
  await scene.loadVehicle();
  ready = true;
  syncRenderer();
  parent.postMessage({ type: 'ginter-drive-ready' }, location.origin);
} catch (error) {
  console.error(error);
}

Object.defineProperty(window, 'racerDiagnostics', {
  get: () => ({ ready, rendering, speed: car.speed, distance: car.s, steer: car.steer,
    boost: car.boost, lightsOpen, camera, elapsed }),
});
