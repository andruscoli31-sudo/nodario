/** Accesso minimo a SQLite: lo stesso codice gira su Android, browser, Node e Cloudflare D1. */
export type SqlValue = string | number | null;
export interface Stmt { sql: string; params?: SqlValue[] }
export interface SqlDriver {
  query<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Esegue tutto in una sola transazione: o tutto o niente. */
  batch(stmts: Stmt[]): Promise<void>;
}
