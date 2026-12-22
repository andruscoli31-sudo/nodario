import type { Archive, Job, JobKind } from './archive.ts';

/** Il lavoro non può proseguire adesso (niente rete, AI spenta): si riprova senza contarlo come errore. */
export class NotNow extends Error { constructor(m: string, readonly retryMs = 15 * 60_000) { super(m); this.name = 'NotNow'; } }
/** Inutile riprovare. */
export class GiveUp extends Error { constructor(m: string) { super(m); this.name = 'GiveUp'; } }
export type Handler = (job: Job, a: Archive) => Promise<void>;
export const MAX_ATTEMPTS = 5;
const BACKOFF = [30_000, 120_000, 600_000, 3_600_000];

export class Queue {
  private running: Promise<number> | null = null;
  private again = false;
  constructor(private readonly a: Archive, private readonly handlers: Partial<Record<JobKind, Handler>>) {}

  /** Esegue tutto ciò che è pronto. Chiamarla più volte insieme è innocuo. */
  run(): Promise<number> {
    if (this.running) { this.again = true; return this.running; }
    this.running = this.drain().finally(() => { this.running = null; });
    return this.running;
  }
  private async drain(): Promise<number> {
    let done = 0;
    for (;;) {
      this.again = false;
      const kinds = Object.keys(this.handlers);
      const job = (await this.a.db.query<Job>(
        `SELECT j.* FROM jobs j JOIN notes n ON n.id = j.note_id WHERE j.status IN ('queued','waiting') AND j.next_at <= ? AND n.deleted_at IS NULL AND j.kind IN (${kinds.map(() => '?').join(',')})
         ORDER BY CASE j.kind WHEN 'fetch_page' THEN 0 WHEN 'ocr' THEN 1 WHEN 'doc_text' THEN 1 WHEN 'transcribe' THEN 2 WHEN 'suggest' THEN 3 ELSE 4 END, j.created_at DESC LIMIT 1`,
        [this.a.now(), ...kinds]))[0];
      if (!job) { if (this.again) continue; return done; }
      await this.set(job, 'running', job.attempts, 0, null);
      try {
        await this.handlers[job.kind]!(job, this.a);
        await this.set(job, 'done', job.attempts, 0, null);
        done++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (e instanceof NotNow) await this.set(job, 'waiting', job.attempts, this.a.now() + e.retryMs, msg);
        else {
          const n = job.attempts + 1;
          const stop = e instanceof GiveUp || n >= MAX_ATTEMPTS;
          await this.set(job, stop ? 'failed' : 'queued', n, stop ? 0 : this.a.now() + BACKOFF[n - 1]!, msg);
        }
      }
      this.a.store.notify();
    }
  }
  /** Aggiorna solo se nel frattempo il lavoro non è stato rimesso in coda da una modifica. */
  private set(j: Job, status: Job['status'], attempts: number, next: number, error: string | null) {
    return this.a.db.batch([{
      sql: `UPDATE jobs SET status = ?, attempts = ?, next_at = ?, error = ?, updated_at = ? WHERE id = ? ${status === 'running' ? '' : `AND status = 'running'`}`,
      params: [status, attempts, next, error?.slice(0, 300) ?? null, this.a.now(), j.id],
    }]);
  }
  /** La rete è tornata o l'AI è stata attivata: chi aspettava riparte subito. */
  async wake(): Promise<number> {
    await this.a.db.batch([{ sql: `UPDATE jobs SET next_at = 0 WHERE status IN ('waiting','queued')` }]);
    return this.run();
  }
}
