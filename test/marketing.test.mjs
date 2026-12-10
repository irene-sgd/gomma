import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { handleMarketing, sourceStatuses } from '../src/marketing/api.js';
import { SOURCES } from '../src/marketing/sources.js';
import { buildQuery, buildVariables, collect, CollectorError, parseResponse, parseWindowResponse } from '../src/marketing/sources/cloudflare-web-analytics.js';
import { brandScope, brandStore, MarketingDataError } from '../src/marketing/store.js';
import { runMarketingSync } from '../src/marketing/sync.js';
import { dayStart, lastDays, localDate } from '../src/marketing/time.js';
import { d1 } from './d1-sqlite.mjs';

const MIGRATIONS = new URL('../migrations/marketing', import.meta.url).pathname;
const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/cf-web-analytics.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-09T10:00:00Z'); // 17:00 in Bangkok, Dec 9
const BYPASS = { FINANCE_DEV_BYPASS: 'true' };

const fixtureFetch = () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.Authorization, body });
    const reply = body.query.includes('w30:') ? FIXTURE.windowResponse : FIXTURE.daysResponse;
    return new Response(JSON.stringify(reply), { status: 200 });
  };
  return { calls, fetchImpl };
};

// Recorded days, so the collector sees the fixture's days whatever the backfill length.
const fixtureCollector = (fetchImpl) => ({
  cloudflare_web_analytics: (args) => collect({ ...args, days: FIXTURE.days, fetchImpl }),
});

const setup = () => {
  const db = d1(MIGRATIONS);
  const env = { ...BYPASS, MARKETING_DB: db, CF_ANALYTICS_API_TOKEN: 'test-token' };
  return { db, env };
};

const addBrand = (db, slug) => {
  db.raw.prepare("INSERT INTO brands (slug, name, timezone) VALUES (?, ?, 'Asia/Bangkok')").run(slug, slug);
  return db.raw.prepare('SELECT id FROM brands WHERE slug = ?').get(slug).id;
};

const api = (env, query, deps = {}) =>
  handleMarketing(new Request(`http://localhost/api/marketing?${query}`), env, { now: () => NOW, ...deps });

test('brand days follow the brand time zone', () => {
  assert.equal(localDate('Asia/Bangkok', new Date('2026-12-09T17:30:00Z')), '2026-12-10');
  assert.equal(dayStart('Asia/Bangkok', '2026-12-10').toISOString(), '2026-12-09T17:00:00.000Z');
  assert.equal(dayStart('UTC', '2026-12-10').toISOString(), '2026-12-10T00:00:00.000Z');
  assert.deepEqual(lastDays('Asia/Bangkok', 3, NOW), ['2026-12-07', '2026-12-08', '2026-12-09']);
});

test('collector query asks for one aggregate, top paths and top referrers per brand day, limited to the host', () => {
  const q = buildQuery(['2026-12-08', '2026-12-09']);
  for (const alias of ['t0:', 'p0:', 'r0:', 't1:', 'p1:', 'r1:']) assert.ok(q.includes(alias), alias);
  const v = buildVariables({ accountTag: 'acc', siteTag: 'site', host: 'gomma.cc' }, 'Asia/Bangkok', ['2026-12-09']);
  assert.deepEqual(v.d0, { siteTag: 'site', requestHost: 'gomma.cc', datetime_geq: '2026-12-08T17:00:00.000Z', datetime_lt: '2026-12-09T17:00:00.000Z' });
});

test('collector parses the recorded GraphQL response into daily totals, paths and referrers', () => {
  const points = parseResponse(FIXTURE.daysResponse, FIXTURE.days);
  const totals = points.filter((p) => p.dimension === '');
  assert.equal(totals.length, FIXTURE.days.length * 2);
  const day = (metric, date) => totals.find((p) => p.metric === metric && p.date === date).value;
  assert.equal(day('page_views', '2026-12-07'), 257);
  assert.equal(day('visits', '2026-12-07'), 29);
  assert.equal(day('visits', '2026-12-09'), 8);
  const paths = points.filter((p) => p.dimension === 'path');
  assert.ok(paths.length > 0 && paths.every((p) => p.metric === 'page_views' && p.value > 0 && p.dimension_value.startsWith('/')));
  const refs = points.filter((p) => p.dimension === 'referrer');
  assert.ok(refs.every((p) => p.metric === 'visits' && p.value > 0));
  assert.ok(refs.some((p) => p.dimension_value === '(direct)'));
  assert.ok(!refs.some((p) => p.dimension_value === 'gomma.cc'), 'self-referrals carry no visits');
  const windows = parseWindowResponse(FIXTURE.windowResponse, '2026-12-09');
  assert.deepEqual(windows.find((p) => p.metric === 'page_views' && p.dimension_value === '30d').value, 750);
});

test('a day with no page loads is a zero, not a gap', () => {
  const empty = { data: { viewer: { accounts: [{ t0: [], p0: [], r0: [] }] } } };
  const points = parseResponse(empty, ['2026-12-09']);
  assert.deepEqual(points.map((p) => [p.metric, p.value]), [['visits', 0], ['page_views', 0]]);
});

test('collector errors are reported, not parsed as zeros', async () => {
  assert.throws(() => parseResponse({ data: null, errors: [{ message: 'not authorized' }] }, ['2026-12-09']), /not authorized/);
  assert.throws(() => parseResponse({ data: { viewer: { accounts: [] } } }, ['2026-12-09']), CollectorError);
  const connection = { secret_ref: 'CF_ANALYTICS_API_TOKEN', config: { accountTag: 'a', siteTag: 's' } };
  await assert.rejects(collect({ connection, timeZone: 'UTC', days: ['2026-12-09'], token: undefined }), /CF_ANALYTICS_API_TOKEN is not set/);
  await assert.rejects(
    collect({ connection, timeZone: 'UTC', days: ['2026-12-09'], token: 't', fetchImpl: async () => new Response('', { status: 403 }) }),
    /HTTP 403/,
  );
});

test('sync writes points and a success run; the token is sent as a bearer header only', async () => {
  const { db, env } = setup();
  const { calls, fetchImpl } = fixtureFetch();
  const results = await runMarketingSync(env, { now: () => NOW, collectors: fixtureCollector(fetchImpl) });
  assert.deepEqual(results.map((r) => r.status), ['success']);
  assert.ok(calls.every((c) => c.auth === 'Bearer test-token' && !JSON.stringify(c.body).includes('test-token')));
  const run = db.raw.prepare('SELECT * FROM sync_runs').get();
  assert.equal(run.status, 'success');
  assert.equal(run.rows, db.raw.prepare('SELECT COUNT(*) AS n FROM metric_points').get().n);
  assert.ok(run.finished_at);
});

test('re-syncing the same days upserts: same rows, no duplicates, newer synced_at', async () => {
  const { db, env } = setup();
  const { fetchImpl } = fixtureFetch();
  let clock = NOW;
  const deps = { now: () => clock, collectors: fixtureCollector(fetchImpl) };
  await runMarketingSync(env, deps);
  const first = db.raw.prepare('SELECT brand_id, source, metric, dimension, dimension_value, date, value FROM metric_points ORDER BY 1,2,3,4,5,6').all();
  clock = new Date(NOW.getTime() + 3_600_000);
  await runMarketingSync(env, deps);
  const second = db.raw.prepare('SELECT brand_id, source, metric, dimension, dimension_value, date, value FROM metric_points ORDER BY 1,2,3,4,5,6').all();
  assert.deepEqual(second, first);
  assert.equal(db.raw.prepare('SELECT COUNT(DISTINCT synced_at) AS n FROM metric_points').get().n, 1);
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM sync_runs WHERE status = 'success'").get().n, 2);
});

test('a point written twice in one sync keeps one row with the later value', async () => {
  const { db, env } = setup();
  const store = brandStore(env, await brandScope(env, 'gomma'));
  const p = { metric: 'visits', dimension: '', dimension_value: '', date: '2026-12-09' };
  await store.replacePoints('cloudflare_web_analytics', '2026-12-09', '2026-12-09', [{ ...p, value: 1 }, { ...p, value: 2 }], 't');
  assert.deepEqual(db.raw.prepare('SELECT value FROM metric_points').all().map((r) => r.value), [2]);
});

test('the first sync backfills 31 days, later syncs pull the last 3', async () => {
  const { env } = setup();
  const seen = [];
  const collectors = { cloudflare_web_analytics: async ({ days }) => { seen.push(days.length); return []; } };
  await runMarketingSync(env, { now: () => NOW, collectors });
  await runMarketingSync(env, { now: () => NOW, collectors });
  assert.deepEqual(seen, [31, 3]);
});

test('a failed sync records an error run and leaves earlier points alone', async () => {
  const { db, env } = setup();
  const { fetchImpl } = fixtureFetch();
  await runMarketingSync(env, { now: () => NOW, collectors: fixtureCollector(fetchImpl) });
  const before = db.raw.prepare('SELECT COUNT(*) AS n FROM metric_points').get().n;
  const failing = { cloudflare_web_analytics: async () => { throw new CollectorError('Analytics API returned HTTP 401'); } };
  const results = await runMarketingSync(env, { now: () => NOW, collectors: failing });
  assert.equal(results[0].status, 'error');
  const run = db.raw.prepare('SELECT * FROM sync_runs ORDER BY id DESC').get();
  assert.equal(run.status, 'error');
  assert.match(run.error, /401/);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM metric_points').get().n, before);
});

test('brand isolation: one brand cannot read or overwrite another brand\'s rows', async () => {
  const { db, env } = setup();
  const otherId = addBrand(db, 'other');
  db.raw.prepare("INSERT INTO metric_points VALUES (?, 'cloudflare_web_analytics', 'visits', '', '', '2026-12-09', 999, '2026-12-09T09:00:00Z')").run(otherId);
  db.raw.prepare("INSERT INTO sync_runs (brand_id, source, started_at, finished_at, status) VALUES (?, 'cloudflare_web_analytics', 'x', '2026-12-09T09:30:00Z', 'success')").run(otherId);

  const gomma = await brandScope(env, 'gomma');
  const store = brandStore(env, gomma);
  const rows = await store.points({ from: '2026-12-01', to: '2026-12-31', metrics: ['visits', 'page_views'] });
  assert.equal(rows.length, 0);
  assert.equal(await store.lastSuccess('cloudflare_web_analytics'), null);
  assert.deepEqual(await store.runSummary(), {});

  // Gomma's sync over the same dates leaves the other brand's row untouched.
  const { fetchImpl } = fixtureFetch();
  await runMarketingSync(env, { now: () => NOW, collectors: fixtureCollector(fetchImpl) });
  assert.equal(db.raw.prepare('SELECT value FROM metric_points WHERE brand_id = ?').get(otherId).value, 999);

  // The other brand has no connection, so the API shows its data but every source as not connected.
  const res = await api(env, 'brand=other&range=7d');
  const body = await res.json();
  assert.equal(body.kpis.visits.value, 999);
  assert.ok(body.sources.every((s) => s.status === 'not_connected'));
  const gommaBody = await (await api(env, 'brand=gomma&range=7d')).json();
  assert.notEqual(gommaBody.kpis.visits.value, 999);
});

test('the store refuses to run without a brand scope, and every brand query binds brand_id', async () => {
  const { db, env } = setup();
  assert.throws(() => brandStore(env, null), MarketingDataError);
  assert.throws(() => brandStore(env, { slug: 'gomma' }), MarketingDataError);
  assert.equal(await brandScope(env, "gomma' OR 1=1 --"), null);
  const store = brandStore(env, await brandScope(env, 'gomma'));
  db.queries.length = 0;
  await store.connections();
  await store.points({ from: '2026-12-01', to: '2026-12-09', metrics: ['visits'] });
  await store.runSummary();
  await store.lastSuccess('x');
  const id = await store.startRun('x', 't');
  await store.finishRun(id, { status: 'success', finishedAt: 't' });
  await store.replacePoints('x', '2026-12-01', '2026-12-02', [], 't');
  const touching = db.queries.filter((q) => /metric_points|sync_runs|connections/.test(q));
  assert.ok(touching.length >= 7);
  assert.ok(touching.every((q) => /brand_id = \?1|VALUES \(\?1|SELECT \?1/.test(q)), touching.join('\n'));
});

test('API: figures carry value, source and synced_at; the 30 day total matches the range aggregate', async () => {
  const { env } = setup();
  const { fetchImpl } = fixtureFetch();
  await runMarketingSync(env, { now: () => NOW, collectors: fixtureCollector(fetchImpl) });
  const res = await api(env, 'brand=gomma&range=30d');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.has_data, true);
  assert.deepEqual(body.kpis.page_views, { value: 750, source: 'cloudflare_web_analytics', synced_at: NOW.toISOString() });
  assert.equal(body.kpis.visits.value, 170);
  assert.equal(body.daily.length, 30);
  assert.equal(body.daily.at(-1).date, '2026-12-09');
  assert.equal(body.daily.at(-1).visits.value, 8);
  assert.equal(body.daily[0].visits, null, 'days outside the synced data are null, not zero');
  assert.ok(body.top_pages.length > 0 && body.top_pages.every((r) => r.path && r.page_views.source === 'cloudflare_web_analytics' && r.page_views.synced_at));
  assert.ok(body.top_referrers.every((r) => r.referrer && r.visits.synced_at));
  const web = body.sources.find((s) => s.source === 'cloudflare_web_analytics');
  assert.equal(web.status, 'connected');
  assert.equal(web.synced_at, NOW.toISOString());
});

test('API: every planned source is listed, not connected without a connection', async () => {
  const { env } = setup();
  const body = await (await api(env, 'brand=gomma&range=7d')).json();
  assert.deepEqual(body.sources.map((s) => s.source), SOURCES.map((s) => s.key));
  for (const key of ['search_console', 'meta', 'x', 'bluesky', 'hn', 'google_news']) {
    assert.equal(body.sources.find((s) => s.source === key).status, 'not_connected', key);
  }
});

test('API: no data says so, with no numbers', async () => {
  const { env } = setup();
  const body = await (await api(env, 'brand=gomma&range=7d')).json();
  assert.equal(body.has_data, false);
  assert.deepEqual(body.kpis, { visits: null, page_views: null });
  assert.ok(body.daily.every((d) => d.visits === null && d.page_views === null));
  assert.deepEqual(body.top_pages, []);
  assert.deepEqual(body.top_referrers, []);
  // A connection that has never synced is stale, not connected.
  assert.equal(body.sources.find((s) => s.source === 'cloudflare_web_analytics').status, 'stale');
});

test('stale after twice the schedule without a successful sync', () => {
  const connections = [{ source: 'cloudflare_web_analytics' }];
  const at = (minutesAgo) => ({ cloudflare_web_analytics: { last_success: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(), last_status: 'success' } });
  const status = (runs) => sourceStatuses(connections, runs, NOW).find((s) => s.source === 'cloudflare_web_analytics').status;
  assert.equal(status(at(119)), 'connected');
  assert.equal(status(at(121)), 'stale');
  assert.equal(status({}), 'stale');
  const failing = { cloudflare_web_analytics: { ...at(200).cloudflare_web_analytics, last_status: 'error', last_error: 'HTTP 401' } };
  const s = sourceStatuses(connections, failing, NOW).find((x) => x.source === 'cloudflare_web_analytics');
  assert.equal(s.status, 'stale');
  assert.equal(s.last_error, 'HTTP 401');
});

test('API refuses requests without Cloudflare Access', async () => {
  const { db } = setup();
  const env = { MARKETING_DB: db, CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', CF_ACCESS_AUD: 'aud' };
  const noToken = await handleMarketing(new Request('https://dashboard.gomma.cc/api/marketing?brand=gomma'), env);
  assert.equal(noToken.status, 401);
  const forged = await handleMarketing(
    new Request('https://dashboard.gomma.cc/api/marketing?brand=gomma', { headers: { 'Cf-Access-Jwt-Assertion': 'a.b.c' } }),
    env,
  );
  assert.equal(forged.status, 401);
  // The dev bypass only works on localhost.
  const bypassRemote = await handleMarketing(new Request('https://dashboard.gomma.cc/api/marketing?brand=gomma'), { ...env, ...BYPASS });
  assert.equal(bypassRemote.status, 401);
  const unconfigured = await handleMarketing(new Request('https://dashboard.gomma.cc/api/marketing?brand=gomma'), { MARKETING_DB: db });
  assert.equal(unconfigured.status, 503);
  assert.ok(!(await noToken.text()).includes('visits'));
});

test('API rejects unknown brands, ranges and methods', async () => {
  const { env } = setup();
  assert.equal((await api(env, 'brand=nope&range=7d')).status, 404);
  assert.equal((await api(env, 'brand=gomma&range=90d')).status, 400);
  const post = await handleMarketing(new Request('http://localhost/api/marketing?brand=gomma', { method: 'POST' }), env);
  assert.equal(post.status, 405);
});
