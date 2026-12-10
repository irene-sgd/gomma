// Every source the engine plans to support. A source appears in the API for every brand:
// connected when the brand has an active connection, not_connected otherwise.
// schedule_minutes is how often the collector runs; a source is stale after twice that.
export const SOURCES = [
  { key: 'cloudflare_web_analytics', label: 'Web Analytics', schedule_minutes: 60 },
  { key: 'search_console', label: 'Search Console', schedule_minutes: 1440 },
  { key: 'meta', label: 'Meta', schedule_minutes: 360 },
  { key: 'linkedin', label: 'LinkedIn', schedule_minutes: 1440 },
  { key: 'x', label: 'X', schedule_minutes: 360 },
  { key: 'bluesky', label: 'Bluesky', schedule_minutes: 360 },
  { key: 'hn', label: 'Hacker News', schedule_minutes: 360 },
  { key: 'google_news', label: 'Google News', schedule_minutes: 360 },
];

export const sourceByKey = (key) => SOURCES.find((s) => s.key === key);
