// Shared by photography and the existing project documentation pages.
const boundTriggers = new WeakSet();
let modal;
let group = [];
let current = 0;
let opener;
let savedScroll;

function showImage() {
  const trigger = group[current];
  const thumbnail = trigger.querySelector('img');
  const image = modal.querySelector('img');
  const status = modal.querySelector('[role="status"]');
  status.textContent = 'Loading image…';
  image.onload = () => { status.textContent = ''; };
  image.onerror = () => { status.textContent = 'Image could not load. Use Open image to try the file directly.'; };
  image.alt = thumbnail.alt;
  image.width = thumbnail.width;
  image.height = thumbnail.height;
  image.src = trigger.dataset.viewerSrc || thumbnail.currentSrc || thumbnail.src;
  modal.querySelector('.viewer-file').href = image.src;
  modal.querySelector('#viewer-count').textContent = `Image ${current + 1} of ${group.length}`;
  modal.querySelector('.viewer-prev').disabled = current === 0;
  modal.querySelector('.viewer-next').disabled = current === group.length - 1;
}

function moveImage(direction) {
  const next = current + direction;
  if (next < 0 || next >= group.length) return;
  current = next;
  showImage();
}

function createViewer() {
  modal = document.createElement('dialog');
  modal.className = 'image-viewer';
  modal.setAttribute('aria-label', 'Image viewer');
  modal.innerHTML = `
    <div class="viewer-top">
      <span id="viewer-count" aria-live="polite"></span>
      <button type="button" class="viewer-close" aria-label="Close image viewer">Close</button>
    </div>
    <figure>
      <img id="viewer-image" alt="">
      <p class="viewer-status" role="status"></p>
    </figure>
    <div class="viewer-bottom">
      <button type="button" class="viewer-prev" aria-label="Previous image">Previous</button>
      <a class="viewer-file" href="#" target="_blank" rel="noopener">Open image</a>
      <button type="button" class="viewer-next" aria-label="Next image">Next</button>
    </div>`;
  document.body.append(modal);
  modal.querySelector('.viewer-close').addEventListener('click', () => modal.close());
  modal.querySelector('.viewer-prev').addEventListener('click', () => moveImage(-1));
  modal.querySelector('.viewer-next').addEventListener('click', () => moveImage(1));
  modal.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      moveImage(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
  modal.addEventListener('click', event => {
    if (event.target === modal) modal.close();
  });
  modal.addEventListener('close', () => {
    document.body.classList.remove('viewer-open');
    const image = modal.querySelector('img');
    image.onload = null;
    image.onerror = null;
    image.removeAttribute('src');
    opener?.focus({ preventScroll: true });
    if (savedScroll) window.scrollTo(savedScroll);
  });
}

export function initViewer() {
  const triggers = [...document.querySelectorAll('[data-viewer]')];
  if (!triggers.length) return;
  if (!modal) createViewer();
  for (const trigger of triggers) {
    if (boundTriggers.has(trigger)) continue;
    boundTriggers.add(trigger);
    trigger.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = trigger;
      savedScroll = { top: window.scrollY, left: window.scrollX, behavior: 'instant' };
      group = triggers.filter(item => !item.closest('[hidden]') && item.dataset.viewerGroup === trigger.dataset.viewerGroup);
      current = group.indexOf(trigger);
      showImage();
      document.body.classList.add('viewer-open');
      modal.showModal();
      modal.querySelector('.viewer-close').focus();
    });
  }
}

initViewer();
