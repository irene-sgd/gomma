// Ledger, accounts and category flags from finance-dashboard's D1 database, through the LEDGER_DB binding.
// finance-dashboard owns that database and is its only writer (see its docs/lommi.md).
// The binding could write, so this module is the only code that touches it, and it only runs
// the fixed SELECTs below.
import { FinanceDataError } from './ledger.js';

// Only rows on active Business accounts leave the database; personal rows are never read.
export const LEDGER_SQL = `SELECT transaction_name, type, amount, category, realm, paid_date, notes, account, business_id
FROM ledger
WHERE deleted_at IS NULL
  AND account IN (SELECT name FROM accounts WHERE scope = 'Business' AND archived_at IS NULL)
ORDER BY paid_date, id`;

// Every account, personal ones included: their names are needed to redact them from labels.
export const ACCOUNTS_SQL = `SELECT name, account_number, opening_balance, opening_date, archived_at, scope
FROM accounts
ORDER BY sort_order, name`;

// Category flags, so pass-through and personal-only follow finance-dashboard's settings.
export const CATEGORIES_SQL = `SELECT name, personal_only, pass_through
FROM categories`;

// Revenue and costs per business per month (finance-dashboard's businesses table and
// ledger.business_id). Totals only: no row, payee or account leaves the database.
export const PORTFOLIO_SQL = `SELECT b.id, b.name, b.notion_project_id, substr(l.paid_date, 1, 7) AS month, l.type, ROUND(SUM(l.amount), 2) AS total
FROM businesses b
LEFT JOIN ledger l ON l.business_id = b.id AND l.deleted_at IS NULL AND l.realm = 'Business' AND l.type IN ('Revenue', 'Expense') AND l.paid_date IS NOT NULL
WHERE b.archived_at IS NULL
GROUP BY b.id, month, l.type
ORDER BY b.sort_order, b.name, month`;

const LEDGER_HEADER = ['Transaction', 'Type', 'Amount', 'Category', 'Realm', 'Paid Date', 'Notes', 'Account', 'Business'];
const ACCOUNTS_HEADER = ['Name', 'Account Number', 'Opening Balance', 'Opening Date', 'Archived At', 'Scope'];
const CATEGORIES_HEADER = ['Name', 'Personal Only', 'Pass Through'];

// Returns the same header + rows tables the ledger model parses.
export async function readLedger(env) {
  const db = env.LEDGER_DB;
  if (!db) throw new FinanceDataError('LEDGER_DB binding is not set');
  let ledger, accounts, categories, portfolio;
  try {
    [ledger, accounts, categories, portfolio] = await db.batch([db.prepare(LEDGER_SQL), db.prepare(ACCOUNTS_SQL), db.prepare(CATEGORIES_SQL), db.prepare(PORTFOLIO_SQL)]);
  } catch {
    throw new FinanceDataError('Ledger database unreadable');
  }
  return {
    ledger: [
      LEDGER_HEADER,
      ...ledger.results.map((r) => [r.transaction_name, r.type, r.amount, r.category, r.realm, r.paid_date ?? '', r.notes, r.account, r.business_id ?? '']),
    ],
    accounts: [
      ACCOUNTS_HEADER,
      ...accounts.results.map((r) => [r.name, r.account_number, r.opening_balance, r.opening_date, r.archived_at ?? '', r.scope ?? '']),
    ],
    categories: [CATEGORIES_HEADER, ...categories.results.map((r) => [r.name, r.personal_only, r.pass_through])],
    portfolio: portfolio?.results ?? [],
  };
}
