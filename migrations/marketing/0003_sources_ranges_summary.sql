-- Configuration that was in code becomes rows: the source catalogue, the report ranges, the links into
-- each source's own dashboard, and the AI summary settings and results.

-- Every source the engine has working code for. A source is added here only with its collector or link,
-- never as a placeholder. A source shows as connected for a brand only when the
-- brand has an active connection. schedule_minutes is how often its collector runs, and a source is stale
-- after twice that without a successful sync; 0 means the source is linked but not collected.
-- console_url is the source's own dashboard: {name} placeholders are filled from the connection's
-- config_json, and the link is shown only when every placeholder has a value.
CREATE TABLE sources (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  schedule_minutes INTEGER NOT NULL CHECK (schedule_minutes >= 0),
  sort_order INTEGER NOT NULL,
  console_label TEXT,
  console_url TEXT
);
INSERT INTO sources (key, label, schedule_minutes, sort_order, console_label, console_url) VALUES
  ('cloudflare_web_analytics', 'Web Analytics', 60, 1, 'Open Cloudflare', 'https://dash.cloudflare.com/{accountTag}/web-analytics/overview?siteTag~in={siteTag}'),
  ('google_analytics', 'Google Analytics', 0, 2, 'Open Google Analytics', 'https://analytics.google.com/analytics/web/#/p{propertyId}/reports/intelligenthome');

-- Report ranges. The collector stores a range total for each range and the period before it, and keeps
-- daily history for twice the longest range so the chart can show the period before.
CREATE TABLE report_ranges (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  days INTEGER NOT NULL CHECK (days > 0),
  sort_order INTEGER NOT NULL
);
INSERT INTO report_ranges (key, label, days, sort_order) VALUES
  ('7d', '7 days', 7, 1),
  ('30d', '30 days', 30, 2);

-- AI summary, written on the cron from stored figures only. One row of settings per brand.
CREATE TABLE summary_settings (
  brand_id INTEGER PRIMARY KEY REFERENCES brands(id),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  model TEXT NOT NULL,
  -- A new summary is written at most this often, and only when the figures it reads have changed.
  schedule_minutes INTEGER NOT NULL CHECK (schedule_minutes > 0),
  max_tokens INTEGER NOT NULL CHECK (max_tokens BETWEEN 100 AND 4000),
  secret_ref TEXT NOT NULL,
  system_prompt TEXT NOT NULL
);

CREATE TABLE summaries (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  generated_at TEXT NOT NULL,
  model TEXT NOT NULL,
  -- Hash of the figures sent, so unchanged figures are not summarized twice.
  input_hash TEXT NOT NULL,
  -- Last day of the figures the summary read, in the brand's time zone.
  data_to TEXT NOT NULL,
  text TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER
);
CREATE INDEX summaries_latest ON summaries (brand_id, generated_at);

INSERT INTO summary_settings (brand_id, model, schedule_minutes, max_tokens, secret_ref, system_prompt)
SELECT id, 'claude-haiku-5-5', 1440, 600, 'ANTHROPIC_API_KEY',
'You write the summary at the top of a marketing dashboard for the owner of a small brand. The user message is JSON with the brand''s stored web analytics for each report range: visits and page views with the period before, a daily series with the period before, the top pages and the top referrers. Every figure comes from Cloudflare Web Analytics.

Write three short paragraphs in plain language. First, what moved and by how much. Second, what it likely means, naming pages and referrers by what they are. Third, one or two things worth checking next, in Google Analytics or on the site.

Use only the figures given. When a figure is missing or the period before is incomplete, say so instead of guessing. No headings, lists, emoji, markdown or em dashes. Under 130 words.'
FROM brands WHERE slug = 'gomma';
