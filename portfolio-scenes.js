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
    inView = entries[0].isIntersecting && entries[0].intersectionRatio > .12;
    syncVisibility();
  }, { threshold: [0, .12] }).observe(scene);
  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
}
