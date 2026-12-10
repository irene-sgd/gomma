// GET /api/marketing?brand=<slug>&range=<report_ranges.key>, behind Cloudflare Access.
// Figures come only from MARKETING_DB. Each carries { value, source, synced_at }; no data means null, never a guess.
import { verifyAccess } from '../finance/access.js';
import { buildReport, periodsFor } from './report.js';
import { brandScope, brandStore, readCatalog } from './store.js';

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });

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
    const [connections, runs, points, summary] = await Promise.all([
      store.connections(),
      store.runSummary(),
      store.points({ from: p.prevFrom, to: p.to, metrics: ['visits', 'page_views'] }),
      store.latestSummary(),
    ]);
    return reply(buildReport({ scope, range, catalog, connections, runs, points, summary, now }));
  } catch (err) {
    console.error('marketing', err?.message);
    return reply({ error: 'unavailable' }, 502);
  }
}
