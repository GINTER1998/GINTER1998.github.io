const index = document.querySelector('.installation-index');

function fitCover() {
  // The preview uses the list's collapsed height even when descriptions are open.
  const openDetails = index.querySelectorAll('.installation-row[open] .installation-details');
  let height = index.getBoundingClientRect().height;
  for (const detail of openDetails) height -= detail.getBoundingClientRect().height;
  index.style.setProperty('--installation-cover-height', `${height}px`);
}

fitCover();
new ResizeObserver(fitCover).observe(index);
