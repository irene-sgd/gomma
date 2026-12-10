-- Channel rules for every brand. Search engines and social networks by referrer host.
INSERT INTO channels (key, label, sort_order) VALUES
  ('direct', 'Direct', 1), ('search', 'Search', 2), ('social', 'Social', 3), ('referral', 'Referral', 4);

INSERT INTO channel_rules (channel_key, match_type, pattern, priority) VALUES
  ('direct', 'direct', '', 100),
  ('search', 'contains', 'google.', 50), ('search', 'suffix', 'bing.com', 50), ('search', 'suffix', 'duckduckgo.com', 50),
  ('search', 'suffix', 'search.yahoo.com', 50), ('search', 'suffix', 'yandex.ru', 50), ('search', 'suffix', 'baidu.com', 50),
  ('search', 'suffix', 'ecosia.org', 50), ('search', 'suffix', 'search.brave.com', 50), ('search', 'suffix', 'naver.com', 50),
  ('search', 'suffix', 'perplexity.ai', 50), ('search', 'suffix', 'chatgpt.com', 50),
  ('social', 'suffix', 'facebook.com', 50), ('social', 'suffix', 'fb.me', 50), ('social', 'suffix', 'instagram.com', 50),
  ('social', 'suffix', 'linkedin.com', 50), ('social', 'exact', 'lnkd.in', 50), ('social', 'exact', 't.co', 50),
  ('social', 'suffix', 'x.com', 50), ('social', 'suffix', 'twitter.com', 50), ('social', 'suffix', 'bsky.app', 50),
  ('social', 'suffix', 'threads.net', 50), ('social', 'suffix', 'reddit.com', 50), ('social', 'suffix', 'youtube.com', 50),
  ('social', 'suffix', 'tiktok.com', 50), ('social', 'suffix', 'pinterest.com', 50), ('social', 'suffix', 'line.me', 50),
  ('social', 'exact', 'news.ycombinator.com', 50), ('social', 'suffix', 'behance.net', 50), ('social', 'suffix', 'dribbble.com', 50),
  ('referral', 'any', '', 0);

-- Gømma's page groups, from the projects published on gomma.cc. Previews are the case study
-- previews loaded inside the home page, kept apart so they don't read as visits to the case study.
INSERT INTO page_groups (brand_id, slug, name, sort_order)
SELECT b.id, g.slug, g.name, g.sort_order FROM brands b,
  (SELECT 'home' AS slug, 'Home' AS name, 1 AS sort_order
   UNION ALL SELECT 'rodex', 'Rodex', 2
   UNION ALL SELECT 'barcamp', 'BarCamp Hua Hin', 3
   UNION ALL SELECT 'lovelink', 'LOVELINK', 4
   UNION ALL SELECT '3mvp', '3MVp', 5
   UNION ALL SELECT 'pricing', 'Pricing', 6
   UNION ALL SELECT 'quote', 'Quote', 7
   UNION ALL SELECT 'previews', 'Previews', 8
   UNION ALL SELECT 'other', 'Other pages', 9) g
WHERE b.slug = 'gomma';

INSERT INTO page_rules (brand_id, group_id, match_type, pattern, priority)
SELECT g.brand_id, g.id, r.match_type, r.pattern, r.priority
FROM page_groups g JOIN brands b ON b.id = g.brand_id
JOIN (SELECT 'home' AS slug, 'exact' AS match_type, '/' AS pattern, 10 AS priority
      UNION ALL SELECT 'home', 'exact', '/index.html', 10
      UNION ALL SELECT 'previews', 'suffix', '/preview.html', 20
      UNION ALL SELECT 'rodex', 'prefix', '/rodex/', 10
      UNION ALL SELECT 'barcamp', 'prefix', '/barcamp/', 10
      UNION ALL SELECT 'lovelink', 'prefix', '/lovelink/', 10
      UNION ALL SELECT '3mvp', 'prefix', '/3mvp/', 10
      UNION ALL SELECT 'pricing', 'prefix', '/pricing', 10
      UNION ALL SELECT 'quote', 'prefix', '/quote', 10
      UNION ALL SELECT 'other', 'prefix', '/', 0) r ON r.slug = g.slug
WHERE b.slug = 'gomma';

-- The quote funnel: visits, then the pricing page, the quote page, and a quote form that was sent.
INSERT INTO funnels (brand_id, slug, name) SELECT id, 'quote', 'Quote funnel' FROM brands WHERE slug = 'gomma';
INSERT INTO funnel_steps (funnel_id, position, label, kind, match_type, pattern, event_name)
SELECT f.id, s.position, s.label, s.kind, s.match_type, s.pattern, s.event_name
FROM funnels f JOIN brands b ON b.id = f.brand_id,
  (SELECT 1 AS position, 'Visits' AS label, 'visits' AS kind, NULL AS match_type, NULL AS pattern, NULL AS event_name
   UNION ALL SELECT 2, 'Pricing viewed', 'page_views', 'prefix', '/pricing', NULL
   UNION ALL SELECT 3, 'Quote page viewed', 'page_views', 'prefix', '/quote', NULL
   UNION ALL SELECT 4, 'Quote sent', 'event', NULL, NULL, 'quote_submitted') s
WHERE b.slug = 'gomma' AND f.slug = 'quote';
