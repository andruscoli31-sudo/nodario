import { Clock, uuid } from '@nodario/core';
import { join, split, type Fields } from '@nodario/diario/fields';
import { addDays, dateOf, daysBetween, isValidISODate } from '@nodario/diario/model/dates';
import { DraftError, eventIdOf, judge, LIMITS, localTimes, readDraft, REJECTED_DAYS, toEvent, type Draft, type Proposal, type ProposalState } from '@nodario/diario/model/proposals';
import { occurrencesBetween } from '@nodario/diario/model/recurrence';
import { isKnownZone } from '@nodario/diario/model/tz';
import type { CalEvent, Category } from '@nodario/diario/model/types';
import { Denied, hash, newAgentKey, type Agent, type Perm } from './agents.ts';
import { DB_LIMIT, json, PART, readBody, type Env } from './http.ts';

/**
 * Il Diario sul server. Impegni e categorie sono leggibili, perché servono agli agenti; tutto il resto
 * (note, umore, sogni, luoghi, foto) arriva già cifrato dal telefono, con un nome che non dice nulla.
 * Le note di Nodario e il Diario non si toccano: tabelle, permessi e indirizzi diversi.
 */
type Doc = Record<string, [unknown, string]>;
interface Item { id: string; base: number; kind: 'event' | 'category' | 'x'; body: string }
interface Row { id: string; rev: number; kind: string; body: string }
interface ProposalRow { id: string; rev: number; agent_id: string; agent: string; state: ProposalState; direct: number; event_id: string | null; updates: string | null; body: string; created_at: number; decided_at: number | null }

const DIARY: Perm[] = ['diary_read', 'diary_propose'];
const PER_DAY = 200, WAITING = 300, REMEMBER = 400 * 86_400_000;
const need = (a: Agent, p: Perm) => { if (!a.perms.includes(p)) throw new Denied(403, `Questo agente non ha il permesso "${p}"`); };
const meta = async (env: Env, key: string) => (await env.DB.prepare(`SELECT value FROM diary_meta WHERE key = ?`).bind(key).first<{ value: string }>())?.value ?? null;
const setMeta = (env: Env, key: string, value: string) => env.DB.prepare(`INSERT OR REPLACE INTO diary_meta(key, value) VALUES (?, ?)`).bind(key, value);
const bump = (env: Env, n: number) => env.DB.prepare(`UPDATE diary_meta SET value = value + ? WHERE key = 'seq'`).bind(n);
const SEQ = `(SELECT CAST(value AS INTEGER) FROM diary_meta WHERE key = 'seq')`;
const fieldsOf = (body: string): Fields => Object.fromEntries(Object.entries(JSON.parse(body) as Doc).map(([f, x]) => [f, x[0]]));

/** Primo e ultimo giorno di un impegno, per trovarlo senza rileggerli tutti. */
function span(id: string, body: string): { day: string | null; last: string | null } {
  let e: CalEvent & { _del?: number };
  try { e = join('events', id, fieldsOf(body)) as typeof e; } catch { throw new Denied(400, 'Impegno non leggibile'); }
  if (e._del || typeof e.start !== 'string' || typeof e.end !== 'string') return { day: null, last: null };
  if (e.exceptions && Object.keys(e.exceptions).length) return { day: '0000', last: '9999' };
  return { day: dateOf(e.start), last: e.rule ? (e.rule.until ? addDays(e.rule.until, Math.max(1, daysBetween(dateOf(e.start), dateOf(e.end)))) : '9999') : dateOf(e.end) };
}

const view = (r: ProposalRow): Proposal & { rev: number } => ({
  ...(JSON.parse(r.body) as Draft), id: r.id, rev: r.rev, agent: r.agent, state: r.state, createdAt: r.created_at,
  ...(r.direct ? { direct: true } : {}), ...(r.event_id ? { eventId: r.event_id } : {}), ...(r.updates ? { updates: JSON.parse(r.updates) as Proposal['updates'] } : {}), ...(r.decided_at ? { decidedAt: r.decided_at } : {}),
});

const used = async (env: Env) => (await env.DB.prepare(`SELECT (SELECT COALESCE(sum(size), 0) FROM files) + (SELECT COALESCE(sum(size), 0) FROM diary_files) AS n`).first<{ n: number }>())?.n ?? 0;

/** Indirizzi del telefono, con la chiave del proprietario. */
export async function diary(req: Request, env: Env, path: string, url: URL): Promise<Response> {
  if (path === '/diary/hello') return json({ ok: true, version: 1, check: await meta(env, 'check') });
  if (path === '/diary/check' && req.method === 'POST') {
    // Impronta cifrata con la chiave del Diario: serve ad accorgersi di una chiave sbagliata. Non si sovrascrive.
    await env.DB.prepare(`INSERT OR IGNORE INTO diary_meta(key, value) VALUES ('check', ?)`).bind((await req.text()).slice(0, 500)).run();
    return json({ check: await meta(env, 'check') });
  }
  if (path === '/diary/pull') {
    const after = Number(url.searchParams.get('after') ?? 0) || 0;
    const [seq, items, props] = await env.DB.batch([
      env.DB.prepare(`SELECT ${SEQ} AS n`),
      env.DB.prepare(`SELECT id, rev, kind, body FROM (SELECT id, rev, kind, body, sum(length(body)) OVER (ORDER BY rev) - length(body) AS before FROM (SELECT * FROM diary WHERE rev > ? ORDER BY rev LIMIT 400)) WHERE before < 1500000 ORDER BY rev`).bind(after),
      env.DB.prepare(`SELECT * FROM diary_proposals WHERE rev > ? ORDER BY rev LIMIT 200`).bind(after),
    ]) as [D1Result<{ n: number }>, D1Result<Row>, D1Result<ProposalRow>];
    const top = seq.results[0]?.n ?? 0;
    // Un elenco può essere arrivato al limite prima dell'altro: si avanza solo fin dove entrambi sono completi.
    const [more] = [await env.DB.prepare(`SELECT (SELECT count(*) FROM diary WHERE rev > ?1 AND rev <= ?3) AS a, (SELECT count(*) FROM diary_proposals WHERE rev > ?2 AND rev <= ?3) AS b`).bind(items.results.at(-1)?.rev ?? after, props.results.at(-1)?.rev ?? after, top).first<{ a: number; b: number }>()];
    const next = Math.min(more?.a ? items.results.at(-1)!.rev : top, more?.b ? props.results.at(-1)!.rev : top);
    return json({ items: items.results.filter((r) => r.rev <= next), proposals: props.results.filter((r) => r.rev <= next).map(view), next, more: next < top });
  }
  if (path === '/diary/push' && req.method === 'POST') {
    const { items, tz } = await readBody<{ items?: Item[]; tz?: string }>(req);
    if (tz && isKnownZone(tz)) await setMeta(env, 'tz', tz).run();
    if (!Array.isArray(items) || items.length > 200) throw new Denied(400, 'Al massimo 200 voci');
    if (!items.length) return json({ ok: [] });
    const rows = items.map((i) => {
      if (typeof i.id !== 'string' || typeof i.body !== 'string' || i.id.length > 120 || !['event', 'category', 'x'].includes(i.kind)) throw new Denied(400, 'Voce non leggibile');
      if (i.kind !== 'x' && !i.id.startsWith(i.kind === 'event' ? 'events/' : 'categories/')) throw new Denied(400, 'Voce non leggibile');
      if (i.body.length > 1_500_000) throw new Denied(413, 'Voce troppo grande');
      return { ...i, base: Number(i.base) || 0, ...(i.kind === 'event' ? span(i.id.slice(7), i.body) : { day: null, last: null }) };
    });
    const [, res] = await env.DB.batch([
      bump(env, rows.length),
      // Si scrive solo se chi invia ha già visto l'ultima versione: altrimenti prima la riceve e la unisce.
      env.DB.prepare(`INSERT OR REPLACE INTO diary(id, rev, kind, day, last, body) SELECT value->>'id', ${SEQ} - ?2 + key + 1, value->>'kind', value->>'day', value->>'last', value->>'body' FROM json_each(?1) j
        WHERE NOT EXISTS (SELECT 1 FROM diary d WHERE d.id = j.value->>'id' AND d.rev <> j.value->>'base') RETURNING id, rev`).bind(JSON.stringify(rows), rows.length),
    ]) as [D1Result, D1Result<{ id: string; rev: number }>];
    return json({ ok: res.results });
  }
  if (path === '/diary/decide' && req.method === 'POST') {
    const list = await readBody<{ id: string; state: ProposalState; was: ProposalState; at: number }[]>(req);
    if (!Array.isArray(list) || list.length > 500 || list.some((d) => !['pending', 'accepted', 'rejected', 'undone'].includes(d.state))) throw new Denied(400, 'Richiesta non leggibile');
    if (list.length) await env.DB.batch([
      bump(env, list.length),
      // Due telefoni, due decisioni: accettare vince su rifiutare, perché l'impegno ormai c'è.
      env.DB.prepare(`UPDATE diary_proposals SET state = j.state, decided_at = CASE j.state WHEN 'pending' THEN NULL ELSE j.at END, event_id = CASE j.state WHEN 'accepted' THEN 'e-' || diary_proposals.id ELSE NULL END, rev = ${SEQ} - ?2 + j.n + 1
        FROM (SELECT key AS n, value->>'id' AS id, value->>'state' AS state, value->>'was' AS was, value->>'at' AS at FROM json_each(?1)) AS j
        WHERE diary_proposals.id = j.id AND (diary_proposals.state = j.was OR (j.state = 'accepted' AND diary_proposals.state <> 'replaced'))`).bind(JSON.stringify(list), list.length),
    ]);
    return json({ ok: true });
  }
  if (path === '/diary/pending') return json({ count: (await env.DB.prepare(`SELECT count(*) AS n FROM diary_proposals WHERE state = 'pending'`).first<{ n: number }>())?.n ?? 0 });
  if (path === '/diary/space') return json({ used: await used(env), limit: DB_LIMIT });
  if (path === '/diary/log') return json((await env.DB.prepare(`SELECT at, agent_id, agent, what, n, detail FROM diary_log ORDER BY seq DESC LIMIT 200`).all()).results);
  if (path === '/diary/wipe' && req.method === 'POST') {
    await env.DB.batch([
      ...['diary', 'diary_proposals', 'diary_log', 'diary_files'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
      env.DB.prepare(`DELETE FROM diary_meta WHERE key <> 'seq'`), // il contatore non torna indietro: gli altri telefoni se ne accorgerebbero male
      bump(env, 1),
      ...dropPerms(env, (p) => `${p} NOT LIKE 'diary%'`),
    ]);
    return json({ ok: true });
  }
  const m = /^\/diary\/files\/([0-9a-f]{64})\/(\d{1,3})$/.exec(path);
  if (m) {
    const id = m[1]!, part = Number(m[2]);
    if (req.method === 'PUT') {
      const b = await req.arrayBuffer();
      if (b.byteLength > PART) throw new Denied(413, 'Pezzo troppo grande');
      if (await used(env) + b.byteLength > DB_LIMIT) throw new Denied(507, 'Spazio esaurito');
      await env.DB.prepare(`INSERT OR REPLACE INTO diary_files(id, part, size, data) VALUES (?,?,?,?)`).bind(id, part, b.byteLength, b).run();
      return json({ ok: true });
    }
    if (req.method === 'DELETE') { await env.DB.prepare(`DELETE FROM diary_files WHERE id = ?`).bind(id).run(); return json({ ok: true }); }
    const r = await env.DB.prepare(`SELECT data FROM diary_files WHERE id = ? AND part = ?`).bind(id, part).first<{ data: ArrayLike<number> }>();
    return r ? new Response(new Uint8Array(r.data).buffer, { headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } }) : json({ error: 'File non trovato' }, 404);
  }
  if (path === '/diary/files') return json((await env.DB.prepare(`SELECT id, count(*) AS parts FROM diary_files GROUP BY id`).all()).results);
  if (path === '/diary/agents') {
    if (req.method === 'POST') {
      const o = await readBody<{ name?: string; perms?: Perm[]; direct?: boolean }>(req);
      const name = String(o.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), perms = DIARY.filter((p) => o.perms?.includes(p));
      if (!name || !perms.length) throw new Denied(400, 'Servono un nome e almeno un permesso');
      const key = newAgentKey(), id = uuid();
      await env.DB.prepare(`INSERT INTO agents(id, name, hash, perms, direct, diary_direct, created_at) VALUES (?,?,?,?,0,?,?)`).bind(id, name, await hash(key), JSON.stringify(perms), o.direct && perms.includes('diary_propose') ? 1 : 0, Date.now()).run();
      return json({ id, key });
    }
    return json((await env.DB.prepare(`SELECT id, name, perms, diary_direct, created_at, last_used FROM agents WHERE revoked_at IS NULL ORDER BY created_at`).all<{ id: string; perms: string; diary_direct: number }>()).results
      .map(({ diary_direct, ...r }) => { const all = JSON.parse(r.perms) as Perm[]; return { ...r, perms: all.filter((p) => DIARY.includes(p)), notes: all.some((p) => !DIARY.includes(p)), direct: !!diary_direct }; }));
  }
  const ag = /^\/diary\/agents\/([\w-]+)$/.exec(path);
  if (ag) {
    if (req.method === 'DELETE') { await env.DB.prepare(`UPDATE agents SET revoked_at = ? WHERE id = ?`).bind(Date.now(), ag[1]!).run(); return json({ ok: true }); }
    const o = await readBody<{ perms?: Perm[]; direct?: boolean }>(req);
    const r = await env.DB.prepare(`SELECT perms FROM agents WHERE id = ? AND revoked_at IS NULL`).bind(ag[1]!).first<{ perms: string }>();
    if (!r) throw new Denied(404, 'Agente non trovato');
    const perms = [...(JSON.parse(r.perms) as Perm[]).filter((p) => !DIARY.includes(p)), ...DIARY.filter((p) => o.perms?.includes(p))];
    if (!perms.length) throw new Denied(400, 'Serve almeno un permesso: per toglierli tutti, revoca la chiave');
    await env.DB.prepare(`UPDATE agents SET perms = ?, diary_direct = ? WHERE id = ?`).bind(JSON.stringify(perms), o.direct && perms.includes('diary_propose') ? 1 : 0, ag[1]!).run();
    return json({ ok: true });
  }
  throw new Denied(404, 'Non trovato');
}

/** Toglie a tutti gli agenti una famiglia di permessi; chi resta senza viene eliminato. */
export const dropPerms = (env: Env, keep: (col: string) => string) => [
  env.DB.prepare(`UPDATE agents SET perms = (SELECT json_group_array(value) FROM json_each(agents.perms) WHERE ${keep('value')})`),
  env.DB.prepare(`DELETE FROM agents WHERE perms = '[]'`),
];

/* ---------- Agenti ---------- */

const log = (env: Env, a: Agent, what: string, n: number, detail = '') => [
  env.DB.prepare(`INSERT INTO diary_log(at, agent_id, agent, what, n, detail) VALUES (?,?,?,?,?,?)`).bind(Date.now(), a.id, a.name, what, n, detail.slice(0, 300)),
  env.DB.prepare(`DELETE FROM diary_log WHERE seq <= (SELECT max(seq) FROM diary_log) - 1000`),
];
const eventsIn = async (env: Env, from: string, to: string) =>
  (await env.DB.prepare(`SELECT id, body FROM diary WHERE day IS NOT NULL AND last >= ? AND day <= ? LIMIT 5000`).bind(from, to).all<Row>()).results.map((r) => join('events', r.id.slice(7), fieldsOf(r.body)) as CalEvent);
const cats = async (env: Env) =>
  (await env.DB.prepare(`SELECT id, body FROM diary WHERE kind = 'category'`).all<Row>()).results.map((r) => join('categories', r.id.slice(11), fieldsOf(r.body)) as Category & { _del?: number }).filter((c) => !c._del);

/** Ora di adesso nel fuso del telefono: senza, un assistente sbaglia «giovedì prossimo». */
export async function now(env: Env) {
  const timezone = (await meta(env, 'tz')) ?? 'Europe/Rome';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const today = `${p.year}-${p.month}-${p.day}`;
  return { now: `${today}T${p.hour}:${p.minute}`, today, weekday: new Intl.DateTimeFormat('it', { timeZone: timezone, weekday: 'long' }).format(new Date()), timezone };
}

export async function agenda(env: Env, a: Agent, o: { from?: string; to?: string }) {
  need(a, 'diary_read');
  const t = await now(env), from = o.from ?? t.today, to = o.to ?? addDays(from, 30);
  if (!isValidISODate(from) || !isValidISODate(to) || to < from || daysBetween(from, to) > 370) throw new Denied(400, 'from e to: date come 2027-01-31, al massimo un anno');
  const names = new Map((await cats(env)).map((c) => [c.id, c.name]));
  const all = (await eventsIn(env, addDays(from, -1), addDays(to, 1))).flatMap((e) => occurrencesBetween(e, from, to)).sort((x, y) => (x.start < y.start ? -1 : 1));
  await env.DB.batch(log(env, a, 'agenda', Math.min(500, all.length), `${from}, ${to}`));
  return {
    ...t, from, to, truncated: all.length > 500, categories: [...names.values()],
    events: all.slice(0, 500).map((x) => ({
      event_id: x.eventId, occurrence_date: x.originalDate, title: x.title, start: x.allDay ? dateOf(x.start) : x.start, end: x.allDay ? addDays(dateOf(x.end), -1) : x.end,
      ...(x.allDay ? { all_day: true } : {}), ...(x.place ? { place: x.place } : {}), ...(x.note ? { note: x.note.slice(0, 500) } : {}), ...(x.categoryId && names.has(x.categoryId) ? { category: names.get(x.categoryId) } : {}), ...(x.recurring ? { repeats: true } : {}),
    })),
  };
}

const OUTCOME: Record<ProposalState, string> = { pending: 'in_attesa', accepted: 'accettata', rejected: 'rifiutata', replaced: 'sostituita', undone: 'annullata' };
export interface Result { status: 'proposta' | 'aggiornamento' | 'gia_vista' | 'aggiunta' | 'errore'; id?: string; title?: string; outcome?: string; error?: string }

let made: Clock | null = null;
const theClock = () => (made ??= new Clock(`srv${uuid().replace(/-/g, '').slice(0, 9)}`));

/** Riceve una o molte proposte. Nessuna cambia l'agenda finché la persona non decide. */
export async function proposeEvents(env: Env, a: Agent, list: unknown): Promise<Result[]> {
  need(a, 'diary_propose');
  if (!Array.isArray(list) || !list.length || list.length > LIMITS.many) throw new Denied(400, `Da 1 a ${LIMITS.many} proposte per volta`);
  const at = Date.now();
  const count = await env.DB.prepare(`SELECT (SELECT count(*) FROM diary_proposals WHERE agent_id = ?1 AND created_at > ?2) AS day, (SELECT count(*) FROM diary_proposals WHERE state = 'pending') AS waiting`).bind(a.id, at - 86_400_000).first<{ day: number; waiting: number }>();
  let room = Math.min(PER_DAY - (count?.day ?? 0), WAITING - (count?.waiting ?? 0));
  const rows = (await env.DB.prepare(`SELECT id, agent_id, state, start_, body, event_id FROM (SELECT id, agent_id, state, body->>'start' AS start_, body, event_id, created_at FROM diary_proposals WHERE created_at > ? ORDER BY created_at DESC LIMIT 3000) ORDER BY created_at`).bind(at - REMEMBER).all<ProposalRow>()).results;
  type Seen = Draft & { id: string; state: ProposalState; agent_id: string; event_id: string | null };
  const seen: Seen[] = rows.map((r) => ({ ...(JSON.parse(r.body) as Draft), id: r.id, state: r.state, agent_id: r.agent_id, event_id: r.event_id }));
  const tz = (await now(env)).timezone;
  const out: Result[] = [], add: Record<string, unknown>[] = [], replaced: string[] = [], events: { id: string; body: string; day: string | null; last: string | null }[] = [];
  let direct = 0;

  let targets = 0;
  for (const raw of list) {
    let d: Draft;
    try { d = readDraft(raw); } catch (e) {
      if (!(e instanceof DraftError)) throw e;
      out.push({ status: 'errore', error: e.message });
      continue;
    }
    if (d.target) {
      if (++targets > 15) { out.push({ status: 'errore', error: 'Al massimo 15 spostamenti o annullamenti per volta' }); continue; }
      const r = await env.DB.prepare(`SELECT id, body FROM diary WHERE id = ? AND day IS NOT NULL`).bind('events/' + d.target.eventId).first<Row>();
      if (!r) { out.push({ status: 'errore', error: 'Impegno non trovato: controlla event_id nell’agenda' }); continue; }
      const e = join('events', d.target.eventId, fieldsOf(r.body)) as CalEvent;
      d.title ||= e.title;
      if (d.target.date && e.rule === undefined) delete d.target.date;
    }
    const v = judge(d, seen);
    if (v.kind === 'seen') {
      const p = seen.find((x) => x.id === v.id)!;
      // L'esito di una proposta fatta da un altro agente non lo riguarda.
      out.push({ status: 'gia_vista', title: d.title, ...(p.agent_id === a.id ? { id: p.id, outcome: OUTCOME[p.state] } : {}) });
      continue;
    }
    if (room-- <= 0) { out.push({ status: 'errore', title: d.title, error: 'Troppe proposte in attesa o per oggi: riprova dopo che la persona ha deciso' }); continue; }
    const id = uuid().replace(/-/g, '').slice(0, 20);
    let updates: Proposal['updates'];
    if (v.kind === 'update') {
      const p = seen.find((x) => x.id === v.id)!;
      updates = { id: p.id, state: p.state, start: p.start, ...(p.place ? { place: p.place } : {}) };
      if (p.state === 'pending') { replaced.push(p.id); p.state = 'replaced'; }
      // L'impegno è già in agenda: si propone di spostare quello, non di aggiungerne un altro.
      if (p.state === 'accepted') d = { ...d, action: 'move', target: { eventId: p.event_id ?? eventIdOf(p.id) } };
    }
    // Aggiunta senza conferma: solo se la persona l'ha permesso, solo impegni nuovi e senza dubbi.
    const sure = a.diaryDirect && v.kind === 'new' && d.action === 'add' && !d.unsure?.length && d.certainty !== 'bassa' && d.certainty !== 'media';
    if (sure) {
      const names = await cats(env), c = d.category ? names.find((x) => x.name.toLowerCase() === d.category!.toLowerCase()) : undefined;
      const p: Proposal = { ...d, id, agent: a.name, state: 'accepted', direct: true, createdAt: at };
      const e = { ...toEvent(p, c?.id ?? null, [], at), ...serverTimes(d, tz) }, h = theClock().tick(), body = JSON.stringify(Object.fromEntries(Object.entries(split('events', e)).map(([f, x]) => [f, [x, h]])));
      events.push({ id: 'events/' + e.id, body, ...span(e.id, body) });
      direct++;
    }
    add.push({ id, agent_id: a.id, agent: a.name, state: sure ? 'accepted' : 'pending', direct: sure ? 1 : 0, event_id: sure ? eventIdOf(id) : null, updates: updates ? JSON.stringify(updates) : null, body: JSON.stringify(d), at, decided: sure ? at : null });
    seen.push({ ...d, id, state: sure ? 'accepted' : 'pending', agent_id: a.id, event_id: sure ? eventIdOf(id) : null });
    out.push({ status: sure ? 'aggiunta' : v.kind === 'update' ? 'aggiornamento' : 'proposta', id, title: d.title });
  }

  const n = add.length;
  await env.DB.batch([
    ...(n ? [
      bump(env, n + replaced.length + events.length),
      env.DB.prepare(`INSERT INTO diary_proposals(id, rev, agent_id, agent, state, direct, event_id, updates, body, created_at, decided_at) SELECT value->>'id', ${SEQ} - key, value->>'agent_id', value->>'agent', value->>'state', value->>'direct', value->>'event_id', value->>'updates', value->>'body', value->>'at', value->>'decided' FROM json_each(?)`).bind(JSON.stringify(add)),
      env.DB.prepare(`UPDATE diary_proposals SET state = 'replaced', decided_at = ?1, rev = ${SEQ} - ?2 - j.key FROM json_each(?3) AS j WHERE diary_proposals.id = j.value AND diary_proposals.state = 'pending'`).bind(at, n, JSON.stringify(replaced)),
      env.DB.prepare(`INSERT OR IGNORE INTO diary(id, rev, kind, day, last, body) SELECT value->>'id', ${SEQ} - ?1 - key, 'event', value->>'day', value->>'last', value->>'body' FROM json_each(?2)`).bind(n + replaced.length, JSON.stringify(events)),
    ] : []),
    // Passato il tempo per ripensarci, di una proposta rifiutata resta solo ciò che serve a non riproporla.
    env.DB.prepare(`UPDATE diary_proposals SET body = json_remove(body, '$.note', '$.reason', '$.source') WHERE state = 'rejected' AND decided_at < ? AND body->>'source' IS NOT NULL`).bind(at - REJECTED_DAYS * 86_400_000),
    env.DB.prepare(`DELETE FROM diary_proposals WHERE created_at < ? AND state <> 'pending'`).bind(at - REMEMBER),
    ...log(env, a, 'propose', n - direct, `${out.filter((x) => x.status === 'gia_vista').length}`),
    ...(direct ? log(env, a, 'direct', direct) : []),
  ]);
  return out;
}
/** Il server non è nel fuso della persona: gli orari con un altro fuso si portano nel suo. */
function serverTimes(d: Draft, tz: string): Pick<CalEvent, 'start' | 'end'> {
  if (!d.timezone || d.start.length === 10) { const { start, end } = localTimes(d); return { start, end }; }
  const abs = localTimes(d); // orari nel fuso di chi esegue: si passa dall'istante a quello della persona
  const conv = (at: string) => { const [y, m, dd, h, mi] = at.split(/[-T:]/).map(Number) as [number, number, number, number, number]; const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(y, m - 1, dd, h, mi)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  return { start: conv(abs.start), end: conv(abs.end) };
}

/** Ciò che l'agente ha proposto e com'è finito. Non vede le proposte degli altri. */
export async function proposals(env: Env, a: Agent, limit = 50) {
  need(a, 'diary_propose');
  const n = Math.min(200, Math.max(1, Math.floor(limit)));
  return (await env.DB.prepare(`SELECT * FROM diary_proposals WHERE agent_id = ? ORDER BY created_at DESC LIMIT ?`).bind(a.id, n).all<ProposalRow>()).results.map((r) => {
    const d = JSON.parse(r.body) as Draft;
    return { id: r.id, outcome: OUTCOME[r.state], action: d.action, title: d.title, start: d.start, ...(d.ref ? { ref: d.ref } : {}), ...(r.event_id ? { event_id: r.event_id } : {}), ...(r.direct ? { added_directly: true } : {}) };
  });
}
