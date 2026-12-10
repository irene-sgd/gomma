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

// The brand that owns a site, for attributing a quote request by the site that sent it.
export async function brandScopeForDomain(env, domain) {
  if (typeof domain !== 'string' || !domain) return null;
  const row = await database(env).prepare('SELECT id, slug, name, timezone FROM brands WHERE domain = ?1').bind(domain).first();
  return asScope(row);
}

export async function allBrandScopes(env) {
  const { results } = await database(env).prepare('SELECT id, slug, name, timezone FROM brands ORDER BY id').all();
  return results.map(asScope);
}

// Source catalogue and report ranges, shared by every brand.
export async function readCatalog(env) {
  const db = database(env);
  const [sources, ranges] = await db.batch([
    db.prepare('SELECT key, label, schedule_minutes, console_label, console_url FROM sources ORDER BY sort_order, key'),
    db.prepare('SELECT key, label, days FROM report_ranges ORDER BY sort_order, days'),
  ]);
  return { sources: sources.results, ranges: ranges.results };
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

    async oldestDay(source) {
      const row = await db.prepare(
        "SELECT MIN(date) AS day FROM metric_points WHERE brand_id = ?1 AND source = ?2 AND metric = 'visits' AND dimension = ''",
      ).bind(b, source).first();
      return row?.day ?? null;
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

    // Replaces the brand's points for one source on the given days in one transaction, so a re-sync
    // upserts the same keys and a path that left the top list does not linger.
    async replacePoints(source, dates, points, syncedAt) {
      await db.batch([
        db.prepare('DELETE FROM metric_points WHERE brand_id = ?1 AND source = ?2 AND date IN (SELECT value FROM json_each(?3))').bind(b, source, JSON.stringify(dates)),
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

    async summarySettings() {
      return db.prepare(
        'SELECT enabled, model, schedule_minutes, max_tokens, effort, secret_ref, system_prompt, site_context, signal_prompt FROM summary_settings WHERE brand_id = ?1',
      ).bind(b).first();
    },

    async latestSummary() {
      return db.prepare(
        'SELECT generated_at, model, input_hash, data_to, text FROM summaries WHERE brand_id = ?1 ORDER BY generated_at DESC, id DESC LIMIT 1',
      ).bind(b).first();
    },

    async addSummary({ generatedAt, model, inputHash, dataTo, text, inputTokens = null, outputTokens = null }) {
      await db.prepare(
        `INSERT INTO summaries (brand_id, generated_at, model, input_hash, data_to, text, input_tokens, output_tokens)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      ).bind(b, generatedAt, model, inputHash, dataTo, text, inputTokens, outputTokens).run();
    },

    async addQuoteArrival({ date, occurredAt, cameFrom }) {
      await db.prepare('INSERT INTO quote_arrivals (brand_id, date, occurred_at, came_from) VALUES (?1, ?2, ?3, ?4)')
        .bind(b, date, occurredAt, cameFrom).run();
    },

    async quoteArrivals({ from, to }) {
      const { results } = await db.prepare(
        'SELECT date, came_from FROM quote_arrivals WHERE brand_id = ?1 AND date >= ?2 AND date <= ?3',
      ).bind(b, from, to).all();
      return results;
    },

    async listenSettings() {
      return db.prepare('SELECT min_score, lookback_days, max_results FROM listen_settings WHERE brand_id = ?1').bind(b).first();
    },

    async listenTerms() {
      const { results } = await db.prepare('SELECT term, kind, weight FROM listen_terms WHERE brand_id = ?1 AND enabled = 1 ORDER BY id').bind(b).all();
      return results;
    },

    async watchTopics() {
      const { results } = await db.prepare('SELECT label, query, wikipedia FROM watch_topics WHERE brand_id = ?1 AND enabled = 1 ORDER BY id').bind(b).all();
      return results;
    },

    // Kept mentions only. A post already stored (same source id or same URL) is left as it is.
    async saveMentions(source, mentions, foundAt) {
      if (!mentions.length) return 0;
      await db.prepare(
        `INSERT INTO mentions (brand_id, source, external_id, url, title, text, author, published_at, date, found_at, score, matched_json)
         SELECT ?1, ?2, json_extract(value, '$.external_id'), json_extract(value, '$.url'), json_extract(value, '$.title'),
           json_extract(value, '$.text'), json_extract(value, '$.author'), json_extract(value, '$.published_at'),
           json_extract(value, '$.date'), ?3, json_extract(value, '$.score'), json_extract(value, '$.matched')
         FROM json_each(?4) WHERE true ON CONFLICT DO NOTHING`,
      ).bind(b, source, foundAt, JSON.stringify(mentions.map((m) => ({ ...m, matched: JSON.stringify(m.matched) })))).run();
      return mentions.length;
    },

    async mentionCounts(source, from, to) {
      const { results } = await db.prepare(
        'SELECT date, COUNT(*) AS n FROM mentions WHERE brand_id = ?1 AND source = ?2 AND date >= ?3 AND date <= ?4 GROUP BY date',
      ).bind(b, source, from, to).all();
      return Object.fromEntries(results.map((r) => [r.date, r.n]));
    },

    async mentionsSince(date) {
      const { results } = await db.prepare(
        'SELECT source, url, title, text, author, published_at, date, score, matched_json FROM mentions WHERE brand_id = ?1 AND date >= ?2 ORDER BY score DESC, published_at DESC',
      ).bind(b, date).all();
      return results;
    },

    async signalRules() {
      const { results } = await db.prepare('SELECT * FROM signal_rules WHERE brand_id = ?1 AND enabled = 1 ORDER BY id').bind(b).all();
      return results;
    },

    async signalRule(id) {
      return db.prepare('SELECT * FROM signal_rules WHERE brand_id = ?1 AND id = ?2').bind(b, id).first();
    },

    // Opens a signal unless the same rule and subject already has one open, or had one in its last window.
    async openSignal(ruleId, subject, detectedOn, facts, quietSince) {
      const row = await db.prepare(
        `INSERT INTO signals (brand_id, rule_id, subject, detected_on, facts_json)
         SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (
           SELECT 1 FROM signals WHERE brand_id = ?1 AND rule_id = ?2 AND subject = ?3 AND (status = 'open' OR detected_on > ?6))
         RETURNING id`,
      ).bind(b, ruleId, subject, detectedOn, JSON.stringify(facts), quietSince).first();
      return row?.id ?? null;
    },

    async expireSignals(ruleId, detectedBefore) {
      await db.prepare(
        "UPDATE signals SET status = 'expired' WHERE brand_id = ?1 AND rule_id = ?2 AND status = 'open' AND detected_on < ?3",
      ).bind(b, ruleId, detectedBefore).run();
    },

    async signalsAwaitingOutcome() {
      const { results } = await db.prepare(
        "SELECT id, rule_id, subject, decided_at FROM signals WHERE brand_id = ?1 AND status = 'done' AND outcome IS NULL",
      ).bind(b).all();
      return results;
    },

    async setOutcome(id, outcome, facts, at) {
      await db.prepare('UPDATE signals SET outcome = ?3, outcome_json = ?4, outcome_at = ?5 WHERE brand_id = ?1 AND id = ?2')
        .bind(b, id, outcome, JSON.stringify(facts), at).run();
    },

    async unexplainedSignals() {
      const { results } = await db.prepare(
        `SELECT s.id, s.subject, s.detected_on, s.facts_json, r.label, r.kind, r.metric, r.dimension
         FROM signals s JOIN signal_rules r ON r.id = s.rule_id
         WHERE s.brand_id = ?1 AND s.status = 'open' AND s.explanation IS NULL ORDER BY s.id`,
      ).bind(b).all();
      return results;
    },

    async explainSignal(id, explanation, action, model, at) {
      await db.prepare(
        'UPDATE signals SET explanation = ?3, action = ?4, model = ?5, explained_at = ?6 WHERE brand_id = ?1 AND id = ?2',
      ).bind(b, id, explanation, action, model, at).run();
    },

    async decidedSignals(limit) {
      const { results } = await db.prepare(
        `SELECT s.subject, s.action, s.status, s.outcome, s.outcome_json, r.label
         FROM signals s JOIN signal_rules r ON r.id = s.rule_id
         WHERE s.brand_id = ?1 AND s.status IN ('done', 'not_useful') ORDER BY s.decided_at DESC LIMIT ?2`,
      ).bind(b, limit).all();
      return results;
    },

    // Open signals with an explanation, newest first, and recent outcomes of done ones.
    async signalFeed(limit) {
      const { results } = await db.prepare(
        `SELECT s.id, s.subject, s.detected_on, s.facts_json, s.status, s.explanation, s.action, s.decided_at,
                s.outcome, s.outcome_json, r.key AS rule, r.label, r.kind, r.metric, r.dimension
         FROM signals s JOIN signal_rules r ON r.id = s.rule_id
         WHERE s.brand_id = ?1 AND ((s.status = 'open' AND s.explanation IS NOT NULL) OR s.status = 'done')
         ORDER BY CASE s.status WHEN 'open' THEN 0 ELSE 1 END, COALESCE(s.outcome_at, s.decided_at, s.detected_on) DESC, s.id DESC
         LIMIT ?2`,
      ).bind(b, limit).all();
      return results;
    },

    async decideSignal(id, verdict, at) {
      return db.prepare(
        "UPDATE signals SET status = ?3, decided_at = ?4 WHERE brand_id = ?1 AND id = ?2 AND status = 'open' RETURNING id, rule_id",
      ).bind(b, id, verdict, at).first();
    },

    async adjustThreshold(rule, threshold, signalId, at) {
      await db.batch([
        db.prepare('UPDATE signal_rules SET threshold = ?3 WHERE brand_id = ?1 AND id = ?2').bind(b, rule.id, threshold),
        db.prepare(
          'INSERT INTO rule_adjustments (brand_id, rule_id, signal_id, at, old_threshold, new_threshold) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
        ).bind(b, rule.id, signalId, at, rule.threshold, threshold),
      ]);
    },
  };
}
