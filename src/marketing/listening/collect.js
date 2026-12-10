// The collector for every listening source. It searches for each enabled include term over the last
// lookback_days, scores each post against all listen_terms, keeps only posts at or above min_score
// (nothing below it is stored), and writes the kept count per day as metric 'mentions'.
import { addDays, localDate } from '../time.js';
import { scoreText } from './score.js';
import { ListenError, READS_WHOLE_FEED, SEARCHES } from './sources.js';

export { ListenError };

const lastDays = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

export function makeListeningCollector(source) {
  const search = SEARCHES[source];
  return async ({ store, connection, timeZone, today, now, fetchImpl = fetch }) => {
    const settings = await store.listenSettings();
    if (!settings) throw new ListenError('No listen_settings row for this brand');
    const terms = await store.listenTerms();
    const include = terms.filter((t) => t.kind === 'include');
    if (!include.length) throw new ListenError('No include terms in listen_terms');
    const dates = lastDays(today, settings.lookback_days);
    const since = new Date(now.getTime() - settings.lookback_days * 86_400_000);

    const posts = [];
    const asks = READS_WHOLE_FEED.has(source) ? [null] : include.map((t) => t.term);
    for (const term of asks) {
      posts.push(...(await search({ config: connection.config, term, since, limit: settings.max_results, fetchImpl })));
    }
    const seen = new Set();
    const kept = [];
    for (const p of posts) {
      if (!p.url || seen.has(p.external_id)) continue;
      seen.add(p.external_id);
      const { score, matched } = scoreText(`${p.title || ''} ${p.text || ''} ${p.url}`, terms);
      if (score < settings.min_score) continue;
      kept.push({ ...p, text: p.text ? p.text.slice(0, 500) : null, title: p.title ? p.title.slice(0, 300) : null, date: localDate(timeZone, new Date(p.published_at)), score, matched });
    }
    await store.saveMentions(source, kept, now.toISOString());
    const counts = await store.mentionCounts(source, dates[0], dates.at(-1));
    const points = dates.map((date) => ({ metric: 'mentions', dimension: '', dimension_value: '', date, value: counts[date] || 0 }));
    return { dates, points };
  };
}
