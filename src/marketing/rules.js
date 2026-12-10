// Matching for rules read from MARKETING_DB. Rules arrive sorted by priority, highest first.

export function matchPath(matchType, pattern, path) {
  if (matchType === 'exact') return path === pattern;
  if (matchType === 'prefix') return path.startsWith(pattern);
  if (matchType === 'suffix') return path.endsWith(pattern);
  return false;
}

export function groupForPath(rules, path) {
  const rule = rules.find((r) => matchPath(r.match_type, r.pattern, path));
  return rule ? { slug: rule.slug, name: rule.name, sort_order: rule.sort_order } : null;
}

export function matchHost(matchType, pattern, host, direct) {
  if (matchType === 'direct') return host === direct;
  if (host === direct) return false;
  if (matchType === 'any') return true;
  if (matchType === 'exact') return host === pattern;
  if (matchType === 'suffix') return host === pattern || host.endsWith(`.${pattern}`);
  if (matchType === 'contains') return host.includes(pattern);
  return false;
}

export function channelForHost(rules, host, direct) {
  return rules.find((r) => matchHost(r.match_type, r.pattern, host, direct))?.channel_key ?? null;
}
