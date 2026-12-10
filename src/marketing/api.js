// GET /api/marketing?brand=<slug>&range=<report_ranges.key>, behind Cloudflare Access.
// Figures come only from MARKETING_DB. Each carries { value, source, synced_at }; no data means null, never a guess.
import { verifyAccess } from '../finance/access.js';
import { buildReport, periodsFor } from './report.js';
import { brandScope, brandStore, readCatalog } from './store.js';
import { decideSignal, VERDICTS } from './signals.js';

// Open signals and done ones with their outcome, at most this many on the page.
const FEED_LIMIT = 20;

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });

// POST /api/marketing/signals?brand=<slug> { id, verdict: 'done' | 'not_useful' }, behind Cloudflare Access.
export async function handleSignalVerdict(request, env, deps = {}) {
  if (request.method !== 'POST') return reply({ error: 'method' }, 405);
  const access = await verifyAccess(request, env, deps);
  if (!access.ok) return reply({ error: 'unauthorized' }, access.status);
  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ error: 'invalid_json' }, 400);
  }
  if (!Number.isInteger(body?.id) || !VERDICTS.includes(body?.verdict)) return reply({ error: 'validation', allowed: VERDICTS }, 400);
  try {
    const scope = await brandScope(env, new URL(request.url).searchParams.get('brand') || '');
    if (!scope) return reply({ error: 'brand' }, 404);
    const now = (deps.now || (() => new Date()))();
    const signal = await decideSignal(brandStore(env, scope), body.id, body.verdict, now);
    if (!signal) return reply({ error: 'not_open' }, 409);
    return reply({ ok: true, id: signal.id, status: body.verdict });
  } catch (err) {
    console.error('marketing verdict', err?.message);
    return reply({ error: 'unavailable' }, 502);
  }
}

export async function handleMarketing(request, env, deps = {}) {
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);
  const access = await verifyAccess(request, env, deps);
  if (!access.ok) return reply({ error: 'unauthorized' }, access.status);

  const url = new URL(request.url);
  try {
    const catalog = await readCatalog(env);
    const key = url.searchParams.get('range') || catalog.ranges[0]?.key;
    const range = catalog.ranges.find((r) => r.key === key);
    if (!range) return reply({ error: 'range', allowed: catalog.ranges.map((r) => r.key) }, 400);
    const scope = await brandScope(env, url.searchParams.get('brand') || '');
    if (!scope) return reply({ error: 'brand' }, 404);
    const store = brandStore(env, scope);
    const now = (deps.now || (() => new Date()))();
    const p = periodsFor(range, scope.timezone, now);
    const [connections, runs, points, summary, signals] = await Promise.all([
      store.connections(),
      store.runSummary(),
      store.points({ from: p.prevFrom, to: p.to, metrics: ['visits', 'page_views', 'quote_requests', 'mentions', 'search_impressions'] }),
      store.latestSummary(),
      store.signalFeed(FEED_LIMIT),
    ]);
    return reply(buildReport({ scope, range, catalog, connections, runs, points, summary, signals, now }));
  } catch (err) {
    console.error('marketing', err?.message);
    return reply({ error: 'unavailable' }, 502);
  }
}
