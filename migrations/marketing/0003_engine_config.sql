-- Marketing engine configuration as data. Sources, report ranges, page groups, channel rules and funnels
-- live in rows, so adding a brand, a page group, a channel rule or a funnel step needs rows only.

-- The site a brand owns. Events from that site (such as the quote form) are attributed by this host.
ALTER TABLE brands ADD COLUMN domain TEXT;
UPDATE brands SET domain = 'gomma.cc' WHERE slug = 'gomma';
CREATE UNIQUE INDEX brands_domain ON brands (domain);

-- Every source the engine supports or plans to. A source shows as connected for a brand only when
-- the brand has an active connection; stale after twice schedule_minutes without a successful sync.
CREATE TABLE sources (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  schedule_minutes INTEGER NOT NULL,
  sort_order INTEGER NOT NULL
);
INSERT INTO sources (key, label, schedule_minutes, sort_order) VALUES
  ('cloudflare_web_analytics', 'Web Analytics', 60, 1),
  ('search_console', 'Search Console', 1440, 2),
  ('meta', 'Meta', 360, 3),
  ('linkedin', 'LinkedIn', 1440, 4),
  ('x', 'X', 360, 5),
  ('bluesky', 'Bluesky', 360, 6),
  ('hn', 'Hacker News', 360, 7),
  ('google_news', 'Google News', 360, 8);

-- Report ranges. The collector stores a Cloudflare range total for each range and the period before it,
-- and keeps enough daily history to compare the longest range with its previous period.
CREATE TABLE report_ranges (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  days INTEGER NOT NULL CHECK (days > 0),
  bucket TEXT NOT NULL CHECK (bucket IN ('day', 'week')),
  sort_order INTEGER NOT NULL
);
INSERT INTO report_ranges (key, label, days, bucket, sort_order) VALUES
  ('7d', '7 days', 7, 'day', 1),
  ('30d', '30 days', 30, 'day', 2),
  ('90d', '90 days', 90, 'week', 3);

-- Page groups: the sections of a brand's site that pages roll up into (a case study, pricing, previews).
CREATE TABLE page_groups (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (brand_id, slug)
);

-- A path belongs to the matching rule with the highest priority. A prefix '/' rule at the lowest
-- priority catches every other page.
CREATE TABLE page_rules (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  group_id INTEGER NOT NULL REFERENCES page_groups(id),
  match_type TEXT NOT NULL CHECK (match_type IN ('exact', 'prefix', 'suffix')),
  pattern TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  UNIQUE (brand_id, match_type, pattern)
);

-- Channels a referrer is grouped into. Rules apply to every brand.
CREATE TABLE channels (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

-- match_type: direct (no referrer), exact (host equals pattern), suffix (host is pattern or ends with
-- '.' + pattern), contains (host contains pattern), any (every host). Highest priority wins.
CREATE TABLE channel_rules (
  id INTEGER PRIMARY KEY,
  channel_key TEXT NOT NULL REFERENCES channels(key),
  match_type TEXT NOT NULL CHECK (match_type IN ('direct', 'exact', 'suffix', 'contains', 'any')),
  pattern TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 0,
  UNIQUE (match_type, pattern)
);

CREATE TABLE funnels (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (brand_id, slug)
);

-- kind: visits (all visits), page_views (views of pages matching match_type and pattern),
-- event (count of events named event_name).
CREATE TABLE funnel_steps (
  funnel_id INTEGER NOT NULL REFERENCES funnels(id),
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('visits', 'page_views', 'event')),
  match_type TEXT CHECK (match_type IN ('exact', 'prefix', 'suffix')),
  pattern TEXT,
  event_name TEXT,
  PRIMARY KEY (funnel_id, position)
);

-- First-party events counted by the Worker itself, such as a quote form that was sent.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX events_by_date ON events (brand_id, name, date);

-- Notes pinned to a date, to explain a spike or record a campaign.
CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  date TEXT NOT NULL,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 280),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX notes_by_date ON notes (brand_id, date);

-- metric_points gains a second dimension value, for pairs such as referrer host and landing path.
CREATE TABLE metric_points_v2 (
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  source TEXT NOT NULL,
  metric TEXT NOT NULL,
  dimension TEXT NOT NULL DEFAULT '',
  dimension_value TEXT NOT NULL DEFAULT '',
  dimension_value2 TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  value REAL NOT NULL,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (brand_id, source, metric, dimension, dimension_value, dimension_value2, date)
) WITHOUT ROWID;
INSERT INTO metric_points_v2 (brand_id, source, metric, dimension, dimension_value, date, value, synced_at)
  SELECT brand_id, source, metric, dimension, dimension_value, date, value, synced_at FROM metric_points;
DROP TABLE metric_points;
ALTER TABLE metric_points_v2 RENAME TO metric_points;
CREATE INDEX metric_points_by_date ON metric_points (brand_id, source, date);
