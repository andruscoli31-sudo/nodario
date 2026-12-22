import { AiError, Gemini, OpenAiLike, type AiConfig, type AiProvider, type Http } from '@nodario/core';
import { app } from './app';
import { t } from './i18n';

const http: Http = (url, o) => app.p.fetch(url, o);
const secret = (provider: string) => `ai_key_${provider}`;
const make = (c: Pick<AiConfig, 'provider' | 'baseUrl' | 'model'>, key: string): AiProvider => (c.provider === 'gemini' ? new Gemini(http, key) : new OpenAiLike(http, key, c.baseUrl ?? '', c.model));

export async function connect(c: AiConfig): Promise<AiProvider | null> { const k = await app.p.secretGet(secret(c.provider)); return k ? make(c, k) : null; }
/** Prova la chiave prima di salvarla. La chiave resta solo nella cassaforte del telefono. */
export async function activate(o: { provider: AiConfig['provider']; key: string; baseUrl?: string; model?: string }): Promise<void> {
  const key = o.key.trim(), m = await make({ provider: o.provider, baseUrl: o.baseUrl, model: o.model ?? '' }, key).models();
  await app.p.secretSet(secret(o.provider), key);
  // Le note già salvate non partono da sole: lo decide la persona con un tocco a parte.
  await app.a.db.batch([{ sql: `UPDATE jobs SET status = 'done' WHERE kind = 'ai_enrich' AND status IN ('waiting','queued')` }]);
  await app.ai.setConfig({ on: true, provider: o.provider, baseUrl: o.baseUrl, model: m.text, embedModel: m.embed, consentAt: Date.now() });
  void app.q.wake();
}
export async function deactivate(): Promise<void> {
  const c = await app.ai.config();
  await app.p.secretSet(secret(c.provider), null);
  await app.ai.setConfig({ on: false, consentAt: 0 });
}
const PAST = `FROM notes n WHERE n.deleted_at IS NULL AND n.pending = 0 AND n.private = 0 AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.id = n.category_id AND c.private = 1)
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.note_id = n.id AND e.actor_kind = 'ai') AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.note_id = n.id AND j.kind = 'ai_enrich' AND j.status IN ('queued','running','waiting'))`;
export const pastNotes = async (): Promise<number> => (await app.a.db.query<{ n: number }>(`SELECT count(*) AS n ${PAST}`))[0]!.n;
export async function enrichPast(): Promise<void> {
  await app.a.db.batch([{ sql: `INSERT INTO jobs(id,note_id,target,kind,created_at,updated_at) SELECT lower(hex(randomblob(16))), n.id, '', 'ai_enrich', n.created_at, ? ${PAST} ON CONFLICT(note_id,target,kind) DO UPDATE SET status = 'queued', attempts = 0, next_at = 0, error = NULL`, params: [Date.now()] }]);
  app.a.store.notify();
  void app.q.run();
}
export const aiError = (e: unknown): string => t(`err.${e instanceof AiError ? e.message : ['AI_LIMIT', 'AI_OFF', 'AI_BAD_KEY'].includes((e as Error).message) ? (e as Error).message : 'AI_UNAVAILABLE'}`);
