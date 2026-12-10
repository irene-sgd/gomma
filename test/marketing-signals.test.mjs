import assert from 'node:assert/strict';
import { test } from 'node:test';

import { handleMarketing, handleSignalVerdict } from '../src/marketing/api.js';
import { normalizeCameFrom, recordArrival } from '../src/marketing/arrivals.js';
import { decideSignal, detectSignals, evaluateRule, explainSignals, followUp, windowsFor } from '../src/marketing/signals.js';
import { toPoints as financePoints } from '../src/marketing/sources/finance.js';
import { collect as collectQuotes, parseLeads, splitTopic } from '../src/marketing/sources/quote-requests.js';
import { brandScope, brandStore, readCatalog } from '../src/marketing/store.js';
import { addDays } from '../src/marketing/time.js';
import { d1 } from './d1-sqlite.mjs';

const MIGRATIONS = new URL('../migrations/marketing', import.meta.url).pathname;
const NOW = new Date('2026-12-09T10:00:00Z'); // Dec 9 in Bangkok
const TODAY = '2026-12-09';

const setup = async () => {
  const db = d1(MIGRATIONS);
  const env = { FINANCE_DEV_BYPASS: 'true', MARKETING_DB: db, ANTHROPIC_API_KEY: 'model-key' };
  const store = brandStore(env, await brandScope(env, 'gomma'));
  return { db, env, store, catalog: await readCatalog(env) };
};

const rule = (db, key) => db.raw.prepare('SELECT * FROM signal_rules WHERE key = ?').get(key);

// Daily totals for one metric, oldest first, ending yesterday.
const series = (metric, values, extra = {}) =>
  values.map((value, i) => ({ source: 's', metric, dimension: '', dimension_value: '', date: addDays(TODAY, i - values.length), value, ...extra }));

const write = (db, rows) => {
  const insert = db.raw.prepare(
    "INSERT INTO metric_points (brand_id, source, metric, dimension, dimension_value, date, value, synced_at) VALUES (1, ?, ?, ?, ?, ?, ?, '2026-12-09T09:00:00Z')",
  );
  for (const r of rows) insert.run(r.source, r.metric, r.dimension, r.dimension_value, r.date, r.value);
};

test('rules come from signal_rules, not from code', async () => {
  const { db } = await setup();
  const keys = db.raw.prepare('SELECT key, kind FROM signal_rules ORDER BY id').all().map((r) => `${r.key}:${r.kind}`);
  assert.ok(keys.includes('visits_rise:rise') && keys.includes('no_quotes:zero_run') && keys.includes('source_stale:source_stale'));
});

test('windows end yesterday and baseline windows sit back to back before them', () => {
  const w = windowsFor({ window_days: 7, baseline_windows: 2 }, TODAY);
  assert.deepEqual(w.current, { from: '2026-12-02', to: '2026-12-08' });
  assert.deepEqual(w.baseline, [{ from: '2026-11-25', to: '2026-12-01' }, { from: '2026-11-18', to: '2026-11-24' }]);
});

test('rise: fires at threshold x baseline, not below it, and never on missing history', async () => {
  const { db } = await setup();
  const r = rule(db, 'visits_rise'); // 7 day window, 4 baseline windows, 2x, at least 20
  const quiet = Array(28).fill(2); // 14 a week
  const rows = series('visits', [...quiet, ...Array(7).fill(5)]); // 35 a week
  const [hit] = evaluateRule(r, { rows, today: TODAY, now: NOW });
  assert.equal(hit.facts.current, 35);
  assert.equal(hit.facts.baseline_average, 14);
  assert.equal(evaluateRule(r, { rows: series('visits', [...quiet, ...Array(7).fill(3)]), today: TODAY, now: NOW }).length, 0);
  // Only 3 baseline weeks stored: no verdict rather than reading the gap as zero.
  assert.equal(evaluateRule(r, { rows: rows.slice(7), today: TODAY, now: NOW }).length, 0);
});

test('fall, new referrer and visits with no quote requests', async () => {
  const { db } = await setup();
  const fell = evaluateRule(rule(db, 'visits_fall'), { rows: series('visits', [...Array(28).fill(10), ...Array(7).fill(2)]), today: TODAY, now: NOW });
  assert.equal(fell.length, 1);

  const visits = series('visits', Array(35).fill(5));
  const ref = (value, daysAgo) => ({ source: 's', metric: 'visits', dimension: 'referrer', dimension_value: 'news.example', date: addDays(TODAY, -daysAgo), value });
  const fresh = evaluateRule(rule(db, 'new_referrer'), { rows: [...visits, ref(3, 2)], today: TODAY, now: NOW });
  assert.deepEqual(fresh.map((f) => f.subject), ['news.example']);
  assert.equal(evaluateRule(rule(db, 'new_referrer'), { rows: [...visits, ref(3, 2), ref(1, 20)], today: TODAY, now: NOW }).length, 0);

  const none = evaluateRule(rule(db, 'no_quotes'), { rows: [...visits, ...series('quote_requests', Array(14).fill(0))], today: TODAY, now: NOW });
  assert.equal(none.length, 1);
  assert.equal(none[0].facts.visits, 70);
  const one = series('quote_requests', [...Array(13).fill(0), 1]);
  assert.equal(evaluateRule(rule(db, 'no_quotes'), { rows: [...visits, ...one], today: TODAY, now: NOW }).length, 0);
});

test('revenue below forecast reads the last complete month; a stale source is one past twice its schedule', async () => {
  const { db, catalog } = await setup();
  const rev = (date, kind, value) => ({ source: 'finance', metric: 'revenue', dimension: 'month', dimension_value: kind, date, value });
  const rows = [rev('2026-11-01', 'actual', 500), rev('2026-11-01', 'forecast', 1000), rev('2026-12-01', 'actual', 0), rev('2026-12-01', 'forecast', 1000)];
  const [below] = evaluateRule(rule(db, 'revenue_below_forecast'), { rows, today: TODAY, now: NOW });
  assert.deepEqual(below.facts, { month: '2026-11', actual: 500, forecast: 1000, share_of_forecast: 0.5 });

  const connections = [{ source: 'cloudflare_web_analytics' }];
  const runs = { cloudflare_web_analytics: { last_success: '2026-12-09T07:00:00Z', last_error: 'HTTP 401' } };
  const [stale] = evaluateRule(rule(db, 'source_stale'), { rows: [], today: TODAY, connections, runs, sources: catalog.sources, now: NOW });
  assert.equal(stale.subject, 'cloudflare_web_analytics');
  assert.equal(stale.facts.last_error, 'HTTP 401');
  const fresh = { cloudflare_web_analytics: { last_success: '2026-12-09T09:30:00Z' } };
  assert.equal(evaluateRule(rule(db, 'source_stale'), { rows: [], today: TODAY, connections, runs: fresh, sources: catalog.sources, now: NOW }).length, 0);
});

const modelReply = (calls, reply) => async (url, init) => {
  const body = JSON.parse(init.body);
  calls.push(body);
  const ids = JSON.parse(body.messages[0].content).signals.map((s) => s.id);
  return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(reply(ids)) }] }), { status: 200 });
};

test('the loop: detect once, explain with feedback, mark, adapt the rule, then measure the outcome', async () => {
  const { db, env, store, catalog } = await setup();
  db.raw.prepare("UPDATE signal_rules SET enabled = 0 WHERE key = 'source_stale'").run(); // no sync runs in this test
  write(db, series('visits', [...Array(28).fill(2), ...Array(7).fill(5)], { source: 'cloudflare_web_analytics' }));

  assert.equal(await detectSignals(store, catalog, { now: () => NOW }), 1);
  // The same finding the next hour does not open a second signal.
  assert.equal(await detectSignals(store, catalog, { now: () => new Date(NOW.getTime() + 3_600_000) }), 0);

  const calls = [];
  const explain = modelReply(calls, (ids) => ids.map((id) => ({ id, explanation: 'Probably one shared link.', action: 'Ask where the link was shared.' })));
  assert.equal(await explainSignals(env, store, { now: () => NOW, fetchImpl: explain }), 1);
  assert.equal(calls[0].system, db.raw.prepare('SELECT signal_prompt FROM summary_settings').get().signal_prompt);
  // Nothing left to explain: no second call.
  assert.equal(await explainSignals(env, store, { now: () => NOW, fetchImpl: explain }), 0);
  assert.equal(calls.length, 1);

  const body = await (await handleMarketing(new Request('http://localhost/api/marketing?brand=gomma&range=7d'), env, { now: () => NOW })).json();
  assert.equal(body.signals.length, 1);
  assert.equal(body.signals[0].action, 'Ask where the link was shared.');
  const id = body.signals[0].id;

  // not useful raises the bar by adapt_step and logs it.
  const before = rule(db, 'visits_rise').threshold;
  const verdict = (payload) => handleSignalVerdict(
    new Request('http://localhost/api/marketing/signals?brand=gomma', { method: 'POST', body: JSON.stringify(payload) }), env, { now: () => NOW },
  );
  assert.equal((await verdict({ id, verdict: 'maybe' })).status, 400);
  assert.equal((await verdict({ id, verdict: 'not_useful' })).status, 200);
  assert.equal(rule(db, 'visits_rise').threshold, before + rule(db, 'visits_rise').adapt_step);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM rule_adjustments').get().n, 1);
  assert.equal((await verdict({ id, verdict: 'done' })).status, 409);

  // The next explanation carries the verdict.
  db.raw.prepare("INSERT INTO signals (brand_id, rule_id, subject, detected_on, facts_json) VALUES (1, ?, '', ?, '{}')").run(rule(db, 'visits_fall').id, TODAY);
  await explainSignals(env, store, { now: () => NOW, fetchImpl: explain });
  const history = JSON.parse(calls[1].messages[0].content).history_of_feedback;
  assert.deepEqual(history.map((h) => h.verdict), ['not_useful']);
});

test('a done action is followed up: the same figure before and after, once the period has passed', async () => {
  const { db } = await setup();
  const r = rule(db, 'page_rise'); // 14 day follow-up
  const rows = [];
  for (let i = 1; i <= 40; i++) rows.push({ metric: 'page_views', dimension: 'path', dimension_value: '/pricing/', date: addDays(TODAY, -i), value: i > 20 ? 1 : 3 });
  const signal = { subject: '/pricing/', decided_at: `${addDays(TODAY, -20)}T12:00:00Z` };
  const out = followUp(r, signal, rows, TODAY);
  assert.equal(out.outcome, 'up');
  assert.equal(out.facts.before.value, 14);
  assert.equal(out.facts.after.value, 14 * 3);
  assert.equal(followUp(r, { ...signal, decided_at: `${addDays(TODAY, -5)}T12:00:00Z` }, rows, TODAY), null);
});

test('mark done keeps the rule as it is', async () => {
  const { db, store } = await setup();
  db.raw.prepare("INSERT INTO signals (brand_id, rule_id, subject, detected_on, facts_json) VALUES (1, ?, '', ?, '{}')").run(rule(db, 'visits_rise').id, TODAY);
  const before = rule(db, 'visits_rise').threshold;
  assert.ok(await decideSignal(store, 1, 'done', NOW));
  assert.equal(rule(db, 'visits_rise').threshold, before);
});

test('quote requests: counts and splits only, every day of the window present', async () => {
  const topic = 'We need a new identity.\n\nTimeline: 1 to 2 weeks\nIncludes: Brand identity, Website\nBudget: $5,000 to $10,000';
  assert.deepEqual(splitTopic(topic), { timeline: '1 to 2 weeks', includes: ['Brand identity', 'Website'], budget: '$5,000 to $10,000' });
  const page = {
    created_time: '2026-12-08T03:00:00Z',
    properties: {
      Name: { title: [{ plain_text: 'Acme' }] }, Email: { email: 'a@acme.test' },
      Topic: { rich_text: [{ plain_text: topic }] }, 'Screening Result': { select: { name: 'Pass' } }, Stage: { select: { name: 'New' } },
    },
  };
  assert.deepEqual(parseLeads([page], 'Asia/Bangkok')[0], { date: '2026-12-08', budget: '$5,000 to $10,000', timeline: '1 to 2 weeks', includes: ['Brand identity', 'Website'], screening: 'Pass', stage: 'New' });

  const { store } = await setup();
  await store.addQuoteArrival({ date: '2026-12-08', occurredAt: '2026-12-08T03:00:00Z', cameFrom: '/rodex/' });
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, init });
    return new Response(JSON.stringify({ results: [page], has_more: false }), { status: 200 });
  };
  const window = { dates: ['2026-12-07', '2026-12-08', '2026-12-09'], startsAt: new Date('2026-12-06T17:00:00Z') };
  const connection = { config: { dataSourceId: 'ds', notionVersion: '2025-09-03' }, secret_ref: 'NOTION_TOKEN' };
  const { dates, points } = await collectQuotes({ connection, timeZone: 'Asia/Bangkok', window, store, token: 'tok', fetchImpl });
  assert.deepEqual(dates, window.dates);
  assert.equal(sent[0].init.headers.Authorization, 'Bearer tok');
  const totals = points.filter((p) => p.dimension === '').map((p) => [p.date, p.value]).sort();
  assert.deepEqual(totals, [['2026-12-07', 0], ['2026-12-08', 1], ['2026-12-09', 0]]);
  assert.ok(points.some((p) => p.dimension === 'came_from' && p.dimension_value === '/rodex/'));
  const stored = JSON.stringify(points);
  for (const secret of ['Acme', 'a@acme.test', 'new identity']) assert.ok(!stored.includes(secret), secret);
});

test('revenue: monthly actual and forecast only, no actual for future months', () => {
  const payload = { months: [
    { month: '2026-11', status: 'past', lines: [{ line: 'Revenue', actual: 800, forecast: 1000 }, { line: 'Closing cash', actual: 9, forecast: 9 }] },
    { month: '2027-01', status: 'future', lines: [{ line: 'Revenue', actual: 0, forecast: 1200 }] },
  ] };
  assert.deepEqual(financePoints(payload).map((p) => [p.date, p.dimension_value, p.value]), [
    ['2026-11-01', 'forecast', 1000], ['2026-11-01', 'actual', 800], ['2027-01-01', 'forecast', 1200],
  ]);
});

test('arrival: a path on the site, another host, or direct; stored against the brand that owns the site', async () => {
  assert.equal(normalizeCameFrom('/rodex/'), '/rodex/');
  assert.equal(normalizeCameFrom('News.Example.com'), 'news.example.com');
  assert.equal(normalizeCameFrom('javascript:alert(1)'), 'direct');
  assert.equal(normalizeCameFrom(undefined), 'direct');
  const { db, env } = await setup();
  assert.equal(await recordArrival(env, 'https://gomma.cc', '/barcamp/', NOW), true);
  assert.equal(await recordArrival(env, 'https://unknown.example', '/x/', NOW), false);
  assert.deepEqual(db.raw.prepare('SELECT date, came_from FROM quote_arrivals').all().map((r) => ({ ...r })), [{ date: TODAY, came_from: '/barcamp/' }]);
});

test('verdicts need Cloudflare Access', async () => {
  const { env } = await setup();
  const res = await handleSignalVerdict(new Request('https://dashboard.gomma.cc/api/marketing/signals?brand=gomma', { method: 'POST', body: '{}' }), { ...env, CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', CF_ACCESS_AUD: 'aud' }, { now: () => NOW });
  assert.equal(res.status, 401);
});
