// Where a quote request came from, as the quote form reports it in its came_from field: the path of the
// brand's own page the visitor was on before the form, another site's host, or "direct". Stored as a
// count against the brand that owns the sending site; nothing personal is kept.
import { brandScopeForDomain, brandStore } from './store.js';
import { localDate } from './time.js';

const PATH = /^\/[A-Za-z0-9/_.~-]{0,119}$/;
const HOST = /^[a-z0-9.-]{1,253}$/;

export function normalizeCameFrom(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (PATH.test(v)) return v;
  if (HOST.test(v.toLowerCase()) && v.includes('.')) return v.toLowerCase();
  return 'direct';
}

export async function recordArrival(env, origin, value, now = new Date()) {
  const domain = new URL(origin).hostname.replace(/^www\./, '');
  const scope = await brandScopeForDomain(env, domain);
  if (!scope) return false;
  await brandStore(env, scope).addQuoteArrival({ date: localDate(scope.timezone, now), occurredAt: now.toISOString(), cameFrom: normalizeCameFrom(value) });
  return true;
}
