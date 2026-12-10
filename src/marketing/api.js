// GET /api/marketing?brand=<slug>&range=7d|30d, behind Cloudflare Access.
// Figures come only from MARKETING_DB. Each carries { value, source, synced_at }; no data means null, never a guess.
import { verifyAccess } from '../finance/access.js';
import { SOURCES } from './sources.js';
import { brandScope, brandStore } from './store.js';
import { lastDays } from './time.js';

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });

export const RANGES = { '7d': 7, '30d': 30 };
const TOP_ROWS = 10;

const latest = (a, b) => (!a || (b && b > a) ? b : a);
const figure = (value, source, synced_at) => ({ value, source, synced_at });

export function sourceStatuses(connections, runs, now) {
  const connected = new Set(connections.map((c) => c.source));
  return SOURCES.map((s) => {
    const run = runs[s.key] || {};
    const base = { source: s.key, label: s.label, schedule_minutes: s.schedule_minutes, synced_at: run.last_success ?? null };
    if (!connected.has(s.key)) return { ...base, status: 'not_connected' };
    const fresh = run.last_success && now.getTime() - Date.parse(run.last_success) <= 2 * s.schedule_minutes * 60_000;
    return {
      ...base,
      status: fresh ? 'connected' : 'stale',
      last_error: run.last_status === 'error' ? run.last_error : null,
    };
  });
}

// Sums one total metric over the days, with the latest sync time of the rows used.
function total(points, metric) {
  const rows = points.filter((p) => p.metric === metric && p.dimension === '');
  if (!rows.length) return null;
  return figure(rows.reduce((t, p) => t + p.value, 0), rows[0].source, rows.reduce((at, p) => latest(at, p.synced_at), null));
}

function top(points, metric, dimension, key) {
  const groups = new Map();
  for (const p of points) {
    if (p.metric !== metric || p.dimension !== dimension) continue;
    const g = groups.get(p.dimension_value) || { value: 0, source: p.source, synced_at: null };
    g.value += p.value;
    g.synced_at = latest(g.synced_at, p.synced_at);
    groups.set(p.dimension_value, g);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].value - a[1].value || a[0].localeCompare(b[0]))
    .slice(0, TOP_ROWS)
    .map(([name, g]) => ({ [key]: name, [metric]: figure(g.value, g.source, g.synced_at) }));
}

export function buildMarketingPayload({ scope, range, connections, runs, points, now }) {
  const days = lastDays(scope.timezone, RANGES[range], now);
  const from = days[0];
  const to = days.at(-1);
  const inRange = points.filter((p) => p.date >= from && p.date <= to);
  const daily = inRange.filter((p) => p.dimension === '');

  // Prefer the range aggregate synced for today, which matches the Web Analytics dashboard;
  // otherwise the sum of the daily totals.
  const kpi = (metric) => {
    const w = inRange.find((p) => p.metric === metric && p.dimension === 'window' && p.dimension_value === range && p.date === to);
    return w ? figure(w.value, w.source, w.synced_at) : total(daily, metric);
  };

  const byDate = new Map();
  for (const p of daily) {
    const d = byDate.get(p.date) || { date: p.date, visits: null, page_views: null };
    d[p.metric] = figure(p.value, p.source, p.synced_at);
    byDate.set(p.date, d);
  }

  const visits = kpi('visits');
  const pageViews = kpi('page_views');
  return {
    brand: { slug: scope.slug, name: scope.name, timezone: scope.timezone },
    range,
    from,
    to,
    generated_at: now.toISOString(),
    has_data: daily.length > 0,
    sources: sourceStatuses(connections, runs, now),
    kpis: { visits, page_views: pageViews },
    daily: days.map((date) => byDate.get(date) || { date, visits: null, page_views: null }),
    top_pages: top(inRange, 'page_views', 'path', 'path'),
    top_referrers: top(inRange, 'visits', 'referrer', 'referrer'),
  };
}

export async function handleMarketing(request, env, deps = {}) {
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);
  const access = await verifyAccess(request, env, deps);
  if (!access.ok) return reply({ error: 'unauthorized' }, access.status);

  const url = new URL(request.url);
  const range = url.searchParams.get('range') || '7d';
  if (!RANGES[range]) return reply({ error: 'range', allowed: Object.keys(RANGES) }, 400);
  try {
    const scope = await brandScope(env, url.searchParams.get('brand') || '');
    if (!scope) return reply({ error: 'brand' }, 404);
    const store = brandStore(env, scope);
    const now = (deps.now || (() => new Date()))();
    const days = lastDays(scope.timezone, RANGES[range], now);
    const [connections, runs, points] = await Promise.all([
      store.connections(),
      store.runSummary(),
      store.points({ from: days[0], to: days.at(-1), metrics: ['visits', 'page_views'] }),
    ]);
    return reply(buildMarketingPayload({ scope, range, connections, runs, points, now }));
  } catch (err) {
    console.error('marketing', err?.message);
    return reply({ error: 'unavailable' }, 502);
  }
}

