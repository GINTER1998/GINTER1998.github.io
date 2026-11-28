// The homepage presents one fixed sand landscape. Pause it while offscreen.
const hero = document.querySelector('#home');
const frame = document.querySelector('#sand-scene');
let inView = true;

function syncVisibility() {
  if (!frame) return;
  const visible = inView && !document.hidden;
  frame.dataset.active = String(visible);
  frame.contentWindow?.postMessage({ type: 'ginter-sand-visibility', visible }, location.origin);
}

if (hero && frame) {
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
  }, { threshold: [0, .12] }).observe(hero);
  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
}
