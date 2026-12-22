import { beforeEach, describe, expect, it } from 'vitest';
import { Archive, Clock, ForbiddenError, GiveUp, highlight, migrate, NotNow, Queue, SCHEMA_VERSION, snippet, suggestLocally } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

let a: Archive;
let t = 1_700_000_000_000;
const now = () => t;
const DAY = 86_400_000;
beforeEach(async () => { t = 1_700_000_000_000; a = await Archive.open(new NodeDriver(), now); });

describe('schema', () => {
  it('migra una volta sola e rifiuta un archivio più recente', async () => {
    const db = new NodeDriver();
    expect(await migrate(db)).toEqual({ from: 0, to: SCHEMA_VERSION });
    expect((await migrate(db)).from).toBe(SCHEMA_VERSION);
    await db.batch([{ sql: 'UPDATE schema_version SET version = 999' }]);
    await expect(migrate(db)).rejects.toThrow('NEWER_DATABASE');
  });
});

describe('ricerca', () => {
  it('trova accenti, parole parziali, cinese e pinyin', async () => {
    const id = await a.createNote({ body: 'Perché studiare la calligrafia\nLa città di 北京 si legge Běijīng. 我喜欢学习中文书法。' });
    await a.createNote({ body: 'Lista della spesa: pane e latte' });
    for (const q of ['perche', 'PERCHÉ', 'callig', 'grafia', 'citta', '北京', '中文', '书法', '学', 'beijing', 'studiare 中文', '"calligrafia"', "l'calligrafia OR -"]) {
      const r = await a.search(q);
      if (q.includes('OR')) continue; // non deve lanciare errori di sintassi
      expect(r.map((h) => h.card.id), q).toEqual([id]);
    }
    expect(await a.search('文中')).toEqual([]);
    expect(await a.search('   ')).toEqual([]);
  });
  it('evidenzia nel testo originale', () => {
    const s = 'Un caffè a 北京 e un CAFFE';
    expect(highlight(s, 'caffe 北京').map(([x, y]) => s.slice(x, y))).toEqual(['caffè', '北京', 'CAFFE']);
    expect(snippet('x '.repeat(500) + 'tesoro nascosto', 'tesoro').text).toContain('tesoro');
  });
  it('cerca nei testi estratti e nei tag, applica i filtri, segue le modifiche', async () => {
    const id = await a.createNote({ body: 'foto', tags: ['#Viaggi'] });
    await a.setDerived(id, 'ocr', 'Binario 9, treno per Lisbona');
    expect((await a.search('lisbona'))[0]).toMatchObject({ where: 'extra' });
    expect((await a.search('viaggi')).length).toBe(1);
    expect((await a.search('lisbona', { tag: 'viaggi' })).length).toBe(1);
    expect((await a.search('lisbona', { tag: 'altro' })).length).toBe(0);
    await a.updateNote(id, { body: 'ritratto' });
    expect((await a.search('foto')).length).toBe(0);
    await a.trash([id]);
    expect((await a.search('ritratto')).length).toBe(0);
    expect((await a.search('ritratto', { trashed: true })).length).toBe(1);
  });
});

describe('originale protetto', () => {
  it('AI e agenti non toccano originali e non eliminano', async () => {
    const id = await a.createNote({ body: 'originale' });
    const agent = { kind: 'agent' as const, id: 'bot' };
    await expect(a.updateNote(id, { body: 'x' }, agent)).rejects.toThrow(ForbiddenError);
    await expect(a.updateNote(id, { title: 'x' }, { kind: 'ai', id: 'gemini' })).rejects.toThrow(ForbiddenError);
    await expect(a.updateNote(id, { private: false, title: 'k' }, agent)).rejects.toThrow(ForbiddenError);
    await expect(a.trash([id], agent)).rejects.toThrow(ForbiddenError);
    expect(() => a.store.purge(id, agent)).toThrow(ForbiddenError);
    expect((await a.note(id))!.body).toBe('originale');
  });
  it('una correzione della persona non viene sovrascritta', async () => {
    const id = await a.createNote({ body: 'a' });
    await a.setDerived(id, 'title', 'AI', { kind: 'ai', id: 'gemini' });
    await a.setDerived(id, 'title', 'Mio', { kind: 'user', id: 'me' });
    await a.setDerived(id, 'title', 'AI 2', { kind: 'ai', id: 'gemini' });
    expect((await a.card(id))!.title).toBe('Mio');
    await a.removeDerived((await a.derived(id))[0]!.id);
    await a.setDerived(id, 'title', 'AI 3', { kind: 'ai', id: 'gemini' });
    expect((await a.card(id))!.title).toBe('a');
  });
  it('registra e annulla', async () => {
    const id = await a.createNote({ body: 'uno' });
    t += 10; await a.updateNote(id, { body: 'due' });
    const h = await a.history(id);
    expect(h[0]).toMatchObject({ op: 'update', before: { body: 'uno' }, actor_id: 'me' });
    await a.store.undo(h[0]!.id);
    expect((await a.note(id))!.body).toBe('uno');
  });
});

describe('organizzazione', () => {
  it('suggerisce una categoria imparando dalle note simili e non ripropone i rifiuti', async () => {
    const cucina = await a.createCategory({ name: 'Cucina', color: 'red', icon: 'pot' });
    await a.createCategory({ name: 'Lavoro', color: 'blue', icon: 'case' });
    for (const b of ['Impasto della pizza: farina, lievito, forno caldo', 'Focaccia con farina integrale, lievito madre e forno', 'Pane: farina, lievito, acqua, forno']) await a.createNote({ body: b, category_id: cucina });
    for (let i = 0; i < 12; i++) await a.createNote({ body: `Riunione numero ${i} progetto budget trimestrale` });
    const id = await a.createNote({ body: 'Grissini: farina, lievito e forno a 200 gradi' });
    await suggestLocally(a, id);
    const s = (await a.suggestions(id)).find((x) => x.kind === 'category')!;
    expect(JSON.parse(s.payload)).toEqual({ category_id: cucina });
    await a.reject(s.id);
    await suggestLocally(a, id);
    expect((await a.suggestions(id)).some((x) => x.kind === 'category')).toBe(false);
  });
  it('accettare applica, unire una categoria conserva le note', async () => {
    const [x, y] = [await a.createCategory({ name: 'A', color: 'red', icon: 'tag' }), await a.createCategory({ name: 'B', color: 'blue', icon: 'tag' })];
    const id = await a.createNote({ body: 'n' });
    await a.accept((await a.suggest({ note_id: id, kind: 'category', payload: { category_id: x } }))!);
    expect((await a.note(id))!.category_id).toBe(x);
    await a.removeCategory(x, y);
    expect((await a.note(id))!.category_id).toBe(y);
    await a.removeCategory(y);
    expect((await a.list()).length).toBe(1);
  });
  it('un collegamento suggerito e rifiutato non torna in nessuna direzione', async () => {
    const [x, y] = [await a.createNote({ body: 'x' }), await a.createNote({ body: 'y' })];
    await a.reject((await a.suggest({ note_id: x, kind: 'link', payload: { to: y } }))!);
    expect(await a.suggest({ note_id: y, kind: 'link', payload: { to: x } })).toBeNull();
  });
});

describe('collegamenti tra porzioni', () => {
  it('reggono alle modifiche e segnalano la perdita', async () => {
    const body = 'Primo paragrafo.\n\nIl tè verde contiene teanina e caffeina.\n\nFine.';
    const x = await a.createNote({ body });
    const y = await a.createNote({ body: 'altra' });
    const i = body.indexOf('teanina');
    await a.link(x, y, { fromRange: [i, i + 7] });
    const here = async () => (await a.linksOf(x))[0]!.here!;
    expect((await here()).state).toBe('exact');
    await a.updateNote(x, { body: 'Nuova introduzione.\n\nIl tè verde contiene davvero teanina e poca caffeina.\n\nPrimo paragrafo.' });
    expect((await here()).state).toBe('exact');
    await a.updateNote(x, { body: 'Il tè verde contiene davvero poca caffeina.' });
    expect((await here()).state).toBe('changed');
    await a.updateNote(x, { body: 'Tutt’altro argomento: calcio.' });
    expect(await here()).toMatchObject({ state: 'lost', quote: 'teanina' });
  });
});

describe('coda', () => {
  it('riprova, si arrende, aspetta e riparte dopo una chiusura', async () => {
    const id = await a.createNote({ body: 'https://example.com/a' });
    let n = 0;
    const q = new Queue(a, { fetch_page: async () => { n++; throw new Error('rete'); } });
    for (let i = 0; i < 8; i++) { await q.run(); t += 2 * 3_600_000; }
    expect(n).toBe(5);
    expect((await a.jobs(id)).find((j) => j.kind === 'fetch_page')).toMatchObject({ status: 'failed', error: 'rete' });
    await a.enqueue(id, 'fetch_page');
    await new Queue(a, { fetch_page: async () => { throw new NotNow('offline'); } }).run();
    expect((await a.jobs(id)).find((j) => j.kind === 'fetch_page')).toMatchObject({ status: 'waiting', attempts: 0 });
    await a.db.batch([{ sql: `UPDATE jobs SET status = 'running', next_at = 0` }]);
    const b = await Archive.open(a.db, now);
    let ok = 0;
    await new Queue(b, { fetch_page: async () => { ok++; }, embed: async () => { throw new GiveUp('no'); } }).run();
    expect(ok).toBe(1);
    expect((await b.jobs(id)).find((j) => j.kind === 'embed')!.status).toBe('failed');
  });
});

describe('cestino e duplicati', () => {
  it('elimina davvero dopo 30 giorni', async () => {
    const id = await a.createNote({ body: 'segreto', attachments: [{ name: 'a.png', mime: 'image/png', size: 1, sha256: 'h' }] });
    await a.trash([id]);
    expect(await a.emptyTrash(30)).toBe(0);
    t += 31 * DAY;
    expect(await a.emptyTrash(30)).toBe(1);
    expect(await a.note(id)).toBeUndefined();
    expect((await a.db.query(`SELECT * FROM events WHERE patch LIKE '%segreto%'`)).length).toBe(0);
    expect((await a.liveFiles()).size).toBe(0);
  });
  it('riconosce lo stesso link e lo stesso file', async () => {
    await a.createNote({ body: 'https://www.example.com/p/?utm_source=x&b=1' });
    expect((await a.duplicates({ url: 'http://example.com/p?b=1#top' })).length).toBe(1);
    await a.createNote({ attachments: [{ name: 'a', mime: 'image/png', size: 1, sha256: 'zz' }] });
    expect((await a.duplicates({ sha256: ['zz'] })).length).toBe(1);
  });
  it('la riscoperta è stabile nella giornata', async () => {
    for (let i = 0; i < 30; i++) await a.createNote({ body: `nota ${i}`, created_at: t - 60 * DAY - i });
    const r = await a.rediscover();
    expect(r.length).toBe(3);
    expect((await a.rediscover()).map((c) => c.id)).toEqual(r.map((c) => c.id));
  });
});

describe('sincronizzazione delle modifiche', () => {
  const ev = async (x: Archive) => (await x.db.query<Record<string, string>>('SELECT * FROM events ORDER BY seq')).map((r) => ({ ...r, patch: JSON.parse(r.patch!), before: JSON.parse(r.before!), base: JSON.parse(r.base!) })) as never[];
  const push = async (from: Archive, to: Archive) => { for (const e of await ev(from)) await to.store.applyRemote(e); };
  it('unisce campi diversi, conserva entrambe le versioni dello stesso testo e converge', async () => {
    const b = await Archive.open(new NodeDriver(), now);
    const id = await a.createNote({ body: 'base' });
    await push(a, b);
    t += 5; await a.updateNote(id, { body: 'versione A' });
    t += 5; await b.updateNote(id, { body: 'versione B' });
    await b.updateNote(id, { title: 'Titolo B' });
    await push(a, b); await push(b, a);
    for (const x of [a, b]) {
      expect(await x.note(id)).toMatchObject({ body: 'versione B', title: 'Titolo B' });
      expect(await x.conflicts(id)).toMatchObject([{ field: 'body', kept: 'versione B', lost: 'versione A' }]);
    }
    t += 5; await a.resolveConflict((await a.conflicts(id))[0]!.id, 'both');
    await push(a, b);
    expect((await b.note(id))!.body).toContain('versione A');
    expect((await b.conflicts(id)).length).toBe(0);
  });
  it('una nota eliminata per sempre non ricompare', async () => {
    const b = await Archive.open(new NodeDriver(), now);
    const id = await a.createNote({ body: 'x' });
    await push(a, b);
    await b.updateNote(id, { body: 'y' });
    await a.store.purge(id);
    await push(a, b); await push(b, a);
    expect(await a.note(id)).toBeUndefined();
    expect(await b.note(id)).toBeUndefined();
  });
  it("l'orologio ordina anche con orari sbagliati", () => {
    const c = new Clock('a', () => 100), d = new Clock('b', () => 50);
    const x = c.tick(); d.observe(x);
    expect(d.tick() > x).toBe(true);
  });
  it('mette prima la parola intera e l’accento scritto', async () => {
    const a = await Archive.open(new NodeDriver());
    await a.createNote({ body: 'Temperatura temperatura temperatura' }); await a.createNote({ body: 'Te lo dico io, te lo ripeto' });
    const tea = await a.createNote({ body: 'Appunti lunghi su molte cose diverse e alla fine anche il tè verde' });
    expect((await a.search('tè'))[0]!.card.id).toBe(tea);
    expect((await a.search('te')).length).toBe(3);
  });
});
