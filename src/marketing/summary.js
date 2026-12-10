// AI summary for the Marketing tab. Runs on the cron after the sync, never on page load.
// It reads only stored figures (the whole stored history, see summaryInput), and its model, prompt,
// effort, length, schedule and site notes come from summary_settings. A new summary is written at most once per
// schedule_minutes, and only when the figures changed since the last one.
import { buildReport, periodsFor, SUMMARY_RUN, WEB } from './report.js';

export { SUMMARY_RUN };

const ENDPOINT = 'https://api.anthropic.com/v1/messages';

export class SummaryError extends Error {}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TOP_PATHS = 15;
const TOP_REFERRERS = 10;
const weekday = (ymd) => WEEKDAYS[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
const weekStart = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

// Weekly rows for one dimension: the most viewed values over the whole history, one count per week.
function byWeek(rows, weeks, limit) {
  const totals = new Map();
  const cells = new Map();
  for (const r of rows) {
    totals.set(r.dimension_value, (totals.get(r.dimension_value) || 0) + r.value);
    const k = `${r.dimension_value}|${weekStart(r.date)}`;
    cells.set(k, (cells.get(k) || 0) + r.value);
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name]) => [name, ...weeks.map((w) => cells.get(`${name}|${w}`) || 0)]);
}

// What the model reads. The tiles' own figures are included only so it knows what the owner already
// sees; the rest is the stored history underneath them: every day, and pages and referrers by week,
// so the model can judge what is normal before calling anything unusual. site_context is the owner's
// own notes on how the site is built, from summary_settings.
// Quote requests by week with how they split (budget, timeline, deliverables, screening, where they came
// from), and revenue against the forecast by month. Counts and totals only.
export function businessInput(rows, weeks) {
  const quotes = rows.filter((r) => r.metric === 'quote_requests');
  if (!quotes.length && !rows.some((r) => r.metric === 'revenue')) return null;
  const weekly = (filter) => weeks.map((w) => quotes.filter((r) => filter(r) && weekStart(r.date) === w).reduce((t, r) => t + r.value, 0));
  const splits = {};
  for (const dim of [...new Set(quotes.map((r) => r.dimension).filter(Boolean))]) {
    splits[dim] = byWeek(quotes.filter((r) => r.dimension === dim), weeks, TOP_PATHS);
  }
  const months = [...new Set(rows.filter((r) => r.metric === 'revenue').map((r) => r.date.slice(0, 7)))].sort();
  const rev = (m, kind) => rows.find((r) => r.metric === 'revenue' && r.date.slice(0, 7) === m && r.dimension_value === kind)?.value ?? null;
  return {
    quote_requests_weekly: weekly((r) => r.dimension === ''),
    quote_requests_by_week: splits,
    revenue_columns: ['month', 'actual', 'forecast'],
    revenue_by_month: months.map((m) => [m, rev(m, 'actual'), rev(m, 'forecast')]),
  };
}

// Search Console by week: totals, and the top queries and landing pages. Absent when nothing is stored.
export function searchInput(search, weeks) {
  if (!search.length) return undefined;
  const of = (metric, dimension) => search.filter((r) => r.metric === metric && r.dimension === dimension);
  const weekly = (metric) => weeks.map((w) => of(metric, '').filter((r) => weekStart(r.date) === w).reduce((t, r) => t + r.value, 0));
  const days = of('search_impressions', '').map((r) => r.date).sort();
  return {
    source: 'Google Search Console, about three days behind',
    to: days.at(-1) ?? null,
    weekly_impressions: weekly('search_impressions'),
    weekly_clicks: weekly('search_clicks'),
    impressions_by_query_and_week: byWeek(of('search_impressions', 'query'), weeks, TOP_PATHS),
    clicks_by_page_and_week: byWeek(of('search_clicks', 'page'), weeks, TOP_PATHS),
  };
}

export function summaryInput(reports, history, settings, business = [], search = []) {
  const first = reports[0];
  const totals = (metric) => new Map(history.filter((r) => r.metric === metric && r.dimension === '').map((r) => [r.date, r.value]));
  const visits = totals('visits');
  const views = totals('page_views');
  const days = [...visits.keys()].sort();
  const weeks = [...new Set(days.map(weekStart))];
  const weekTotal = (map, w) => days.filter((d) => weekStart(d) === w).reduce((t, d) => t + (map.get(d) || 0), 0);
  const of = (metric, dimension) => history.filter((r) => r.metric === metric && r.dimension === dimension);
  return {
    brand: first.brand.name,
    today: first.to,
    today_is_partial: true,
    source: 'Cloudflare Web Analytics',
    site_context: settings.site_context || null,
    already_on_screen: reports.map((r) => ({
      range: r.range.label,
      visits: r.kpis.visits && [r.kpis.visits.value, r.kpis.visits.previous],
      page_views: r.kpis.page_views && [r.kpis.page_views.value, r.kpis.page_views.previous],
      top_pages: r.top_pages.slice(0, 5).map((p) => p.path),
      top_referrers: r.top_referrers.slice(0, 5).map((p) => p.referrer),
    })),
    history: {
      from: days[0] ?? null,
      to: days.at(-1) ?? null,
      daily_columns: ['date', 'weekday', 'visits', 'page_views'],
      daily: days.map((d) => [d, weekday(d), visits.get(d) ?? null, views.get(d) ?? null]),
      weeks_start_monday: weeks,
      weekly_visits: weeks.map((w) => weekTotal(visits, w)),
      weekly_page_views: weeks.map((w) => weekTotal(views, w)),
      page_views_by_path_and_week: byWeek(of('page_views', 'path'), weeks, TOP_PATHS),
      visits_by_referrer_and_week: byWeek(of('visits', 'referrer'), weeks, TOP_REFERRERS),
    },
    business: businessInput(business, weeks),
    search: searchInput(search, weeks),
  };
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function ask({ settings, key, input, fetchImpl }) {
  let res;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: settings.model,
        max_tokens: settings.max_tokens,
        ...(settings.effort ? { output_config: { effort: settings.effort } } : {}),
        system: settings.system_prompt,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
      }),
    });
  } catch {
    throw new SummaryError('Anthropic API unreachable');
  }
  if (!res.ok) throw new SummaryError(`Anthropic API returned HTTP ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  if (!text) throw new SummaryError(`Anthropic API returned no text (stop reason ${data.stop_reason || 'unknown'})`);
  return { text, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null };
}

// Returns 'disabled' | 'not_due' | 'no_data' | 'unchanged' | 'written', or throws after recording the error.
export async function summarizeBrand(env, store, catalog, { now = () => new Date(), fetchImpl = fetch } = {}) {
  const settings = await store.summarySettings();
  if (!settings?.enabled) return 'disabled';
  const at = now();
  const last = await store.latestSummary();
  if (last && at.getTime() - Date.parse(last.generated_at) < settings.schedule_minutes * 60_000) return 'not_due';

  const scope = store.scope;
  const [connections, runs] = await Promise.all([store.connections(), store.runSummary()]);
  const reports = [];
  for (const range of catalog.ranges) {
    const p = periodsFor(range, scope.timezone, at);
    const points = await store.points({ from: p.prevFrom, to: p.to, metrics: ['visits', 'page_views'] });
    reports.push(buildReport({ scope, range, catalog, connections, runs, points, now: at }));
  }
  if (!reports.length || !reports.some((r) => r.has_data)) return 'no_data';
  const today = reports[0].to;
  const oldest = (await store.oldestDay(WEB)) ?? reports[0].from;
  const history = await store.points({ from: oldest, to: today, metrics: ['visits', 'page_views'] });
  const business = await store.points({ from: `${oldest.slice(0, 7)}-01`, to: today, metrics: ['quote_requests', 'revenue'] });
  const search = await store.points({ from: oldest, to: today, metrics: ['search_impressions', 'search_clicks'] });
  const input = summaryInput(reports, history.filter((r) => r.source === WEB), settings, business, search);
  const inputHash = await sha256(JSON.stringify({ model: settings.model, prompt: settings.system_prompt, input }));
  if (last?.input_hash === inputHash) return 'unchanged';

  const runId = await store.startRun(SUMMARY_RUN, at.toISOString());
  try {
    const key = env[settings.secret_ref];
    if (!key) throw new SummaryError(`Worker secret ${settings.secret_ref} is not set`);
    const out = await ask({ settings, key, input, fetchImpl });
    const generatedAt = now().toISOString();
    await store.addSummary({ generatedAt, model: settings.model, inputHash, dataTo: input.today, ...out });
    await store.finishRun(runId, { status: 'success', rows: 1, finishedAt: generatedAt });
    return 'written';
  } catch (err) {
    await store.finishRun(runId, { status: 'error', error: err?.message || 'Unknown error', finishedAt: now().toISOString() });
    throw err;
  }
}
