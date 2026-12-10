// Topic trends: for each enabled watch_topics row, daily Wikipedia readers of its article and daily
// Hacker News posts using its phrase, over the history window. Written per topic (dimension 'topic')
// and as a daily total across topics, so a rise rule can compare each topic with its own baseline.
import { localDate } from '../time.js';
import { ListenError } from './sources.js';

const ymd = (d) => d.replaceAll('-', '');

async function getJson(fetchImpl, url, headers, what) {
  let res;
  try {
    res = await fetchImpl(url, { headers });
  } catch {
    throw new ListenError(`${what} unreachable`);
  }
  if (res.status === 404) return null; // Wikipedia: no views recorded for the range
  if (!res.ok) throw new ListenError(`${what} returned HTTP ${res.status}`);
  return res.json();
}

export async function wikipediaViews({ config, article, from, to, fetchImpl }) {
  const url = `${config.wikipediaEndpoint}/${encodeURIComponent(article)}/daily/${ymd(from)}00/${ymd(to)}00`;
  const body = await getJson(fetchImpl, url, { 'User-Agent': config.userAgent, 'Api-User-Agent': config.userAgent }, 'Wikipedia pageviews');
  const out = {};
  for (const item of body?.items || []) out[`${item.timestamp.slice(0, 4)}-${item.timestamp.slice(4, 6)}-${item.timestamp.slice(6, 8)}`] = item.views;
  return out;
}

const HN_PAGE = 1000;

export async function hackerNewsPosts({ config, query, since, fetchImpl, dateOf }) {
  const qs = new URLSearchParams({
    query: `"${query}"`,
    typoTolerance: 'false',
    hitsPerPage: String(HN_PAGE),
    attributesToRetrieve: 'created_at',
    numericFilters: `created_at_i>${Math.floor(since.getTime() / 1000)}`,
  });
  const body = await getJson(fetchImpl, `${config.hnEndpoint}?${qs}`, {}, 'Hacker News search');
  const hits = body?.hits || [];
  const out = {};
  for (const h of hits) {
    const d = dateOf(new Date(h.created_at));
    out[d] = (out[d] || 0) + 1;
  }
  // More posts than one page: days from the oldest returned one back are incomplete, so they are left
  // out rather than read as zero.
  const truncated = (body?.nbHits ?? 0) > hits.length;
  const completeFrom = truncated && hits.length ? dateOf(new Date(hits.at(-1).created_at)) : null;
  return { counts: out, completeFrom };
}

export async function collectTopics({ store, connection, timeZone, window, fetchImpl = fetch }) {
  const topics = await store.watchTopics();
  if (!topics.length) throw new ListenError('No enabled rows in watch_topics');
  // Wikipedia publishes a day once it has ended in UTC; yesterday is the latest complete day.
  const dates = window.dates.slice(0, -1);
  const from = dates[0];
  const to = dates.at(-1);
  const points = [];
  const totals = { topic_views: {}, topic_posts: {} };
  const add = (metric, topic, counts, completeFrom = null) => {
    for (const date of dates) {
      if (completeFrom && date <= completeFrom) continue;
      const value = counts[date] || 0;
      points.push({ metric, dimension: 'topic', dimension_value: topic, date, value });
      totals[metric][date] = (totals[metric][date] || 0) + value;
    }
  };
  for (const t of topics) {
    if (t.wikipedia) add('topic_views', t.label, await wikipediaViews({ config: connection.config, article: t.wikipedia, from, to, fetchImpl }));
    if (t.query) {
      const { counts, completeFrom } = await hackerNewsPosts({ config: connection.config, query: t.query, since: window.startsAt, fetchImpl, dateOf: (d) => localDate(timeZone, d) });
      add('topic_posts', t.label, counts, completeFrom);
    }
  }
  for (const [metric, byDate] of Object.entries(totals)) {
    if (!Object.keys(byDate).length) continue;
    for (const date of dates) points.push({ metric, dimension: '', dimension_value: '', date, value: byDate[date] || 0 });
  }
  return { dates, points };
}
