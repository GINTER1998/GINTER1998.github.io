import { mountArchitectureScene } from './architecture-tetrapod.js?v=polished-glass';

const hero = document.querySelector('#home');
const control = hero.querySelector('.home-time-control');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let pointer = null;
let keyboardSlow = false;
let rate = 1;
let ready = false;

function updateSlowState() {
  const slow = pointer !== null || keyboardSlow;
  control.setAttribute('aria-pressed', String(slow));
  hero.toggleAttribute('data-slow', slow);
}

function resetControls() {
  pointer = null;
  keyboardSlow = false;
  control.hidden = !ready || reducedMotion.matches;
  hero.dataset.motion = control.hidden ? 'still' : 'running';
  updateSlowState();
}

function showStaticHeading() {
  ready = false;
  hero.setAttribute('data-scene-fallback', '');
  resetControls();
}

hero.addEventListener('pointerdown', event => {
  if (!ready || reducedMotion.matches || !event.isPrimary || event.button !== 0 || event.target.closest('a')) return;
  pointer = event.pointerId;
  event.target.setPointerCapture(pointer);
  updateSlowState();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  hero.addEventListener(type, event => {
    if (pointer !== event.pointerId) return;
    pointer = null;
    updateSlowState();
  });
}
control.addEventListener('click', event => {
  if (event.detail !== 0) return;
  keyboardSlow = !keyboardSlow;
  updateSlowState();
});
window.addEventListener('blur', resetControls);
reducedMotion.addEventListener('change', resetControls);
hero.querySelector('canvas').addEventListener('webglcontextlost', showStaticHeading);

try {
  ready = await mountArchitectureScene(hero, {
    motionRate(dt) {
      const target = pointer !== null || keyboardSlow ? .24 : 1;
      rate += (target - rate) * (1 - Math.exp(-dt * 9));
      return rate;
    },
  });
} catch (error) {
  console.warn('The homepage tetrapods could not load.', error);
}
if (ready) resetControls();
else showStaticHeading();
