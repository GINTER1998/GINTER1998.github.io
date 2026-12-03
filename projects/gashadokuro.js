import { TextureLoader, WebGLRenderer } from '../vendor/three.module.js';
import { createSkeletonMotion } from './gashadokuro-rig.js';
import { createSkeletonRenderer } from './gashadokuro-render.js';

const stage = document.querySelector('#skeleton-stage');
const canvas = stage.querySelector('canvas');
const status = document.querySelector('.gashadokuro-status');
const assets = new URL('../assets/gashadokuro/', import.meta.url);

async function fetchAsset(name) {
  const response = await fetch(new URL(name, assets));
  if (!response.ok) throw new Error(`Could not load ${name}.`);
  return response;
}

async function loadMesh() {
  const response = await fetchAsset('skeleton.mesh.gz');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function enableInteraction(view, motion) {
  let animation = 0;
  let last = 0;
  let visible = true;
  let pointer = null;
  const heldKeys = new Set();

  function frame(now) {
    animation = 0;
    if (!visible || document.hidden || stage.dataset.state !== 'ready') return;
    const dt = last ? Math.min((now - last) / 1000, 0.12) : 1 / 60;
    last = now;
    motion.update(dt);
    view.render();
    if (motion.active) invalidate();
    else last = 0;
  }

  function invalidate() {
    if (animation) return;
    animation = requestAnimationFrame(frame);
  }

  function resize() {
    const { width, height } = stage.getBoundingClientRect();
    const canvasHeight = canvas.getBoundingClientRect().height;
    if (!width || !canvasHeight) return;
    const scale = Math.min(devicePixelRatio, 1.6, 1600 / width);
    view.resize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(canvasHeight * scale)),
      height / canvasHeight);
    invalidate();
  }

  function steer(event) {
    const bounds = stage.getBoundingClientRect();
    motion.setAim((event.clientX - bounds.left) * 2 / bounds.width - 1,
      1 - (event.clientY - bounds.top) * 2 / bounds.height);
    invalidate();
  }

  function syncHold() {
    motion.setHeld(pointer !== null || heldKeys.size > 0);
    invalidate();
  }

  function releaseAim(atEdge = false) {
    motion.release(atEdge);
    invalidate();
  }

  function stopInteraction() {
    const captured = pointer;
    pointer = null;
    if (captured !== null && stage.hasPointerCapture(captured)) stage.releasePointerCapture(captured);
    heldKeys.clear();
    syncHold();
    releaseAim();
  }

  function finishPointer(event) {
    if (pointer !== event.pointerId) return;
    pointer = null;
    syncHold();
    const bounds = stage.getBoundingClientRect();
    const inside = event.clientX >= bounds.left && event.clientX <= bounds.right
      && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
    const lifted = event.type === 'pointerup';
    if (lifted && inside && event.pointerType !== 'touch') {
      steer(event);
    } else {
      releaseAim(lifted && !inside);
    }
  }

  stage.addEventListener('pointermove', event => {
    if (pointer !== null ? event.pointerId === pointer : event.isPrimary) steer(event);
  });
  stage.addEventListener('pointerleave', () => {
    if (pointer === null && heldKeys.size === 0) releaseAim(true);
  });
  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || pointer !== null) return;
    pointer = event.pointerId;
    stage.setPointerCapture(pointer);
    steer(event);
    syncHold();
  });
  stage.addEventListener('pointerup', finishPointer);
  stage.addEventListener('pointercancel', finishPointer);
  stage.addEventListener('lostpointercapture', finishPointer);
  stage.addEventListener('contextmenu', event => {
    if (pointer !== null) event.preventDefault();
  });
  stage.addEventListener('keydown', event => {
    const direction = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, .15], ArrowDown: [0, -.15] }[event.key];
    if (direction) motion.nudge(...direction);
    else if (event.key === ' ' || event.key === 'Enter') {
      heldKeys.add(event.key);
      syncHold();
    } else return;
    event.preventDefault();
    invalidate();
  });
  stage.addEventListener('keyup', event => {
    if (!heldKeys.delete(event.key)) return;
    event.preventDefault();
    syncHold();
  });
  stage.addEventListener('blur', stopInteraction);
  window.addEventListener('blur', stopInteraction);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopInteraction();
    last = 0;
    invalidate();
  });
  const size = new ResizeObserver(resize);
  size.observe(stage);
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) { last = 0; invalidate(); }
  });
  intersection.observe(stage);

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    stopInteraction();
    stage.dataset.state = 'paused';
    status.textContent = 'The preview will resume when graphics recover.';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    stage.dataset.state = 'ready';
    status.textContent = '';
    invalidate();
  });

  stage.tabIndex = 0;
  stage.dataset.state = 'ready';
  status.textContent = '';
  resize();
  view.render();
}

async function start() {
  if (!('DecompressionStream' in window)) throw new Error('Compressed assets are unavailable.');
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
  try {
    const textures = new TextureLoader();
    const [sceneData, mesh, albedo, roughness, reference] = await Promise.all([
      fetchAsset('scene.json').then(response => response.json()),
      loadMesh(),
      textures.loadAsync(new URL('bone-color.webp', assets).href),
      textures.loadAsync(new URL('bone-roughness.webp', assets).href),
      textures.loadAsync(new URL('touchdesigner.webp', assets).href),
    ]);
    const view = createSkeletonRenderer(renderer, sceneData, mesh, albedo, roughness, reference);
    const motion = createSkeletonMotion(view.parts, sceneData, view.camera);
    enableInteraction(view, motion);
  } catch (error) {
    renderer.dispose();
    throw error;
  }
}

start().catch(error => {
  stage.dataset.state = 'unavailable';
  status.textContent = 'The interactive version is unavailable in this browser.';
  console.warn(error);
});
