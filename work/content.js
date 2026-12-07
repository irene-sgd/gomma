// Local CMS snapshot. The Rodex classification comes from its studio case study.
window.GOMMA_WORK = {
  workTypes: [
    { slug: 'brand-identity', name: 'Brand identity', order: 1, status: 'published' },
    { slug: 'logo-design', name: 'Logo design', order: 2, status: 'published' }
  ],
  workTypeMemberships: [
    { workSlug: 'rodex', typeSlug: 'brand-identity', order: 1 },
    { workSlug: 'rodex', typeSlug: 'logo-design', order: 1 }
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
    }
  ]
};
