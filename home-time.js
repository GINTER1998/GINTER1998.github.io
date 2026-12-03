import { createParticles } from './home-particles.js?v=particle-burst';

const hero = document.querySelector('#home');
const canvas = hero.querySelector('canvas');
const heading = hero.querySelector('h1');
const control = hero.querySelector('.home-time-control');

const { fontFamily, fontWeight } = getComputedStyle(heading);
document.fonts.load(`${fontWeight} 100px ${fontFamily}`, heading.textContent).then(startMotion, startMotion);

function startMotion() {
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  let renderer;
  try {
    renderer = createParticles(canvas, heading);
  } catch (error) {
    console.warn('The homepage is using its static wordmark.', error);
  }
  if (!renderer) return;
  let visible = false;
  let frame = 0;
  let previous = 0;
  let time = 2.5;
  let playback = 1;
  let pointer = null;
  let keyboardHold = false;
  const sweep = new Float32Array(4);
  let bounds;
  let tracking = false;
  let sweepPending = false;

  function resize() {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    if (width === 0 || height === 0 || !renderer) return;
    bounds = { x: left + scrollX + width / 2, y: top + scrollY + height / 2 };
    stopTracking();
    renderer.resize(width, height);
    draw();
    hero.setAttribute('data-particles', '');
  }

  function draw() {
    if (bounds) renderer?.draw(time);
  }

  function stir(event) {
    if (!bounds || !renderer || motionPreference.matches || !event.isPrimary) return;
    const x = event.pageX - bounds.x;
    const y = bounds.y - event.pageY;
    if (event.pointerType === 'touch' &&
        (pointer !== event.pointerId || Math.abs(x - sweep[0]) < Math.abs(y - sweep[1]))) return;
    if (tracking) {
      sweep[2] = x;
      sweep[3] = y;
      sweepPending = true;
    } else {
      sweepPending = false;
      sweep[0] = x;
      sweep[1] = y;
      tracking = true;
    }
  }

  function stopTracking() {
    tracking = false;
    sweepPending = false;
  }

  function canAnimate() {
    return renderer && visible && !document.hidden && !motionPreference.matches;
  }

  function update() {
    if (canAnimate()) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
    }
  }

  function tick(now) {
    frame = 0;
    const elapsed = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
    previous = now;
    const slow = pointer !== null || keyboardHold;
    const target = slow ? .24 : 1;
    playback += (target - playback) * (1 - Math.exp(-elapsed * (slow ? 13 : 5.8)));
    const step = elapsed * playback;
    time += step;

    renderer.advance(step, sweepPending ? sweep : null, elapsed);
    if (sweepPending) {
      sweep[0] = sweep[2];
      sweep[1] = sweep[3];
      sweepPending = false;
    }
    draw();
    update();
  }

  function showState() {
    const slow = pointer !== null || keyboardHold;
    control.setAttribute('aria-pressed', String(slow));
    hero.toggleAttribute('data-slow', slow);
  }

  function resume() {
    pointer = null;
    keyboardHold = false;
    stopTracking();
    showState();
  }

  function applyMotionPreference() {
    resume();
    const animated = renderer && !motionPreference.matches;
    if (!animated) renderer?.resetMotion();
    control.hidden = !animated;
    hero.dataset.motion = animated ? 'running' : 'still';
    draw();
    update();
  }

  hero.addEventListener('pointerdown', event => {
    if (!renderer || motionPreference.matches || event.button !== 0 || !event.isPrimary || event.target.closest('a')) return;
    pointer = event.pointerId;
    if (event.pointerType === 'touch') {
      stopTracking();
      if (bounds && !event.target.closest('button')) {
        sweep[0] = event.pageX - bounds.x;
        sweep[1] = bounds.y - event.pageY;
        tracking = true;
      }
    }
    event.target.setPointerCapture(pointer);
    showState();
  });
  hero.addEventListener('pointermove', stir, { passive: true });
  hero.addEventListener('pointerleave', () => { tracking = false; });
  hero.addEventListener('pointercancel', stopTracking);
  const releasePointer = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    if (event.pointerType === 'touch') tracking = false;
    showState();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) hero.addEventListener(type, releasePointer);
  window.addEventListener('blur', resume);
  control.addEventListener('click', event => {
    if (event.detail > 0) return;
    keyboardHold = !keyboardHold;
    showState();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resume();
    update();
  });
  motionPreference.addEventListener('change', applyMotionPreference);

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    renderer = null;
    hero.removeAttribute('data-particles');
    applyMotionPreference();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      renderer = createParticles(canvas, heading);
    } catch (error) {
      console.warn('The particle wordmark could not be restored.', error);
      return;
    }
    if (!renderer) return;
    resize();
    applyMotionPreference();
  });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(hero);
  applyMotionPreference();
}
