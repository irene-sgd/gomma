// A D1-shaped database over node:sqlite, for tests that run the real SQL and migrations.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

class Statement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.db, this.sql, params); }
  _stmt() { return this.db.prepare(this.sql); }
  async all() { return { results: this._stmt().all(...this.params), success: true }; }
  async first(col) { const row = this._stmt().get(...this.params) ?? null; return col && row ? row[col] : row; }
  async run() { const r = this._stmt().run(...this.params); return { success: true, meta: { changes: r.changes } }; }
}

export function d1(migrationsDir) {
  const db = new DatabaseSync(':memory:');
  if (migrationsDir) {
    for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(`${migrationsDir}/${f}`, 'utf8'));
  }
  const queries = [];
  return {
    raw: db,
    queries,
    prepare(sql) { queries.push(sql); return new Statement(db, sql); },
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => ({ results: s._stmt().all(...s.params), success: true }));
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
