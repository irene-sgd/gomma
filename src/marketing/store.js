// The only code that reads or writes MARKETING_DB.
// Brand data is reached through brandStore(env, scope): every statement in it binds the scope's brand_id
// as ?1, and it refuses to open without a resolved scope. Outside it, only shared configuration
// (sources, report ranges, channel rules) and brand lookups are read.

export class MarketingDataError extends Error {}

function database(env) {
  const db = env.MARKETING_DB;
  if (!db) throw new MarketingDataError('MARKETING_DB binding is not set');
  return db;
}

const BRAND_COLUMNS = 'id, slug, name, timezone, domain';
const asScope = (row) =>
  row ? Object.freeze({ brandId: row.id, slug: row.slug, name: row.name, timezone: row.timezone, domain: row.domain ?? null }) : null;

export async function brandScope(env, slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{1,40}$/.test(slug)) return null;
  return asScope(await database(env).prepare(`SELECT ${BRAND_COLUMNS} FROM brands WHERE slug = ?1`).bind(slug).first());
}

export async function brandScopeForHost(env, host) {
  if (typeof host !== 'string' || !host) return null;
  const bare = host.toLowerCase().replace(/^www\./, '');
  return asScope(await database(env).prepare(`SELECT ${BRAND_COLUMNS} FROM brands WHERE domain = ?1`).bind(bare).first());
}

export async function allBrandScopes(env) {
  const { results } = await database(env).prepare(`SELECT ${BRAND_COLUMNS} FROM brands ORDER BY id`).all();
  return results.map(asScope);
}

// Shared configuration, the same for every brand.
export async function readCatalog(env) {
  const db = database(env);
  const [sources, ranges, channels, channelRules] = await db.batch([
    db.prepare('SELECT key, label, schedule_minutes FROM sources ORDER BY sort_order, key'),
    db.prepare('SELECT key, label, days, bucket FROM report_ranges ORDER BY sort_order, days'),
    db.prepare('SELECT key, label FROM channels ORDER BY sort_order, key'),
    db.prepare('SELECT channel_key, match_type, pattern, priority FROM channel_rules ORDER BY priority DESC, id'),
  ]);
  return { sources: sources.results, ranges: ranges.results, channels: channels.results, channelRules: channelRules.results };
}

const UPSERT_POINTS = `INSERT INTO metric_points (brand_id, source, metric, dimension, dimension_value, dimension_value2, date, value, synced_at)
SELECT ?1, ?2, json_extract(value, '$.metric'), json_extract(value, '$.dimension'), json_extract(value, '$.dimension_value'),
  coalesce(json_extract(value, '$.dimension_value2'), ''), json_extract(value, '$.date'), json_extract(value, '$.value'), ?3
FROM json_each(?4) WHERE true
ON CONFLICT (brand_id, source, metric, dimension, dimension_value, dimension_value2, date)
DO UPDATE SET value = excluded.value, synced_at = excluded.synced_at`;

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

    // The oldest brand day with a stored daily total for this source.
    async oldestDay(source) {
      const row = await db.prepare(
        "SELECT MIN(date) AS day FROM metric_points WHERE brand_id = ?1 AND source = ?2 AND metric = 'visits' AND dimension = ''",
      ).bind(b, source).first();
      return row?.day ?? null;
    },

    // Latest success, and the status and error of the latest finished run, per source.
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

    // Replaces the brand's points for one source on the given days in one transaction, so a re-sync
    // upserts the same keys and a path that left the top list does not linger.
    async replacePoints(source, dates, points, syncedAt) {
      await db.batch([
        db.prepare('DELETE FROM metric_points WHERE brand_id = ?1 AND source = ?2 AND date IN (SELECT value FROM json_each(?3))').bind(b, source, JSON.stringify(dates)),
        db.prepare(UPSERT_POINTS).bind(b, source, syncedAt, JSON.stringify(points)),
      ]);
      return points.length;
    },

    async points({ from, to }) {
      const { results } = await db.prepare(
        `SELECT source, metric, dimension, dimension_value, dimension_value2, date, value, synced_at FROM metric_points
         WHERE brand_id = ?1 AND date >= ?2 AND date <= ?3 ORDER BY date`,
      ).bind(b, from, to).all();
      return results;
    },

    async pageRules() {
      const { results } = await db.prepare(
        `SELECT g.slug, g.name, g.sort_order, r.match_type, r.pattern, r.priority
         FROM page_rules r JOIN page_groups g ON g.id = r.group_id AND g.brand_id = ?1
         WHERE r.brand_id = ?1 ORDER BY r.priority DESC, length(r.pattern) DESC, r.id`,
      ).bind(b).all();
      return results;
    },

    async funnels() {
      const { results } = await db.prepare(
        `SELECT f.slug, f.name, s.position, s.label, s.kind, s.match_type, s.pattern, s.event_name
         FROM funnels f JOIN funnel_steps s ON s.funnel_id = f.id
         WHERE f.brand_id = ?1 ORDER BY f.id, s.position`,
      ).bind(b).all();
      const out = new Map();
      for (const r of results) {
        if (!out.has(r.slug)) out.set(r.slug, { slug: r.slug, name: r.name, steps: [] });
        out.get(r.slug).steps.push({ position: r.position, label: r.label, kind: r.kind, match_type: r.match_type, pattern: r.pattern, event_name: r.event_name });
      }
      return [...out.values()];
    },

    async recordEvent(name, date, occurredAt) {
      await db.prepare('INSERT INTO events (brand_id, name, date, occurred_at) VALUES (?1, ?2, ?3, ?4)').bind(b, name, date, occurredAt).run();
    },

    // Event counts per name and day.
    async eventCounts({ from, to }) {
      const { results } = await db.prepare(
        `SELECT name, date, COUNT(*) AS n, MAX(occurred_at) AS last_at FROM events
         WHERE brand_id = ?1 AND date >= ?2 AND date <= ?3 GROUP BY name, date ORDER BY date`,
      ).bind(b, from, to).all();
      return results;
    },

    async notes({ from, to }) {
      const { results } = await db.prepare(
        'SELECT id, date, text, created_at FROM notes WHERE brand_id = ?1 AND date >= ?2 AND date <= ?3 ORDER BY date, id',
      ).bind(b, from, to).all();
      return results;
    },

    async addNote(date, text) {
      return db.prepare('INSERT INTO notes (brand_id, date, text) VALUES (?1, ?2, ?3) RETURNING id, date, text, created_at').bind(b, date, text).first();
    },

    async deleteNote(id) {
      const r = await db.prepare('DELETE FROM notes WHERE brand_id = ?1 AND id = ?2').bind(b, id).run();
      return (r.meta?.changes ?? 0) > 0;
    },
  };
}
