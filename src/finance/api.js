import { verifyAccess } from './access.js';
import { businessRows, monthlyHistory, parseCategoryFlags, monthSummary, parseAccounts, parseForecast, publicTransactions } from './ledger.js';
import { readLedger } from './d1.js';
import { readForecast } from './sheets.js';
import { buildPortfolio } from './portfolio.js';

// Ledger and accounts from finance-dashboard's D1, forecast from the Financial Model sheet.
export async function readFinanceData(env, deps = {}) {
  const [{ ledger, accounts, categories, portfolio }, forecast] = await Promise.all([readLedger(env), readForecast(env, deps)]);
  return { ledger, accounts, categories, portfolio, forecast };
}

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });

const bangkokMonth = (now = new Date()) => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 7);

export function buildPayload({ ledger, accounts, categories, portfolio, forecast }, now = new Date()) {
  const accs = parseAccounts(accounts);
  const rows = businessRows(ledger, accs, parseCategoryFlags(categories));
  const fc = parseForecast(forecast);
  const current = bangkokMonth(now);
  const months = Object.keys(fc).sort().map((month) => ({
    ...monthSummary(month, rows, accs, fc),
    status: month < current ? 'past' : month === current ? 'current' : 'future',
  }));
  return { generatedAt: now.toISOString(), currentMonth: current, months, history: monthlyHistory(rows, accs, current), transactions: publicTransactions(rows, 100), portfolio: buildPortfolio(portfolio ?? []).map((b) => ({ ...b, transactions: publicTransactions(rows.filter((r) => r.business === b.id), 50) })) };
}

export async function handleFinance(request, env, deps = {}) {
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);
  const access = await verifyAccess(request, env, deps);
  if (!access.ok) return reply({ error: 'unauthorized' }, access.status);
  try {
    const data = await (deps.read || readFinanceData)(env, deps);
    return reply(buildPayload(data));
  } catch (err) {
    console.error('finance', err?.message);
    return reply({ error: 'unavailable', detail: err?.constructor?.name === 'FinanceDataError' ? err.message : undefined }, 502);
  }
}
