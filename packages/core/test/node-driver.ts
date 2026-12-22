import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue, Stmt } from '../src/driver.ts';

export class NodeDriver implements SqlDriver {
  readonly raw: DatabaseSync;
  constructor(path = ':memory:') { this.raw = new DatabaseSync(path); }
  async query<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return this.raw.prepare(sql).all(...params).map((r) => ({ ...r })) as T[];
  }
  async batch(stmts: Stmt[]): Promise<void> {
    this.raw.exec('BEGIN');
    try {
      for (const s of stmts) this.raw.prepare(s.sql).run(...(s.params ?? []));
      this.raw.exec('COMMIT');
    } catch (e) { this.raw.exec('ROLLBACK'); throw e; }
  }
}
