// Place each photograph in the shortest column without changing the viewer's DOM order.
for (const gallery of document.querySelectorAll('.photo-masonry')) {
  let frame = 0;
  const observer = new ResizeObserver(() => {
    if (!frame) frame = requestAnimationFrame(layout);
  });
  observer.observe(gallery);

  function layout() {
    frame = 0;
    const width = gallery.clientWidth;
    const figures = Array.from(gallery.children);
    if (!width || !figures.length) return;

    const style = getComputedStyle(gallery);
    const count = Math.min(figures.length, Number(style.getPropertyValue('--photo-columns')));
    const gap = parseFloat(style.columnGap);
    const columnWidth = (width - (count - 1) * gap) / count;
    const firstLayout = !gallery.classList.contains('is-masonry');
    gallery.style.setProperty('--photo-width', `${columnWidth}px`);
    gallery.classList.add('is-masonry');

    const heights = figures.map(figure => figure.getBoundingClientRect().height);
    const columns = Array(count).fill(0);
    for (const [index, figure] of figures.entries()) {
      const column = columns.indexOf(Math.min(...columns));
      figure.style.setProperty('--photo-x', `${column * (columnWidth + gap)}px`);
      figure.style.setProperty('--photo-y', `${columns[column]}px`);
      columns[column] += heights[index] + gap;
      observer.observe(figure);
    }
    gallery.style.height = `${Math.max(...columns) - gap}px`;
    if (firstLayout) gallery.dispatchEvent(new Event('photo-layout'));
  }
}
