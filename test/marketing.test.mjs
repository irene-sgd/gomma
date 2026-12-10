import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { handleMarketing } from '../src/marketing/api.js';
import { recordSiteEvent } from '../src/marketing/events.js';
import { buildReport, sourceStatuses, summarize } from '../src/marketing/report.js';
import { channelForHost, groupForPath } from '../src/marketing/rules.js';
import {
  buildQuery, buildVariables, collect, CollectorError, parseResponse, parseWindowResponse, windowsFor,
} from '../src/marketing/sources/cloudflare-web-analytics.js';
import { brandScope, brandScopeForHost, brandStore, MarketingDataError, readCatalog } from '../src/marketing/store.js';
import { daysToSync, runMarketingSync } from '../src/marketing/sync.js';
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
    const reply = body.query.includes('w0:') ? FIXTURE.windowResponse : FIXTURE.daysResponse;
    return new Response(JSON.stringify(reply), { status: 200 });
  };
  return { calls, fetchImpl };
};

// Collects the recorded days whatever the sync asks for, so tests run on the fixture.
const fixtureCollector = (fetchImpl) => ({
  cloudflare_web_analytics: (args) => collect({ ...args, days: FIXTURE.days, fetchImpl }),
});

const setup = () => {
  const db = d1(MIGRATIONS);
  const env = { ...BYPASS, MARKETING_DB: db, CF_ANALYTICS_API_TOKEN: 'test-token' };
  return { db, env };
};
const synced = async () => {
  const s = setup();
  const { fetchImpl } = fixtureFetch();
  await runMarketingSync(s.env, { now: () => NOW, collectors: fixtureCollector(fetchImpl) });
  return s;
};
const addBrand = (db, slug, domain = null) => {
  db.raw.prepare("INSERT INTO brands (slug, name, timezone, domain) VALUES (?, ?, 'Asia/Bangkok', ?)").run(slug, slug, domain);
  return db.raw.prepare('SELECT id FROM brands WHERE slug = ?').get(slug).id;
};
const api = (env, query, init, deps = {}) =>
  handleMarketing(new Request(`http://localhost/api/marketing${query}`, init), env, { now: () => NOW, ...deps });
const get = async (env, query) => (await api(env, `?${query}`)).json();

test('brand days follow the brand time zone', () => {
  assert.equal(localDate('Asia/Bangkok', new Date('2026-12-09T17:30:00Z')), '2026-12-10');
  assert.equal(dayStart('Asia/Bangkok', '2026-12-10').toISOString(), '2026-12-09T17:00:00.000Z');
  assert.deepEqual(lastDays('Asia/Bangkok', 3, NOW), ['2026-12-07', '2026-12-08', '2026-12-09']);
});

test('configuration lives in the database: sources, ranges, channels, page groups, funnel', async () => {
  const { env } = setup();
  const catalog = await readCatalog(env);
  assert.deepEqual(catalog.ranges.map((r) => [r.key, r.days, r.bucket]), [['7d', 7, 'day'], ['30d', 30, 'day'], ['90d', 90, 'week']]);
  for (const key of ['cloudflare_web_analytics', 'search_console', 'meta', 'x', 'bluesky', 'hn', 'google_news', 'site_events']) {
    assert.ok(catalog.sources.some((s) => s.key === key), key);
  }
  const store = brandStore(env, await brandScope(env, 'gomma'));
  const [funnel] = await store.funnels();
  assert.deepEqual(funnel.steps.map((s) => s.kind), ['visits', 'page_views', 'page_views', 'event']);
  assert.ok((await store.pageRules()).length >= 10);
});

test('page rules: highest priority wins, previews before their case study, a catch-all for the rest', async () => {
  const { env } = setup();
  const rules = await brandStore(env, await brandScope(env, 'gomma')).pageRules();
  assert.equal(groupForPath(rules, '/').slug, 'home');
  assert.equal(groupForPath(rules, '/index.html').slug, 'home');
  assert.equal(groupForPath(rules, '/rodex/index.html').slug, 'rodex');
  assert.equal(groupForPath(rules, '/rodex/preview.html').slug, 'previews');
  assert.equal(groupForPath(rules, '/pricing/').slug, 'pricing');
  assert.equal(groupForPath(rules, '/somewhere-new').slug, 'other');
});

test('channel rules: direct, search, social, and every other host is a referral', async () => {
  const { env } = setup();
  const { channelRules } = await readCatalog(env);
  const ch = (host) => channelForHost(channelRules, host, '(direct)');
  assert.equal(ch('(direct)'), 'direct');
  assert.equal(ch('www.google.co.th'), 'search');
  assert.equal(ch('bing.com'), 'search');
  assert.equal(ch('l.facebook.com'), 'social');
  assert.equal(ch('lnkd.in'), 'social');
  assert.equal(ch('t.co'), 'social');
  assert.equal(ch('notfacebook.com'), 'referral');
  assert.equal(ch('behance.net'), 'social');
  assert.equal(ch('studio-friend.example'), 'referral');
});

test('collector query: five blocks per day with the bot filter and the host', () => {
  const q = buildQuery(['2026-12-08', '2026-12-09']);
  for (const alias of ['t0:', 'p0:', 'l0:', 'c0:', 'v0:', 't1:', 'v1:']) assert.ok(q.includes(alias), alias);
  const v = buildVariables({ accountTag: 'acc', siteTag: 'site', host: 'gomma.cc' }, 'Asia/Bangkok', ['2026-12-09']);
  assert.deepEqual(v.d0, { siteTag: 'site', bot: 0, requestHost: 'gomma.cc', datetime_geq: '2026-12-08T17:00:00.000Z', datetime_lt: '2026-12-09T17:00:00.000Z' });
  const windows = windowsFor([{ key: '7d', days: 7 }], '2026-12-09');
  assert.deepEqual(windows, [{ key: '7d', from: '2026-12-03', to: '2026-12-09' }, { key: '7d_prev', from: '2026-11-26', to: '2026-12-02' }]);
});

test('collector parses the recorded response: totals, entries, landings, countries, devices, windows', () => {
  const points = parseResponse(FIXTURE.daysResponse, FIXTURE.days);
  const day = (metric, date) => points.find((p) => p.metric === metric && p.dimension === '' && p.date === date).value;
  assert.equal(day('page_views', '2026-12-07'), 257);
  assert.equal(day('visits', '2026-12-07'), 29);
  assert.ok(points.some((p) => p.dimension === 'path' && p.metric === 'visits'), 'entries per path');
  const landings = points.filter((p) => p.dimension === 'landing');
  assert.ok(landings.length && landings.every((p) => p.value > 0 && p.dimension_value2.startsWith('/')));
  assert.ok(landings.some((p) => p.dimension_value === '(direct)'));
  assert.ok(points.some((p) => p.dimension === 'country'));
  assert.ok(points.some((p) => p.dimension === 'device'));
  const windows = windowsFor([{ key: '7d', days: 7 }, { key: '30d', days: 30 }, { key: '90d', days: 90 }], '2026-12-09');
  const w = parseWindowResponse(FIXTURE.windowResponse, windows, '2026-12-09');
  assert.equal(w.find((p) => p.metric === 'page_views' && p.dimension_value === '30d').value, 750);
  assert.equal(w.find((p) => p.metric === 'visits' && p.dimension_value === '30d_prev').value, 90);
});

test('a day with no page loads is a zero, not a gap', () => {
  const points = parseResponse({ data: { viewer: { accounts: [{ t0: [] }] } } }, ['2026-12-09']);
  assert.deepEqual(points.map((p) => [p.metric, p.value]), [['visits', 0], ['page_views', 0]]);
});

test('collector errors are reported, not parsed as zeros', async () => {
  assert.throws(() => parseResponse({ data: null, errors: [{ message: 'not authorized' }] }, ['2026-12-09']), /not authorized/);
  assert.throws(() => parseResponse({ data: { viewer: { accounts: [] } } }, ['2026-12-09']), CollectorError);
  const connection = { secret_ref: 'CF_ANALYTICS_API_TOKEN', config: { accountTag: 'a', siteTag: 's' } };
  await assert.rejects(collect({ connection, timeZone: 'UTC', days: ['2026-12-09'], today: '2026-12-09', token: undefined }), /CF_ANALYTICS_API_TOKEN is not set/);
  await assert.rejects(
    collect({ connection, timeZone: 'UTC', days: ['2026-12-09'], today: '2026-12-09', token: 't', fetchImpl: async () => new Response('', { status: 403 }) }),
    /HTTP 403/,
  );
});

test('history: first sync takes 31 days, then extends back 31 days a run until twice the longest range, then 3', () => {
  assert.equal(daysToSync({ today: '2026-12-09', oldest: null, historyDays: 181 }).length, 31);
  const second = daysToSync({ today: '2026-12-09', oldest: '2026-11-09', historyDays: 181 });
  assert.equal(second[0], '2026-10-09');
  assert.ok(second.includes('2026-11-08') && second.includes('2026-12-09') && !second.includes('2026-11-09'));
  assert.deepEqual(daysToSync({ today: '2026-12-09', oldest: '2026-06-01', historyDays: 181 }), ['2026-12-07', '2026-12-08', '2026-12-09']);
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
});

test('re-syncing the same days upserts: same rows, no duplicates, newer synced_at', async () => {
  const { db, env } = setup();
  const { fetchImpl } = fixtureFetch();
  let clock = NOW;
  const deps = { now: () => clock, collectors: fixtureCollector(fetchImpl) };
  const rows = () => db.raw.prepare('SELECT brand_id, source, metric, dimension, dimension_value, dimension_value2, date, value FROM metric_points ORDER BY 1,2,3,4,5,6,7').all();
  await runMarketingSync(env, deps);
  const first = rows();
  clock = new Date(NOW.getTime() + 3_600_000);
  await runMarketingSync(env, deps);
  assert.deepEqual(rows(), first);
  assert.equal(db.raw.prepare('SELECT COUNT(DISTINCT synced_at) AS n FROM metric_points').get().n, 1);
});

test('a point written twice in one sync keeps one row with the later value', async () => {
  const { db, env } = setup();
  const store = brandStore(env, await brandScope(env, 'gomma'));
  const p = { metric: 'visits', dimension: '', dimension_value: '', date: '2026-12-09' };
  await store.replacePoints('cloudflare_web_analytics', ['2026-12-09'], [{ ...p, value: 1 }, { ...p, value: 2 }], 't');
  assert.deepEqual(db.raw.prepare('SELECT value FROM metric_points').all().map((r) => r.value), [2]);
});

test('a failed sync records an error run and leaves earlier points alone', async () => {
  const { db, env } = await synced();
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
  db.raw.prepare("INSERT INTO metric_points (brand_id, source, metric, date, value, synced_at) VALUES (?, 'cloudflare_web_analytics', 'visits', '2026-12-09', 999, '2026-12-09T09:00:00Z')").run(otherId);
  db.raw.prepare("INSERT INTO sync_runs (brand_id, source, started_at, finished_at, status) VALUES (?, 'cloudflare_web_analytics', 'x', '2026-12-09T09:30:00Z', 'success')").run(otherId);
  db.raw.prepare("INSERT INTO events (brand_id, name, date, occurred_at) VALUES (?, 'quote_submitted', '2026-12-09', 'x')").run(otherId);
  db.raw.prepare("INSERT INTO notes (brand_id, date, text) VALUES (?, '2026-12-09', 'other brand note')").run(otherId);

  const store = brandStore(env, await brandScope(env, 'gomma'));
  assert.equal((await store.points({ from: '2026-12-01', to: '2026-12-31' })).length, 0);
  assert.equal((await store.eventCounts({ from: '2026-12-01', to: '2026-12-31' })).length, 0);
  assert.equal((await store.notes({ from: '2026-12-01', to: '2026-12-31' })).length, 0);
  assert.equal(await store.lastSuccess('cloudflare_web_analytics'), null);
  assert.deepEqual(await store.runSummary(), {});
  assert.deepEqual(await store.pageRules().then((r) => r.length > 0), true);
  const otherNote = db.raw.prepare('SELECT id FROM notes WHERE brand_id = ?').get(otherId).id;
  assert.equal(await store.deleteNote(otherNote), false, 'cannot delete another brand\'s note');

  const { fetchImpl } = fixtureFetch();
  await runMarketingSync(env, { now: () => NOW, collectors: fixtureCollector(fetchImpl) });
  assert.equal(db.raw.prepare('SELECT value FROM metric_points WHERE brand_id = ?').get(otherId).value, 999);

  const other = await get(env, 'brand=other&range=7d');
  assert.equal(other.kpis.visits.value, 999);
  assert.ok(other.sources.list.every((s) => s.status === 'not_connected'));
  assert.equal(other.groups.length, 0, 'another brand has no page groups of its own');
  const gomma = await get(env, 'brand=gomma&range=7d');
  assert.notEqual(gomma.kpis.visits.value, 999);
  assert.equal(gomma.kpis.quotes.value, 0);
});

test('the store refuses to run without a brand scope, and every brand query binds brand_id', async () => {
  const { db, env } = setup();
  assert.throws(() => brandStore(env, null), MarketingDataError);
  assert.throws(() => brandStore(env, { slug: 'gomma' }), MarketingDataError);
  assert.equal(await brandScope(env, "gomma' OR 1=1 --"), null);
  const store = brandStore(env, await brandScope(env, 'gomma'));
  db.queries.length = 0;
  const range = { from: '2026-12-01', to: '2026-12-09' };
  await store.connections();
  await store.points(range);
  await store.runSummary();
  await store.lastSuccess('x');
  await store.oldestDay('x');
  await store.pageRules();
  await store.funnels();
  await store.eventCounts(range);
  await store.notes(range);
  const note = await store.addNote('2026-12-09', 'n');
  await store.deleteNote(note.id);
  await store.recordEvent('x', '2026-12-09', 't');
  const id = await store.startRun('x', 't');
  await store.finishRun(id, { status: 'success', finishedAt: 't' });
  await store.replacePoints('x', ['2026-12-01'], [], 't');
  assert.ok(db.queries.length >= 15);
  assert.ok(db.queries.every((q) => /brand_id = \?1|VALUES \(\?1|SELECT \?1/.test(q)), db.queries.join('\n'));
});

test('quote form events are attributed by the site that sent them, and never break the request', async () => {
  const { db, env } = setup();
  const req = (origin) => new Request('https://dashboard.gomma.cc/api/intake', { method: 'POST', headers: origin ? { Origin: origin } : {} });
  assert.equal(await recordSiteEvent(env, req('https://gomma.cc'), 'quote_submitted', NOW), true);
  assert.equal(await recordSiteEvent(env, req('https://www.gomma.cc'), 'quote_submitted', NOW), true);
  assert.equal(await recordSiteEvent(env, req('https://elsewhere.example'), 'quote_submitted', NOW), false);
  assert.equal(await recordSiteEvent(env, req(null), 'quote_submitted', NOW), false);
  assert.equal(await recordSiteEvent({}, req('https://gomma.cc'), 'quote_submitted', NOW), false);
  assert.equal(await recordSiteEvent({ MARKETING_DB: { prepare() { throw new Error('down'); } } }, req('https://gomma.cc'), 'quote_submitted', NOW), false);
  assert.deepEqual(db.raw.prepare('SELECT name, date FROM events').all().map((r) => [r.name, r.date]), [['quote_submitted', '2026-12-09'], ['quote_submitted', '2026-12-09']]);
  assert.equal((await brandScopeForHost(env, 'GOMMA.CC')).slug, 'gomma');
});

test('report: KPIs carry value, source, synced_at and the change on the previous period', async () => {
  const { env } = await synced();
  const r = await get(env, 'brand=gomma&range=30d');
  assert.equal(r.has_data, true);
  assert.deepEqual(r.kpis.page_views, { value: 750, source: 'cloudflare_web_analytics', synced_at: NOW.toISOString(), previous: 130, change: 620 });
  assert.equal(r.kpis.visits.value, 170);
  assert.equal(r.kpis.visits.change, 80);
  assert.equal(r.previous.complete, false, 'only three days of daily history in the fixture');
  assert.equal(r.trend.length, 30);
  assert.equal(r.trend.at(-1).visits, 8);
  assert.equal(r.trend[0].visits, null, 'days without data are null, not zero');
  assert.ok(r.trend.every((b) => b.prev_visits === null), 'no previous line without full previous data');
});

test('report: page groups roll pages up by rule, with entries and page views', async () => {
  const { env } = await synced();
  const r = await get(env, 'brand=gomma&range=7d');
  const home = r.groups.find((g) => g.slug === 'home');
  assert.ok(home && home.entries.value > 0 && home.page_views.source === 'cloudflare_web_analytics' && home.page_views.synced_at);
  assert.ok(!r.groups.some((g) => g.slug === 'rodex' && g.page_views.value >= 200), 'previews are not counted as Rodex');
  assert.ok(r.top_pages.every((p) => p.group && p.page_views.synced_at));
  const total = r.top_pages.reduce((t, p) => t + p.page_views.value, 0);
  assert.ok(total > 0);
});

test('report: channels group referrers and name where each one landed', async () => {
  const { env } = await synced();
  const r = await get(env, 'brand=gomma&range=7d');
  const direct = r.channels.find((c) => c.key === 'direct');
  assert.ok(direct.visits.value > 0);
  assert.ok(direct.top_landing);
  assert.deepEqual(direct.referrers, []);
  assert.ok(r.channels.every((c) => ['direct', 'search', 'social', 'referral'].includes(c.key)));
});

test('report: the funnel follows funnel_steps, with quote events from the site', async () => {
  const { env } = await synced();
  await recordSiteEvent(env, new Request('https://x/api/intake', { headers: { Origin: 'https://gomma.cc' } }), 'quote_submitted', NOW);
  const r = await get(env, 'brand=gomma&range=7d');
  const [funnel] = r.funnels;
  assert.deepEqual(funnel.steps.map((s) => s.label), ['Visits', 'Pricing viewed', 'Quote page viewed', 'Quote sent']);
  assert.equal(funnel.steps[0].figure.value, r.kpis.visits.value);
  assert.equal(funnel.steps[3].figure.value, 1);
  assert.equal(funnel.steps[3].figure.source, 'site_events');
  assert.equal(funnel.steps[0].rate_from_previous, null);
  const s2 = funnel.steps[1];
  assert.equal(s2.rate_from_previous, s2.figure.value / funnel.steps[0].figure.value);
  assert.equal(r.kpis.quotes.value, 1);
  assert.equal(r.kpis.quotes.change, 1);
});

test('report: audience shares add up, and the summary only states what the figures show', async () => {
  const { env } = await synced();
  const r = await get(env, 'brand=gomma&range=7d');
  const shares = r.audience.devices.reduce((t, d) => t + d.share, 0);
  assert.ok(Math.abs(shares - 1) < 1e-9);
  assert.ok(r.audience.countries.length > 0);
  assert.match(r.summary, /^Last 7 days: \d+ visits, (up|down) \d+ on the period before\./);
  assert.match(r.summary, /Most came from direct and landed on /);
  assert.equal(summarize({ has_data: false, kpis: {} }), null);
});

test('report: the 90 day range groups by week starting Monday', async () => {
  const { env } = await synced();
  const r = await get(env, 'brand=gomma&range=90d');
  assert.equal(r.range.bucket, 'week');
  assert.ok(r.trend.length >= 13 && r.trend.length <= 14);
  assert.ok(r.trend.slice(1).every((b) => new Date(`${b.start}T00:00:00Z`).getUTCDay() === 1));
  const last = r.trend.at(-1);
  assert.equal(last.start, '2026-12-07');
  assert.equal(last.visits, 29 + 25 + 8);
});

test('report: the previous line appears once the previous period is fully stored', () => {
  const scope = { slug: 'gomma', name: 'G', timezone: 'UTC' };
  const range = { key: '7d', label: '7 days', days: 7, bucket: 'day' };
  const points = [];
  for (let i = 0; i < 14; i++) {
    const date = new Date(Date.UTC(2026, 11, 9 - i)).toISOString().slice(0, 10);
    points.push({ source: 'cloudflare_web_analytics', metric: 'visits', dimension: '', dimension_value: '', dimension_value2: '', date, value: i < 7 ? 2 : 1, synced_at: 't' });
  }
  const r = buildReport({ scope, range, catalog: { sources: [], ranges: [range], channels: [], channelRules: [] }, connections: [], runs: {}, points, events: [], rules: [], funnels: [], notes: [], now: new Date('2026-12-09T12:00:00Z') });
  assert.equal(r.previous.complete, true);
  assert.ok(r.trend.every((b) => b.visits === 2 && b.prev_visits === 1));
  assert.deepEqual([r.kpis.visits.value, r.kpis.visits.previous, r.kpis.visits.change], [14, 7, 7]);
});

test('sources: one count of connected sources; stale after twice the schedule; site events never stale', () => {
  const catalog = [{ key: 'cloudflare_web_analytics', label: 'Web Analytics', schedule_minutes: 60 }, { key: 'site_events', label: 'Quote form', schedule_minutes: 0 }, { key: 'meta', label: 'Meta', schedule_minutes: 360 }];
  const connections = [{ source: 'cloudflare_web_analytics' }, { source: 'site_events' }];
  const at = (minutesAgo, extra = {}) => ({ cloudflare_web_analytics: { last_success: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(), last_status: 'success', ...extra } });
  const status = (runs) => sourceStatuses(catalog, connections, runs, NOW).list.find((s) => s.source === 'cloudflare_web_analytics');
  assert.equal(status(at(119)).status, 'connected');
  assert.equal(status(at(121)).status, 'stale');
  assert.equal(status({}).status, 'stale');
  assert.equal(status(at(200, { last_status: 'error', last_error: 'HTTP 401' })).last_error, 'HTTP 401');
  const s = sourceStatuses(catalog, connections, {}, NOW);
  assert.equal(s.list.find((x) => x.source === 'site_events').status, 'connected');
  assert.equal(s.list.find((x) => x.source === 'meta').status, 'not_connected');
  assert.deepEqual([s.connected, s.total], [2, 3]);
});

test('API: no data says so, with no numbers', async () => {
  const { env } = setup();
  const r = await get(env, 'brand=gomma&range=7d');
  assert.equal(r.has_data, false);
  assert.equal(r.kpis.visits, null);
  assert.equal(r.kpis.page_views, null);
  assert.equal(r.summary, null);
  assert.ok(r.trend.every((d) => d.visits === null && d.page_views === null));
  assert.deepEqual([r.groups, r.top_pages, r.channels], [[], [], []]);
  assert.equal(r.funnels[0].steps[1].figure, null, 'page steps say no data instead of zero');
  assert.equal(r.sources.list.find((s) => s.source === 'cloudflare_web_analytics').status, 'stale');
});

test('notes: add, list in range, delete, with validation', async () => {
  const { env } = setup();
  const post = (body) => api(env, '/notes', { method: 'POST', body: JSON.stringify(body) });
  const ok = await post({ brand: 'gomma', date: '2026-12-07', text: '  Posted Rodex on LinkedIn ' });
  assert.equal(ok.status, 201);
  const note = await ok.json();
  assert.equal(note.text, 'Posted Rodex on LinkedIn');
  const bad = await (await post({ brand: 'gomma', date: '7 Dec', text: '' })).json();
  assert.deepEqual(Object.keys(bad.fields).sort(), ['date', 'text']);
  assert.equal((await post({ brand: 'nope', date: '2026-12-07', text: 'x' })).status, 404);
  assert.deepEqual((await get(env, 'brand=gomma&range=7d')).notes.map((n) => n.text), ['Posted Rodex on LinkedIn']);
  assert.equal((await api(env, `/notes?brand=gomma&id=${note.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(env, `/notes?brand=gomma&id=${note.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await get(env, 'brand=gomma&range=7d')).notes.length, 0);
});

test('API refuses requests without Cloudflare Access, reads and writes alike', async () => {
  const { db } = setup();
  const env = { MARKETING_DB: db, CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', CF_ACCESS_AUD: 'aud' };
  const remote = (path, init) => handleMarketing(new Request(`https://dashboard.gomma.cc/api/marketing${path}`, init), env);
  assert.equal((await remote('?brand=gomma')).status, 401);
  assert.equal((await remote('?brand=gomma', { headers: { 'Cf-Access-Jwt-Assertion': 'a.b.c' } })).status, 401);
  assert.equal((await remote('/notes', { method: 'POST', body: '{"brand":"gomma","date":"2026-12-09","text":"x"}' })).status, 401);
  assert.equal((await remote('/notes?brand=gomma&id=1', { method: 'DELETE' })).status, 401);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 0);
  const bypassRemote = await handleMarketing(new Request('https://dashboard.gomma.cc/api/marketing?brand=gomma'), { ...env, ...BYPASS });
  assert.equal(bypassRemote.status, 401, 'the dev bypass only works on localhost');
  assert.equal((await handleMarketing(new Request('https://dashboard.gomma.cc/api/marketing?brand=gomma'), { MARKETING_DB: db })).status, 503);
});

test('API rejects unknown brands, ranges and methods', async () => {
  const { env } = setup();
  assert.equal((await api(env, '?brand=nope&range=7d')).status, 404);
  const bad = await api(env, '?brand=gomma&range=365d');
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).allowed, ['7d', '30d', '90d']);
  assert.equal((await api(env, '?brand=gomma', { method: 'POST' })).status, 405);
});
