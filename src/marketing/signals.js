// The signal loop. Each cron run:
//   1. detectSignals: runs every enabled rule in signal_rules on the stored facts and opens a signal for
//      what it finds (one open signal per rule and subject at a time), expires open signals whose evidence
//      has aged out, and checks done signals whose follow-up period has passed, storing the outcome.
//   2. explainSignals: asks the model to explain the new signals and suggest one action each, with the
//      owner's earlier feedback and the measured outcomes in front of it.
// decideSignal records the owner's verdict. "not_useful" moves the rule's threshold by its adapt_step
// so the rule triggers less easily, and logs the change in rule_adjustments.
import { addDays, localDate } from './time.js';

export class SignalError extends Error {}

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const sum = (rows) => rows.reduce((t, r) => t + r.value, 0);
const round = (n) => Math.round(n * 100) / 100;

// Days d0..d1 inclusive.
const span = (from, to) => {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

// The current window ends yesterday, or lag_days earlier for a source that reports late (Search Console);
// baseline windows sit back to back before it.
export function windowsFor(rule, today) {
  const end = addDays(today, -1 - (rule.lag_days || 0));
  const current = { from: addDays(end, 1 - rule.window_days), to: end };
  const baseline = Array.from({ length: rule.baseline_windows }, (_, i) => {
    const to = addDays(current.from, -1 - i * rule.window_days);
    return { from: addDays(to, 1 - rule.window_days), to };
  });
  return { current, baseline };
}

const total = (rows, metric, dimension, subject, w) =>
  sum(rows.filter((r) => r.metric === metric && r.dimension === dimension && (subject === null || r.dimension_value === subject) && r.date >= w.from && r.date <= w.to));

// Days with a stored total, so a window before the data began is not read as zero.
const covered = (rows, metric, w) => {
  const have = new Set(rows.filter((r) => r.metric === metric && r.dimension === '').map((r) => r.date));
  return span(w.from, w.to).every((d) => have.has(d));
};

// Every day of the window stored for this subject.
const coveredSubject = (rows, metric, dimension, subject, w) => {
  const have = new Set(rows.filter((r) => r.metric === metric && r.dimension === dimension && r.dimension_value === subject).map((r) => r.date));
  return span(w.from, w.to).every((d) => have.has(d));
};

// Pure: what one rule finds in the stored rows. Returns [{ subject, facts }], largest first.
export function evaluateRule(rule, { rows, today, connections = [], runs = {}, sources = [], mentions = [], now }) {
  const { current, baseline } = windowsFor(rule, today);
  const window = { current, baseline };
  const subjectsOf = () => [...new Set(rows.filter((r) => r.metric === rule.metric && r.dimension === rule.dimension && r.date >= current.from && r.date <= current.to).map((r) => r.dimension_value))];
  const found = [];

  if (rule.kind === 'rise' || rule.kind === 'fall') {
    if (!covered(rows, rule.metric, current) || !baseline.every((w) => covered(rows, rule.metric, w))) return [];
    const subjects = rule.dimension ? subjectsOf() : [''];
    for (const subject of subjects) {
      const key = rule.dimension ? subject : '';
      if (rule.dimension && ![current, ...baseline].every((w) => coveredSubject(rows, rule.metric, rule.dimension, subject, w))) continue;
      const cur = total(rows, rule.metric, rule.dimension, rule.dimension ? subject : '', current);
      const base = baseline.map((w) => total(rows, rule.metric, rule.dimension, rule.dimension ? subject : '', w));
      const avg = sum(base.map((value) => ({ value }))) / base.length;
      const hit = rule.kind === 'rise'
        ? avg > 0 && cur >= rule.min_value && cur >= rule.threshold * avg
        : avg >= rule.min_value && cur <= rule.threshold * avg;
      if (hit) found.push({ subject: key, size: Math.abs(cur - avg), facts: { window, current: cur, baseline: base, baseline_average: round(avg), ratio: avg ? round(cur / avg) : null } });
    }
  } else if (rule.kind === 'new_value') {
    if (!baseline.every((w) => covered(rows, rule.metric, w))) return [];
    for (const subject of subjectsOf()) {
      const cur = total(rows, rule.metric, rule.dimension, subject, current);
      const base = baseline.map((w) => total(rows, rule.metric, rule.dimension, subject, w));
      if (cur >= rule.min_value && base.every((b) => b === 0)) found.push({ subject, size: cur, facts: { window, current: cur, baseline: base } });
    }
  } else if (rule.kind === 'zero_run') {
    if (!covered(rows, rule.metric, current)) return [];
    const cur = total(rows, rule.metric, '', '', current);
    const context = total(rows, rule.context_metric, '', '', current);
    if (cur === 0 && context >= rule.min_value) found.push({ subject: '', size: context, facts: { window, current: cur, [rule.context_metric]: context } });
  } else if (rule.kind === 'below_forecast') {
    const month = localDate('UTC', now).slice(0, 7);
    const months = rows.filter((r) => r.metric === rule.metric && r.dimension === rule.dimension && r.date.slice(0, 7) < month);
    const last = months.map((r) => r.date).sort().at(-1);
    if (last) {
      const actual = months.find((r) => r.date === last && r.dimension_value === 'actual')?.value;
      const forecast = months.find((r) => r.date === last && r.dimension_value === 'forecast')?.value;
      if (actual !== undefined && forecast > 0 && actual < rule.threshold * forecast) {
        found.push({ subject: last.slice(0, 7), size: forecast - actual, facts: { month: last.slice(0, 7), actual, forecast, share_of_forecast: round(actual / forecast) } });
      }
    }
  } else if (rule.kind === 'new_mention') {
    const since = addDays(today, -rule.window_days);
    for (const m of mentions) {
      if (m.date < since || m.score < rule.threshold) continue;
      found.push({ subject: m.url, size: m.score, facts: { source: m.source, title: m.title, text: m.text, author: m.author, url: m.url, published_at: m.published_at, score: m.score, matched: JSON.parse(m.matched_json) } });
    }
  } else if (rule.kind === 'source_stale') {
    const active = new Set(connections.map((c) => c.source));
    for (const s of sources) {
      if (!active.has(s.key) || !s.schedule_minutes) continue;
      const last = runs[s.key]?.last_success;
      const ageMinutes = last ? (now.getTime() - Date.parse(last)) / 60_000 : null;
      if (ageMinutes === null || ageMinutes > rule.threshold * s.schedule_minutes) {
        found.push({ subject: s.key, size: ageMinutes ?? Infinity, facts: { source: s.label, last_success: last ?? null, last_error: runs[s.key]?.last_error ?? null, schedule_minutes: s.schedule_minutes } });
      }
    }
  }
  return found.sort((a, b) => b.size - a.size).slice(0, rule.max_signals).map(({ subject, facts }) => ({ subject, facts }));
}

// Follow-up for a done signal: the same figure over follow_up_days before and after the day it was marked.
export function followUp(rule, signal, rows, today) {
  if (!['rise', 'fall', 'new_value', 'zero_run'].includes(rule.kind)) return null;
  const decided = localDate('UTC', new Date(signal.decided_at));
  const after = { from: addDays(decided, 1), to: addDays(decided, rule.follow_up_days) };
  if (after.to >= today) return null;
  const before = { from: addDays(decided, -rule.follow_up_days), to: addDays(decided, -1) };
  const metric = rule.metric;
  const dimension = rule.kind === 'zero_run' ? '' : rule.dimension;
  const subject = rule.dimension && rule.kind !== 'zero_run' ? signal.subject : '';
  const b = total(rows, metric, dimension, subject, before);
  const a = total(rows, metric, dimension, subject, after);
  const outcome = a > b ? 'up' : a < b ? 'down' : 'flat';
  return { outcome, facts: { metric, subject, before: { ...before, value: b }, after: { ...after, value: a } } };
}

export async function detectSignals(store, catalog, { now = () => new Date() } = {}) {
  const at = now();
  const today = localDate(store.scope.timezone, at);
  const rules = await store.signalRules();
  if (!rules.length) return 0;
  const longest = Math.max(...rules.map((r) => r.window_days * (r.baseline_windows + 1)), ...rules.map((r) => 2 * r.follow_up_days + 2));
  const from = addDays(today, -longest - 31);
  const metrics = [...new Set(rules.flatMap((r) => [r.metric, r.context_metric]).filter(Boolean))];
  const mentionWindow = Math.max(0, ...rules.filter((r) => r.kind === 'new_mention').map((r) => r.window_days));
  const [rows, connections, runs, mentions] = await Promise.all([
    store.points({ from, to: today, metrics }),
    store.connections(),
    store.runSummary(),
    mentionWindow ? store.mentionsSince(addDays(today, -mentionWindow)) : [],
  ]);

  let opened = 0;
  for (const rule of rules) {
    for (const f of evaluateRule(rule, { rows, today, connections, runs, sources: catalog.sources, mentions, now: at })) {
      if (await store.openSignal(rule.id, f.subject, today, f.facts, addDays(today, -rule.window_days))) opened += 1;
    }
  }
  // Open signals whose evidence window has passed without a verdict.
  for (const rule of rules) await store.expireSignals(rule.id, addDays(today, -2 * rule.window_days));
  // Outcomes of done actions.
  const byId = new Map(rules.map((r) => [r.id, r]));
  for (const s of await store.signalsAwaitingOutcome()) {
    const rule = byId.get(s.rule_id);
    const result = rule && followUp(rule, s, rows, today);
    if (result) await store.setOutcome(s.id, result.outcome, result.facts, at.toISOString());
  }
  return opened;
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
        system: settings.signal_prompt,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
      }),
    });
  } catch {
    throw new SignalError('Anthropic API unreachable');
  }
  if (!res.ok) throw new SignalError(`Anthropic API returned HTTP ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1);
  try {
    const out = JSON.parse(json);
    if (!Array.isArray(out)) throw new Error();
    return out;
  } catch {
    throw new SignalError('The model did not return a JSON list');
  }
}

export async function explainSignals(env, store, { now = () => new Date(), fetchImpl = fetch } = {}) {
  const pending = await store.unexplainedSignals();
  if (!pending.length) return 0;
  const settings = await store.summarySettings();
  if (!settings?.enabled || !settings.signal_prompt) return 0;
  const key = env[settings.secret_ref];
  if (!key) throw new SignalError(`Worker secret ${settings.secret_ref} is not set`);
  const input = {
    site_context: settings.site_context || null,
    signals: pending.map((s) => ({ id: s.id, rule: s.label, kind: s.kind, metric: s.metric, dimension: s.dimension || null, subject: s.subject || null, detected_on: s.detected_on, facts: JSON.parse(s.facts_json) })),
    history_of_feedback: (await store.decidedSignals(30)).map((s) => ({
      rule: s.label, subject: s.subject || null, action: s.action, verdict: s.status, outcome: s.outcome, outcome_facts: s.outcome_json ? JSON.parse(s.outcome_json) : null,
    })),
  };
  const out = await ask({ settings, key, input, fetchImpl });
  const ids = new Set(pending.map((s) => s.id));
  let n = 0;
  for (const o of out) {
    if (!ids.has(o?.id) || typeof o.explanation !== 'string' || typeof o.action !== 'string') continue;
    await store.explainSignal(o.id, o.explanation.trim().slice(0, 400), o.action.trim().slice(0, 400), settings.model, now().toISOString());
    n += 1;
  }
  return n;
}

export const VERDICTS = ['done', 'not_useful'];

export async function decideSignal(store, id, verdict, now = new Date()) {
  if (!VERDICTS.includes(verdict)) throw new SignalError('verdict');
  const signal = await store.decideSignal(id, verdict, now.toISOString());
  if (!signal) return null;
  if (verdict === 'not_useful') {
    const rule = await store.signalRule(signal.rule_id);
    if (rule && rule.adapt_step) await store.adjustThreshold(rule, rule.threshold + rule.adapt_step, signal.id, now.toISOString());
  }
  return signal;
}
