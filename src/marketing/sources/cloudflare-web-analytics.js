// Cloudflare Web Analytics through the GraphQL Analytics API (rumPageloadEventsAdaptiveGroups).
//
// Per brand day it stores:
//   visits, page_views                     totals ('' dimension)
//   page_views and visits per path         'path' (visits per path are entries: visits that started there)
//   visits per referrer host and landing   'landing' (dimension_value host, dimension_value2 path)
//   visits per country                     'country'
//   visits per device type                 'device'
// and, on the last day, a Cloudflare total for every report range and the period before it ('window').
// Page views are the group count and visits are sum.visits, the fields the Web Analytics dashboard uses.
// A visit is a page load whose referrer is another host or empty, so internal navigation has zero visits.
import { addDays, dayStart } from '../time.js';

export const SOURCE = 'cloudflare_web_analytics';
export const ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
export const TOP_N = 50;
export const DIRECT = '(direct)';
// Five blocks per day; Cloudflare refuses a request with too many nodes (60 failed, 50 passed).
export const DAYS_PER_REQUEST = 8;

export class CollectorError extends Error {}

const FIELD = 'rumPageloadEventsAdaptiveGroups';
const FILTER = 'AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject';

const baseFilter = (config) => ({ siteTag: config.siteTag, bot: 0, ...(config.host ? { requestHost: config.host } : {}) });
const windowFilter = (config, timeZone, from, toExclusive) => ({
  ...baseFilter(config),
  datetime_geq: dayStart(timeZone, from).toISOString(),
  datetime_lt: dayStart(timeZone, toExclusive).toISOString(),
});

export function buildQuery(days) {
  const blocks = days.flatMap((_, i) => [
    `t${i}: ${FIELD}(limit: 1, filter: $d${i}) { count sum { visits } }`,
    `p${i}: ${FIELD}(limit: ${TOP_N}, filter: $d${i}, orderBy: [count_DESC]) { count sum { visits } dimensions { requestPath } }`,
    `l${i}: ${FIELD}(limit: ${TOP_N}, filter: $d${i}, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { refererHost requestPath } }`,
    `c${i}: ${FIELD}(limit: ${TOP_N}, filter: $d${i}, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { countryName } }`,
    `v${i}: ${FIELD}(limit: 10, filter: $d${i}, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { deviceType } }`,
  ]);
  const vars = days.map((_, i) => `$d${i}: ${FILTER}!`).join(', ');
  return `query ($account: String!, ${vars}) {
  viewer { accounts(filter: { accountTag: $account }) {
    ${blocks.join('\n    ')}
  } }
}`;
}

export function buildVariables(config, timeZone, days) {
  const vars = { account: config.accountTag };
  days.forEach((d, i) => { vars[`d${i}`] = windowFilter(config, timeZone, d, addDays(d, 1)); });
  return vars;
}

// Range totals ending on lastDay, and the same length just before. Adaptive sampling means summed
// daily totals drift from one range total, and the Web Analytics dashboard shows the range total.
export function windowsFor(ranges, lastDay) {
  return ranges.flatMap((r) => [
    { key: r.key, from: addDays(lastDay, 1 - r.days), to: lastDay },
    { key: `${r.key}_prev`, from: addDays(lastDay, 1 - 2 * r.days), to: addDays(lastDay, -r.days) },
  ]);
}

export function buildWindowQuery(windows) {
  const vars = windows.map((_, i) => `$w${i}: ${FILTER}!`).join(', ');
  const blocks = windows.map((_, i) => `w${i}: ${FIELD}(limit: 1, filter: $w${i}) { count sum { visits } }`);
  return `query ($account: String!, ${vars}) {
  viewer { accounts(filter: { accountTag: $account }) {
    ${blocks.join('\n    ')}
  } }
}`;
}

export function buildWindowVariables(config, timeZone, windows) {
  const vars = { account: config.accountTag };
  windows.forEach((w, i) => { vars[`w${i}`] = windowFilter(config, timeZone, w.from, addDays(w.to, 1)); });
  return vars;
}

function accountOf(body) {
  if (!body || body.errors?.length) {
    throw new CollectorError(`Analytics API error: ${(body?.errors || []).map((e) => e.message).join('; ') || 'empty response'}`);
  }
  const account = body.data?.viewer?.accounts?.[0];
  if (!account) throw new CollectorError('Analytics API returned no account. Check accountTag and the token scope.');
  return account;
}

const point = (metric, dimension, value, date, dimension_value = '', dimension_value2 = '') =>
  ({ metric, dimension, dimension_value, dimension_value2, date, value });

// Turns one GraphQL response into metric points. Every requested day gets a total, zero when no page loaded.
export function parseResponse(body, days) {
  const account = accountOf(body);
  const points = [];
  days.forEach((date, i) => {
    const t = account[`t${i}`]?.[0];
    points.push(point('visits', '', t?.sum?.visits ?? 0, date), point('page_views', '', t?.count ?? 0, date));
    for (const p of account[`p${i}`] || []) {
      const path = p.dimensions.requestPath || '/';
      if (p.count) points.push(point('page_views', 'path', p.count, date, path));
      if (p.sum?.visits) points.push(point('visits', 'path', p.sum.visits, date, path));
    }
    for (const l of account[`l${i}`] || []) {
      if (!l.sum?.visits) continue;
      points.push(point('visits', 'landing', l.sum.visits, date, l.dimensions.refererHost || DIRECT, l.dimensions.requestPath || '/'));
    }
    for (const c of account[`c${i}`] || []) {
      if (c.sum?.visits) points.push(point('visits', 'country', c.sum.visits, date, c.dimensions.countryName || 'Unknown'));
    }
    for (const v of account[`v${i}`] || []) {
      if (v.sum?.visits) points.push(point('visits', 'device', v.sum.visits, date, v.dimensions.deviceType || 'unknown'));
    }
  });
  return points;
}

export function parseWindowResponse(body, windows, lastDay) {
  const account = accountOf(body);
  return windows.flatMap((w, i) => {
    const t = account[`w${i}`]?.[0];
    return [point('visits', 'window', t?.sum?.visits ?? 0, lastDay, w.key), point('page_views', 'window', t?.count ?? 0, lastDay, w.key)];
  });
}

async function post(fetchImpl, token, query, variables) {
  let res;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new CollectorError('Analytics API unreachable');
  }
  if (!res.ok) throw new CollectorError(`Analytics API returned HTTP ${res.status}`);
  return res.json();
}

// Pulls the given brand days for one connection, plus range totals ending on `today`.
// Throws CollectorError on any failure, before anything is written.
export async function collect({ connection, timeZone, days, today, ranges, token, fetchImpl = fetch }) {
  const { config } = connection;
  if (!config.accountTag || !config.siteTag) throw new CollectorError('Connection is missing accountTag or siteTag');
  if (!token) throw new CollectorError(`Worker secret ${connection.secret_ref || '(none)'} is not set`);
  const points = [];
  for (let i = 0; i < days.length; i += DAYS_PER_REQUEST) {
    const chunk = days.slice(i, i + DAYS_PER_REQUEST);
    points.push(...parseResponse(await post(fetchImpl, token, buildQuery(chunk), buildVariables(config, timeZone, chunk)), chunk));
  }
  if (ranges?.length) {
    const windows = windowsFor(ranges, today);
    points.push(...parseWindowResponse(await post(fetchImpl, token, buildWindowQuery(windows), buildWindowVariables(config, timeZone, windows)), windows, today));
  }
  return points;
}
