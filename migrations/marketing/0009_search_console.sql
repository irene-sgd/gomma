-- Google Search Console: what people search before they find the studio, and where they land.
-- The connection starts paused: it is switched on once the domain is verified and the service account
-- is a user on the property. lagDays is how late Search Console finalises a day.
INSERT INTO sources (key, label, schedule_minutes, sort_order, console_label, console_url)
VALUES ('search_console', 'Search Console', 60, 3, 'Open Search Console', 'https://search.google.com/search-console/performance/search-analytics?resource_id={siteUrl}');

INSERT INTO connections (brand_id, source, config_json, secret_ref, status)
SELECT id, 'search_console', '{"siteUrl":"sc-domain:gomma.cc","pageBase":"https://gomma.cc","lagDays":3}', NULL, 'paused' FROM brands WHERE slug = 'gomma';

-- A rule can wait for a source that reports late: its windows end lag_days before yesterday.
ALTER TABLE signal_rules ADD COLUMN lag_days INTEGER NOT NULL DEFAULT 0;

INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step, lag_days)
SELECT id, 'search_impressions_rise', 'Showing up in more searches', 'rise', 'search_impressions', '', NULL, 7, 4, 1.5, 50, 1, 14, 0.25, 3 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step, lag_days)
SELECT id, 'search_clicks_rise', 'More clicks from search', 'rise', 'search_clicks', '', NULL, 7, 4, 1.5, 5, 1, 14, 0.25, 3 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step, lag_days)
SELECT id, 'search_query_new', 'A new search found the studio', 'new_value', 'search_impressions', 'query', NULL, 7, 4, 0, 5, 5, 14, 0, 3 FROM brands WHERE slug = 'gomma';
INSERT INTO signal_rules (brand_id, key, label, kind, metric, dimension, context_metric, window_days, baseline_windows, threshold, min_value, max_signals, follow_up_days, adapt_step, lag_days)
SELECT id, 'search_query_rise', 'A search is growing', 'rise', 'search_impressions', 'query', NULL, 7, 4, 2.0, 10, 3, 14, 0.5, 3 FROM brands WHERE slug = 'gomma';

UPDATE summary_settings SET signal_prompt = signal_prompt || '

Search signals come from Google Search Console and run about three days behind. search_impressions is how often the site appeared in Google results, search_clicks how often someone clicked through; a query subject is the words people typed. Suggest an action that serves that search, such as a page, a post or a change to an existing page''s title.'
WHERE brand_id = (SELECT id FROM brands WHERE slug = 'gomma');
