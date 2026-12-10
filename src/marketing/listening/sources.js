// Search clients for public sources, one per sources.key. Each takes the connection config, one search
// term and the earliest time to look back to, and returns posts in one shape:
// { external_id, url, title, text, author, published_at }. No keys are needed for any of them.
import { plainText } from './score.js';

export class ListenError extends Error {}

async function get(fetchImpl, url, what) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { Accept: 'application/json, application/rss+xml, text/xml' } });
  } catch {
    throw new ListenError(`${what} unreachable`);
  }
  if (!res.ok) throw new ListenError(`${what} returned HTTP ${res.status}`);
  return res;
}

// Hacker News through Algolia: stories and comments, exact phrase, newest first.
export async function hackerNews({ config, term, since, limit, fetchImpl }) {
  const qs = new URLSearchParams({
    query: `"${term}"`,
    typoTolerance: 'false',
    hitsPerPage: String(limit),
    numericFilters: `created_at_i>${Math.floor(since.getTime() / 1000)}`,
  });
  const body = await (await get(fetchImpl, `${config.endpoint}?${qs}`, 'Hacker News search')).json();
  return (body.hits || []).map((h) => ({
    external_id: String(h.objectID),
    url: `https://news.ycombinator.com/item?id=${h.objectID}`,
    title: h.title || h.story_title || null,
    text: plainText(h.comment_text || h.story_text || h.title || ''),
    author: h.author || null,
    published_at: h.created_at,
  }));
}

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? plainText(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')) : null;
};

// RSS 2.0 items: title, link, guid, pubDate, description, source.
export function parseRss(xml) {
  return [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, item]) => {
    const link = tag(item, 'link');
    const date = tag(item, 'pubDate');
    return {
      external_id: tag(item, 'guid') || link,
      url: link,
      title: tag(item, 'title'),
      text: [tag(item, 'title'), tag(item, 'description')].filter(Boolean).join(' '),
      author: tag(item, 'source'),
      published_at: date ? new Date(date).toISOString() : null,
    };
  }).filter((p) => p.url && p.published_at);
}

// Google News search as RSS. The feed is for personal reading; it is read here for the owner only.
export async function googleNews({ config, term, since, fetchImpl }) {
  const days = Math.max(1, Math.ceil((Date.now() - since.getTime()) / 86_400_000));
  const qs = new URLSearchParams({ q: `"${term}" when:${days}d`, hl: config.hl, gl: config.gl, ceid: config.ceid });
  const xml = await (await get(fetchImpl, `${config.endpoint}?${qs}`, 'Google News')).text();
  return parseRss(xml).filter((p) => p.published_at >= since.toISOString());
}

// Bluesky public post search, exact phrase, newest first.
export async function bluesky({ config, term, since, limit, fetchImpl }) {
  const qs = new URLSearchParams({ q: `"${term}"`, sort: 'latest', since: since.toISOString(), limit: String(limit) });
  const body = await (await get(fetchImpl, `${config.endpoint}?${qs}`, 'Bluesky search')).json();
  return (body.posts || []).map((p) => {
    const rkey = String(p.uri).split('/').pop();
    return {
      external_id: p.uri,
      url: `https://bsky.app/profile/${p.author?.handle}/post/${rkey}`,
      title: null,
      text: plainText(p.record?.text || ''),
      author: p.author?.handle || null,
      published_at: p.record?.createdAt || p.indexedAt,
    };
  });
}

// Plain RSS or Atom-less RSS 2.0 feeds listed in the connection config ({ feeds: [url, ...] }).
export async function rss({ config, since, fetchImpl }) {
  const out = [];
  for (const feed of config.feeds || []) {
    const xml = await (await get(fetchImpl, feed, `Feed ${new URL(feed).hostname}`)).text();
    out.push(...parseRss(xml).filter((p) => p.published_at >= since.toISOString()));
  }
  return out;
}

export const SEARCHES = { hacker_news: hackerNews, google_news: googleNews, bluesky, rss };
// Feeds are read whole and matched against every term; search sources are asked per include term.
export const READS_WHOLE_FEED = new Set(['rss']);
