-- Links into each source's own dashboard carry the source's name only; the tab marks them as external.
UPDATE sources SET console_label = 'Cloudflare' WHERE key = 'cloudflare_web_analytics';
UPDATE sources SET console_label = 'Google Analytics' WHERE key = 'google_analytics';
UPDATE sources SET console_label = 'Search Console' WHERE key = 'search_console';
