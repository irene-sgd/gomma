// One entry per business: its Notion project page and revenue and costs per month.
// The money is finance-dashboard's ledger, tagged there with business_id; nothing is copied.
const round = (n) => Math.round(n * 100) / 100;

export function buildPortfolio(rows) {
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.id)) out.set(r.id, { id: r.id, name: r.name, notionProjectId: r.notion_project_id || '', months: {} });
    if (!r.month || !r.type) continue;
    const m = (out.get(r.id).months[r.month] ??= { revenue: 0, expense: 0 });
    if (r.type === 'Revenue') m.revenue = round(m.revenue + Number(r.total));
    if (r.type === 'Expense') m.expense = round(m.expense + Number(r.total));
  }
  return [...out.values()];
}
