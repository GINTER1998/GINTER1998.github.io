import { mountArchitectureScene } from './architecture-tetrapod.js?v=cast-wordmark';
import { createWordmarkMotion, loadWordmarkDistance, loadWordmarkMesh } from './wordmark-model.js?v=cast-wordmark';

const hero = document.querySelector('#home');
const heading = document.querySelector('#site-heading');
const control = hero.querySelector('.home-time-control');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let pointer = null;
let keyboardSlow = false;
let rate = 1;
let ready = false;

function setSlow() {
  const slow = pointer !== null || keyboardSlow;
  control.setAttribute('aria-pressed', String(slow));
  hero.toggleAttribute('data-slow', slow);
}

function updateMotionPreference() {
  pointer = null;
  keyboardSlow = false;
  control.hidden = !ready || reducedMotion.matches;
  hero.dataset.motion = control.hidden ? 'still' : 'running';
  setSlow();
}

hero.addEventListener('pointerdown', event => {
  if (!ready || reducedMotion.matches || !event.isPrimary || event.button !== 0 || event.target.closest('a')) return;
  pointer = event.pointerId;
  event.target.setPointerCapture(pointer);
  setSlow();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) hero.addEventListener(type, event => {
  if (pointer !== event.pointerId) return;
  pointer = null;
  setSlow();
});
control.addEventListener('click', event => {
  if (event.detail !== 0) return;
  keyboardSlow = !keyboardSlow;
  setSlow();
});
window.addEventListener('blur', updateMotionPreference);
reducedMotion.addEventListener('change', updateMotionPreference);
hero.querySelector('canvas').addEventListener('webglcontextlost', () => {
  ready = false;
  updateMotionPreference();
});

try {
  ready = await mountArchitectureScene(hero, {
    loadMesh: loadWordmarkMesh,
    loadDistance: loadWordmarkDistance,
    createMotion: (layout, mesh) => createWordmarkMotion(heading, layout, mesh),
    motionRate(dt) {
      const target = pointer !== null || keyboardSlow ? .24 : 1;
      rate += (target - rate) * (1 - Math.exp(-dt * 9));
      return rate;
    },
  });
  updateMotionPreference();
} catch (error) {
  console.warn('The site is using its flat wordmark.', error);
}
