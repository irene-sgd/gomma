// Quote requests from the Inbound Leads data source in Notion (written by /api/intake), read only.
// Only counts leave this module: per brand day, the total and its split by budget, timeline, deliverables,
// screening result and stage, as the quote form and screening record them. Names, emails, companies and
// project text are never stored. Where a request came from (quote_arrivals) joins as the came_from split.
import { localDate } from '../time.js';

export const SOURCE = 'quote_requests';
const ENDPOINT = 'https://api.notion.com/v1';
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

export class CollectorError extends Error {}

// The quote form appends these lines to the project text (src/validate.js).
const LINE = /^(Budget|Timeline|Includes): (.+)$/gm;

export function splitTopic(topic) {
  const out = {};
  for (const [, key, value] of String(topic || '').matchAll(LINE)) {
    if (key === 'Includes') out.includes = value.split(',').map((s) => s.trim()).filter(Boolean);
    else out[key.toLowerCase()] = value.trim();
  }
  return out;
}

const plain = (prop) => (prop?.rich_text || prop?.title || []).map((t) => t.plain_text).join('');

export function parseLeads(pages, timeZone) {
  return pages.map((page) => {
    const p = page.properties || {};
    const topic = splitTopic(plain(p.Topic));
    return {
      date: localDate(timeZone, new Date(page.created_time)),
      budget: topic.budget || null,
      timeline: topic.timeline || null,
      includes: topic.includes || [],
      screening: p['Screening Result']?.select?.name || null,
      stage: p.Stage?.select?.name || null,
    };
  });
}

// Every day in dates gets a total, zero when none came in. Splits only where a value exists.
export function toPoints(leads, arrivals, dates) {
  const inRange = new Set(dates);
  const counts = new Map();
  const add = (dimension, value, date) => {
    if (!inRange.has(date) || value === null || value === undefined || (dimension && value === '')) return;
    const k = `${dimension}\u0000${value}\u0000${date}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  };
  for (const d of dates) counts.set(`\u0000\u0000${d}`, 0);
  for (const l of leads) {
    add('', '', l.date);
    add('budget', l.budget, l.date);
    add('timeline', l.timeline, l.date);
    for (const i of l.includes) add('includes', i, l.date);
    add('screening', l.screening, l.date);
    add('stage', l.stage, l.date);
  }
  for (const a of arrivals) add('came_from', a.came_from, a.date);
  return [...counts.entries()].map(([k, value]) => {
    const [dimension, dimension_value, date] = k.split('\u0000');
    return { metric: 'quote_requests', dimension, dimension_value, date, value };
  });
}

export async function collect({ connection, timeZone, window, store, token, fetchImpl = fetch }) {
  const { dataSourceId, notionVersion } = connection.config;
  if (!dataSourceId || !notionVersion) throw new CollectorError('Connection is missing dataSourceId or notionVersion');
  if (!token) throw new CollectorError(`Worker secret ${connection.secret_ref || '(none)'} is not set`);
  const since = window.startsAt.toISOString();
  const pages = [];
  let cursor;
  for (let i = 0; i < MAX_PAGES; i++) {
    let res;
    try {
      res = await fetchImpl(`${ENDPOINT}/data_sources/${dataSourceId}/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Notion-Version': notionVersion, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filter: { timestamp: 'created_time', created_time: { on_or_after: since } },
          page_size: PAGE_SIZE,
          ...(cursor ? { start_cursor: cursor } : {}),
        }),
      });
    } catch {
      throw new CollectorError('Notion API unreachable');
    }
    if (!res.ok) throw new CollectorError(`Notion API returned HTTP ${res.status}`);
    const body = await res.json();
    pages.push(...(body.results || []));
    if (!body.has_more) break;
    cursor = body.next_cursor;
  }
  const leads = parseLeads(pages, timeZone);
  const arrivals = await store.quoteArrivals({ from: window.dates[0], to: window.dates.at(-1) });
  return { dates: window.dates, points: toPoints(leads, arrivals, window.dates) };
}
