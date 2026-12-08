(() => {
  const data = window.GOMMA_WORK;
  const slug = document.body.dataset.workSlug;
  const params = new URLSearchParams(location.search);
  const work = data.works.find((entry) => entry.slug === slug && entry.status === 'published');
  if (!work) return;

  const from = params.get('from');
  const library = document.querySelector('#library');
  const libraryUrl = new URL(library.href);
  if (from === 'all' || data.workTypes.some(({ slug }) => slug === from)) libraryUrl.searchParams.set('type', from);
  library.href = libraryUrl.href;
  document.querySelector('#summary').textContent = work.shortTitle;

  const story = document.querySelector('.story');
  work.caseStudy.forEach(({ heading, text }) => {
    const section = document.createElement('section');
    section.dataset.pair = 'panel';
    const title = document.createElement('h2');
    title.textContent = heading;
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    section.append(title, paragraph);
    story.append(section);
  });

  const artwork = document.querySelector('.artwork');
  const root = new URL('../', location.href);
  if (work.cover) {
    artwork.classList.add('artwork--image');
    [work.cover, ...(work.gallery || [])].forEach(({ src, width, height, alt }, index) => {
      const image = document.createElement('img');
      image.src = new URL(src, root).href;
      image.width = width;
      image.height = height;
      image.alt = alt;
      image.decoding = 'async';
      if (index > 0) image.loading = 'lazy';
      artwork.append(image);
    });
  } else {
    const frame = artwork.querySelector('iframe');
    if (!frame.hasAttribute('src')) frame.src = new URL(work.preview, root).href;
    new ResizeObserver(([{ contentRect }]) => {
      frame.style.transform = `scale(${contentRect.width / 900})`;
    }).observe(artwork);
  }
  document.querySelector('main').hidden = false;
})();
