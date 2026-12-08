// Local CMS snapshot. The Rodex classification comes from its studio case study.
window.GOMMA_WORK = {
  workTypes: [
    { slug: 'brand-identity', name: 'Brand identity', order: 1, status: 'published' },
    { slug: 'logo-design', name: 'Logo design', order: 2, status: 'published' }
  ],
  workTypeMemberships: [
    { workSlug: 'rodex', typeSlug: 'brand-identity', order: 1 },
    { workSlug: 'rodex', typeSlug: 'logo-design', order: 1 },
    { workSlug: 'barcamp', typeSlug: 'brand-identity', order: 2 }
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
    }
  ]
};
