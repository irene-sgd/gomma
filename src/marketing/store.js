// The only code that reads or writes MARKETING_DB.
// Brand data is reached through brandStore(db, scope): every statement in it binds the scope's brand_id,
// and it refuses to open without a resolved scope. Cross-brand lookups are limited to the brands table.

export class MarketingDataError extends Error {}

function database(env) {
  const db = env.MARKETING_DB;
  if (!db) throw new MarketingDataError('MARKETING_DB binding is not set');
  return db;
}

const asScope = (row) => (row ? Object.freeze({ brandId: row.id, slug: row.slug, name: row.name, timezone: row.timezone }) : null);

export async function brandScope(env, slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{1,40}$/.test(slug)) return null;
  const row = await database(env).prepare('SELECT id, slug, name, timezone FROM brands WHERE slug = ?1').bind(slug).first();
  return asScope(row);
}

export async function allBrandScopes(env) {
  const { results } = await database(env).prepare('SELECT id, slug, name, timezone FROM brands ORDER BY id').all();
  return results.map(asScope);
}

const UPSERT_POINTS = `INSERT INTO metric_points (brand_id, source, metric, dimension, dimension_value, date, value, synced_at)
SELECT ?1, ?2, json_extract(value, '$.metric'), json_extract(value, '$.dimension'), json_extract(value, '$.dimension_value'),
  json_extract(value, '$.date'), json_extract(value, '$.value'), ?3
FROM json_each(?4) WHERE true
ON CONFLICT (brand_id, source, metric, dimension, dimension_value, date) DO UPDATE SET value = excluded.value, synced_at = excluded.synced_at`;

export function brandStore(env, scope) {
  if (!scope || !Number.isInteger(scope.brandId)) throw new MarketingDataError('A brand scope is required');
  const db = database(env);
  const b = scope.brandId;

  return {
    scope,

    async connections() {
      const { results } = await db.prepare(
        "SELECT id, source, config_json, secret_ref, status FROM connections WHERE brand_id = ?1 AND status = 'active'",
      ).bind(b).all();
      return results.map((r) => ({ ...r, config: JSON.parse(r.config_json || '{}') }));
    },

    async startRun(source, startedAt) {
      const row = await db.prepare(
        "INSERT INTO sync_runs (brand_id, source, started_at, status) VALUES (?1, ?2, ?3, 'running') RETURNING id",
      ).bind(b, source, startedAt).first();
      return row.id;
    },

    async finishRun(runId, { status, rows = 0, error = null, finishedAt }) {
      await db.prepare(
        'UPDATE sync_runs SET status = ?3, rows = ?4, error = ?5, finished_at = ?6 WHERE id = ?2 AND brand_id = ?1',
      ).bind(b, runId, status, rows, error ? String(error).slice(0, 500) : null, finishedAt).run();
    },

    async lastSuccess(source) {
      const row = await db.prepare(
        "SELECT MAX(finished_at) AS at FROM sync_runs WHERE brand_id = ?1 AND source = ?2 AND status = 'success'",
      ).bind(b, source).first();
      return row?.at ?? null;
    },

    // Latest finished run and latest success per source.
    async runSummary() {
      const { results } = await db.prepare(
        `SELECT source,
           MAX(CASE WHEN status = 'success' THEN finished_at END) AS last_success,
           (SELECT r2.status FROM sync_runs r2 WHERE r2.brand_id = ?1 AND r2.source = r.source AND r2.finished_at IS NOT NULL ORDER BY r2.finished_at DESC LIMIT 1) AS last_status,
           (SELECT r2.error FROM sync_runs r2 WHERE r2.brand_id = ?1 AND r2.source = r.source AND r2.finished_at IS NOT NULL ORDER BY r2.finished_at DESC LIMIT 1) AS last_error
         FROM sync_runs r WHERE brand_id = ?1 GROUP BY source`,
      ).bind(b).all();
      return Object.fromEntries(results.map((r) => [r.source, r]));
    },

    // Replaces the brand's points for one source over [from, to] in one transaction, so a re-sync
    // upserts the same keys and a path that left the top list does not linger.
    async replacePoints(source, from, to, points, syncedAt) {
      await db.batch([
        db.prepare('DELETE FROM metric_points WHERE brand_id = ?1 AND source = ?2 AND date >= ?3 AND date <= ?4').bind(b, source, from, to),
        db.prepare(UPSERT_POINTS).bind(b, source, syncedAt, JSON.stringify(points)),
      ]);
      return points.length;
    },

    async points({ from, to, metrics }) {
      const list = JSON.stringify(metrics);
      const { results } = await db.prepare(
        `SELECT source, metric, dimension, dimension_value, date, value, synced_at FROM metric_points
         WHERE brand_id = ?1 AND date >= ?2 AND date <= ?3 AND metric IN (SELECT value FROM json_each(?4))
         ORDER BY date`,
      ).bind(b, from, to, list).all();
      return results;
    },
  };
}
