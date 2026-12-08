// Local CMS snapshot. The Rodex classification comes from its studio case study.
window.GOMMA_WORK = {
  workTypes: [
    { slug: 'brand-identity', name: 'Brand identity', order: 1, status: 'published' },
    { slug: 'logo-design', name: 'Logo design', order: 2, status: 'published' },
    { slug: 'motion-design', name: 'Motion design', order: 3, status: 'published' },
    { slug: 'album-artwork', name: 'Album artwork', order: 4, status: 'published' }
  ],
  workTypeMemberships: [
    { workSlug: 'rodex', typeSlug: 'brand-identity', order: 1 },
    { workSlug: 'rodex', typeSlug: 'logo-design', order: 1 },
    { workSlug: 'barcamp', typeSlug: 'brand-identity', order: 2 },
    { workSlug: 'lovelink', typeSlug: 'motion-design', order: 1 },
    { workSlug: '3mvp', typeSlug: 'album-artwork', order: 1 }
  ],
  works: [
    {
      slug: 'rodex',
      title: 'Rodex',
      client: 'TenSrc AB',
      detailsUrl: './rodex/index.html',
      caseStudySource: 'https://app.notion.com/p/4017286d055f81fb8890fd895b532c6e',
      excerpt: 'We started with the shipping container. It gave the logo a familiar shape and made the connection to moving goods across borders immediate.',
      caseStudy: [
        { heading: 'The challenge', text: 'Small businesses needed to feel confident enough to start trading across borders. The identity had to make a platform built around logistics and paperwork feel approachable.' },
        { heading: 'The mark', text: 'We tried an envelope first, but it read as email. Arranging shipping-container shapes into a single mark gave the brand a clearer connection to the movement of goods.' },
        { heading: 'The system', text: 'We paired the mark with warm orange and Red Hat typography. The resulting identity carried through to a beta landing page and presentation built during the hackathon.' }
      ],
      shortTitle: 'We built a brand to make cross-border trade feel less daunting for small businesses.',
      year: 2026,
      status: 'published',
      preview: './rodex/preview.html?v=artwork5',
      previewRatio: '900 / 860',
      previewLabel: 'Rodex brand identity and logo design preview'
    },
    {
      slug: 'barcamp',
      title: 'BarCamp Hua Hin',
      client: 'BarCamp Hua Hin',
      detailsUrl: './barcamp/index.html',
      shortTitle: 'One identity for a volunteer-run unconference, from the stage to the social feed.',
      excerpt: 'The wordmark, B symbol, and red give each edition a familiar anchor. Pixel blocks and type adapt to posters, social posts, and stage screens.',
      caseStudy: [
        { heading: 'The challenge', text: 'BarCamp Hua Hin needed an identity that volunteers could use month after month, across formats as different as a square social post and a wide stage screen.' },
        { heading: 'The system', text: 'The wordmark serves wide formats and the B symbol serves small ones. A red palette, a common grid, and pixel-block graphics give each layout room to vary while staying recognizable.' },
        { heading: 'The applications', text: 'The mockups show the same system on a stage screen, a doors-open social post, and a poster for The Hub in Hua Hin.' }
      ],
      status: 'published',
      preview: './barcamp/preview.html?v=3',
      previewRatio: '900 / 860',
      previewLabel: 'BarCamp Hua Hin stage screen, social post, and poster'
    },
    {
      slug: 'lovelink',
      title: 'LOVELINK',
      detailsUrl: './lovelink/index.html',
      caseStudySource: 'https://www.behance.net/gallery/114322779/LOVELINK',
      shortTitle: 'What if you could buy the feeling of true love?',
      excerpt: 'LOVELINK turns that question into a speculative product, told through illustration, posters, and kinetic type.',
      caseStudy: [
        { heading: 'The premise', text: 'Inspired by brain–computer interfaces, the project imagines technology that could give someone the sensation of falling in love.' },
        { heading: 'The visual language', text: 'An electric red heart, product-ad imagery, and repeating type give the imagined service a sales pitch.' }
      ],
      year: 2021,
      status: 'published',
      cover: { src: './lovelink/artwork-3.webp', width: 1400, height: 1980, alt: 'LOVELINK main poster with a red wired heart and the words Buy More Love' },
      thumbnail: {
        src: './lovelink/thumbnail-still.webp',
        video: 'https://player.vimeo.com/video/611759034?h=3fde4e0f5e',
        width: 640,
        height: 640,
        alt: 'The complete red, wired heart illustration from the LOVELINK poster'
      },
      previewRatio: '1 / 1',
      gallery: [
        { src: './lovelink/cover.webp', width: 1400, height: 850, alt: 'Close-up of the red heart device with electric blue detailing' },
        { src: './lovelink/artwork-2.webp', width: 1400, height: 780, alt: 'LOVELINK landscape illustration' }
      ]
    },
    {
      slug: '3mvp',
      title: '3MVp',
      client: 'Sugar Cookie',
      detailsUrl: './3mvp/index.html',
      caseStudySource: 'https://www.behance.net/gallery/138545569/3MVp',
      shortTitle: 'Album cover illustration for Sugar Cookie in Brooklyn, New York.',
      excerpt: 'Bright cables curl around a black audio device, with hard shadows set against a violet ground.',
      caseStudy: [],
      year: 2022,
      status: 'published',
      cover: { src: './3mvp/cover.webp', width: 1200, height: 1200, alt: 'Square 3MVp album cover showing a black audio device and colorful cables on a violet background' },
      gallery: [
        { src: './3mvp/image-2.webp', width: 1600, height: 900, alt: '3MVp artwork, wide composition' },
        { src: './3mvp/image-3.webp', width: 1400, height: 788, alt: '3MVp album artwork presentation' },
        { src: './3mvp/image-4.webp', width: 1400, height: 992, alt: '3MVp cover illustration detail' },
        { src: './3mvp/image-5.webp', width: 1400, height: 378, alt: '3MVp artwork, final panoramic image' }
      ]
    }
  ]
};
