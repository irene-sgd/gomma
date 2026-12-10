// Revenue against the forecast, per month, from the Finance tab's own read path (src/finance/api.js):
// finance-dashboard's ledger through its fixed SELECTs and the Financial Model sheet. Read only; no finance
// code is changed. Only the monthly Revenue line leaves this module, as actual and forecast totals.
import { buildPayload, readFinanceData } from '../../finance/api.js';

export const SOURCE = 'finance';
export class CollectorError extends Error {}

export function toPoints(payload) {
  const points = [];
  for (const m of payload.months) {
    const line = m.lines.find((l) => l.line === 'Revenue');
    if (!line) continue;
    const date = `${m.month}-01`;
    points.push({ metric: 'revenue', dimension: 'month', dimension_value: 'forecast', date, value: line.forecast });
    if (m.status !== 'future') points.push({ metric: 'revenue', dimension: 'month', dimension_value: 'actual', date, value: line.actual });
  }
  return points;
}

export async function collect({ env, now, read = readFinanceData }) {
  let payload;
  try {
    payload = buildPayload(await read(env), now);
  } catch (err) {
    throw new CollectorError(`Finance data unavailable: ${err?.message || 'unknown error'}`);
  }
  const points = toPoints(payload);
  return { dates: [...new Set(points.map((p) => p.date))], points };
}
