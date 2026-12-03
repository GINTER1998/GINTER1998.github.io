// Pause the sand renderer while its host is offscreen.
const frame = document.querySelector('#sand-scene');
const scene = frame?.closest('[data-scene="sand"]');
let inView = false;

function syncVisibility() {
  if (!frame) return;
  const visible = inView && !document.hidden;
  frame.dataset.active = String(visible);
  if (visible && frame.dataset.src && !frame.hasAttribute('src')) frame.src = frame.dataset.src;
  frame.contentWindow?.postMessage({ type: 'ginter-sand-visibility', visible }, location.origin);
}

if (scene) {
  const continuing = scene.classList.contains('dune-spread');
  const threshold = continuing ? 0 : .12;
  frame.addEventListener('load', syncVisibility);
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'ginter-sand-ready') syncVisibility();
    if (event.data?.type === 'ginter-sand-state') {
      frame.dataset.visible = String(event.data.visible);
      frame.dataset.lastFrame = String(event.data.frame);
    }
  });
  new IntersectionObserver(entries => {
    inView = entries[0].isIntersecting && (threshold === 0 || entries[0].intersectionRatio > threshold);
    syncVisibility();
  }, { threshold: threshold ? [0, threshold] : 0 }).observe(continuing ? frame : scene);
  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
}
