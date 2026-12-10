// Scheduled work: for each brand, each active connection with a collector pulls days into D1 and records a
// sync_runs row whether it succeeds or fails. Then the AI summary is written if it is due.
import { allBrandScopes, brandStore, readCatalog } from './store.js';
import { addDays, localDate } from './time.js';
import { summarizeBrand } from './summary.js';
import * as webAnalytics from './sources/cloudflare-web-analytics.js';

export const COLLECTORS = { [webAnalytics.SOURCE]: webAnalytics.collect };

// Every run re-pulls the last RECENT_DAYS to pick up late data, and extends history backwards by up to
// BACKFILL_DAYS a run until it covers the longest report range and the period before it.
export const RECENT_DAYS = 3;
export const BACKFILL_DAYS = 31;

const lastDaysFrom = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

export function daysToSync({ today, oldest, historyDays }) {
  const recent = lastDaysFrom(today, RECENT_DAYS);
  if (!oldest) return lastDaysFrom(today, Math.min(BACKFILL_DAYS, historyDays));
  const start = addDays(today, 1 - historyDays);
  if (oldest <= start) return recent;
  const older = [];
  for (let d = addDays(oldest, -1); d >= start && older.length < BACKFILL_DAYS; d = addDays(d, -1)) older.unshift(d);
  return [...older, ...recent];
}

export async function syncBrand(env, scope, catalog, { now = () => new Date(), fetchImpl = fetch, collectors = COLLECTORS } = {}) {
  const store = brandStore(env, scope);
  const historyDays = 2 * Math.max(...catalog.ranges.map((r) => r.days));
  const results = [];
  for (const connection of await store.connections()) {
    const collect = collectors[connection.source];
    if (!collect) continue;
    const runId = await store.startRun(connection.source, now().toISOString());
    try {
      const today = localDate(scope.timezone, now());
      const days = daysToSync({ today, oldest: await store.oldestDay(connection.source), historyDays });
      const token = connection.secret_ref ? env[connection.secret_ref] : undefined;
      const points = await collect({ connection, timeZone: scope.timezone, days, today, ranges: catalog.ranges, token, fetchImpl });
      const rows = await store.replacePoints(connection.source, days, points, now().toISOString());
      await store.finishRun(runId, { status: 'success', rows, finishedAt: now().toISOString() });
      results.push({ brand: scope.slug, source: connection.source, status: 'success', rows, days: days.length });
    } catch (err) {
      const error = err?.message || 'Unknown error';
      console.error('marketing sync', scope.slug, connection.source, error);
      await store.finishRun(runId, { status: 'error', error, finishedAt: now().toISOString() });
      results.push({ brand: scope.slug, source: connection.source, status: 'error', error });
    }
  }
  return results;
}

export async function runMarketingSync(env, deps = {}) {
  const catalog = await readCatalog(env);
  const results = [];
  for (const scope of await allBrandScopes(env)) {
    results.push(...(await syncBrand(env, scope, catalog, deps)));
    try {
      const summary = await summarizeBrand(env, brandStore(env, scope), catalog, deps);
      results.push({ brand: scope.slug, source: 'ai_summary', status: summary });
    } catch (err) {
      console.error('marketing summary', scope.slug, err?.message);
      results.push({ brand: scope.slug, source: 'ai_summary', status: 'error', error: err?.message });
    }
  }
  return results;
}
