-- Google News answers the Worker with its "Sorry" bot page (HTTP 503) from Cloudflare's network, so it
-- cannot be read from here without working around Google's access controls. It comes off the catalogue
-- so it is not shown as a source; the RSS reader stays in code for feeds that allow it.
DELETE FROM connections WHERE source = 'google_news';
DELETE FROM sources WHERE key = 'google_news';
UPDATE signals SET status = 'expired'
WHERE status = 'open' AND subject = 'google_news' AND rule_id IN (SELECT id FROM signal_rules WHERE kind = 'source_stale');
