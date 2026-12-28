import { Clock, cleanTags, dedupeKey, ftsQuery, indexable, queryParts, reblock, canonicalUrl, readQuestion, uuid, type SuggestionKind } from '@nodario/core';
import type { Env } from './http.ts';

/** I permessi sul Diario sono separati: una chiave creata per le note non ci arriva da sola. */
export type Perm = 'read' | 'propose' | 'write' | 'diary_read' | 'diary_propose';
export const NOTE_PERMS: Perm[] = ['read', 'propose', 'write'];
export interface Agent { id: string; name: string; perms: Perm[]; categories: string[] | null; direct: boolean; diaryDirect: boolean }
export class Denied extends Error { constructor(readonly status: number, m: string) { super(m); } }
export interface CategoryInfo { id: string; name: string; private: boolean }
export const DAILY = 3000;

export const hash = async (s: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (x) => x.toString(16).padStart(2, '0')).join('');

export const newAgentKey = (): string => `nda_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!)}`;

/** Riconosce l'agente e conta l'uso in una sola scrittura. Una chiave revocata smette subito di funzionare. */
export async function agentFor(env: Env, key: string): Promise<Agent> {
  if (!/^nda_[\w-]{40,}$/.test(key)) throw new Denied(401, 'Chiave non valida');
  const day = new Date().toISOString().slice(0, 10);
  const r = await env.DB.prepare(`UPDATE agents SET calls = CASE WHEN day = ?1 THEN calls + 1 ELSE 1 END, day = ?1, last_used = ?2 WHERE hash = ?3 AND revoked_at IS NULL RETURNING id, name, perms, categories, direct, diary_direct, calls`)
    .bind(day, Date.now(), await hash(key)).first<{ id: string; name: string; perms: string; categories: string | null; direct: number; diary_direct: number; calls: number }>();
  if (!r) throw new Denied(401, 'Chiave non valida');
  if (r.calls > DAILY) throw new Denied(429, 'Troppe richieste per oggi');
  return { id: r.id, name: r.name, perms: JSON.parse(r.perms) as Perm[], categories: r.categories ? JSON.parse(r.categories) as string[] : null, direct: !!r.direct, diaryDirect: !!r.diary_direct };
}
const need = (a: Agent, p: Perm) => { if (!a.perms.includes(p)) throw new Denied(403, `Questo agente non ha il permesso "${p}"`); };
async function categories(env: Env): Promise<CategoryInfo[]> {
  const r = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'categories'`).first<{ value: string }>();
  return r ? (JSON.parse(r.value) as CategoryInfo[]).filter((c) => !c.private) : [];
}
const allowed = async (env: Env, a: Agent) => (await categories(env)).filter((c) => !a.categories || a.categories.includes(c.id));
/** Condizione unica per ogni lettura: niente note private, niente categorie fuori dal permesso. */
const visible = (a: Agent): { sql: string; params: string[] } => ({
  sql: `d.private = 0 AND (d.pending_by IS NULL OR d.pending_by = ?) AND (? = '' OR d.category_id IN (SELECT value FROM json_each(?)))`,
  params: [a.id, a.categories ? 'x' : '', JSON.stringify(a.categories ?? [])],
});
interface Doc { title: string; body: string; tags: string[]; category_id: string | null; url: string | null; created_at: number; updated_at: number; derived: { kind: string; value: string }[]; links: { id: string; title: string; type: string }[] }

export async function search(env: Env, a: Agent, q: string, limit = 10) {
  need(a, 'read');
  const parts = queryParts(q.slice(0, 300)).slice(0, 12), v = visible(a), n = Math.min(25, Math.max(1, Math.floor(limit)));
  if (!parts.length) return [];
  const { results } = await env.DB.prepare(`SELECT d.note_id AS id, d.title, d.category_id, d.created_at, substr(d.text, max(1, instr(lower(d.text), ?) - 120), 500) AS excerpt FROM fts JOIN docs d ON d.rid = fts.rowid WHERE fts MATCH ? AND ${v.sql} ORDER BY bm25(fts, 8.0, 5.0, 1.0) LIMIT ?`)
    .bind(parts[0]!.text.replaceAll(' ', ''), ftsQuery(parts), ...v.params, n).all();
  return results;
}
export async function recent(env: Env, a: Agent, limit = 10) {
  need(a, 'read');
  const v = visible(a);
  return (await env.DB.prepare(`SELECT d.note_id AS id, d.title, d.category_id, d.created_at, substr(d.text, 1, 300) AS excerpt FROM docs d WHERE ${v.sql} ORDER BY d.created_at DESC LIMIT ?`).bind(...v.params, Math.min(50, Math.max(1, Math.floor(limit)))).all()).results;
}
async function doc(env: Env, a: Agent, id: string): Promise<Doc> {
  const v = visible(a), r = await env.DB.prepare(`SELECT d.json FROM docs d WHERE d.note_id = ? AND ${v.sql}`).bind(id, ...v.params).first<{ json: string }>();
  // Stessa risposta per una nota inesistente e per una non consentita: non si rivela che esiste.
  if (!r) throw new Denied(404, 'Nota non trovata');
  return JSON.parse(r.json) as Doc;
}
export async function get(env: Env, a: Agent, id: string) {
  need(a, 'read');
  const d = await doc(env, a, id);
  // Anche i titoli delle note collegate passano dai permessi.
  const v = visible(a), ids = d.links.map((l) => l.id);
  const ok = new Set(ids.length ? (await env.DB.prepare(`SELECT d.note_id AS id FROM docs d WHERE d.note_id IN (SELECT value FROM json_each(?)) AND ${v.sql}`).bind(JSON.stringify(ids), ...v.params).all<{ id: string }>()).results.map((x) => x.id) : []);
  return { id, ...d, links: d.links.filter((l) => ok.has(l.id)) };
}
export const seesNotes = (a: Agent) => a.perms.some((p) => NOTE_PERMS.includes(p));
export async function listCategories(env: Env, a: Agent) {
  if (!seesNotes(a)) need(a, 'read');
  return (await allowed(env, a)).map(({ id, name }) => ({ id, name }));
}

// Creato alla prima richiesta: Cloudflare non permette numeri casuali durante l'avvio.
let made: Clock | null = null;
const theClock = () => (made ??= new Clock(`srv${uuid().slice(0, 5)}`));
function event(a: Agent, entity: string, id: string, note: string, patch: Record<string, unknown>) {
  const clock = theClock(), e = { id: uuid(), entity, entity_id: id, note_id: note, op: 'create', patch, before: {}, base: {}, hlc: clock.tick(), at: Date.now(), actor_kind: 'agent', actor_id: a.name, model: null, source: `agent:${a.id}`, device: clock.device };
  return { e, sql: { q: `INSERT INTO log(id, note_id, op, json) VALUES (?,?,?,?)`, p: [e.id, note, 'create', JSON.stringify(e)] } };
}
const text = (v: string, max: number, what: string): string => { const s = v.trim(); if (!s) throw new Denied(400, `${what}: vuoto`); if (s.length > max) throw new Denied(400, `${what}: al massimo ${max} caratteri`); return s; };

/** Una nota nuova. Salvo diversa scelta della persona finisce in "Da rivedere". */
export async function createNote(env: Env, a: Agent, o: { text: string; title?: string; category_id?: string; tags?: string[]; url?: string }) {
  need(a, 'write');
  const body = text(o.text, 100_000, 'Testo'), cats = await allowed(env, a);
  // Se l'agente è limitato ad alcune categorie, le sue note devono starci dentro.
  const category = o.category_id ?? (a.categories ? cats[0]?.id : undefined) ?? null;
  if ((category && !cats.some((c) => c.id === category)) || (a.categories && !category)) throw new Denied(403, 'Categoria non consentita');
  let url: string | null = null;
  if (o.url) { try { const u = new URL(o.url); if (!/^https?:$/.test(u.protocol)) throw new Error(); url = u.href; } catch { throw new Denied(400, 'Indirizzo non valido'); } }
  const id = uuid(), title = o.title ? text(o.title, 200, 'Titolo') : null, tags = cleanTags(o.tags ?? []).slice(0, 10), pending = a.direct ? 0 : 1, now = Date.now();
  const main = event(a, 'notes', id, id, { kind: url && body.length < 200 ? 'link' : 'text', title, body, blocks: JSON.stringify(reblock(body)), source_url: url, source_key: url && canonicalUrl(url), source_app: null, category_id: category, private: 0, pinned: 0, pending });
  const evs = [main, ...tags.map((name) => event(a, 'tags', uuid(), id, { note_id: id, name }))];
  const name = title ?? body.split('\n')[0]!.slice(0, 90);
  const d: Doc = { title: name, body, tags, category_id: category, url, created_at: now, updated_at: now, derived: [], links: [] };
  await env.DB.batch([
    ...evs.map((x) => env.DB.prepare(x.sql.q).bind(...x.sql.p)),
    env.DB.prepare(`INSERT INTO docs(note_id, hlc, title, category_id, tags, private, pending_by, created_at, text, json) VALUES (?,?,?,?,?,0,?,?,?,?)`).bind(id, main.e.hlc, name, category, tags.join(' '), pending ? a.id : null, now, body, JSON.stringify(d)),
    env.DB.prepare(`INSERT INTO fts(rowid, title, tags, body) SELECT rid, ?, ?, ? FROM docs WHERE note_id = ?`).bind(indexable(name), indexable(tags.join(' ')), indexable(body), id),
  ]);
  return { id, status: pending ? 'da_rivedere' : 'salvata' };
}
export const PROPOSALS = ['category', 'new_category', 'tag', 'link', 'title', 'summary', 'note', 'question', 'remark'] as const;
/** I campi di una domanda proposta: gli stessi del ponte copia e incolla. */
export interface QuestionFields { question_kind?: string; answer?: string; wrong?: string[]; steps?: string[]; why?: string; quote?: string }
/** Una proposta su una nota esistente. Non cambia nulla finché la persona non accetta. */
export async function propose(env: Env, a: Agent, o: { note_id: string; kind: (typeof PROPOSALS)[number]; value: string; link_type?: string; reason?: string } & QuestionFields) {
  need(a, 'propose');
  await doc(env, a, o.note_id);
  let payload: Record<string, unknown>;
  if (o.kind === 'category') { if (!(await allowed(env, a)).some((c) => c.id === o.value)) throw new Denied(403, 'Categoria non consentita'); payload = { category_id: o.value }; }
  else if (o.kind === 'link') { if (o.value === o.note_id) throw new Denied(400, 'Una nota non si collega a se stessa'); await doc(env, a, o.value); payload = { to: o.value, type: ['related', 'deepens', 'contradicts', 'source', 'example'].includes(o.link_type ?? '') ? o.link_type : 'related' }; }
  else if (o.kind === 'tag') { const [name] = cleanTags([o.value]); if (!name) throw new Denied(400, 'Tag vuoto'); payload = { name }; }
  else if (o.kind === 'new_category') payload = { name: text(o.value, 40, 'Categoria') };
  else if (o.kind === 'question') {
    const kind = o.question_kind ?? 'open', value = text(o.value, 1000, 'Domanda'), list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 12).map((v) => String(v).slice(0, 500)) : undefined);
    payload = { kind, value, [kind === 'cloze' ? 'text' : 'prompt']: value, answer: String(o.answer ?? '').slice(0, 4000), wrong: list(o.wrong), steps: list(o.steps), why: o.why === undefined ? undefined : String(o.why).slice(0, 2000), quote: o.quote === undefined ? undefined : String(o.quote).slice(0, 1000) };
    const q = readQuestion(payload); if (typeof q === 'string') throw new Denied(400, `Domanda incompleta: ${q}`);
  }
  else if (o.kind === 'remark') payload = { value: text(o.value, 2000, 'Osservazione'), ...(o.quote ? { quote: String(o.quote).slice(0, 1000) } : {}) };
  else payload = { value: text(o.value, o.kind === 'title' ? 200 : o.kind === 'summary' ? 2000 : 20_000, 'Contenuto') };
  const x = event(a, 'suggestions', uuid(), o.note_id, { note_id: o.note_id, kind: o.kind, dedupe: dedupeKey(o.note_id, o.kind as SuggestionKind, payload), payload: JSON.stringify(payload), reason: o.reason?.replace(/\s+/g, ' ').trim().slice(0, 200) ?? null, confidence: 0.6, status: 'pending' });
  await env.DB.prepare(x.sql.q).bind(...x.sql.p).run();
  return { id: x.e.entity_id, status: 'da_rivedere' };
}
