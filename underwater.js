import { initViewer } from './viewer.js';
import { createDiveSound } from './underwater-sound.js?v=dive-waterline';
import { createPlankton } from './underwater-plankton.js?v=dive-refraction';

const body = document.body;
const startsAtNight = new URLSearchParams(location.search).get('dive') === 'night';
const stage = document.querySelector('.dive-stage');
const chapter = stage.closest('.dive-chapter');
const liveLayer = document.querySelector('.dusk-live');
const wash = document.querySelector('.dive-wash');
const cover = document.querySelector('.dive-cover');
const surfaceTitle = document.querySelector('#dive-title');
const titleLabel = surfaceTitle.querySelector('.dive-title-label');
const diveStop = document.querySelector('#underwater');
const gallery = document.querySelector('#photographs');
const albums = gallery.querySelectorAll('[data-dive-album]');
const header = document.querySelector('.dive-header');
const soundToggle = document.querySelector('#dive-sound');
const nightToggle = document.querySelector('#dive-night');
const footerToggle = document.querySelector('#dive-footer-switch');
const footerToggleLabel = footerToggle.querySelector('span');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const AudioEngine = window.AudioContext || window.webkitAudioContext;
const transitionDuration = 1550;

let ocean;
let oceanVisible = false;
let oceanRevision = 0;
let sentProgress = -1;
let sentLighting;
let night = Number(startsAtNight);
let lightingTransition;
let returnFrom = null;
let sound;
let audible = false;
let wantsSound = false;
let soundRequest = 0;
let activeFrame = 0;
let stageVisible = true;
let planktonActive = false;
let previousProgress = 0;
let lastDepth = -1;
const plankton = createPlankton(stage.querySelector('.dive-plankton'));
const clamp = v => Math.max(0, Math.min(1, v));
const ramp = (start, end, value) => {
  const t = clamp((value - start) / (end - start));
  return t * t * (3 - 2 * t);
};

function syncOcean(progress, { refresh = false } = {}) {
  if (!ocean) return;
  const visible = stageVisible && !document.hidden && !motion.matches;
  if (visible !== oceanVisible || refresh) {
    oceanVisible = visible;
    oceanRevision++;
    sentProgress = -1;
    liveLayer.classList.remove('is-ready');
  }
  if (sentProgress === progress && sentLighting === lightingTransition) return;
  sentProgress = progress;
  sentLighting = lightingTransition;
  ocean.contentWindow?.postMessage({
    type: 'ginter-ocean-dive', visible, progress, night, lighting: lightingTransition, revision: oceanRevision,
  }, location.origin);
}

function startOcean() {
  if (ocean || motion.matches || !navigator.gpu) return;
  ocean = document.createElement('iframe');
  ocean.title = 'Ocean scene';
  ocean.tabIndex = -1;
  ocean.setAttribute('aria-hidden', 'true');
  ocean.src = `ocean.html?embed=1&presentation=dive&dive=${startsAtNight ? 'night' : 'day'}&v=dive-vignette`;
  liveLayer.append(ocean);
}

window.addEventListener('message', event => {
  if (!ocean || event.origin !== location.origin || event.source !== ocean.contentWindow) return;
  if (event.data?.type === 'ginter-ocean-ready') {
    syncOcean(previousProgress, { refresh: true });
  }
  if (event.data?.type === 'ginter-ocean-picture' && oceanVisible && event.data.revision === oceanRevision) {
    liveLayer.classList.add('is-ready');
    requestPaint();
  }
  if (event.data?.type === 'ginter-ocean-unavailable') {
    liveLayer.classList.remove('is-ready');
    requestPaint();
  }
});

async function setSound(enable) {
  if (!AudioEngine) return;
  wantsSound = enable;
  const request = ++soundRequest;
  let playing = false;
  try {
    if (enable && !sound) sound = createDiveSound(AudioEngine);
    if (sound) {
      sound.setDepth(ramp(.23, .64, previousProgress));
      playing = await sound.enable(enable);
    }
  } catch {
    playing = false;
  }
  if (request !== soundRequest) return;
  audible = enable && playing;
  wantsSound = audible;
  soundToggle.textContent = audible ? 'Sound on' : 'Sound off';
  soundToggle.setAttribute('aria-pressed', String(audible));
}

function requestPaint() {
  if (!activeFrame && !document.hidden) activeFrame = requestAnimationFrame(paint);
}

function paintTitle(amount) {
  const title = amount >= .5 ? 'Night Dive' : 'Underwater';
  if (titleLabel.textContent !== title) titleLabel.textContent = title;
}

function paint(now = performance.now()) {
  activeFrame = 0;
  if (lightingTransition) {
    const { from, to, start, duration } = lightingTransition;
    const t = motion.matches ? 1 : clamp((performance.timeOrigin + now - start) / duration);
    night = from + (to - from) * ramp(0, 1, t);
    stage.style.setProperty('--dive-night', night);
    paintTitle(night);
    if (t === 1) lightingTransition = undefined;
    else requestPaint();
  }
  const stageHeight = stage.getBoundingClientRect().height;
  const travel = chapter.getBoundingClientRect().height - stageHeight;
  const distance = Math.max(1, travel);
  const progress = motion.matches ? Number(window.scrollY >= distance) : clamp(window.scrollY / distance);
  const headingOpacity = 1 - ramp(.015, .23, progress);
  cover.style.opacity = headingOpacity;
  cover.inert = headingOpacity < .45;
  if (returnFrom !== null && window.scrollY <= 0) {
    returnFrom = null;
    toggleDiveMode({ atSurface: true });
    surfaceTitle.focus({ preventScroll: true });
  }
  syncOcean(progress);
  const depth = ramp(.25, .65, progress);
  if (sound && Math.abs(depth - lastDepth) > .007) {
    sound.setDepth(depth);
    lastDepth = depth;
  }
  if (audible && !motion.matches) {
    if (previousProgress < .40 && progress >= .40 && progress < .86) sound.crossSurface(true);
    if (previousProgress > .37 && progress <= .37 && progress > .12) sound.crossSurface(false);
  }
  previousProgress = progress;

  const remaining = travel - window.scrollY;
  const fade = 1 - ramp(.11, .38, remaining / stageHeight);
  const rise = 1 - ramp(0, .43, remaining / stageHeight);
  const arriving = !motion.matches && remaining > 0;
  gallery.classList.toggle('dive-gallery-arriving', arriving);
  gallery.inert = arriving && rise < .78;
  if (arriving) {
    // With the gallery overlapping the stage, this starts the print at the bottom edge.
    gallery.style.setProperty('--dive-photo-shift', `${stageHeight * (1 - rise) - remaining}px`);
  }

  const inNightWater = !motion.matches && stageVisible && night > .9 && progress >= .53 && fade < 1;
  if (!inNightWater) plankton?.clear();
  planktonActive = inNightWater && fade < .72;
  if (!motion.matches && stageVisible) {
    const drift = ramp(0, .58, progress);
    stage.style.setProperty('--dive-drift', `scale(${1 + drift * .09}) translateY(${-drift * 3}%)`);
    wash.style.opacity = ramp(.22 + night * .10, .57 - night * .11, progress);
    wash.style.setProperty('--dive-water-level', 1 - ramp(.58, .99, progress) * .91);
    stage.style.setProperty('--dive-fade', fade);
  }
}

function updateMotion() {
  if (motion.matches) {
    syncOcean(previousProgress);
    wash.style.visibility = 'hidden';
    stage.style.removeProperty('--dive-drift');
    cover.style.opacity = '1';
    cover.inert = false;
  } else {
    wash.style.visibility = '';
    startOcean();
  }
  requestPaint();
}

new ResizeObserver(() => {
  body.style.setProperty('--dive-nav', `${header.offsetHeight}px`);
  requestPaint();
}).observe(header);
new IntersectionObserver(entries => {
  stageVisible = entries[0].isIntersecting;
  requestPaint();
}).observe(stage);
window.addEventListener('scroll', requestPaint, { passive: true });
window.addEventListener('resize', requestPaint, { passive: true });
stage.addEventListener('pointermove', event => {
  if (planktonActive) plankton?.stir(event.clientX, event.clientY, performance.now());
}, { passive: true });
stage.addEventListener('pointerup', event => {
  if (planktonActive && event.pointerType === 'touch') plankton?.touch(event.clientX, event.clientY, performance.now());
  plankton?.separateStroke();
}, { passive: true });
stage.addEventListener('pointercancel', () => plankton?.separateStroke());
stage.addEventListener('pointerleave', () => plankton?.separateStroke());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    plankton?.clear();
    syncOcean(previousProgress);
    if (sound) void sound.suspend().catch(() => {});
  } else {
    if (sound && audible) void sound.resume().catch(() => {});
    requestPaint();
  }
});
motion.addEventListener('change', updateMotion);
soundToggle.hidden = !AudioEngine;
soundToggle.addEventListener('click', () => { void setSound(!wantsSound); });
function displayDiveMode(enabled) {
  const mode = enabled ? 'night' : 'day';
  const title = enabled ? 'Night Dive' : 'Underwater';
  nightToggle.setAttribute('aria-pressed', String(enabled));
  nightToggle.title = enabled ? 'Switch to daylight' : 'Switch to night dive';
  footerToggleLabel.textContent = enabled ? 'Ready For Day Dive?' : 'Ready For Night Dive?';
  surfaceTitle.setAttribute('aria-label', title);
  document.title = `${title} | GINTER STUDIO`;
  for (const album of albums) album.hidden = album.dataset.diveAlbum !== mode;
}
function toggleDiveMode({ atSurface = false } = {}) {
  const enabled = nightToggle.getAttribute('aria-pressed') !== 'true';
  displayDiveMode(enabled);
  const url = new URL(location.href);
  if (enabled) url.searchParams.set('dive', 'night');
  else url.searchParams.delete('dive');
  if (atSurface) url.hash = '';
  history.replaceState(history.state, '', url);
  lightingTransition = {
    from: night, to: Number(enabled), start: performance.timeOrigin + performance.now(), duration: transitionDuration,
  };
  if (audible) sound.shiftTime(enabled, transitionDuration / 1000);
  requestPaint();
}
displayDiveMode(startsAtNight);
paintTitle(night);
stage.style.setProperty('--dive-night', night);
nightToggle.addEventListener('click', () => {
  returnFrom = null;
  toggleDiveMode();
});
footerToggle.hidden = false;
footerToggle.addEventListener('click', () => {
  returnFrom = window.scrollY;
  window.scrollTo({ top: 0, behavior: motion.matches ? 'instant' : 'smooth' });
  requestPaint();
});
document.addEventListener('scrollend', () => {
  // Browsers can deliver the previous scroll's end before the return starts.
  if (window.scrollY > 0 && window.scrollY !== returnFrom) returnFrom = null;
});
body.classList.add('dive-enhanced', 'dive-ready');
updateMotion();
if (['#photographs', '#night-photos'].includes(location.hash)) requestAnimationFrame(() => gallery.scrollIntoView());
if (location.hash === '#underwater' && diveStop) {
  requestAnimationFrame(() => (motion.matches ? gallery : diveStop).scrollIntoView());
}
initViewer();
