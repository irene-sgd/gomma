// Cloudflare Web Analytics through the GraphQL Analytics API (rumPageloadEventsAdaptiveGroups).
// Metrics: visits and page_views per brand day, page_views per path, visits per referrer host.
// Page views are the group count and visits are sum.visits, the same fields the Web Analytics dashboard uses.
import { addDays, dayStart } from '../time.js';

export const SOURCE = 'cloudflare_web_analytics';
export const ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
export const TOP_N = 25;
const DAYS_PER_REQUEST = 8;

export class CollectorError extends Error {}

const FIELD = 'rumPageloadEventsAdaptiveGroups';

export function buildQuery(days) {
  const blocks = days.flatMap((_, i) => [
    `t${i}: ${FIELD}(limit: 1, filter: $d${i}) { count sum { visits } }`,
    `p${i}: ${FIELD}(limit: ${TOP_N}, filter: $d${i}, orderBy: [count_DESC]) { count dimensions { requestPath } }`,
    `r${i}: ${FIELD}(limit: ${TOP_N}, filter: $d${i}, orderBy: [sum_visits_DESC]) { sum { visits } dimensions { refererHost } }`,
  ]);
  const vars = days.map((_, i) => `$d${i}: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!`).join(', ');
  return `query ($account: String!, ${vars}) {
  viewer { accounts(filter: { accountTag: $account }) {
    ${blocks.join('\n    ')}
  } }
}`;
}

// Range totals for the windows the API serves, ending on the last brand day. Adaptive sampling means
// the sum of daily totals drifts from a single range aggregate, and the Web Analytics dashboard shows the aggregate.
export const WINDOWS = [7, 30];

export function buildWindowQuery() {
  const vars = WINDOWS.map((n) => `$w${n}: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!`).join(', ');
  const blocks = WINDOWS.map((n) => `w${n}: ${FIELD}(limit: 1, filter: $w${n}) { count sum { visits } }`);
  return `query ($account: String!, ${vars}) {
  viewer { accounts(filter: { accountTag: $account }) {
    ${blocks.join('\n    ')}
  } }
}`;
}

export function buildWindowVariables(config, timeZone, lastDay) {
  const base = { siteTag: config.siteTag, ...(config.host ? { requestHost: config.host } : {}) };
  const vars = { account: config.accountTag };
  for (const n of WINDOWS) {
    vars[`w${n}`] = { ...base, datetime_geq: dayStart(timeZone, addDays(lastDay, 1 - n)).toISOString(), datetime_lt: dayStart(timeZone, addDays(lastDay, 1)).toISOString() };
  }
  return vars;
}

export function parseWindowResponse(body, lastDay) {
  const account = accountOf(body);
  return WINDOWS.flatMap((n) => {
    const t = account[`w${n}`]?.[0];
    return [
      { metric: 'visits', dimension: 'window', dimension_value: `${n}d`, date: lastDay, value: t?.sum?.visits ?? 0 },
      { metric: 'page_views', dimension: 'window', dimension_value: `${n}d`, date: lastDay, value: t?.count ?? 0 },
    ];
  });
}

function accountOf(body) {
  if (!body || body.errors?.length) {
    throw new CollectorError(`Analytics API error: ${(body?.errors || []).map((e) => e.message).join('; ') || 'empty response'}`);
  }
  const account = body.data?.viewer?.accounts?.[0];
  if (!account) throw new CollectorError('Analytics API returned no account. Check accountTag and the token scope.');
  return account;
}

export function buildVariables(config, timeZone, days) {
  const base = { siteTag: config.siteTag, ...(config.host ? { requestHost: config.host } : {}) };
  const window = (from, to) => ({ ...base, datetime_geq: dayStart(timeZone, from).toISOString(), datetime_lt: dayStart(timeZone, to).toISOString() });
  const vars = { account: config.accountTag };
  days.forEach((d, i) => { vars[`d${i}`] = window(d, addDays(d, 1)); });
  return vars;
}

// Turns one GraphQL response into metric points. Every requested day gets a total, zero when no page loaded.
// Totals come from one aggregate per brand day, not summed hours, because sampled hours add up to less.
export function parseResponse(body, days) {
  const account = accountOf(body);
  const points = [];
  days.forEach((date, i) => {
    const t = account[`t${i}`]?.[0];
    points.push({ metric: 'visits', dimension: '', dimension_value: '', date, value: t?.sum?.visits ?? 0 });
    points.push({ metric: 'page_views', dimension: '', dimension_value: '', date, value: t?.count ?? 0 });
    for (const p of account[`p${i}`] || []) {
      if (!p.count) continue;
      points.push({ metric: 'page_views', dimension: 'path', dimension_value: p.dimensions.requestPath || '/', date, value: p.count });
    }
    // A visit is a page load whose referrer is another host, so self-referrals carry zero visits and drop out.
    for (const r of account[`r${i}`] || []) {
      const visits = r.sum?.visits ?? 0;
      if (!visits) continue;
      points.push({ metric: 'visits', dimension: 'referrer', dimension_value: r.dimensions.refererHost || '(direct)', date, value: visits });
    }
  });
  return points;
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

// Pulls the given brand days (oldest first, the last one is today) for one connection.
// Throws CollectorError on any failure, before anything is written.
export async function collect({ connection, timeZone, days, token, fetchImpl = fetch }) {
  const { config } = connection;
  if (!config.accountTag || !config.siteTag) throw new CollectorError('Connection is missing accountTag or siteTag');
  if (!token) throw new CollectorError(`Worker secret ${connection.secret_ref || '(none)'} is not set`);
  const points = [];
  for (let i = 0; i < days.length; i += DAYS_PER_REQUEST) {
    const chunk = days.slice(i, i + DAYS_PER_REQUEST);
    points.push(...parseResponse(await post(fetchImpl, token, buildQuery(chunk), buildVariables(config, timeZone, chunk)), chunk));
  }
  const lastDay = days.at(-1);
  points.push(...parseWindowResponse(await post(fetchImpl, token, buildWindowQuery(), buildWindowVariables(config, timeZone, lastDay)), lastDay));
  return points;
}
