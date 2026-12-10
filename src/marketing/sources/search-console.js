// Google Search Console, through the Search Analytics API with the service account (read-only scope).
// Stores per day: search_impressions and search_clicks as totals, per query and per landing page.
// Search Console finalises a day about three days late, so every run re-reads the requested days plus
// the connection's lagDays before them. Within the days read, every query and page seen gets a stored
// zero on the days it had none, so a query can be judged against its own baseline.
import { addDays } from '../time.js';
import { googleAccessToken } from '../google/auth.js';

export const SOURCE = 'search_console';
export const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const API = 'https://www.googleapis.com/webmasters/v3/sites';
const PAGE = 25000;

export class CollectorError extends Error {}

const METRICS = [['search_impressions', 'impressions'], ['search_clicks', 'clicks']];

async function query(fetchImpl, token, siteUrl, body) {
  const rows = [];
  for (let startRow = 0; ; startRow += PAGE) {
    let res;
    try {
      res = await fetchImpl(`${API}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, rowLimit: PAGE, startRow }),
      });
    } catch {
      throw new CollectorError('Search Console unreachable');
    }
    if (res.status === 403) throw new CollectorError('Search Console refused access. Add the service account as a user on the property.');
    if (!res.ok) throw new CollectorError(`Search Console returned HTTP ${res.status}`);
    const page = (await res.json()).rows || [];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

// Pure: API rows into metric points for the given dates.
export function toPoints({ totals, queries, pages }, dates, { pageBase } = {}) {
  const inRange = new Set(dates);
  const points = [];
  const byDate = new Map(totals.map((r) => [r.keys[0], r]));
  for (const date of dates) {
    const r = byDate.get(date);
    for (const [metric, field] of METRICS) points.push({ metric, dimension: '', dimension_value: '', date, value: r?.[field] ?? 0 });
  }
  const dimensional = (rows, dimension, clean) => {
    const seen = new Map();
    for (const r of rows) {
      const [date, raw] = r.keys;
      if (!inRange.has(date)) continue;
      const value = clean(raw);
      const m = seen.get(value) || new Map();
      const prev = m.get(date) || { impressions: 0, clicks: 0 };
      m.set(date, { impressions: prev.impressions + (r.impressions || 0), clicks: prev.clicks + (r.clicks || 0) });
      seen.set(value, m);
    }
    for (const [value, m] of seen) {
      for (const date of dates) {
        const v = m.get(date);
        for (const [metric, field] of METRICS) points.push({ metric, dimension, dimension_value: value, date, value: v?.[field] ?? 0 });
      }
    }
  };
  dimensional(queries, 'query', (q) => q);
  // Pages are stored as paths on the site, like Web Analytics paths.
  dimensional(pages, 'page', (u) => {
    try { const url = new URL(u); return pageBase && url.origin !== pageBase ? u : url.pathname || '/'; } catch { return u; }
  });
  return points;
}

export async function collect({ env, connection, days, today, fetchImpl }) {
  const { siteUrl, lagDays = 3, pageBase } = connection.config;
  if (!siteUrl) throw new CollectorError('Search Console connection has no siteUrl');
  const from = addDays(days[0], -lagDays);
  const dates = [];
  for (let d = from; d <= today; d = addDays(d, 1)) dates.push(d);
  const token = await googleAccessToken(env, SCOPE, { fetchImpl });
  const range = { startDate: dates[0], endDate: dates[dates.length - 1], type: 'web' };
  const [totals, queries, pages] = await Promise.all([
    query(fetchImpl, token, siteUrl, { ...range, dimensions: ['date'] }),
    query(fetchImpl, token, siteUrl, { ...range, dimensions: ['date', 'query'] }),
    query(fetchImpl, token, siteUrl, { ...range, dimensions: ['date', 'page'] }),
  ]);
  // Days Search Console has not finalised yet are left out, so they are not stored as zero.
  const last = totals.reduce((at, r) => (r.keys[0] > at ? r.keys[0] : at), '');
  const final = last ? dates.filter((d) => d <= last) : [];
  return { dates: final, points: toPoints({ totals, queries, pages }, final, { pageBase }) };
}
