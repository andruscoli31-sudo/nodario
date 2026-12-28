import { uuid } from '@nodario/core';
import { agentFor, createNote, Denied, get, hash, listCategories, newAgentKey, NOTE_PERMS, propose, PROPOSALS, recent, search, type Perm } from './agents.ts';
import { agenda, diary, dropPerms, proposals, proposeEvents } from './diario.ts';
import { CORS, DB_LIMIT, json, PART, readBody, type Env } from './http.ts';
import { mcp } from './mcp.ts';

/** Una richiesta di un agente non ha motivo di superare un megabyte. */
const AGENT_MAX = 1 << 20;

/** Confronto a tempo costante sulle impronte: la durata non rivela nulla della chiave. */
async function owner(req: Request, env: Env): Promise<void> {
  const key = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const [a, b] = [await hash(key), await hash(env.OWNER_KEY ?? '')];
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  if (d || (env.OWNER_KEY ?? '').length < 32) throw new Denied(401, 'Chiave non valida');
}

/** Toglie dal server tutto ciò che riguarda alcune note. Con `keep` resta la lapide per gli altri telefoni. */
async function erase(env: Env, ids: string, keep: boolean): Promise<void> {
  const inIds = `(SELECT value FROM json_each(?))`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM fts WHERE rowid IN (SELECT rid FROM docs WHERE note_id IN ${inIds})`).bind(ids),
    env.DB.prepare(`DELETE FROM docs WHERE note_id IN ${inIds}`).bind(ids),
    env.DB.prepare(`DELETE FROM log WHERE note_id IN ${inIds} ${keep ? `AND op <> 'purge'` : ''}`).bind(ids),
    env.DB.prepare(`DELETE FROM file_refs WHERE note_id IN ${inIds}`).bind(ids),
  ]);
  const lost = (await env.DB.prepare(`SELECT sha, part FROM files WHERE sha NOT IN (SELECT sha FROM file_refs) LIMIT 900`).all<{ sha: string; part: number }>()).results;
  if (!lost.length) return;
  if (env.FILES) await env.FILES.delete(lost.map((f) => `${f.sha}/${f.part}`));
  await env.DB.prepare(`DELETE FROM files WHERE (sha, part) IN (SELECT value->>0, value->>1 FROM json_each(?))`).bind(JSON.stringify(lost.map((f) => [f.sha, f.part]))).run();
}

async function sync(req: Request, env: Env, path: string, url: URL): Promise<Response> {
  if (path === '/sync/hello') return json({ ok: true, version: 1, files: env.FILES ? 'r2' : 'd1' });
  if (path === '/sync/pull') {
    // Il server non interpreta le modifiche: le conserva in ordine e le riconsegna. Una pagina non supera circa 1,5 MB.
    const { results } = await env.DB.prepare(`SELECT seq, json FROM (SELECT seq, json, sum(length(json)) OVER (ORDER BY seq) - length(json) AS before FROM (SELECT seq, json FROM log WHERE seq > ? ORDER BY seq LIMIT 400)) WHERE before < 1500000 ORDER BY seq`).bind(Number(url.searchParams.get('after') ?? 0)).all<{ seq: number; json: string }>();
    return json(`{"events":[${results.map((r) => r.json).join(',')}],"next":${results.at(-1)?.seq ?? 'null'}}`);
  }
  if (path === '/sync/push') {
    const raw = await req.text();
    await env.DB.prepare(`INSERT OR IGNORE INTO log(id, note_id, op, json) SELECT value->>'id', value->>'note_id', value->>'op', value FROM json_each(?1) WHERE value->>'op' = 'purge' OR value->>'note_id' IS NULL OR value->>'note_id' NOT IN (SELECT note_id FROM log WHERE op = 'purge' AND note_id IS NOT NULL)`).bind(raw).run();
    const gone = (await env.DB.prepare(`SELECT value->>'note_id' AS id FROM json_each(?) WHERE value->>'op' = 'purge'`).bind(raw).all<{ id: string }>()).results.map((r) => r.id);
    if (gone.length) await erase(env, JSON.stringify(gone), true);
    return json({ ok: true });
  }
  if (path === '/sync/docs') {
    // Schede già pronte per la ricerca, preparate dal telefono: qui si scrivono soltanto.
    const raw = await req.text();
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM fts WHERE rowid IN (SELECT d.rid FROM docs d JOIN json_each(?) j ON j.value->>'id' = d.note_id WHERE j.value->>'hlc' >= d.hlc)`).bind(raw),
      env.DB.prepare(`INSERT INTO docs(note_id, hlc, title, category_id, tags, private, pending_by, created_at, text, json) SELECT value->>'id', value->>'hlc', value->>'title', value->>'category_id', value->>'tags', value->>'private', value->>'pending_by', value->>'created_at', value->>'text', value->>'doc' FROM json_each(?) WHERE value->>'id' NOT IN (SELECT note_id FROM withheld)
        ON CONFLICT(note_id) DO UPDATE SET hlc = excluded.hlc, title = excluded.title, category_id = excluded.category_id, tags = excluded.tags, private = excluded.private, pending_by = excluded.pending_by, created_at = excluded.created_at, text = excluded.text, json = excluded.json WHERE excluded.hlc >= docs.hlc`).bind(raw),
      env.DB.prepare(`INSERT INTO fts(rowid, title, tags, body) SELECT d.rid, j.value->>'f_title', j.value->>'f_tags', j.value->>'f_body' FROM json_each(?) j JOIN docs d ON d.note_id = j.value->>'id' WHERE d.hlc = j.value->>'hlc'`).bind(raw),
    ]);
    return json({ ok: true });
  }
  if (path === '/sync/categories') { await env.DB.prepare(`INSERT INTO meta(key, value) VALUES ('categories', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(await req.text()).run(); return json({ ok: true }); }
  /** Note cestinate o diventate private: spariscono dalla vista degli agenti, o del tutto dal server. */
  if (path === '/sync/hide') { const ids = await req.text(); await env.DB.batch([env.DB.prepare(`DELETE FROM fts WHERE rowid IN (SELECT rid FROM docs WHERE note_id IN (SELECT value FROM json_each(?)))`).bind(ids), env.DB.prepare(`DELETE FROM docs WHERE note_id IN (SELECT value FROM json_each(?))`).bind(ids)]); return json({ ok: true }); }
  if (path === '/sync/withheld') return json((await env.DB.prepare(`SELECT note_id AS id FROM withheld`).all<{ id: string }>()).results.map((x) => x.id));
  if (path === '/sync/forget') { const ids = await req.text(); await env.DB.prepare(`INSERT OR IGNORE INTO withheld(note_id) SELECT value FROM json_each(?)`).bind(ids).run(); await erase(env, ids, false); return json({ ok: true }); }
  if (path === '/sync/release') { await env.DB.prepare(`DELETE FROM withheld WHERE note_id IN (SELECT value FROM json_each(?))`).bind(await req.text()).run(); return json({ ok: true }); }
  if (path === '/sync/missing') return json((await env.DB.prepare(`SELECT value->>0 AS sha FROM json_each(?) WHERE (SELECT COALESCE(sum(size), -1) FROM files f WHERE f.sha = value->>0) <> value->>1`).bind(await req.text()).all<{ sha: string }>()).results.map((r) => r.sha));
  if (path === '/sync/refs') { await env.DB.prepare(`INSERT OR IGNORE INTO file_refs(sha, note_id) SELECT value->>0, value->>1 FROM json_each(?)`).bind(await req.text()).run(); return json({ ok: true }); }
  if (path === '/sync/wipe' && req.method === 'POST') {
    const f = (await env.DB.prepare(`SELECT sha, part FROM files LIMIT 1000`).all<{ sha: string; part: number }>()).results;
    if (env.FILES && f.length) { await env.FILES.delete(f.map((x) => `${x.sha}/${x.part}`)); }
    await env.DB.batch([`DELETE FROM files WHERE (sha, part) IN (SELECT sha, part FROM files LIMIT 1000)`, ...(f.length < 1000 ? ['log', 'docs', 'fts', 'file_refs', 'meta', 'withheld'].map((t) => `DELETE FROM ${t}`) : [])].map((q) => env.DB.prepare(q)));
    // Le chiavi che servono anche al Diario restano, senza più accesso alle note.
    if (f.length < 1000) await env.DB.batch(dropPerms(env, (p) => `${p} LIKE 'diary%'`));
    return json({ more: f.length === 1000 });
  }
  const m = /^\/sync\/files\/([0-9a-f]{64})\/(\d{1,4})$/.exec(path);
  if (m) {
    const sha = m[1]!, part = Number(m[2]), name = `${sha}/${part}`;
    if (req.method === 'PUT') {
      const b = await req.arrayBuffer();
      if (b.byteLength > PART) throw new Denied(413, 'Pezzo troppo grande');
      if (env.FILES) await env.FILES.put(name, b);
      else if (((await env.DB.prepare(`SELECT sum(size) AS n FROM files`).first<{ n: number | null }>())?.n ?? 0) + b.byteLength > DB_LIMIT) throw new Denied(507, 'Spazio esaurito');
      await env.DB.prepare(`INSERT OR REPLACE INTO files(sha, part, size, data) VALUES (?,?,?,?)`).bind(sha, part, b.byteLength, env.FILES ? null : b).run();
      return json({ ok: true });
    }
    const data = env.FILES ? await (await env.FILES.get(name))?.arrayBuffer() : ((r) => r?.data && new Uint8Array(r.data).buffer)(await env.DB.prepare(`SELECT data FROM files WHERE sha = ? AND part = ?`).bind(sha, part).first<{ data: ArrayLike<number> | null }>());
    return data ? new Response(data, { headers: { ...CORS, 'content-type': 'application/octet-stream' } }) : json({ error: 'File non trovato' }, 404);
  }
  if (path === '/sync/agents') {
    if (req.method === 'POST') {
      const o = await readBody<{ name?: string; perms?: Perm[]; categories?: string[] | null; direct?: boolean }>(req);
      const name = String(o.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), perms = (o.perms ?? []).filter((p) => NOTE_PERMS.includes(p));
      if (!name || !perms.length) throw new Denied(400, 'Servono un nome e almeno un permesso');
      const key = newAgentKey(), id = uuid();
      await env.DB.prepare(`INSERT INTO agents(id, name, hash, perms, categories, direct, created_at) VALUES (?,?,?,?,?,?,?)`).bind(id, name, await hash(key), JSON.stringify(perms), Array.isArray(o.categories) ? JSON.stringify(o.categories.map(String)) : null, o.direct ? 1 : 0, Date.now()).run();
      // La chiave si vede solo adesso: sul server resta l'impronta.
      return json({ id, key });
    }
    return json((await env.DB.prepare(`SELECT id, name, perms, categories, direct, created_at, last_used, calls, day FROM agents WHERE revoked_at IS NULL ORDER BY created_at`).all<{ perms: string; categories: string | null }>()).results
      // Nodario vede solo i permessi sulle note: quelli sul Diario si gestiscono nel Diario.
      .map((r) => ({ ...r, perms: (JSON.parse(r.perms) as Perm[]).filter((p) => NOTE_PERMS.includes(p)), categories: r.categories ? JSON.parse(r.categories) : null })).filter((r) => r.perms.length));
  }
  const ag = /^\/sync\/agents\/([\w-]+)$/.exec(path);
  if (ag && req.method === 'DELETE') { await env.DB.prepare(`UPDATE agents SET revoked_at = ? WHERE id = ?`).bind(Date.now(), ag[1]!).run(); return json({ ok: true }); }
  throw new Denied(404, 'Non trovato');
}

async function api(req: Request, env: Env, path: string, url: URL): Promise<Response> {
  const a = await agentFor(env, req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '');
  const n = Number(url.searchParams.get('limit') ?? 10) || 10;
  if (req.method === 'GET') {
    if (path === '/api/search') return json(await search(env, a, url.searchParams.get('q') ?? '', n));
    if (path === '/api/notes') return json(await recent(env, a, n));
    if (path === '/api/diary/agenda') return json(await agenda(env, a, { from: url.searchParams.get('from') ?? undefined, to: url.searchParams.get('to') ?? undefined }));
    if (path === '/api/diary/proposals') return json(await proposals(env, a, Number(url.searchParams.get('limit') ?? 50) || 50));
    if (path === '/api/categories') return json(await listCategories(env, a));
    const m = /^\/api\/notes\/([\w-]{1,64})$/.exec(path);
    if (m) return json(await get(env, a, m[1]!));
  }
  if (req.method === 'POST') {
    const o = await readBody<Record<string, unknown>>(req), str = (k: string) => (typeof o[k] === 'string' ? o[k] : undefined);
    if (path === '/api/diary/proposals') return json(await proposeEvents(env, a, Array.isArray(o) ? o : (o.events ?? [o])), 201);
    if (path === '/api/notes') return json(await createNote(env, a, { text: str('text') ?? '', title: str('title'), category_id: str('category_id'), url: str('url'), tags: Array.isArray(o.tags) ? o.tags.filter((x) => typeof x === 'string') : [] }), 201);
    if (path === '/api/proposals') { const kind = PROPOSALS.find((k) => k === o.kind); if (!kind) throw new Denied(400, `kind: ${PROPOSALS.join(', ')}`); return json(await propose(env, a, { note_id: str('note_id') ?? '', kind, value: str('value') ?? '', link_type: str('link_type'), reason: str('reason'), question_kind: str('question_kind'), answer: str('answer'), why: str('why'), quote: str('quote'), wrong: Array.isArray(o.wrong) ? o.wrong : undefined, steps: Array.isArray(o.steps) ? o.steps : undefined }), 201); }
  }
  throw new Denied(404, 'Non trovato');
}

async function small(req: Request): Promise<Request> {
  if (req.method !== 'POST') return req;
  if (Number(req.headers.get('content-length') ?? 0) > AGENT_MAX) throw new Denied(413, 'Richiesta troppo grande');
  const b = await req.arrayBuffer();
  if (b.byteLength > AGENT_MAX) throw new Denied(413, 'Richiesta troppo grande');
  return new Request(req, { method: 'POST', body: b });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/') return json({ nodario: true });
      if (path.startsWith('/sync/')) { await owner(req, env); return await sync(req, env, path, url); }
      if (path.startsWith('/diary/')) { await owner(req, env); return await diary(req, env, path, url); }
      if (path.startsWith('/api/') || path.startsWith('/mcp')) req = await small(req);
      if (path.startsWith('/api/')) return await api(req, env, path, url);
      // Alcuni assistenti accettano solo un indirizzo, senza intestazioni: la chiave può stare anche lì.
      const m = /^\/mcp(?:\/(nda_[\w-]+))?$/.exec(path);
      if (m) return await mcp(req, env, await agentFor(env, m[1] ?? req.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''));
      return json({ error: 'Non trovato' }, 404);
    } catch (e) {
      if (e instanceof Denied) return json({ error: e.message }, e.status);
      const m = String((e as Error).message);
      // Nei registri finisce solo il tipo di errore, mai il contenuto.
      console.error('errore', /D1_\w+|exceeded|limit/i.exec(m)?.[0] ?? (e as Error).name);
      return /exceed|daily|limit|quota/i.test(m) ? json({ error: 'Limite gratuito raggiunto' }, 503) : json({ error: 'Errore interno' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
