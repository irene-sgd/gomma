(() => {
  const data = window.GOMMA_WORK;
  const slug = document.body.dataset.workSlug;
  const params = new URLSearchParams(location.search);
  const work = data.works.find((entry) => entry.slug === slug && entry.status === 'published');
  if (!work) return;

  const from = params.get('from');
  const library = document.querySelector('#library');
  const libraryUrl = new URL(library.href);
  if (data.workTypes.some(({ slug }) => slug === from)) libraryUrl.searchParams.set('type', from);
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
  const frame = artwork.querySelector('iframe');
  if (!frame.hasAttribute('src')) frame.src = new URL(work.preview, new URL('../', location.href)).href;
  document.querySelector('main').hidden = false;
  new ResizeObserver(() => {
    frame.style.transform = `scale(${artwork.clientWidth / 900})`;
  }).observe(artwork);
})();
