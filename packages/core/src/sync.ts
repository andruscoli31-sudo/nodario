import type { Http } from './ai.ts';
import type { Archive, Derived, Note } from './archive.ts';
import { joinCategories, type FileStore, type Progress } from './backup.ts';
import { ENTITIES, parseEvent, type ChangeEvent, type Entity, type Row } from './store.ts';
import { indexable, sha256 } from './text.ts';

export interface SyncConfig { on: boolean; url: string; private: boolean }
export const SYNC_OFF: SyncConfig = { on: false, url: '', private: false };
export interface SyncState { cursor: number; at: number; error: string | null; up: string[]; down: string[]; full: boolean; held: string[]; docs: string[] }
const START: SyncState = { cursor: 0, at: 0, error: null, up: [], down: [], full: false, held: [], docs: [] };
export class SyncError extends Error { constructor(readonly code: 'BAD_KEY' | 'OFFLINE' | 'LIMIT' | 'SERVER' | 'NOT_A_SERVER') { super(`SYNC_${code}`); this.name = 'SyncError'; } }
export interface AgentInfo { id: string; name: string; perms: ('read' | 'propose' | 'write')[]; categories: string[] | null; direct: number; created_at: number; last_used: number | null; calls: number; day: string | null }

const PART = 1 << 20, BIG = 900_000, MAX_FILE = 100 * PART;
const enc = new TextEncoder(), dec = new TextDecoder();
const REF = '$grande';
export const HIDDEN = `(n.private = 1 OR EXISTS (SELECT 1 FROM categories c WHERE c.id = n.category_id AND c.private = 1))`;

/** Non lasciano il telefono: una categoria privata, i corsi nati da lei con i loro argomenti, e gli argomenti che contengono solo note private o ne portano il titolo. */
const HIDDEN_NAMES = `(e.entity = 'categories' AND EXISTS (SELECT 1 FROM categories c WHERE c.id = e.entity_id AND c.private = 1))
  OR (e.entity IN ('courses','topics') AND EXISTS (SELECT 1 FROM courses k JOIN categories c ON c.id = k.category_id WHERE c.private = 1 AND k.id IN (e.entity_id, (SELECT course_id FROM topics t WHERE t.id = e.entity_id))))
  OR (e.entity = 'topics' AND EXISTS (SELECT 1 FROM topic_notes x JOIN notes n ON n.id = x.note_id JOIN topics t ON t.id = x.topic_id WHERE x.topic_id = e.entity_id AND ${HIDDEN}
    AND (instr(coalesce(n.title, '') || char(10) || n.body, coalesce(json_extract(e.patch, '$.name'), t.name)) > 0
      OR NOT EXISTS (SELECT 1 FROM topic_notes y JOIN notes v ON v.id = y.note_id LEFT JOIN categories k ON k.id = v.category_id WHERE y.topic_id = x.topic_id AND y.deleted_at IS NULL AND v.private = 0 AND coalesce(k.private, 0) = 0))))`;

/**
 * Richieste all'AI che restano nel telefono con le loro proposte: quelle di un corso privato, quelle che toccano una nota diventata privata
 * e le spiegazioni scritte su un argomento con note private. Nel registro portano `req:<id>` al posto della nota.
 * Lo stesso vale per il laboratorio (`lab:<id>`): codice nato da una nota privata, strumenti e progetti di un corso o argomento privato.
 */
const labIsHidden = (l: string) => `(json_extract(coalesce(${l}.extra, '{}'), '$.hidden') = 1 OR EXISTS (SELECT 1 FROM courses k JOIN categories c ON c.id = k.category_id WHERE k.id = coalesce(${l}.course_id, (SELECT course_id FROM topics t WHERE t.id = ${l}.topic_id)) AND c.private = 1)
  OR EXISTS (SELECT 1 FROM notes n WHERE n.id = ${l}.from_note AND ${HIDDEN})
  OR EXISTS (SELECT 1 FROM topic_notes x JOIN notes n ON n.id = x.note_id JOIN topics t ON t.id = x.topic_id WHERE x.topic_id = ${l}.topic_id AND x.deleted_at IS NULL AND ${HIDDEN}
    AND (instr(coalesce(n.title, '') || char(10) || n.body, t.name) > 0 OR NOT EXISTS (SELECT 1 FROM topic_notes y JOIN notes v ON v.id = y.note_id LEFT JOIN categories k ON k.id = v.category_id WHERE y.topic_id = x.topic_id AND y.deleted_at IS NULL AND v.private = 0 AND coalesce(k.private, 0) = 0))))`;
/** Il codice scritto per un passo segue il suo progetto. */
const hiddenLab = `(${labIsHidden('l')} OR EXISTS (SELECT 1 FROM lab_steps st JOIN labs p ON p.id = st.lab_id WHERE st.id = json_extract(coalesce(l.extra, '{}'), '$.step') AND ${labIsHidden('p')}))`;
const hiddenLabs = `UNION ALL SELECT 'lab:' || l.id FROM labs l WHERE ${hiddenLab}`;
export const labHidden = async (a: Archive, id: string): Promise<boolean> => !!(await a.db.query(`SELECT 1 FROM labs l WHERE l.id = ? AND ${hiddenLab}`, [id])).length;
const hiddenRequests = (a: Archive): Promise<{ id: string }[]> => a.db.query(`SELECT 'req:' || r.id AS id FROM requests r WHERE
  EXISTS (SELECT 1 FROM courses k JOIN categories c ON c.id = k.category_id WHERE k.id = r.course_id AND c.private = 1)
  OR EXISTS (SELECT 1 FROM notes n WHERE ${HIDDEN} AND (instr(r.payload, n.id) > 0 OR (n.id LIKE 'an-%' AND EXISTS (SELECT 1 FROM suggestions s WHERE s.request_id = r.id AND 'an-' || s.id = n.id))))
  OR EXISTS (SELECT 1 FROM topic_notes x JOIN notes n ON n.id = x.note_id WHERE r.kind = 'explain' AND x.topic_id = json_extract(r.payload, '$.topic') AND x.deleted_at IS NULL AND ${HIDDEN})
  OR EXISTS (SELECT 1 FROM questions q JOIN notes n ON n.id = q.note_id WHERE ${HIDDEN} AND instr(r.payload, q.id) > 0)
  OR EXISTS (SELECT 1 FROM reviews v JOIN questions q ON q.id = v.question_id JOIN notes n ON n.id = q.note_id LEFT JOIN topics t ON t.id = q.topic_id LEFT JOIN courses k ON k.id = t.course_id LEFT JOIN categories kc ON kc.id = k.category_id
    WHERE r.kind = 'grade' AND (kc.private = 1 OR ${HIDDEN}) AND instr(r.payload, v.id) > 0)
  ${hiddenLabs}`);

/** Collegamento con il server personale. Non decide nulla sul contenuto: l'unione la fa sempre `Store.applyRemote`. */
export class Remote {
  constructor(private readonly http: Http, private readonly url: string, private readonly key: string) {}
  async call(path: string, o: { method?: string; body?: unknown } = {}): Promise<Uint8Array> {
    const raw = o.body instanceof Uint8Array, body = o.body === undefined ? undefined : raw ? o.body as Uint8Array : JSON.stringify(o.body);
    let r;
    try { r = await this.http(this.url.replace(/\/+$/, '') + path, { method: o.method ?? (body === undefined ? 'GET' : 'POST'), headers: { authorization: `Bearer ${this.key}`, ...(body === undefined ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }) }, body, timeout: 60_000 }); } catch { throw new SyncError('OFFLINE'); }
    if (r.status === 401) throw new SyncError('BAD_KEY');
    if (r.status === 507 || r.status === 503 || r.status === 429) throw new SyncError('LIMIT');
    if (r.status >= 400) throw new SyncError(r.status === 404 && path === '/sync/hello' ? 'NOT_A_SERVER' : 'SERVER');
    return r.bytes;
  }
  async json<T>(path: string, o?: { method?: string; body?: unknown }): Promise<T> { try { return JSON.parse(dec.decode(await this.call(path, o))) as T; } catch (e) { throw e instanceof SyncError ? e : new SyncError('NOT_A_SERVER'); } }
  async hello(): Promise<void> { if ((await this.json<{ ok?: boolean }>('/sync/hello')).ok !== true) throw new SyncError('NOT_A_SERVER'); }
  agents() { return this.json<AgentInfo[]>('/sync/agents'); }
  createAgent(o: { name: string; perms: AgentInfo['perms']; categories: string[] | null; direct: boolean }) { return this.json<{ id: string; key: string }>('/sync/agents', { body: o }); }
  revokeAgent(id: string) { return this.call(`/sync/agents/${id}`, { method: 'DELETE' }); }
  async wipe(): Promise<void> { while ((await this.json<{ more: boolean }>('/sync/wipe', { body: {} })).more); }
  async putFile(sha: string, bytes: number, read: (o: number, n: number) => Promise<Uint8Array>): Promise<void> {
    // L'ultimo pezzo è sempre più corto degli altri, anche vuoto: così chi legge sa dove finisce il file.
    for (let i = 0, o = 0; o <= bytes; i++, o += PART) await this.call(`/sync/files/${sha}/${i}`, { method: 'PUT', body: o < bytes ? await read(o, Math.min(PART, bytes - o)) : new Uint8Array(0) });
  }
  async *getFile(sha: string): AsyncIterable<Uint8Array> { for (let i = 0; ; i++) { const b = await this.call(`/sync/files/${sha}/${i}`); yield b; if (b.length < PART) return; } }
}

export class Sync {
  private running: Promise<void> | null = null;
  constructor(private readonly a: Archive, private readonly files: FileStore, private readonly connect: (c: SyncConfig) => Promise<Remote | null>) {}
  config(): Promise<SyncConfig> { return this.a.setting('sync_config', SYNC_OFF); }
  async state(): Promise<SyncState> { return { ...START, ...(await this.a.setting('sync_state', START)) }; }
  private save(s: SyncState) { return this.a.setSetting('sync_state', s); }

  /** Primo collegamento: si riparte da capo, tutto ciò che c'è qui va inviato. */
  async enable(url: string, priv = false): Promise<void> {
    await this.a.db.batch([{ sql: `UPDATE events SET synced = 0` }]);
    await this.save({ ...START, up: [...(await this.a.liveFiles())], full: true, held: (await this.state()).held });
    await this.a.setSetting('sync_config', { on: true, url, private: priv });
    this.a.store.notify();
  }
  async disable(): Promise<void> { await this.a.setSetting('sync_config', { ...(await this.config()), on: false }); this.a.store.notify(); }
  async setPrivate(v: boolean): Promise<void> { await this.a.setSetting('sync_config', { ...(await this.config()), private: v }); this.a.store.notify(); }
  /** Note con modifiche ancora da inviare. Quelle private non contano: restano qui per scelta. */
  async pending(): Promise<number> { const p = (await this.config()).private, no = p ? [] : (await hiddenRequests(this.a)).map((r) => r.id); return (await this.a.db.query<{ n: number }>(`SELECT count(DISTINCT COALESCE(note_id, entity_id)) AS n FROM events e WHERE synced = 0 ${p ? '' : `AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = e.note_id AND ${HIDDEN}) AND NOT (${HIDDEN_NAMES}) AND (e.note_id IS NULL OR e.note_id NOT IN (SELECT value FROM json_each(?)))`}`, p ? [] : [JSON.stringify(no)]))[0]!.n; }

  run(onProgress?: Progress): Promise<void> { return (this.running ??= this.cycle(onProgress).finally(() => { this.running = null; })); }
  private async cycle(onProgress?: Progress): Promise<void> {
    const c = await this.config();
    if (!c.on) return;
    const s = await this.state();
    try {
      const r = await this.connect(c);
      if (!r) throw new SyncError('BAD_KEY');
      await this.pull(r, s);
      await this.push(r, s, c, onProgress);
      await this.transfer(r, s, c);
      s.at = this.a.now(); s.error = null; s.full = false;
    } catch (e) { s.error = e instanceof SyncError ? e.code : 'SERVER'; await this.save(s); this.a.store.notify(); throw e; }
    await this.save(s);
    this.a.store.notify();
  }

  private async pull(r: Remote, s: SyncState): Promise<void> {
    const made = new Set<string>(), study = new Set<string>();
    let any = false;
    for (;;) {
      const p = await r.json<{ events: (ChangeEvent | { [REF]: string })[]; next: number | null }>(`/sync/pull?after=${s.cursor}`);
      if (p.next === null) break;
      const page: ChangeEvent[] = [];
      for (const x of p.events) { const e = REF in x ? await this.large(r, x[REF]!) : x; if (e && ENTITIES.includes(e.entity) && safe(e)) page.push(e); }
      // Ciò che è nato qui torna indietro identico: si riconosce e si salta.
      for (const e of await this.a.store.applyMany(page)) {
        any = true;
        if (e.note_id && ['notes', 'topic_notes', 'questions'].includes(e.entity)) study.add(e.note_id);
        if (e.op === 'create' && e.entity === 'notes') made.add(e.entity_id);
        if (e.op === 'create' && e.entity === 'attachments') s.down.push(String(e.patch.sha256));
        if (e.entity === 'derived' && /^[0-9a-f]{64}$/.test(String(e.patch.value ?? ''))) s.down.push(String(e.patch.value));
      }
      s.cursor = p.next;
      await this.save(s);
    }
    if (!any) return;
    await joinCategories(this.a, (x, y) => (x.id < y.id ? -1 : 1));
    // Una proposta già valutata non si ripresenta, nemmeno se un agente la rifà.
    const again = await this.a.db.query<{ id: string }>(`SELECT s.id FROM suggestions s WHERE s.status = 'pending' AND s.deleted_at IS NULL AND EXISTS (SELECT 1 FROM suggestions o WHERE o.dedupe = s.dedupe AND o.id <> s.id AND o.deleted_at IS NULL AND (o.status <> 'pending' OR o.id < s.id))`);
    if (again.length) await this.a.store.mutate(again.map((x) => ({ entity: 'suggestions', id: x.id, patch: { deleted_at: this.a.now() } })), { kind: 'system', id: 'device' });
    if (study.size) await this.a.study.alignAll([...study]);
    await this.a.ensureJobs([...made]);
    await this.a.flushIndex();
  }
  private async large(r: Remote, sha: string): Promise<ChangeEvent | null> {
    const parts: Uint8Array[] = [];
    for await (const b of r.getFile(sha)) parts.push(b);
    const all = join(parts);
    return await sha256(all) === sha ? JSON.parse(dec.decode(all)) as ChangeEvent : null;
  }

  private async push(r: Remote, s: SyncState, c: SyncConfig, onProgress?: Progress): Promise<void> {
    const db = this.a.db;
    // Il server ricorda quali note sono state ritirate perché private: nessun telefono le rimanda per sbaglio.
    const list = await r.json<string[]>('/sync/withheld');
    const hidden = new Set(c.private ? [] : (await db.query<{ id: string }>(`SELECT n.id FROM notes n WHERE ${HIDDEN} AND (EXISTS (SELECT 1 FROM events e WHERE e.note_id = n.id AND e.synced = 1) OR n.id IN (SELECT value FROM json_each(?)))`, [JSON.stringify(list)])).map((x) => x.id));
    const requests = c.private ? [] : (await hiddenRequests(this.a)).map((x) => x.id), sent = new Set(requests.length ? (await db.query<{ id: string }>(`SELECT DISTINCT note_id AS id FROM events WHERE synced = 1 AND note_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(requests)])).map((x) => x.id) : []);
    for (const id of requests) if (sent.has(id) || list.includes(id)) hidden.add(id);
    const resend = (ids: string[]) => db.batch(ids.map((id) => ({ sql: `UPDATE events SET synced = 0 WHERE note_id = ?`, params: [id] })));
    const free = s.held.filter((id) => !hidden.has(id));
    for (let i = 0; i < free.length; i += 400) { const part = free.slice(i, i + 400); await resend(part); await r.call('/sync/release', { body: part }); }
    const gone = [...hidden];
    for (let i = 0; i < gone.length; i += 400) { const part = gone.slice(i, i + 400); await r.call('/sync/forget', { body: part }); await resend(part); }
    s.held = gone;
    await this.save(s);
    const back = new Set(free), others = c.private ? [] : [...requests, ...list.filter((id) => !back.has(id))];
    const out = c.private ? '' : `AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = e.note_id AND ${HIDDEN})
      AND NOT (${HIDDEN_NAMES})
      AND NOT (e.entity = 'links' AND EXISTS (SELECT 1 FROM links l JOIN notes n ON n.id = l.to_id WHERE l.id = e.entity_id AND ${HIDDEN}))
      AND (e.note_id IS NULL OR e.note_id NOT IN (SELECT value FROM json_each(?)))`;
    const args = c.private ? [] : [JSON.stringify(others)];
    const total = (await db.query<{ n: number }>(`SELECT count(*) AS n FROM events e WHERE synced = 0 ${out}`, args))[0]!.n;
    let done = 0, cats = s.full;
    const touched = new Set(s.docs);
    for (;;) {
      const rows = await db.query<never>(`SELECT * FROM events e WHERE synced = 0 ${out} ORDER BY seq LIMIT 150`, args);
      if (!rows.length) break;
      const ends = new Map((await db.query<{ id: string; to_id: string }>(`SELECT id, to_id FROM links WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify((rows as ChangeEvent[]).filter((e) => e.entity === 'links').map((e) => e.entity_id))])).map((l) => [l.id, l.to_id]));
      const send: string[] = [], seqs: number[] = [];
      let size = 0;
      for (const row of rows) {
        const e = parseEvent(row) as ChangeEvent & { synced?: number; seq: number }, { seq, synced: _s, ...clean } = e;
        let j = JSON.stringify(clean);
        let bytes = enc.encode(j).length;
        if (bytes > BIG) {
          // Una modifica enorme viaggia come file, e nel registro resta il riferimento.
          const b = enc.encode(j), sha = await sha256(b);
          if (e.note_id) await r.call('/sync/refs', { body: [[sha, e.note_id]] });
          await r.putFile(sha, b.length, async (o, n) => b.subarray(o, o + n));
          j = JSON.stringify({ id: e.id, note_id: e.note_id, op: e.op, [REF]: sha });
          bytes = j.length;
        }
        if (send.length && size + bytes > BIG) break;
        send.push(j); seqs.push(seq); size += bytes;
        if (e.note_id && e.op !== 'purge') touched.add(e.note_id);
        if (ends.has(e.entity_id)) touched.add(ends.get(e.entity_id)!);
        if (e.entity === 'categories') cats = true;
        if (e.entity === 'attachments' && e.op === 'create') s.up.push(String(e.patch.sha256));
        if (e.entity === 'derived' && /^[0-9a-f]{64}$/.test(String(e.patch.value ?? ''))) s.up.push(String(e.patch.value));
      }
      await r.call('/sync/push', { body: enc.encode(`[${send.join(',')}]`) });
      // Prima si annota quali schede rifare, poi si segna come inviato: se l'app si chiude in mezzo, nulla resta indietro.
      s.docs = [...touched];
      await this.save(s);
      await db.batch([{ sql: `UPDATE events SET synced = 1 WHERE seq IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(seqs)] }]);
      done += seqs.length;
      onProgress?.(done, Math.max(total, done));
    }
    while (s.docs.length) { const part = s.docs.slice(0, 80); await this.docs(r, part); s.docs = s.docs.slice(part.length); await this.save(s); }
    if (cats) await r.call('/sync/categories', { body: (await this.a.categories()).filter((x) => c.private || !x.private).map((x) => ({ id: x.id, name: x.name, private: !!x.private })) });
  }

  /** Schede per la ricerca degli agenti. Private e cestinate non ci entrano mai. */
  private async docs(r: Remote, ids: string[]): Promise<void> {
    const hide: string[] = [];
    let batch: string[] = [], size = 0;
    const send = async () => { if (batch.length) await r.call('/sync/docs', { body: enc.encode(`[${batch.join(',')}]`) }); batch = []; size = 0; };
    const db = this.a.db, bulk = <T>(sql: string, list: string[] = ids) => db.query<T>(sql, [JSON.stringify(list)]), group = <T extends { note_id: string }>(l: T[]) => { const m = new Map<string, T[]>(); for (const x of l) { const g = m.get(x.note_id); if (g) g.push(x); else m.set(x.note_id, [x]); } return m; };
    const IN = `(SELECT value FROM json_each(?1))`, open = async (list: string[]) => new Set((await bulk<{ id: string }>(`SELECT n.id FROM notes n WHERE n.id IN ${IN} AND n.deleted_at IS NULL AND NOT ${HIDDEN}`, list)).map((x) => x.id));
    const notes = new Map((await bulk<Note>(`SELECT * FROM notes WHERE id IN ${IN}`)).map((n) => [n.id, n]));
    const links = await bulk<{ note_id: string; other: string; type: string }>(`SELECT from_id AS note_id, to_id AS other, type FROM links WHERE deleted_at IS NULL AND from_id IN ${IN} UNION ALL SELECT to_id, from_id, type FROM links WHERE deleted_at IS NULL AND to_id IN ${IN}`);
    const all = [...new Set([...ids, ...links.map((l) => l.other)])], ok = await open(all), cards = new Map((await this.a.cards(all.filter((id) => ok.has(id)))).map((x) => [x.id, x]));
    const derived = group(await bulk<Derived>(`SELECT * FROM derived WHERE deleted_at IS NULL AND kind NOT IN ('page_image','title','page_title') AND note_id IN ${IN} ORDER BY rid`)), linked = group(links);
    const last = new Map((await bulk<{ id: string; h: string }>(`SELECT note_id AS id, max(hlc) AS h FROM events WHERE note_id IN ${IN} GROUP BY note_id`)).map((x) => [x.id, x.h]));
    for (const id of ids) {
      const n = notes.get(id), card = cards.get(id);
      if (!n || !card) { hide.push(id); continue; }
      const extra = (derived.get(id) ?? []).map((d) => ({ kind: d.kind, value: d.value.slice(0, 40_000) })).slice(0, 4);
      const seen = (linked.get(id) ?? []).filter((l) => ok.has(l.other));
      const body = n.body.slice(0, 100_000), text = [body, ...extra.map((d) => d.value)].filter(Boolean).join('\n').slice(0, 100_000), tags = card.tags.join(' '), hlc = last.get(id)!;
      const j = JSON.stringify({ id, hlc, title: card.title, category_id: n.category_id, tags, private: 0, pending_by: n.pending ? 'x' : null, created_at: n.created_at, text, f_title: indexable(card.title), f_tags: indexable(tags), f_body: indexable(text),
        doc: JSON.stringify({ title: card.title, body, ...(body.length < n.body.length ? { truncated: true } : {}), tags: card.tags, category_id: n.category_id, url: n.source_url, created_at: n.created_at, updated_at: n.updated_at, derived: extra, links: seen.map((l) => ({ id: l.other, title: cards.get(l.other)!.title, type: l.type })) }) });
      const bytes = enc.encode(j).length;
      if (size + bytes > BIG) await send();
      batch.push(j); size += bytes;
    }
    await send();
    if (hide.length) await r.call('/sync/hide', { body: hide });
  }

  private async transfer(r: Remote, s: SyncState, c: SyncConfig): Promise<void> {
    const db = this.a.db;
    const own = `SELECT a.sha256 AS sha, a.note_id FROM attachments a UNION SELECT d.value, d.note_id FROM derived d WHERE d.kind = 'page_image'`;
    s.up = [...new Set(s.up)]; s.down = [...new Set(s.down)];
    for (let i = 0; s.up.length; i++) {
      const part = s.up.slice(0, 80);
      const refs = await db.query<{ sha: string; note_id: string }>(`SELECT x.sha, x.note_id FROM (${own}) x JOIN notes n ON n.id = x.note_id WHERE x.sha IN (${part.map(() => '?').join(',')}) ${c.private ? '' : `AND NOT ${HIDDEN}`}`, part);
      const list: [string, number][] = [];
      for (const sha of new Set(refs.map((x) => x.sha))) if (await this.files.has(sha)) { const n = await this.files.size(sha); if (n <= MAX_FILE) list.push([sha, n]); }
      if (list.length) {
        await r.call('/sync/refs', { body: refs.map((x) => [x.sha, x.note_id]) });
        for (const sha of await r.json<string[]>('/sync/missing', { body: list })) await r.putFile(sha, list.find((x) => x[0] === sha)![1], (o, n) => this.files.read(sha, o, n));
      }
      s.up = s.up.slice(part.length);
      await this.save(s);
    }
    const later: string[] = [];
    for (const sha of [...s.down]) {
      if (!(await this.files.has(sha))) {
        const mime = (await db.query<{ mime: string }>(`SELECT mime FROM attachments WHERE sha256 = ? LIMIT 1`, [sha]))[0]?.mime ?? 'application/octet-stream';
        // Un file che l'altro telefono non ha ancora finito di inviare si riprende al giro dopo.
        try { if (await this.files.write(r.getFile(sha), sha, mime) !== sha) later.push(sha); } catch (e) { if (!(e instanceof SyncError) || e.code !== 'SERVER') throw e; later.push(sha); }
      }
      s.down = s.down.filter((x) => x !== sha);
      await this.save({ ...s, down: [...s.down, ...later] });
    }
    s.down = later;
  }
}
/** Dal server un agente può solo aggiungere note, tag e proposte: qualunque altra cosa si scarta anche qui. */
function safe(e: ChangeEvent): boolean {
  if (e.actor_kind !== 'agent') return true;
  return e.op === 'create' && (['notes', 'tags', 'suggestions'] as Entity[]).includes(e.entity) && !('deleted_at' in (e.patch as Row)) && (e.entity !== 'suggestions' || (e.patch.status === 'pending' && !e.patch.request_id));
}
function join(p: Uint8Array[]): Uint8Array { const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of p) { out.set(x, o); o += x.length; } return out; }
