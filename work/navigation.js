// Touch has no hover. A first tap previews the label; a second follows the link.
(() => {
  let expandedLink = null;
  let touchLink = null;

  function collapseLabel() {
    expandedLink?.removeAttribute('data-label-revealed');
    expandedLink = null;
  }

  document.addEventListener('pointerdown', (event) => {
    const link = event.target.closest('a.icon-nav-link');
    touchLink = event.pointerType === 'touch' ? link : null;
    if (link !== expandedLink || event.pointerType !== 'touch') collapseLabel();
  });

  document.addEventListener('pointercancel', () => {
    touchLink = null;
  });

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a.icon-nav-link');
    const touch = event.pointerType === 'touch' || (event.detail > 0 && link === touchLink);
    touchLink = null;
    if (!link || !touch || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const readyToRead = link.matches('.work-card__summary[data-at-end] .work-card__details');
    if (readyToRead || link === expandedLink) {
      collapseLabel();
      return;
    }

    event.preventDefault();
    collapseLabel();
    link.setAttribute('data-label-revealed', '');
    expandedLink = link;
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') collapseLabel();
  });
})();
