// A shared rail for the document's native scrolling. The canvas embeds stay clear.
if (window === window.top) initScrollRail();

function initScrollRail() {
  const scroller = document.scrollingElement;
  if (!scroller) return;
  scroller.id ||= 'page-scroll-target';
  const rail = document.createElement('div');
  rail.className = 'site-scroll';
  rail.hidden = true;
  rail.innerHTML = '<div class="site-scroll-track" role="scrollbar" tabindex="0" aria-label="Page scroll" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"><span class="site-scroll-thumb"></span></div><button class="site-scroll-cue" type="button">Scroll <span aria-hidden="true">↓</span></button>';
  const track = rail.querySelector('.site-scroll-track');
  const cue = rail.querySelector('.site-scroll-cue');
  track.setAttribute('aria-controls', scroller.id);
  document.body.append(rail);

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let queued = false;
  let thumbHeight = 0;
  let thumbTop = 0;
  let limit = 0;
  let dragOffset = 0;

  function paint() {
    queued = false;
    const viewport = scroller.clientHeight;
    limit = Math.max(0, scroller.scrollHeight - viewport);
    rail.hidden = limit < 2;
    document.documentElement.classList.toggle('has-site-scroll', !rail.hidden);
    if (rail.hidden) return;

    const span = track.clientHeight;
    const progress = Math.max(0, Math.min(1, scroller.scrollTop / limit));
    thumbHeight = Math.max(16, span * viewport / scroller.scrollHeight);
    thumbTop = progress * (span - thumbHeight);
    track.style.setProperty('--scroll-thumb', `${thumbHeight}px`);
    track.style.setProperty('--scroll-position', `${thumbTop}px`);
    track.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    cue.hidden = scroller.scrollTop > viewport * .14;
  }

  function update() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  }

  function slide(event) {
    const box = track.getBoundingClientRect();
    const span = box.height - thumbHeight;
    if (span <= 0) return;
    window.scrollTo({ top: (event.clientY - box.top - dragOffset) / span * limit, behavior: 'instant' });
  }

  track.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const y = event.clientY - track.getBoundingClientRect().top;
    dragOffset = y >= thumbTop && y <= thumbTop + thumbHeight ? y - thumbTop : thumbHeight / 2;
    track.setPointerCapture(event.pointerId);
    slide(event);
  });
  track.addEventListener('pointermove', event => {
    if (track.hasPointerCapture(event.pointerId)) slide(event);
  });

  track.addEventListener('keydown', event => {
    const offsets = { ArrowUp: -48, ArrowDown: 48, PageUp: -scroller.clientHeight, PageDown: scroller.clientHeight };
    let top = scroller.scrollTop;
    if (Object.hasOwn(offsets, event.key)) top += offsets[event.key];
    else if (event.key === 'Home') top = 0;
    else if (event.key === 'End') top = limit;
    else return;
    event.preventDefault();
    window.scrollTo({ top, behavior: 'instant' });
  });
  cue.addEventListener('click', () => {
    track.focus({ preventScroll: true });
    window.scrollBy({ top: scroller.clientHeight * .9, behavior: motion.matches ? 'instant' : 'smooth' });
  });

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  window.addEventListener('pageshow', update);
  const observer = new ResizeObserver(update);
  observer.observe(document.body);
  paint();
}
