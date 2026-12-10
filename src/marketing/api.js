// /api/marketing, behind Cloudflare Access.
//   GET    /api/marketing?brand=<slug>&range=<report_ranges.key>
//   POST   /api/marketing/notes   { brand, date, text }
//   DELETE /api/marketing/notes?brand=<slug>&id=<id>
// Figures come only from MARKETING_DB. No data means null, never a guess.
import { verifyAccess } from '../finance/access.js';
import { buildReport, periodsFor } from './report.js';
import { brandScope, brandStore, readCatalog } from './store.js';

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function report(request, env, deps) {
  const url = new URL(request.url);
  const catalog = await readCatalog(env);
  const key = url.searchParams.get('range') || catalog.ranges[0]?.key;
  const range = catalog.ranges.find((r) => r.key === key);
  if (!range) return reply({ error: 'range', allowed: catalog.ranges.map((r) => r.key) }, 400);
  const scope = await brandScope(env, url.searchParams.get('brand') || '');
  if (!scope) return reply({ error: 'brand' }, 404);
  const store = brandStore(env, scope);
  const now = (deps.now || (() => new Date()))();
  const p = periodsFor(range, scope.timezone, now);
  const [connections, runs, points, events, rules, funnels, notes] = await Promise.all([
    store.connections(),
    store.runSummary(),
    store.points({ from: p.prevFrom, to: p.to }),
    store.eventCounts({ from: p.prevFrom, to: p.to }),
    store.pageRules(),
    store.funnels(),
    store.notes({ from: p.from, to: p.to }),
  ]);
  return reply(buildReport({ scope, range, catalog, connections, runs, points, events, rules, funnels, notes, now }));
}

async function notes(request, env) {
  const url = new URL(request.url);
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch { return reply({ error: 'invalid_json' }, 400); }
    const scope = await brandScope(env, body?.brand || '');
    if (!scope) return reply({ error: 'brand' }, 404);
    const text = typeof body.text === 'string' ? body.text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
    const fields = {};
    if (typeof body.date !== 'string' || !DATE.test(body.date) || Number.isNaN(Date.parse(`${body.date}T00:00:00Z`))) fields.date = 'Enter a date as YYYY-MM-DD.';
    if (!text || text.length > 280) fields.text = 'Write a note of 1 to 280 characters.';
    if (Object.keys(fields).length) return reply({ error: 'validation', fields }, 400);
    return reply(await brandStore(env, scope).addNote(body.date, text), 201);
  }
  if (request.method === 'DELETE') {
    const scope = await brandScope(env, url.searchParams.get('brand') || '');
    if (!scope) return reply({ error: 'brand' }, 404);
    const id = Number(url.searchParams.get('id'));
    if (!Number.isInteger(id) || id < 1) return reply({ error: 'id' }, 400);
    return (await brandStore(env, scope).deleteNote(id)) ? reply({ ok: true }) : reply({ error: 'not_found' }, 404);
  }
  return reply({ error: 'method' }, 405);
}

export async function handleMarketing(request, env, deps = {}) {
  const path = new URL(request.url).pathname;
  const isNotes = path === '/api/marketing/notes';
  if (!isNotes && request.method !== 'GET') return reply({ error: 'method' }, 405);
  const access = await verifyAccess(request, env, deps);
  if (!access.ok) return reply({ error: 'unauthorized' }, access.status);
  try {
    return isNotes ? await notes(request, env) : await report(request, env, deps);
  } catch (err) {
    console.error('marketing', err?.message);
    return reply({ error: 'unavailable' }, 502);
  }
}
