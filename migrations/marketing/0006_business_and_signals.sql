-- Business sources (quote requests from Notion, revenue against forecast) and the signal loop:
-- detectors run on rules held here, the model explains each signal with one action, the owner marks it
-- done or not useful, done actions are checked later for an effect, and not useful raises the rule's bar.

-- The site a brand owns, so a quote request is attributed by the site that sent it.
ALTER TABLE brands ADD COLUMN domain TEXT;
UPDATE brands SET domain = 'gomma.cc' WHERE slug = 'gomma';
CREATE UNIQUE INDEX brands_domain ON brands (domain);

-- Where a quote request came from, as the quote form reports it: the gomma.cc page before /quote/,
-- or another site's host. No personal data.
CREATE TABLE quote_arrivals (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  date TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  came_from TEXT NOT NULL
);
CREATE INDEX quote_arrivals_by_date ON quote_arrivals (brand_id, date);

INSERT INTO sources (key, label, schedule_minutes, sort_order, console_label, console_url) VALUES
  ('quote_requests', 'Quote requests', 60, 3, NULL, NULL),
  ('finance', 'Revenue and forecast', 360, 4, NULL, NULL);

INSERT INTO connections (brand_id, source, config_json, secret_ref)
SELECT id, 'quote_requests', '{"dataSourceId":"798107ff-92d5-4e6c-878a-af8373606cab","notionVersion":"2025-09-03"}', 'NOTION_TOKEN'
FROM brands WHERE slug = 'gomma';
INSERT INTO connections (brand_id, source, config_json, secret_ref)
SELECT id, 'finance', '{}', NULL FROM brands WHERE slug = 'gomma';

-- Detector rules. Windows end yesterday, so a partial today never reads as a drop.
--   rise:           window total >= threshold x baseline average, window total >= min_value, baseline > 0
--   fall:           window total <= threshold x baseline average, baseline average >= min_value
--   new_value:      a dimension value with window total >= min_value that was 0 in every baseline window
--   zero_run:       window total is 0 while context_metric's window total >= min_value
--   below_forecast: last complete month's actual < threshold x forecast (metric revenue)
--   source_stale:   a connected source's last success is older than threshold x its schedule
-- baseline_windows: how many windows of window_days before the current one make the baseline.
-- max_signals: most signals one rule opens in a run (the largest first).
-- follow_up_days: after a signal is marked done, the same figure is compared over this many days
--   before and after, and the result is stored as the outcome.
-- adapt_step: when the owner marks a signal not useful, threshold moves this much in the direction
--   that makes the rule harder to trigger; every change is logged in rule_adjustments.
CREATE TABLE signal_rules (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('rise', 'fall', 'new_value', 'zero_run', 'below_forecast', 'source_stale')),
  metric TEXT NOT NULL DEFAULT '',
  dimension TEXT NOT NULL DEFAULT '',
  context_metric TEXT,
  window_days INTEGER NOT NULL DEFAULT 7 CHECK (window_days > 0),
  baseline_windows INTEGER NOT NULL DEFAULT 4 CHECK (baseline_windows > 0),
  threshold REAL NOT NULL,
  min_value REAL NOT NULL DEFAULT 0,
  max_signals INTEGER NOT NULL DEFAULT 3 CHECK (max_signals > 0),
  follow_up_days INTEGER NOT NULL DEFAULT 14 CHECK (follow_up_days > 0),
  adapt_step REAL NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  UNIQUE (brand_id, key)
);

CREATE TABLE signals (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  rule_id INTEGER NOT NULL REFERENCES signal_rules(id),
  subject TEXT NOT NULL DEFAULT '',
  detected_on TEXT NOT NULL,
  facts_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'not_useful', 'expired')),
  explanation TEXT,
  action TEXT,
  explained_at TEXT,
  model TEXT,
  decided_at TEXT,
  outcome TEXT CHECK (outcome IN ('up', 'down', 'flat')),
  outcome_json TEXT,
  outcome_at TEXT,
  UNIQUE (brand_id, rule_id, subject, detected_on)
);
CREATE INDEX signals_by_status ON signals (brand_id, status, detected_on);

CREATE TABLE rule_adjustments (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  rule_id INTEGER NOT NULL REFERENCES signal_rules(id),
  signal_id INTEGER REFERENCES signals(id),
  at TEXT NOT NULL,
  old_threshold REAL NOT NULL,
  new_threshold REAL NOT NULL
);

INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'visits_rise', 'Visits rose', 'rise', 'visits', '', NULL, 7, 4, 2.0, 20, 1, 14, 0.5 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'visits_fall', 'Visits fell', 'fall', 'visits', '', NULL, 7, 4, 0.5, 20, 1, 14, -0.1 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'page_rise', 'A page drew more views', 'rise', 'page_views', 'path', NULL, 7, 4, 2.0, 20, 3, 14, 0.5 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'new_referrer', 'A new site sent visitors', 'new_value', 'visits', 'referrer', NULL, 7, 4, 0, 2, 3, 14, 0 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'no_quotes', 'Visits but no quote requests', 'zero_run', 'quote_requests', '', 'visits', 14, 1, 0, 30, 1, 21, 0 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'quotes_rise', 'Quote requests rose', 'rise', 'quote_requests', '', NULL, 14, 2, 2.0, 2, 1, 21, 0.5 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'revenue_below_forecast', 'Revenue below forecast', 'below_forecast', 'revenue', 'month', NULL, 30, 1, 0.8, 0, 1, 30, -0.1 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step)
SELECT id, 'source_stale', 'A data source stopped updating', 'source_stale', '', '', NULL, 1, 1, 2.0, 0, 3, 1, 0 FROM brands WHERE slug = 'gomma';

-- The prompt that explains signals, alongside the summary's settings (model, effort, key).
ALTER TABLE summary_settings ADD COLUMN signal_prompt TEXT;
UPDATE summary_settings SET signal_prompt = 'You explain signals for the owner of a small design studio whose question is whether the work reaches anyone and brings enquiries worth having. The user message is JSON: site_context says how the site is built; signals lists what the detectors found, each with its rule and the figures behind it; history_of_feedback lists earlier signals, whether she marked them done or not useful, and for done ones what happened to the figure afterwards.

For each signal, write explanation: one sentence on what probably caused it, marked "probably" when it is a guess, using only the figures given. Write action: one concrete thing she can do this week, specific to the page, site or figure involved. Learn from history_of_feedback: prefer the kinds of action she marked done, especially those followed by a rise, and avoid the kinds she marked not useful.

Reply with JSON only: an array of objects {"id": <signal id>, "explanation": "...", "action": "..."}. Plain language, no markdown, emoji or em dashes. Each field under 35 words.'
WHERE brand_id = (SELECT id FROM brands WHERE slug = 'gomma');

-- The summary also reads the business figures.
UPDATE summary_settings SET system_prompt = system_prompt || '

The input also has business: quote requests per week with how they split by budget, timeline, deliverables, screening and came_from (the page or site a request came from), and revenue against forecast by month. Connect visits to enquiries and revenue only where these figures show the link, and say so when there are too few requests to read anything into.'
WHERE brand_id = (SELECT id FROM brands WHERE slug = 'gomma');
