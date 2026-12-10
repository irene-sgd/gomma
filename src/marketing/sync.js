// Scheduled collection: for each brand, each active connection with a collector, pull recent days into D1
// and record a sync_runs row whether it succeeds or fails.
import { allBrandScopes, brandStore, readCatalog } from './store.js';
import { addDays, localDate } from './time.js';
import * as webAnalytics from './sources/cloudflare-web-analytics.js';

export const COLLECTORS = { [webAnalytics.SOURCE]: webAnalytics.collect };

// Every run re-pulls the last RECENT_DAYS to pick up late data, and extends history backwards by up to
// BACKFILL_DAYS until it covers the longest report range and the period before it.
export const RECENT_DAYS = 3;
export const BACKFILL_DAYS = 31;

export function daysToSync({ today, oldest, historyDays }) {
  const recent = Array.from({ length: RECENT_DAYS }, (_, i) => addDays(today, i - RECENT_DAYS + 1));
  const start = addDays(today, 1 - historyDays);
  if (!oldest) return lastDaysFrom(today, Math.min(BACKFILL_DAYS, historyDays));
  if (oldest <= start) return recent;
  const older = [];
  for (let d = addDays(oldest, -1); d >= start && older.length < BACKFILL_DAYS; d = addDays(d, -1)) older.unshift(d);
  return [...older, ...recent.filter((d) => !older.includes(d))];
}
const lastDaysFrom = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

export async function syncBrand(env, scope, catalog, { now = () => new Date(), fetchImpl = fetch, collectors = COLLECTORS } = {}) {
  const store = brandStore(env, scope);
  const historyDays = 2 * Math.max(...catalog.ranges.map((r) => r.days)) + 1;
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
  for (const scope of await allBrandScopes(env)) results.push(...(await syncBrand(env, scope, catalog, deps)));
  return results;
}

