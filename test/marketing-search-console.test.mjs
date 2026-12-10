import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPoints, collect } from '../src/marketing/sources/search-console.js';
import { windowsFor, evaluateRule } from '../src/marketing/signals.js';
import { searchInput } from '../src/marketing/summary.js';

async function serviceAccountEnv() {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64');
  return { GOOGLE_SERVICE_ACCOUNT_EMAIL: 'reader@example.iam.gserviceaccount.com', GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----` };
}

test('toPoints stores totals, and zeros for a query or page on days it had none', () => {
  const dates = ['2026-12-01', '2026-12-02'];
  const points = toPoints({
    totals: [{ keys: ['2026-12-01'], impressions: 10, clicks: 1 }],
    queries: [{ keys: ['2026-12-02', 'brand strategy studio'], impressions: 4, clicks: 0 }],
    pages: [{ keys: ['2026-12-01', 'https://gomma.cc/pricing/'], impressions: 6, clicks: 1 }],
  }, dates, { pageBase: 'https://gomma.cc' });
  const find = (metric, dimension, value, date) => points.find((p) => p.metric === metric && p.dimension === dimension && p.dimension_value === value && p.date === date)?.value;
  assert.equal(find('search_impressions', '', '', '2026-12-01'), 10);
  assert.equal(find('search_impressions', '', '', '2026-12-02'), 0);
  assert.equal(find('search_impressions', 'query', 'brand strategy studio', '2026-12-01'), 0);
  assert.equal(find('search_impressions', 'query', 'brand strategy studio', '2026-12-02'), 4);
  assert.equal(find('search_clicks', 'page', '/pricing/', '2026-12-01'), 1);
  assert.equal(find('search_clicks', 'page', '/pricing/', '2026-12-02'), 0);
});

test('collect reads back lagDays, stores only finalised days, and reads only', async () => {
  const env = await serviceAccountEnv();
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 't' }));
    const body = JSON.parse(init.body);
    if (body.dimensions.length === 1) return new Response(JSON.stringify({ rows: [{ keys: ['2026-12-05'], impressions: 3, clicks: 0 }, { keys: ['2026-12-06'], impressions: 2, clicks: 1 }] }));
    return new Response(JSON.stringify({ rows: [] }));
  };
  const out = await collect({ env, connection: { config: { siteUrl: 'sc-domain:gomma.cc', lagDays: 3 } }, days: ['2026-12-08', '2026-12-09', '2026-12-10'], today: '2026-12-10', fetchImpl });
  assert.deepEqual(out.dates, ['2026-12-05', '2026-12-06']);
  const api = calls.filter((c) => c.url.includes('searchAnalytics'));
  assert.equal(api.length, 3);
  assert.ok(api.every((c) => c.url.startsWith('https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Agomma.cc/') && c.init.method === 'POST'));
  assert.equal(JSON.parse(api[0].init.body).startDate, '2026-12-05');
  const token = calls.find((c) => c.url.startsWith('https://oauth2'));
  const claim = JSON.parse(Buffer.from(new URLSearchParams(token.init.body).get('assertion').split('.')[1], 'base64url'));
  assert.equal(claim.scope, 'https://www.googleapis.com/auth/webmasters.readonly');
});

test('collect explains a refused property', async () => {
  const env = await serviceAccountEnv();
  const fetchImpl = async (url) => (String(url).startsWith('https://oauth2') ? new Response(JSON.stringify({ access_token: 't' })) : new Response('{}', { status: 403 }));
  await assert.rejects(collect({ env, connection: { config: { siteUrl: 'sc-domain:gomma.cc' } }, days: ['2026-12-10'], today: '2026-12-10', fetchImpl }), /service account/);
});

test('a lagging rule ends its windows lag_days before yesterday, and finds a new search', () => {
  const rule = { kind: 'new_value', metric: 'search_impressions', dimension: 'query', window_days: 7, baseline_windows: 1, threshold: 0, min_value: 5, max_signals: 5, lag_days: 3 };
  const { current, baseline } = windowsFor(rule, '2026-12-10');
  assert.deepEqual(current, { from: '2026-11-30', to: '2026-12-06' });
  const rows = [];
  for (const w of [current, baseline[0]]) for (let i = 0; i < 7; i += 1) {
    const d = new Date(`${w.from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i);
    rows.push({ metric: 'search_impressions', dimension: '', dimension_value: '', date: d.toISOString().slice(0, 10), value: 1 });
  }
  rows.push({ metric: 'search_impressions', dimension: 'query', dimension_value: 'fractional brand lead', date: '2026-12-02', value: 6 });
  const found = evaluateRule(rule, { rows, today: '2026-12-10' });
  assert.deepEqual(found.map((f) => f.subject), ['fractional brand lead']);
});

test('searchInput is absent without data and weekly with it', () => {
  assert.equal(searchInput([], ['2026-11-30']), undefined);
  const s = searchInput([
    { metric: 'search_impressions', dimension: '', dimension_value: '', date: '2026-12-01', value: 5 },
    { metric: 'search_impressions', dimension: 'query', dimension_value: 'gomma studio', date: '2026-12-01', value: 5 },
  ], ['2026-11-30']);
  assert.deepEqual(s.weekly_impressions, [5]);
  assert.deepEqual(s.impressions_by_query_and_week, [['gomma studio', 5]]);
});
