import { works } from './work-data.js?v=20261128-independent';

const grid = document.querySelector('#work-grid');

for (const work of works.filter(work => work.category !== 'photography')) {
  const article = document.createElement('article');
  article.className = 'work-card';
  article.dataset.category = work.category;
  const link = document.createElement('a');
  link.href = work.href;
  link.className = 'work-card-link';
  const media = document.createElement('div');
  media.className = 'work-card-image';
  const image = document.createElement('img');
  image.src = work.image;
  image.alt = work.alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  media.append(image);
  const meta = document.createElement('div');
  meta.className = 'work-card-meta';
  const title = document.createElement('h3');
  title.textContent = work.title;
  meta.append(title);
  if (work.id === 'polaris') {
    const status = document.createElement('p');
    status.textContent = 'Proposal';
    meta.append(status);
  }
  link.append(media, meta);
  article.append(link);
  grid.append(article);
}

