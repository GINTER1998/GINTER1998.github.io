import './scenes.js?v=20261128-independent';

// Retain older portfolio bookmarks after moving the work to its own page.
function followWorkBookmark() {
  if (location.hash === '#work' || location.hash === '#games') location.replace('projects.html');
  if (location.hash === '#archive') location.replace('projects.html#archive');
}
followWorkBookmark();
window.addEventListener('hashchange', followWorkBookmark);
