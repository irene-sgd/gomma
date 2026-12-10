// Scheduled collection: for each brand, each active connection with a collector, pull recent days into D1
// and record a sync_runs row whether it succeeds or fails.
import { allBrandScopes, brandStore } from './store.js';
import { lastDays } from './time.js';
import * as webAnalytics from './sources/cloudflare-web-analytics.js';

export const COLLECTORS = { [webAnalytics.SOURCE]: webAnalytics.collect };

// Re-pull 3 days every run to pick up late data. Backfill 31 days until the first success,
// so the 30 day range is complete from day one.
export const RECENT_DAYS = 3;
export const BACKFILL_DAYS = 31;

export async function syncBrand(env, scope, { now = () => new Date(), fetchImpl = fetch, collectors = COLLECTORS } = {}) {
  const store = brandStore(env, scope);
  const results = [];
  for (const connection of await store.connections()) {
    const collect = collectors[connection.source];
    if (!collect) continue;
    const runId = await store.startRun(connection.source, now().toISOString());
    try {
      const backfill = !(await store.lastSuccess(connection.source));
      const days = lastDays(scope.timezone, backfill ? BACKFILL_DAYS : RECENT_DAYS, now());
      const token = connection.secret_ref ? env[connection.secret_ref] : undefined;
      const points = await collect({ connection, timeZone: scope.timezone, days, token, fetchImpl });
      const rows = await store.replacePoints(connection.source, days[0], days.at(-1), points, now().toISOString());
      await store.finishRun(runId, { status: 'success', rows, finishedAt: now().toISOString() });
      results.push({ brand: scope.slug, source: connection.source, status: 'success', rows });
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
  const results = [];
  for (const scope of await allBrandScopes(env)) results.push(...(await syncBrand(env, scope, deps)));
  return results;
}
