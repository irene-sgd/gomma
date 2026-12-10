// AI summary for the Marketing tab. Runs on the cron after the sync, never on page load.
// It reads only stored figures (the same report the tab shows, for every report range), and its model,
// prompt, length and schedule come from summary_settings. A new summary is written at most once per
// schedule_minutes, and only when the figures changed since the last one.
import { buildReport, periodsFor, SUMMARY_RUN } from './report.js';

export { SUMMARY_RUN };

const ENDPOINT = 'https://api.anthropic.com/v1/messages';

export class SummaryError extends Error {}

// The figures the model reads: compact, and nothing the tab doesn't also show.
export function summaryInput(reports) {
  const value = (f) => (f ? f.value : null);
  const first = reports[0];
  return {
    brand: first.brand.name,
    today: first.to,
    source: 'Cloudflare Web Analytics',
    ranges: reports.map((r) => ({
      range: r.range.label,
      from: r.from,
      to: r.to,
      period_before: { from: r.previous.from, to: r.previous.to, fully_stored: r.previous.complete },
      visits: r.kpis.visits && { value: r.kpis.visits.value, period_before: r.kpis.visits.previous },
      page_views: r.kpis.page_views && { value: r.kpis.page_views.value, period_before: r.kpis.page_views.previous },
      daily_columns: ['date', 'visits', 'page_views', 'visits_period_before', 'page_views_period_before'],
      daily: r.daily.map((d) => [d.date, value(d.visits), value(d.page_views), d.prev_visits, d.prev_page_views]),
      top_pages: r.top_pages.map((p) => [p.path, p.page_views.value]),
      top_referrers: r.top_referrers.map((p) => [p.referrer, p.visits.value]),
    })),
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
  const input = summaryInput(reports);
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
