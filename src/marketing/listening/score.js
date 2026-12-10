// Scores a public post against the brand's listen_terms rows: each term found in the text adds its
// weight (include terms are positive, exclude terms negative). Matching is case-insensitive on the
// literal term, so "gømma" does not match "gomma".
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", '#x2F': '/', nbsp: ' ' };

export function plainText(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#?[a-z0-9]+);/gi, (m, e) => ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

export function scoreText(text, terms) {
  const hay = String(text || '').toLowerCase();
  const matched = terms.filter((t) => hay.includes(t.term.toLowerCase()));
  return { score: matched.reduce((s, t) => s + t.weight, 0), matched: matched.map((t) => t.term) };
}
