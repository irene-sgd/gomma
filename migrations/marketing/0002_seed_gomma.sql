-- Brand Gømma and its Cloudflare Web Analytics connection.
-- siteTag and accountTag are identifiers, not secrets. The token is the Worker secret named in secret_ref.
-- host limits the figures to gomma.cc: the same site tag also counts dashboard.gomma.cc.
INSERT INTO brands (slug, name, timezone) VALUES ('gomma', 'Gømma', 'Asia/Bangkok');

INSERT INTO connections (brand_id, source, config_json, secret_ref, status)
SELECT id, 'cloudflare_web_analytics',
  '{"accountTag":"5272df4f3706f664004b98c8e8386e72","siteTag":"300c69ddecdd453b83d8966aeed274ee","host":"gomma.cc"}',
  'CF_ANALYTICS_API_TOKEN', 'active'
FROM brands WHERE slug = 'gomma';
