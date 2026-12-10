// Builds the Marketing tab report from stored rows and configuration. Pure: no I/O, no figure made up.
// Every figure is { value, source, synced_at }. Headline figures add { previous, change }, both null
// when the period before is not stored.
import { addDays, lastDays } from './time.js';

export const WEB = 'cloudflare_web_analytics';
// sync_runs.source for the AI summary job.
export const SUMMARY_RUN = 'ai_summary';
const TOP_ROWS = 10;

const latest = (a, b) => (!a || (b && b > a) ? b : a);
const figure = (value, source, synced_at) => ({ value, source, synced_at });
const sum = (rows) => rows.reduce((t, r) => t + r.value, 0);

export function periodsFor(range, timeZone, now) {
  const days = lastDays(timeZone, range.days, now);
  const prevDays = days.map((d) => addDays(d, -range.days));
  return { days, prevDays, from: days[0], to: days.at(-1), prevFrom: prevDays[0], prevTo: prevDays.at(-1) };
}

// Fills {name} placeholders from the connection config. No link unless every placeholder has a value.
export function consoleLink(template, config) {
  if (!template) return null;
  let missing = false;
  const url = template.replace(/\{(\w+)\}/g, (_, k) => {
    const v = config?.[k];
    if (v === undefined || v === null || v === '') missing = true;
    return encodeURIComponent(String(v ?? ''));
  });
  return missing ? null : url;
}

export function sourceStatuses(catalogSources, connections, runs, now) {
  const byKey = new Map(connections.map((c) => [c.source, c]));
  return catalogSources.map((s) => {
    const run = runs[s.key] || {};
    const connection = byKey.get(s.key);
    const base = { source: s.key, label: s.label, schedule_minutes: s.schedule_minutes, synced_at: run.last_success ?? null, link: null };
    if (!connection) return { ...base, status: 'not_connected' };
    const url = consoleLink(s.console_url, connection.config);
    const link = url && s.console_label ? { label: s.console_label, url } : null;
    if (s.schedule_minutes === 0) return { ...base, link, status: 'connected', last_error: null };
    const fresh = run.last_success && now.getTime() - Date.parse(run.last_success) <= 2 * s.schedule_minutes * 60_000;
    return { ...base, link, status: fresh ? 'connected' : 'stale', last_error: run.last_status === 'error' ? run.last_error : null };
  });
}

function top(rows, key, metric) {
  const groups = new Map();
  for (const r of rows) {
    const g = groups.get(r.dimension_value) || { value: 0, source: r.source, synced_at: null };
    g.value += r.value;
    g.synced_at = latest(g.synced_at, r.synced_at);
    groups.set(r.dimension_value, g);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].value - a[1].value || a[0].localeCompare(b[0]))
    .slice(0, TOP_ROWS)
    .map(([name, g]) => ({ [key]: name, [metric]: figure(g.value, g.source, g.synced_at) }));
}

export const SIGNALS_RUN = 'signals';
export const QUOTES = 'quote_requests';

// One signal as the page shows it: what was found, the model's explanation and action, and for a done
// one the measured outcome.
export const signalView = (s) => ({
  id: s.id, rule: s.rule, label: s.label, subject: s.subject || null, detected_on: s.detected_on,
  facts: JSON.parse(s.facts_json), status: s.status, explanation: s.explanation, action: s.action,
  decided_at: s.decided_at, outcome: s.outcome, outcome_facts: s.outcome_json ? JSON.parse(s.outcome_json) : null,
});

export function buildReport({ scope, range, catalog, connections, runs, points, summary = null, signals = [], now }) {
  const p = periodsFor(range, scope.timezone, now);
  const web = points.filter((r) => r.source === WEB);
  const inCur = (r) => r.date >= p.from && r.date <= p.to;
  const inPrev = (r) => r.date >= p.prevFrom && r.date <= p.prevTo;
  const totals = (metric) => web.filter((r) => r.metric === metric && r.dimension === '');
  const storedDays = new Set(totals('visits').map((r) => r.date));
  const prevComplete = p.prevDays.every((d) => storedDays.has(d));

  // The current period prefers the range aggregate stored for today, which is what the Web Analytics
  // dashboard shows; otherwise the sum of the daily totals. The period before prefers the sum of its daily
  // totals, so the tile agrees with the period before line on the chart: Cloudflare samples older data
  // more coarsely, and its aggregate for the period before can disagree with its own daily figures.
  const kpi = (metric) => {
    const win = (key) => web.find((r) => r.metric === metric && r.dimension === 'window' && r.dimension_value === key && r.date === p.to);
    const cur = win(range.key);
    const daily = totals(metric).filter(inCur);
    if (!cur && !daily.length) return null;
    const value = cur ? cur.value : sum(daily);
    const prevWin = win(`${range.key}_prev`);
    const previous = prevComplete ? sum(totals(metric).filter(inPrev)) : prevWin ? prevWin.value : null;
    const synced = cur ? cur.synced_at : daily.reduce((at, r) => latest(at, r.synced_at), null);
    return { ...figure(value, WEB, synced), previous, change: previous === null ? null : value - previous };
  };

  // A count summed from daily totals over one or more sources (zero days are stored), for the period and
  // the one before. The period before needs every one of its days stored for each source.
  const counted = (metric) => {
    const rows = points.filter((r) => r.metric === metric && r.dimension === '');
    const daily = rows.filter(inCur);
    if (!daily.length) return null;
    const value = sum(daily);
    const bySource = new Map();
    for (const r of rows) bySource.set(r.source, (bySource.get(r.source) || new Set()).add(r.date));
    const prevComplete = [...bySource.values()].every((days) => p.prevDays.every((d) => days.has(d)));
    const previous = prevComplete ? sum(rows.filter(inPrev)) : null;
    const synced = daily.reduce((at, r) => latest(at, r.synced_at), null);
    // Several sources add up to one figure: source lists them, comma separated, in catalogue order.
    const order = catalog.sources.map((x) => x.key);
    const sources = [...new Set(daily.map((r) => r.source))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return { ...figure(value, sources.join(','), synced), previous, change: previous === null ? null : value - previous };
  };

  const byDate = (metric) => new Map(totals(metric).map((r) => [r.date, r]));
  const visits = byDate('visits');
  const views = byDate('page_views');
  const cell = (map, date) => {
    const r = map.get(date);
    return r ? figure(r.value, r.source, r.synced_at) : null;
  };
  const daily = p.days.map((date, i) => ({
    date,
    visits: cell(visits, date),
    page_views: cell(views, date),
    prev_visits: prevComplete ? visits.get(p.prevDays[i])?.value ?? null : null,
    prev_page_views: prevComplete ? views.get(p.prevDays[i])?.value ?? null : null,
  }));

  const cur = web.filter(inCur);
  return {
    brand: { slug: scope.slug, name: scope.name, timezone: scope.timezone },
    range,
    ranges: catalog.ranges,
    from: p.from,
    to: p.to,
    previous: { from: p.prevFrom, to: p.prevTo, complete: prevComplete },
    generated_at: now.toISOString(),
    has_data: p.days.some((d) => storedDays.has(d)),
    sources: sourceStatuses(catalog.sources, connections, runs, now),
    summary_error: runs[SUMMARY_RUN]?.last_status === 'error' ? runs[SUMMARY_RUN].last_error : null,
    summary: summary ? { text: summary.text, generated_at: summary.generated_at, data_to: summary.data_to, model: summary.model } : null,
    signals_error: runs[SIGNALS_RUN]?.last_status === 'error' ? runs[SIGNALS_RUN].last_error : null,
    signals: signals.map(signalView),
    kpis: { visits: kpi('visits'), page_views: kpi('page_views'), quote_requests: counted(QUOTES), mentions: counted('mentions') },
    daily,
    top_pages: top(cur.filter((r) => r.metric === 'page_views' && r.dimension === 'path'), 'path', 'page_views'),
    top_referrers: top(cur.filter((r) => r.metric === 'visits' && r.dimension === 'referrer'), 'referrer', 'visits'),
    // Search Console runs about three days behind, so this covers the days of the period it has finalised.
    top_searches: top(points.filter((r) => inCur(r) && r.metric === 'search_impressions' && r.dimension === 'query' && r.value > 0), 'query', 'impressions'),
  };
}
