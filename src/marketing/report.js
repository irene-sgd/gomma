// Builds the marketing report from stored rows and configuration. Pure: no I/O, no figures made up.
// Every figure is { value, source, synced_at }; comparisons add { previous, change } where the
// previous period is fully covered by stored data, otherwise previous and change are null.
import { channelForHost, groupForPath, matchPath } from './rules.js';
import { addDays, lastDays } from './time.js';

export const WEB = 'cloudflare_web_analytics';
export const EVENTS = 'site_events';
const DIRECT = '(direct)';
const TOP_PAGES = 10;
const TOP_AUDIENCE = 6;

const latest = (a, b) => (!a || (b && b > a) ? b : a);
const sum = (rows) => rows.reduce((t, r) => t + r.value, 0);
const syncedOf = (rows) => rows.reduce((at, r) => latest(at, r.synced_at), null);

export function periodsFor(range, timeZone, now) {
  const days = lastDays(timeZone, range.days, now);
  const prevDays = days.map((d) => addDays(d, -range.days));
  return { days, prevDays, from: days[0], to: days.at(-1), prevFrom: prevDays[0], prevTo: prevDays.at(-1) };
}

export function sourceStatuses(catalogSources, connections, runs, now) {
  const connected = new Set(connections.map((c) => c.source));
  const list = catalogSources.map((s) => {
    const run = runs[s.key] || {};
    const base = { source: s.key, label: s.label, schedule_minutes: s.schedule_minutes, synced_at: run.last_success ?? null };
    if (!connected.has(s.key)) return { ...base, status: 'not_connected' };
    if (s.schedule_minutes === 0) return { ...base, status: 'connected', last_error: null };
    const fresh = run.last_success && now.getTime() - Date.parse(run.last_success) <= 2 * s.schedule_minutes * 60_000;
    return { ...base, status: fresh ? 'connected' : 'stale', last_error: run.last_status === 'error' ? run.last_error : null };
  });
  return { connected: list.filter((s) => s.status !== 'not_connected').length, total: list.length, list };
}

const compare = (value, previous) => ({
  previous,
  change: value === null || previous === null ? null : value - previous,
});

// Weekly buckets start on Monday.
function bucketStart(date, bucket) {
  if (bucket !== 'week') return date;
  const dow = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

export function buildReport({ scope, range, catalog, connections, runs, points, events, rules, funnels, notes, now }) {
  const p = periodsFor(range, scope.timezone, now);
  const inCur = (r) => r.date >= p.from && r.date <= p.to;
  const inPrev = (r) => r.date >= p.prevFrom && r.date <= p.prevTo;
  const web = points.filter((r) => r.source === WEB);
  const of = (metric, dimension) => web.filter((r) => r.metric === metric && r.dimension === dimension);

  const totalsDays = new Set(of('visits', '').map((r) => r.date));
  const coveredCur = p.days.some((d) => totalsDays.has(d));
  const coveredPrev = p.prevDays.every((d) => totalsDays.has(d));
  const generatedAt = now.toISOString();

  // KPIs: Cloudflare range totals stored for today when present, else the sum of daily totals.
  const kpi = (metric) => {
    const win = (key) => of(metric, 'window').find((r) => r.dimension_value === key && r.date === p.to);
    const cur = win(range.key);
    const daily = of(metric, '').filter(inCur);
    if (!cur && !daily.length) return null;
    const value = cur ? cur.value : sum(daily);
    const prevWin = win(`${range.key}_prev`);
    const previous = prevWin ? prevWin.value : coveredPrev ? sum(of(metric, '').filter(inPrev)) : null;
    return { value, source: WEB, synced_at: cur ? cur.synced_at : syncedOf(daily), ...compare(value, previous) };
  };

  const eventFigure = (name) => {
    const cur = events.filter((e) => e.name === name && inCur(e));
    const prev = events.filter((e) => e.name === name && inPrev(e));
    const value = cur.reduce((t, e) => t + e.n, 0);
    return { value, source: EVENTS, synced_at: generatedAt, ...compare(value, prev.reduce((t, e) => t + e.n, 0)) };
  };

  // Trend, bucketed by day or week, with the previous period aligned by position.
  const series = (dates) => {
    const out = new Map();
    for (const d of dates) {
      const key = bucketStart(d, range.bucket);
      if (!out.has(key)) out.set(key, { start: key, visits: null, page_views: null });
    }
    for (const metric of ['visits', 'page_views']) {
      for (const r of of(metric, '')) {
        if (!dates.includes(r.date)) continue;
        const b = out.get(bucketStart(r.date, range.bucket));
        b[metric] = (b[metric] ?? 0) + r.value;
      }
    }
    return [...out.values()];
  };
  const cur = series(p.days);
  const prev = coveredPrev ? series(p.prevDays) : [];
  const trend = cur.map((b, i) => ({
    start: b.start,
    visits: b.visits,
    page_views: b.page_views,
    prev_visits: prev[i]?.visits ?? null,
    prev_page_views: prev[i]?.page_views ?? null,
  }));

  // Page groups: entries (visits that started on a page) and page views, current and previous.
  const groupOf = (path) => groupForPath(rules, path) ?? { slug: 'unmatched', name: path, sort_order: 999 };
  const groups = new Map();
  const groupRow = (g) => {
    if (!groups.has(g.slug)) groups.set(g.slug, { slug: g.slug, name: g.name, sort_order: g.sort_order, entries: 0, page_views: 0, prev_entries: 0, prev_page_views: 0, synced_at: null });
    return groups.get(g.slug);
  };
  for (const [metric, field] of [['visits', 'entries'], ['page_views', 'page_views']]) {
    for (const r of of(metric, 'path')) {
      if (inCur(r)) {
        const row = groupRow(groupOf(r.dimension_value));
        row[field] += r.value;
        row.synced_at = latest(row.synced_at, r.synced_at);
      } else if (inPrev(r)) {
        groupRow(groupOf(r.dimension_value))[`prev_${field}`] += r.value;
      }
    }
  }
  const groupList = [...groups.values()]
    .filter((g) => g.entries || g.page_views)
    .sort((a, b) => b.entries - a.entries || b.page_views - a.page_views || a.sort_order - b.sort_order)
    .map((g) => ({
      slug: g.slug,
      name: g.name,
      entries: { value: g.entries, source: WEB, synced_at: g.synced_at, ...compare(g.entries, coveredPrev ? g.prev_entries : null) },
      page_views: { value: g.page_views, source: WEB, synced_at: g.synced_at, ...compare(g.page_views, coveredPrev ? g.prev_page_views : null) },
    }));

  // Top pages within the range.
  const pages = new Map();
  for (const [metric, field] of [['page_views', 'page_views'], ['visits', 'entries']]) {
    for (const r of of(metric, 'path').filter(inCur)) {
      const row = pages.get(r.dimension_value) || { path: r.dimension_value, group: groupOf(r.dimension_value).name, page_views: 0, entries: 0, synced_at: null };
      row[field] += r.value;
      row.synced_at = latest(row.synced_at, r.synced_at);
      pages.set(r.dimension_value, row);
    }
  }
  const topPages = [...pages.values()]
    .sort((a, b) => b.page_views - a.page_views || a.path.localeCompare(b.path))
    .slice(0, TOP_PAGES)
    .map((r) => ({
      path: r.path,
      group: r.group,
      page_views: { value: r.page_views, source: WEB, synced_at: r.synced_at },
      entries: { value: r.entries, source: WEB, synced_at: r.synced_at },
    }));

  // Channels from referrer host and landing page.
  const channels = new Map(catalog.channels.map((c, i) => [c.key, { key: c.key, label: c.label, order: i, visits: 0, prev: 0, synced_at: null, groups: new Map(), referrers: new Map() }]));
  for (const r of of('visits', 'landing')) {
    const key = channelForHost(catalog.channelRules, r.dimension_value, DIRECT);
    const c = channels.get(key);
    if (!c) continue;
    if (inPrev(r)) { c.prev += r.value; continue; }
    if (!inCur(r)) continue;
    c.visits += r.value;
    c.synced_at = latest(c.synced_at, r.synced_at);
    const g = groupOf(r.dimension_value2).name;
    c.groups.set(g, (c.groups.get(g) || 0) + r.value);
    if (r.dimension_value !== DIRECT) c.referrers.set(r.dimension_value, (c.referrers.get(r.dimension_value) || 0) + r.value);
  }
  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
  const channelList = [...channels.values()]
    .filter((c) => c.visits || (coveredPrev && c.prev))
    .sort((a, b) => b.visits - a.visits || a.order - b.order)
    .map((c) => ({
      key: c.key,
      label: c.label,
      visits: { value: c.visits, source: WEB, synced_at: c.synced_at, ...compare(c.visits, coveredPrev ? c.prev : null) },
      top_landing: top(c.groups, 1)[0]?.[0] ?? null,
      referrers: top(c.referrers, 3).map(([host, value]) => ({ host, visits: { value, source: WEB, synced_at: c.synced_at } })),
    }));

  // Funnels: each step defined in funnel_steps.
  const visitsKpi = kpi('visits');
  const funnelList = funnels.map((f) => {
    const steps = f.steps.map((s) => {
      let fig;
      if (s.kind === 'visits') fig = visitsKpi ? { value: visitsKpi.value, source: WEB, synced_at: visitsKpi.synced_at } : null;
      else if (s.kind === 'page_views') {
        const rows = of('page_views', 'path').filter((r) => inCur(r) && matchPath(s.match_type, s.pattern, r.dimension_value));
        fig = coveredCur ? { value: sum(rows), source: WEB, synced_at: syncedOf(rows) ?? visitsKpi?.synced_at ?? null } : null;
      } else {
        const e = eventFigure(s.event_name);
        fig = { value: e.value, source: e.source, synced_at: e.synced_at };
      }
      return { position: s.position, label: s.label, ...(fig ? { figure: fig } : { figure: null }) };
    });
    return {
      slug: f.slug,
      name: f.name,
      steps: steps.map((s, i) => {
        const prevValue = i > 0 ? steps[i - 1].figure?.value : null;
        const first = steps[0].figure?.value;
        const v = s.figure?.value;
        return {
          ...s,
          rate_from_previous: i > 0 && v != null && prevValue ? v / prevValue : null,
          rate_from_start: i > 0 && v != null && first ? v / first : null,
        };
      }),
    };
  });

  // Audience: visits by country and device, as shares of the visits in those rows.
  const audience = (dimension) => {
    const rows = of('visits', dimension).filter(inCur);
    const total = sum(rows);
    const by = new Map();
    for (const r of rows) by.set(r.dimension_value, (by.get(r.dimension_value) || 0) + r.value);
    return top(by, TOP_AUDIENCE).map(([name, value]) => ({ name, visits: { value, source: WEB, synced_at: syncedOf(rows) }, share: total ? value / total : null }));
  };

  const kpis = { visits: visitsKpi, page_views: kpi('page_views'), quotes: eventFigure('quote_submitted') };
  const report = {
    brand: { slug: scope.slug, name: scope.name, timezone: scope.timezone },
    range,
    ranges: catalog.ranges,
    from: p.from,
    to: p.to,
    previous: { from: p.prevFrom, to: p.prevTo, complete: coveredPrev },
    generated_at: generatedAt,
    has_data: coveredCur,
    sources: sourceStatuses(catalog.sources, connections, runs, now),
    kpis,
    trend,
    notes,
    groups: groupList,
    top_pages: topPages,
    channels: channelList,
    funnels: funnelList,
    audience: { countries: audience('country'), devices: audience('device') },
  };
  report.summary = summarize(report);
  return report;
}

const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

// One plain sentence pair built from the report. Says nothing it can't back with a figure.
export function summarize(r) {
  if (!r.has_data || !r.kpis.visits) return null;
  const parts = [];
  const v = r.kpis.visits;
  let lead = `Last ${r.range.label}: ${plural(v.value, 'visit', 'visits')}`;
  if (v.change !== null && v.change !== undefined) {
    lead += v.change === 0 ? ', the same as the period before' : `, ${v.change > 0 ? 'up' : 'down'} ${Math.abs(v.change).toLocaleString('en')} on the period before`;
  }
  parts.push(`${lead}.`);
  const channel = r.channels[0];
  const landing = r.groups.find((g) => g.entries.value > 0);
  if (channel && channel.visits.value > 0) {
    parts.push(`Most came from ${channel.label.toLowerCase()}${landing ? ` and landed on ${landing.name}` : ''}.`);
  }
  const quote = r.funnels[0]?.steps.at(-1);
  if (quote?.figure) parts.push(`${quote.label}: ${quote.figure.value.toLocaleString('en')}.`);
  return parts.join(' ');
}
