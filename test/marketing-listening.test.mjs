import assert from 'node:assert/strict';
import { test } from 'node:test';

import { handleMarketing } from '../src/marketing/api.js';
import { makeListeningCollector } from '../src/marketing/listening/collect.js';
import { plainText, scoreText } from '../src/marketing/listening/score.js';
import { parseRss } from '../src/marketing/listening/sources.js';
import { collectTopics } from '../src/marketing/listening/topics.js';
import { detectSignals, evaluateRule } from '../src/marketing/signals.js';
import { brandScope, brandStore, readCatalog } from '../src/marketing/store.js';
import { runMarketingSync } from '../src/marketing/sync.js';
import { addDays } from '../src/marketing/time.js';
import { d1 } from './d1-sqlite.mjs';

const MIGRATIONS = new URL('../migrations/marketing', import.meta.url).pathname;
const NOW = new Date('2026-12-09T10:00:00Z');
const TODAY = '2026-12-09';

const setup = async () => {
  const db = d1(MIGRATIONS);
  const env = { FINANCE_DEV_BYPASS: 'true', MARKETING_DB: db };
  db.raw.prepare('UPDATE summary_settings SET enabled = 0').run();
  const store = brandStore(env, await brandScope(env, 'gomma'));
  return { db, env, store, catalog: await readCatalog(env) };
};
const terms = (db) => db.raw.prepare('SELECT term, kind, weight FROM listen_terms ORDER BY id').all();
const connection = (db, source) => {
  const c = db.raw.prepare('SELECT * FROM connections WHERE source = ?').get(source);
  return { ...c, config: JSON.parse(c.config_json) };
};

test('scoring: brand terms count, rubber senses of gomma are excluded, ø is not o', async () => {
  const { db } = await setup();
  const t = terms(db);
  assert.equal(scoreText('New identity work by Gømma for a Nordic brand', t).score, 3);
  assert.equal(scoreText('Visited gomma.cc today', t).matched[0], 'gomma.cc');
  assert.ok(scoreText('Prima il furto col trucco della gomma bucata', t).score < 2);
  assert.ok(scoreText('Gomma studio di pneumatici, gomme invernali', t).score < 2);
  assert.equal(scoreText('gomma', t).score, 0);
  assert.equal(plainText('<p>It&#x27;s &amp; done</p>'), "It's & done");
});

const hnHit = (id, text, at = '2026-12-08T03:00:00Z') => ({ objectID: id, comment_text: text, author: 'pg', created_at: at });

test('mentions: kept only at min_score, stored once across terms and runs, counted per day', async () => {
  const { db, store } = await setup();
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(new URL(url));
    return new Response(JSON.stringify({ hits: [hnHit('1', 'Loved the work on gomma.cc'), hnHit('2', 'gomma da masticare'), hnHit('3', 'random')] }), { status: 200 });
  };
  const collect = makeListeningCollector('hacker_news');
  const args = { store, connection: connection(db, 'hacker_news'), timeZone: 'Asia/Bangkok', today: TODAY, now: NOW, fetchImpl };
  const out = await collect(args);
  await collect(args);
  const includeTerms = terms(db).filter((t) => t.kind === 'include').map((t) => `"${t.term}"`);
  assert.deepEqual(asked.slice(0, includeTerms.length).map((u) => u.searchParams.get('query')), includeTerms);
  assert.equal(asked[0].searchParams.get('typoTolerance'), 'false');
  const rows = db.raw.prepare('SELECT external_id, url, score FROM mentions').all();
  assert.deepEqual(rows.map((r) => r.external_id), ['1']);
  assert.equal(rows[0].url, 'https://news.ycombinator.com/item?id=1');
  assert.equal(out.dates.length, 7);
  assert.deepEqual(out.points.filter((p) => p.value).map((p) => [p.date, p.value]), [['2026-12-08', 1]]);
});

test('Google News RSS and Bluesky posts parse into one shape', () => {
  const xml = `<rss><channel><item><title>Studio Gømma rebrands a Thai bank</title><link>https://news.example/a</link>
    <guid>g1</guid><pubDate>Mon, 07 Dec 2026 08:00:00 GMT</pubDate><description>&lt;a href="x"&gt;Read&lt;/a&gt;</description><source url="https://news.example">News Example</source></item></channel></rss>`;
  const [item] = parseRss(xml);
  assert.equal(item.external_id, 'g1');
  assert.equal(item.url, 'https://news.example/a');
  assert.equal(item.author, 'News Example');
  assert.equal(item.published_at, '2026-12-07T08:00:00.000Z');
});

test('a new mention becomes a signal with the post as its facts; source errors are recorded', async () => {
  const { db, env, store, catalog } = await setup();
  db.raw.prepare("UPDATE signal_rules SET enabled = 0 WHERE key = 'source_stale'").run();
  await store.saveMentions('bluesky', [{ external_id: 'at://x', url: 'https://bsky.app/profile/a/post/x', title: null, text: 'Great work by Gømma', author: 'a.bsky.social', published_at: '2026-12-08T01:00:00Z', date: '2026-12-08', score: 3, matched: ['gømma'] }], NOW.toISOString());
  assert.equal(await detectSignals(store, catalog, { now: () => NOW }), 1);
  const s = db.raw.prepare('SELECT subject, facts_json FROM signals').get();
  assert.equal(s.subject, 'https://bsky.app/profile/a/post/x');
  assert.equal(JSON.parse(s.facts_json).author, 'a.bsky.social');
  // A mention below the rule's threshold is not raised.
  const r = db.raw.prepare("SELECT * FROM signal_rules WHERE key = 'new_mention'").get();
  assert.equal(evaluateRule({ ...r, threshold: 4 }, { rows: [], mentions: await store.mentionsSince('2026-12-01'), today: TODAY, now: NOW }).length, 0);

  const failing = async () => new Response('nope', { status: 503 });
  const results = await runMarketingSync(env, { now: () => NOW, fetchImpl: failing, collectors: { bluesky: makeListeningCollector('bluesky') } });
  assert.match(results.find((x) => x.source === 'bluesky').error, /HTTP 503/);
});

test('topic trends: Wikipedia readers and Hacker News posts per topic, truncated days left out, rises against the topic baseline', async () => {
  const { db, store } = await setup();
  const dates = Array.from({ length: 60 }, (_, i) => addDays(TODAY, i - 59));
  const window = { dates, startsAt: new Date(`${dates[0]}T00:00:00+07:00`) };
  const fetchImpl = async (url) => {
    const u = new URL(url);
    if (u.hostname === 'wikimedia.org') {
      const items = dates.slice(0, -1).map((d, i) => ({ timestamp: `${d.replaceAll('-', '')}00`, views: i >= 51 ? 60 : 20 }));
      return new Response(JSON.stringify({ items }), { status: 200 });
    }
    // Hacker News: more posts than one page for one topic only.
    const truncated = u.searchParams.get('query') === '"brand strategy"';
    const hits = [{ created_at: '2026-12-07T01:00:00Z' }, { created_at: '2026-11-20T01:00:00Z' }];
    return new Response(JSON.stringify({ hits, nbHits: truncated ? 5000 : 2 }), { status: 200 });
  };
  const { points } = await collectTopics({ store, connection: connection(db, 'topic_trends'), timeZone: 'Asia/Bangkok', window, fetchImpl });
  const brand = points.filter((p) => p.metric === 'topic_posts' && p.dimension_value === 'Brand strategy');
  assert.ok(brand.every((p) => p.date > '2026-11-20'));
  const market = points.filter((p) => p.metric === 'topic_posts' && p.dimension_value === 'Market entry');
  assert.equal(market.length, 59);
  assert.equal(market.find((p) => p.date === '2026-12-07').value, 1);

  const rows = points.map((p) => ({ ...p, source: 'topic_trends' }));
  const rise = db.raw.prepare("SELECT * FROM signal_rules WHERE key = 'topic_views_rise'").get();
  const found = evaluateRule(rise, { rows, today: TODAY, now: NOW });
  assert.equal(found.length, 2); // max_signals
  assert.equal(found[0].facts.current, 7 * 60);
  // Brand strategy posts are incomplete for the baseline, so no posts rise is read for it.
  const talk = db.raw.prepare("SELECT * FROM signal_rules WHERE key = 'topic_posts_rise'").get();
  assert.ok(!evaluateRule(talk, { rows, today: TODAY, now: NOW }).some((f) => f.subject === 'Brand strategy'));
});

test('the Mentions tile counts kept mentions across listening sources', async () => {
  const { db, env, store } = await setup();
  const insert = db.raw.prepare("INSERT INTO metric_points (brand_id, source, metric, dimension, dimension_value, date, value, synced_at) VALUES (1, ?, 'mentions', '', '', ?, ?, '2026-12-09T09:00:00Z')");
  for (let i = 0; i < 14; i++) {
    insert.run('bluesky', addDays(TODAY, -i), i === 1 ? 2 : 0);
    insert.run('hacker_news', addDays(TODAY, -i), i === 2 ? 1 : 0);
  }
  void store;
  const body = await (await handleMarketing(new Request('http://localhost/api/marketing?brand=gomma&range=7d'), env, { now: () => NOW })).json();
  assert.equal(body.kpis.mentions.value, 3);
  assert.equal(body.kpis.mentions.previous, 0);
});
