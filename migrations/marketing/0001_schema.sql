-- Marketing engine schema. Configuration (brands, connections) and facts (metric_points, sync_runs).
-- No secret values live here: connections.secret_ref names a Worker secret.

CREATE TABLE brands (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  -- IANA zone that defines the brand's days, so daily figures match the owner's calendar.
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE connections (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  source TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  secret_ref TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (brand_id, source)
);

-- dimension and dimension_value are '' for a total, never NULL, so the unique key holds.
CREATE TABLE metric_points (
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  source TEXT NOT NULL,
  metric TEXT NOT NULL,
  dimension TEXT NOT NULL DEFAULT '',
  dimension_value TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  value REAL NOT NULL,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (brand_id, source, metric, dimension, dimension_value, date)
) WITHOUT ROWID;

CREATE INDEX metric_points_by_date ON metric_points (brand_id, source, date);

CREATE TABLE sync_runs (
  id INTEGER PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'error')),
  rows INTEGER NOT NULL DEFAULT 0,
  error TEXT
);

CREATE INDEX sync_runs_latest ON sync_runs (brand_id, source, status, finished_at);
