-- Site events are counted by the dashboard Worker as they happen (schedule 0: never stale).
INSERT INTO sources (key, label, schedule_minutes, sort_order) VALUES ('site_events', 'Quote form', 0, 0);
INSERT INTO connections (brand_id, source, config_json, status)
SELECT id, 'site_events', '{}', 'active' FROM brands WHERE slug = 'gomma';
