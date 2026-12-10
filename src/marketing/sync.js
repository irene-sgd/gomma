// Scheduled work: for each brand, each active connection with a collector pulls days into D1 and records a
// sync_runs row whether it succeeds or fails. Then the AI summary is written if it is due.
import { allBrandScopes, brandStore, readCatalog } from './store.js';
import { addDays, dayStart, localDate } from './time.js';
import { SIGNALS_RUN } from './report.js';
import { summarizeBrand } from './summary.js';
import * as webAnalytics from './sources/cloudflare-web-analytics.js';
import * as quoteRequests from './sources/quote-requests.js';
import * as searchConsole from './sources/search-console.js';
import * as finance from './sources/finance.js';
import { detectSignals, explainSignals } from './signals.js';
import { makeListeningCollector } from './listening/collect.js';
import { collectTopics } from './listening/topics.js';

// Every source in the sources table with a collector here. A collector returns points for the days it was
// given, or { dates, points } when it decides its own dates; the dates it covers are replaced in one go.
export const COLLECTORS = {
  [webAnalytics.SOURCE]: webAnalytics.collect,
  [quoteRequests.SOURCE]: quoteRequests.collect,
  [finance.SOURCE]: finance.collect,
  hacker_news: makeListeningCollector('hacker_news'),
  google_news: makeListeningCollector('google_news'),
  bluesky: makeListeningCollector('bluesky'),
  rss: makeListeningCollector('rss'),
  topic_trends: collectTopics,
  [searchConsole.SOURCE]: searchConsole.collect,
};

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
      // The whole history window, for sources cheap enough to re-read in full every run.
      const dates = lastDaysFrom(today, historyDays);
      const window = { dates, startsAt: dayStart(scope.timezone, dates[0]) };
      const out = await collect({ env, store, connection, timeZone: scope.timezone, days, today, window, ranges: catalog.ranges, token, fetchImpl, now: now() });
      const { dates: covered, points } = Array.isArray(out) ? { dates: days, points: out } : out;
      const rows = await store.replacePoints(connection.source, covered, points, now().toISOString());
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
    const store = brandStore(env, scope);
    const clock = deps.now || (() => new Date());
    const runId = await store.startRun(SIGNALS_RUN, clock().toISOString());
    try {
      const found = await detectSignals(store, catalog, deps);
      const explained = await explainSignals(env, store, deps);
      await store.finishRun(runId, { status: 'success', rows: found, finishedAt: clock().toISOString() });
      results.push({ brand: scope.slug, source: SIGNALS_RUN, status: 'success', found, explained });
    } catch (err) {
      console.error('marketing signals', scope.slug, err?.message);
      await store.finishRun(runId, { status: 'error', error: err?.message, finishedAt: clock().toISOString() });
      results.push({ brand: scope.slug, source: SIGNALS_RUN, status: 'error', error: err?.message });
    }
    try {
      const summary = await summarizeBrand(env, store, catalog, deps);
      results.push({ brand: scope.slug, source: 'ai_summary', status: summary });
    } catch (err) {
      console.error('marketing summary', scope.slug, err?.message);
      results.push({ brand: scope.slug, source: 'ai_summary', status: 'error', error: err?.message });
    }
  }
  return results;
}
