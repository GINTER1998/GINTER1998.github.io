import { photographs, series } from './photography-data.js?v=20261128-independent';
import { photoAssets } from './photo-assets.js';
import { initViewer } from './viewer.js?v=20261128-independent';

const photoById = new Map(photographs.map(photo => [photo.id, photo]));
const params = new URLSearchParams(location.search);
const selected = series.find(item => item.title === params.get('series') || item.id === params.get('series'));
const covers = document.querySelector('#series-covers');
const album = document.querySelector('#album');
const index = document.querySelector('#thumbnail-index');
const galleryLink = document.querySelector('#gallery-link');
const indexLink = document.querySelector('#index-link');

function imageFor(photo, sizes, priority = false, thumbnail = false) {
  const image = document.createElement('img');
  const variants = photo.variants || photoAssets[photo.id] || [];
  image.src = thumbnail && variants.length ? variants[0].src : photo.src;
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

for (const [position, collection] of series.entries()) {
  const photo = photoById.get(collection.cover);
  const link = document.createElement('a');
  link.href = `?series=${encodeURIComponent(collection.title)}`;
  link.className = 'series-cover';
  const heading = document.createElement('h2');
  heading.textContent = collection.title;
  link.append(imageFor(photo, '(max-width: 640px) 88vw, 43vw', !selected && position === 0), heading);
  covers.append(link);
}

const interactiveSeries = [
  { title: 'Underwater', slug: 'underwater', cover: 'cavern', height: 1333, alt: 'Two divers are silhouetted at the illuminated entrance to a cavern.' },
  { title: 'Architecture', slug: 'architecture', cover: 'concrete-walls', height: 1125, alt: 'Weathered concrete walls and angled supports beneath an overcast sky.' },
];
for (const collection of interactiveSeries) {
  const base = `assets/${collection.slug}/${collection.cover}`;
  const link = document.createElement('a');
  const title = document.createElement('h2');
  link.href = `${collection.slug}.html`;
  link.className = 'series-cover';
  title.textContent = collection.title;
  const photo = {
    src: `${base}-2000.webp`,
    width: 2000,
    height: collection.height,
    alt: collection.alt,
    variants: [480, 960].map(width => ({ src: `${base}-${width}.webp`, width })),
  };
  link.append(imageFor(photo, '(max-width: 640px) 88vw, 43vw'), title);
  covers.append(link);
}

if (selected) {
  document.querySelector('#series-index').hidden = true;
  document.querySelector('#series-page').hidden = false;
  document.querySelector('#series-title').textContent = selected.title;
  document.querySelector('#series-credit').textContent = selected.credit || '';
  document.title = `${selected.title} | GINTER STUDIO`;

  const spreads = (selected.spreads || []).map(spread => [...spread]);
  const placed = new Set(spreads.flat());
  // New photographs appear automatically until the owner places them in a spread.
  for (const photo of photographs.filter(item => item.series === selected.title)) {
    if (!placed.has(photo.id)) spreads.push([photo.id]);
  }
  let position = 0;
  for (const ids of spreads) {
    const spread = document.createElement('div');
    spread.className = ids.length === 1 ? 'spread single' : 'spread pair';
    const spreadPhotos = ids.map(id => photoById.get(id));
    if (ids.length === 2) {
      // Equal image heights across a pair, with each source aspect ratio intact.
      const ratios = spreadPhotos.map(photo => photo.width / photo.height);
      spread.style.gridTemplateColumns = ratios.map(ratio => `minmax(0, ${ratio}fr)`).join(' ');
    }
    for (const photo of spreadPhotos) {
      const figure = document.createElement('figure');
      figure.id = `photo-${photo.id}`;
      figure.tabIndex = -1;
      if (photo.height > photo.width) figure.className = 'portrait';
      const link = document.createElement('a');
      link.className = 'photo-open';
      link.href = photo.src;
      link.dataset.viewer = '';
      link.dataset.viewerSrc = photo.src;
      link.dataset.viewerGroup = selected.id;
      link.setAttribute('aria-label', `View photograph: ${photo.alt}`);
      const sizes = ids.length === 1 ? '88vw' : `(max-width: 640px) 88vw, ${Math.round(88 * (photo.width / photo.height) / spreadPhotos.reduce((sum, item) => sum + item.width / item.height, 0))}vw`;
      link.append(imageFor(photo, sizes, position === 0 && params.get('view') !== 'index'));
      figure.append(link);
      spread.append(figure);

      const thumbnail = document.createElement('a');
      thumbnail.href = `?series=${encodeURIComponent(selected.title)}#photo-${photo.id}`;
      thumbnail.setAttribute('aria-label', `Go to photograph: ${photo.alt}`);
      thumbnail.append(imageFor(photo, '(max-width: 640px) 42vw, 20vw', position === 0 && params.get('view') === 'index', true));
      thumbnail.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        history.pushState(null, '', thumbnail.href);
        showView();
      });
      index.append(thumbnail);
      position++;
    }
    album.append(spread);
  }
  const next = series[(series.indexOf(selected) + 1) % series.length];
  document.querySelector('#next-series').href = `?series=${encodeURIComponent(next.title)}`;
  document.querySelector('#next-series').textContent = next.title;
  galleryLink.href = `?series=${encodeURIComponent(selected.title)}`;
  indexLink.href = `?series=${encodeURIComponent(selected.title)}&view=index`;
  for (const link of [galleryLink, indexLink]) {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.pushState(null, '', link.href);
      showView();
    });
  }
  showView();
  window.addEventListener('popstate', showView);
  initViewer();
}

function showView() {
  const isIndex = new URLSearchParams(location.search).get('view') === 'index';
  album.hidden = isIndex;
  index.hidden = !isIndex;
  galleryLink.setAttribute('aria-current', isIndex ? 'false' : 'page');
  indexLink.setAttribute('aria-current', isIndex ? 'page' : 'false');
  if (!isIndex && location.hash) {
    const target = document.getElementById(location.hash.slice(1));
    if (target) {
      target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
    }
  } else {
    window.scrollTo({ top: 0 });
  }
}
