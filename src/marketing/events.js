// First-party events counted by the Worker, attributed to the brand that owns the requesting site.
import { brandScopeForHost, brandStore } from './store.js';
import { localDate } from './time.js';

export const QUOTE_SUBMITTED = 'quote_submitted';

// Never throws: an analytics failure must not affect the request that caused it.
export async function recordSiteEvent(env, request, name, now = new Date()) {
  try {
    if (!env.MARKETING_DB) return false;
    const origin = request.headers.get('Origin') || request.headers.get('Referer') || '';
    const host = origin ? new URL(origin).hostname : '';
    const scope = await brandScopeForHost(env, host);
    if (!scope) return false;
    await brandStore(env, scope).recordEvent(name, localDate(scope.timezone, now), now.toISOString());
    return true;
  } catch (err) {
    console.error('marketing event', name, err?.message);
    return false;
  }
}
