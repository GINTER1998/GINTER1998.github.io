// Retain older portfolio bookmarks after moving sections to their own pages.
const bookmarkDestinations = new Map([
  ['#work', 'projects.html'],
  ['#games', 'projects.html'],
  ['#archive', 'projects.html#archive'],
  ['#about', 'contact.html'],
  ['#contact', 'contact.html'],
]);

function followBookmark() {
  const destination = bookmarkDestinations.get(location.hash);
  if (destination) location.replace(destination);
}

followBookmark();
window.addEventListener('hashchange', followBookmark);
