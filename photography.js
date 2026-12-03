import { photographs, series } from './photography-data.js?v=expanded-collections';
import { photoAssets } from './photo-assets.js?v=expanded-collections';
import { initViewer } from './viewer.js?v=20261128-independent';
import { createDepthView } from './photography-depth.js?v=cover-camera';
import './scenes.js?v=series-experiences';

const photoById = new Map(photographs.map(photo => [photo.id, photo]));
const params = new URLSearchParams(location.search);
const selected = series.find(item => item.title === params.get('series') || item.id === params.get('series'));
const covers = document.querySelector('#series-covers');
const album = document.querySelector('#album');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const fineHover = matchMedia('(any-hover: hover) and (any-pointer: fine)');
const coverCameras = new Map([
  ['landscape-04', { x: 0.021, y: 0.018, dolly: 0.027 }],
  ['automotive-01', { x: 0.029, y: 0.019, dolly: 0.017, subjectDepth: 0.68, ground: 0.942 }],
  ['cavern', null],
  ['concrete-walls', { x: 0.024, y: 0.013, dolly: 0.016, subjectDepth: 0.58, ground: 0.862 }],
]);
const coverFocalHeight = {
  'automotive-01': '92%',
  'concrete-walls': '34%',
};
const page = document.querySelector('.photography-camera');
const opening = document.querySelector('.series-opening');
const experience = selected && opening.querySelector(`[data-series-experience="${selected.id}"]`);
let coverEntry;

function imageFor(photo, sizes, priority = false) {
  const image = document.createElement('img');
  const variants = photo.variants || photoAssets[photo.id] || [];
  image.src = photo.src;
  if (variants.length) {
    image.srcset = [...variants.map(asset => `${asset.src} ${asset.width}w`), `${photo.src} ${photo.width}w`].join(', ');
    image.sizes = sizes;
  }
  image.width = photo.width;
  image.height = photo.height;
  image.alt = photo.alt;
  image.loading = priority ? 'eager' : 'lazy';
  image.decoding = 'async';
  if (priority) image.fetchPriority = 'high';
  return image;
}

function addSeriesCover(href, title, photo, priority = false) {
  const link = document.createElement('a');
  link.href = href;
  link.className = 'series-cover';
  const media = document.createElement('span');
  media.className = 'series-cover-media';
  const art = document.createElement('span');
  art.className = 'series-cover-art';
  art.style.setProperty('--cover-aspect', photo.width / photo.height);
  if (coverFocalHeight[photo.id]) art.style.setProperty('--cover-y', coverFocalHeight[photo.id]);
  const image = imageFor(photo, '(max-width: 640px) max(44vw, 45svh), 44vw', priority);
  image.alt = '';
  const heading = document.createElement('h2');
  heading.textContent = title;
  art.append(image);
  media.append(art);
  link.append(media, heading);
  covers.append(link);
  if (!selected && typeof media.animate === 'function') {
    addCoverParallax(media, art, image, photo.id);
    link.addEventListener('click', event => enterCover(event, link, media));
  }
}

function addCoverParallax(media, art, image, photoId) {
  const supported = coverCameras.has(photoId);
  const lens = coverCameras.get(photoId);
  art.classList.toggle('has-depth', supported);
  let depthReady;
  let lensReady;
  let canvas;
  let draw;
  let unsupported = false;
  let x = 0;
  let y = 0;
  let targetX = 0;
  let targetY = 0;
  let frame = 0;
  let previousTime = 0;
  let focusAnimation;

  function loadDepth() {
    if (depthReady || !supported) return depthReady;
    const depth = new Image();
    depth.fetchPriority = 'low';
    depth.src = `assets/photography/depth/${photoId}.png?v=cover-camera`;
    depthReady = depth.decode().then(() => depth, () => null);
    return depthReady;
  }

  function loadLens() {
    if (!lens?.subjectDepth) return lens;
    if (!lensReady) {
      const plates = ['background', 'foreground'].map(async name => {
        const plate = new Image();
        plate.src = `assets/photography/camera/${photoId}-${name}.webp`;
        await plate.decode();
        return plate;
      });
      lensReady = Promise.all(plates).then(([background, foreground]) => ({
        ...lens, background, foreground,
      }), () => null);
    }
    return lensReady;
  }

  function startFrame() {
    if (draw && !frame && !coverEntry) frame = requestAnimationFrame(update);
  }

  function update(now) {
    frame = 0;
    if (coverEntry) return;
    const blend = 1 - Math.exp(-(previousTime ? Math.min(50, now - previousTime) : 16) / 100);
    previousTime = now;
    x += (targetX - x) * blend;
    y += (targetY - y) * blend;
    const settled = Math.abs(targetX - x) < 0.002 && Math.abs(targetY - y) < 0.002;
    if (settled) {
      x = targetX;
      y = targetY;
      previousTime = 0;
    } else {
      frame = requestAnimationFrame(update);
    }
    const travel = Math.max(Math.abs(x), Math.abs(y));
    canvas.hidden = travel === 0 || !draw(image, x, y);
    canvas.style.opacity = Math.min(1, travel / 0.08);
  }

  function track(event) {
    if (event.pointerType !== 'mouse' || reducedMotion.matches || coverEntry) return;
    const box = media.getBoundingClientRect();
    targetX = Math.max(-1, Math.min(1, (event.clientX - box.left) / box.width * 2 - 1));
    targetY = Math.max(-1, Math.min(1, (event.clientY - box.top) / box.height * 2 - 1));
    startFrame();
  }

  function reset() {
    focusAnimation?.cancel();
    cancelAnimationFrame(frame);
    frame = 0;
    previousTime = 0;
    x = y = targetX = targetY = 0;
    if (canvas) canvas.hidden = true;
  }

  if (fineHover.matches && !reducedMotion.matches) {
    if (image.complete && image.naturalWidth) loadDepth();
    else image.addEventListener('load', loadDepth, { once: true });
  }

  media.addEventListener('pointerenter', async event => {
    if (event.pointerType !== 'mouse' || reducedMotion.matches || coverEntry) return;
    track(event);
    focusAnimation?.cancel();
    focusAnimation = art.animate([
      { transform: 'translate(0, 0)', filter: 'blur(0px)' },
      { transform: 'translate(-1px, 0.7px)', filter: 'blur(1.5px)', offset: 0.27 },
      { transform: 'translate(0.5px, -0.3px)', filter: 'blur(0.4px)', offset: 0.58 },
      { transform: 'translate(0, 0)', filter: 'blur(0px)' },
    ], { duration: 750, easing: 'ease-in-out' });
    if (draw || unsupported || !supported) return;
    const [depth, loadedLens] = await Promise.all([loadDepth(), loadLens()]);
    if (draw || unsupported || !depth || (lens && !loadedLens) || reducedMotion.matches || coverEntry) return;
    canvas = document.createElement('canvas');
    canvas.className = 'series-cover-view';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.hidden = true;
    draw = createDepthView(canvas, depth, loadedLens);
    unsupported = !draw;
    if (!draw) return;
    art.append(canvas);
    startFrame();
  });
  media.addEventListener('pointermove', track);
  media.addEventListener('pointerleave', () => {
    targetX = targetY = 0;
    startFrame();
  });
  page.addEventListener('coverentrycancel', startFrame);
  reducedMotion.addEventListener('change', reset);
  window.addEventListener('pageshow', event => {
    if (event.persisted) reset();
  });
}

function clearCoverEntry() {
  if (!coverEntry) return;
  const { animation, fade, shade, heldFocus, clearBlur } = coverEntry;
  coverEntry = undefined;
  animation.cancel();
  fade.cancel();
  clearBlur?.();
  shade.remove();
  for (const focus of heldFocus) {
    if (focus.playState === 'paused') focus.play();
  }
  document.documentElement.classList.remove('series-entering');
  page.dispatchEvent(new Event('coverentrycancel'));
}

function addEntryBlur(media, image, animation, duration) {
  const art = media.querySelector('.series-cover-art');
  const view = art.querySelector('.series-cover-view:not([hidden])');
  const imageTransform = getComputedStyle(image).transform;
  const imageZoom = imageTransform === 'none' ? 1 : new DOMMatrixReadOnly(imageTransform).a;
  const width = Math.max(1, Math.min(1280, Math.round(art.clientWidth * Math.min(devicePixelRatio, 1.6))));
  const height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
  const source = document.createElement('canvas');
  const blur = document.createElement('canvas');
  source.width = blur.width = width;
  source.height = blur.height = height;
  const snapshot = source.getContext('2d', { alpha: false });
  const output = blur.getContext('2d');
  if (!snapshot || !output) return;

  const imageWidth = width * imageZoom;
  const imageHeight = height * imageZoom;
  snapshot.drawImage(image, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
  if (view) {
    snapshot.globalAlpha = Number(getComputedStyle(view).opacity);
    snapshot.drawImage(view, 0, 0, width, height);
  }

  blur.className = 'series-cover-view series-cover-entry-blur';
  blur.setAttribute('aria-hidden', 'true');
  blur.hidden = true;
  art.append(blur);
  const shortSide = Math.min(width, height);
  const focus = output.createRadialGradient(width / 2, height / 2, shortSide * 0.15,
    width / 2, height / 2, shortSide * 0.58);
  focus.addColorStop(0, '#000');
  focus.addColorStop(0.38, 'rgba(0, 0, 0, 0.76)');
  focus.addColorStop(1, 'transparent');
  output.fillStyle = focus;
  const samples = 12;
  let lastStrength = 0;
  let frame;

  function render() {
    const progress = (animation.currentTime ?? 0) / duration;
    const ramp = Math.max(0, Math.min(1, (progress - 0.23) / 0.51));
    const strength = 0.078 * ramp * ramp * (3 - 2 * ramp);
    if (strength > 0.001 && strength !== lastStrength) {
      // Combine successive zoom samples around the cover's centre, like a shutter during the push.
      for (let sample = 0; sample < samples; sample++) {
        const scale = 1 + strength * sample / (samples - 1);
        const sampleWidth = width * scale;
        const sampleHeight = height * scale;
        output.globalAlpha = 1 / (sample + 1);
        output.drawImage(source, (width - sampleWidth) / 2, (height - sampleHeight) / 2, sampleWidth, sampleHeight);
      }
      output.globalAlpha = 1;
      output.globalCompositeOperation = 'destination-out';
      output.fillRect(0, 0, width, height);
      output.globalCompositeOperation = 'source-over';
      blur.hidden = false;
      blur.style.opacity = Math.min(1, ramp * 5);
      lastStrength = strength;
    }
    if (ramp < 1) frame = requestAnimationFrame(render);
  }

  frame = requestAnimationFrame(render);
  return () => {
    cancelAnimationFrame(frame);
    blur.remove();
  };
}

function enterCover(event, link, media) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    || reducedMotion.matches) return;
  if (coverEntry) {
    event.preventDefault();
    return;
  }

  const image = media.querySelector('img');
  const box = media.getBoundingClientRect();
  if (!image.complete || !image.naturalWidth || !box.width || !box.height) return;
  event.preventDefault();

  const shade = document.createElement('div');
  shade.className = 'series-entry-shade';
  shade.setAttribute('aria-hidden', 'true');
  document.body.append(shade);
  const pageBox = page.getBoundingClientRect();
  const viewportWidth = shade.clientWidth;
  const viewportHeight = shade.clientHeight;
  const centerX = box.left + box.width / 2;
  const centerY = box.top + box.height / 2;
  const x = viewportWidth / 2 - centerX;
  const y = viewportHeight / 2 - centerY;
  const transformOrigin = `${centerX - pageBox.left}px ${centerY - pageBox.top}px`;
  const fill = Math.max(viewportWidth / box.width, viewportHeight / box.height);
  const duration = viewportWidth < 640 ? 680 : 840;
  const heldFocus = media.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running');
  for (const focus of heldFocus) focus.pause();
  document.documentElement.classList.add('series-entering');
  const animation = page.animate([
    { transformOrigin, transform: 'translate3d(0, 0, 0) scale(1)', easing: 'cubic-bezier(.48,.04,.25,1)' },
    { transformOrigin, transform: `translate3d(${x}px, ${y}px, 0) scale(${fill * 1.01})`, offset: 0.74, easing: 'ease-in' },
    { transformOrigin, transform: `translate3d(${x}px, ${y}px, 0) scale(${fill * 1.27})` },
  ], { duration, fill: 'forwards' });
  const fade = shade.animate([
    { opacity: 0 },
    { opacity: 0, offset: 0.76, easing: 'ease-in' },
    { opacity: 1 },
  ], { duration, fill: 'forwards' });
  const entry = { shade, animation, fade, heldFocus };
  coverEntry = entry;
  animation.finished.then(() => {
    if (coverEntry === entry) location.assign(link.href);
  }, () => {
    if (coverEntry === entry) clearCoverEntry();
  });
  entry.clearBlur = addEntryBlur(media, image, animation, duration);
}

if (!selected) {
  window.addEventListener('pageshow', clearCoverEntry);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && coverEntry) clearCoverEntry();
  });
}

for (const [position, collection] of series.entries()) {
  addSeriesCover(`?series=${encodeURIComponent(collection.title)}`, collection.title, photoById.get(collection.cover),
    !selected && position === 0);
}

const interactiveSeries = [
  { title: 'Underwater', slug: 'underwater', cover: 'cavern', height: 1333, alt: 'Two divers silhouetted against the illuminated entrance to a cavern.' },
  { title: 'Architecture', slug: 'architecture', cover: 'concrete-walls', height: 1125, alt: 'Weathered concrete walls and angled supports beneath an overcast sky.' },
];
for (const collection of interactiveSeries) {
  const base = `assets/${collection.slug}/${collection.cover}`;
  const photo = {
    id: collection.cover,
    src: `${base}-2000.webp`,
    width: 2000,
    height: collection.height,
    alt: collection.alt,
    variants: [480, 960].map(width => ({ src: `${base}-${width}.webp`, width })),
  };
  addSeriesCover(`${collection.slug}.html`, collection.title, photo);
}

if (selected) {
  document.querySelector('#series-index').hidden = true;
  document.querySelector('#series-page').hidden = false;
  document.querySelector('#series-title').textContent = selected.title;
  document.querySelector('[data-series-return]').hidden = false;
  document.title = `${selected.title} | GINTER STUDIO`;
  if (selected.id === 'automotive') setupDrive(experience);

  const sequence = (selected.spreads || []).flat();
  const placed = new Set(sequence);
  // New photographs appear automatically after the arranged photographs.
  for (const photo of photographs.filter(item => item.series === selected.title)) {
    if (!placed.has(photo.id)) sequence.push(photo.id);
  }
  const sizes = '(min-width: 1410px) 615px, 44vw';
  for (const [position, id] of sequence.entries()) {
    const photo = photoById.get(id);
    const figure = document.createElement('figure');
    figure.id = `photo-${photo.id}`;
    figure.tabIndex = -1;
    const link = document.createElement('a');
    link.className = 'photo-open';
    link.href = photo.src;
    link.dataset.viewer = '';
    link.dataset.viewerSrc = photo.src;
    link.dataset.viewerGroup = selected.id;
    link.setAttribute('aria-label', `View photograph: ${photo.alt}`);
    link.append(imageFor(photo, sizes, position === 0));
    figure.append(link);
    album.append(figure);
  }
  if (experience) experience.hidden = false;
  opening.classList.toggle('has-dunes', selected.id === 'landscapes');
  opening.classList.toggle('has-drive', selected.id === 'automotive');

  // Older contact-sheet bookmarks still land on the unified photograph gallery.
  if (params.get('view') === 'index' && !location.hash) {
    album.addEventListener('photo-layout', () => album.scrollIntoView({ block: 'start' }), { once: true });
  } else if (location.hash) {
    const target = document.getElementById(location.hash.slice(1));
    if (target) album.addEventListener('photo-layout', () => {
      target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
    }, { once: true });
  }
  initViewer();
}

function setupDrive(host) {
  const frame = host.querySelector('iframe');
  const held = new Set();
  const bindings = {
    forward: ['KeyW', 'ArrowUp'], reverse: ['KeyS'], left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'], brake: ['Space', 'ArrowDown'], boost: ['ShiftLeft', 'ShiftRight'],
  };
  const driveKeys = new Set(['KeyH', 'KeyC', ...Object.values(bindings).flat()]);
  let inView = false;
  let lightsOpen = false;
  let camera = 0;

  function driveKey(event) {
    if (driveKeys.has(event.code)) return event.code;
    if (event.key === 'Shift') return 'ShiftLeft';
    if (event.key === ' ') return 'Space';
    return event.key?.length === 1 ? `Key${event.key.toUpperCase()}` : event.key;
  }

  function canDrive() {
    return inView && host.clientHeight > 0 && !document.hidden;
  }

  function syncDrive() {
    const active = canDrive();
    if (!active) held.clear();
    if (active && !frame.hasAttribute('src')) frame.src = frame.dataset.src;
    if (frame.hasAttribute('src')) {
      const controls = Object.fromEntries(Object.entries(bindings).map(([action, keys]) =>
        [action, keys.some(key => held.has(key))]));
      frame.contentWindow?.postMessage({
        type: 'ginter-drive-input', active, controls, lightsOpen, camera,
      }, location.origin);
    }
  }

  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= .15;
    syncDrive();
  }, { threshold: .15 }).observe(host);
  window.addEventListener('message', event => {
    if (event.origin === location.origin && event.source === frame.contentWindow
      && event.data?.type === 'ginter-drive-ready') syncDrive();
  });
  window.addEventListener('keydown', event => {
    if (!canDrive() || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey
      || document.body.classList.contains('viewer-open')) return;
    const key = driveKey(event);
    if (!driveKeys.has(key)) return;
    event.preventDefault();
    if (key === 'KeyH' || key === 'KeyC') {
      if (event.repeat) return;
      if (key === 'KeyH') lightsOpen = !lightsOpen;
      else camera = (camera + 1) % 4;
    } else {
      if (held.has(key)) return;
      held.add(key);
    }
    syncDrive();
  });
  window.addEventListener('keyup', event => {
    if (held.delete(driveKey(event))) syncDrive();
  });
  window.addEventListener('blur', () => {
    held.clear();
    syncDrive();
  });
  document.addEventListener('visibilitychange', syncDrive);
}
