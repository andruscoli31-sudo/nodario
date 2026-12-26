import { beforeEach, describe, expect, it } from 'vitest';
import { SYNCED } from '../../src/storage/db';
import type { Doc, Repo } from '../../src/storage/repo';
import type { StoreName } from '../../src/storage/db';
import type { CalEvent, Snapshot } from '../../src/model/types';
import { emptySnapshot } from '../../src/model/types';
import { openRepo } from './env';

/** Server finto con la stessa regola di quello vero: accetta una voce solo se chi la manda ha visto l'ultima. */
class FakeServer {
  seq = 0;
  rows = new Map<string, { store: StoreName; k: string; doc: Doc; rev: number }>();
  async sync(r: Repo) {
    for (let turn = 0; turn < 5; turn++) {
      await r.receive([...this.rows.values()]);
      const dirty = await r.dirty(SYNCED, 500);
      if (!dirty.length) return;
      for (const { store, k } of dirty) {
        const { doc, rev } = await r.doc(store, k);
        const cur = this.rows.get(store + k);
        if (cur && cur.rev !== rev) continue;
        const next = { store, k, doc: structuredClone(doc), rev: ++this.seq };
        this.rows.set(store + k, next);
        await r.sent([next]);
      }
    }
    throw new Error('non converge');
  }
}

let a: Repo, b: Repo, s: FakeServer, n = 0;
const both = async () => {
  await s.sync(a);
  await s.sync(b);
  await s.sync(a);
  await s.sync(b);
};
const ev = (over: Partial<CalEvent> = {}): CalEvent => ({
  id: 'e1', title: 'Dentista', note: '', start: '2027-01-07T15:00', end: '2027-01-07T16:00', categoryId: null, reminders: [10], createdAt: 1, updatedAt: 1, ...over,
});
const same = async () => {
  const x = await a.loadAll(), y = await b.loadAll();
  expect(y).toEqual(x);
  return x;
};
beforeEach(async () => {
  a = await openRepo('ma' + n);
  b = await openRepo('mb' + n++);
  s = new FakeServer();
});

describe('due telefoni senza rete', () => {
  it('campi diversi dello stesso impegno: si tengono entrambe le modifiche, senza conflitti', async () => {
    await a.put('events', ev());
    await both();
    await a.put('events', { ...(await a.get('events', 'e1'))!, title: 'Dentista Bianchi' });
    await b.put('events', { ...(await b.get('events', 'e1'))!, start: '2027-01-07T17:00', end: '2027-01-07T18:00' });
    await both();
    const x = await same();
    expect(x.events[0]).toMatchObject({ title: 'Dentista Bianchi', start: '2027-01-07T17:00' });
    expect(x.conflicts).toEqual([]);
  });

  it('stesso campo: vince il più recente e l’altra versione resta tra i conflitti, su entrambi', async () => {
    await a.put('events', ev());
    await both();
    await a.put('events', ev({ title: 'Da A' }));
    await new Promise((r) => setTimeout(r, 3));
    await b.put('events', ev({ title: 'Da B' }));
    await both();
    const x = await same();
    expect(x.events[0]!.title).toBe('Da B');
    expect(x.conflicts).toHaveLength(1);
    expect(x.conflicts[0]!.fields).toMatchObject([{ f: 'title', kept: 'mine', mine: 'Da B', theirs: 'Da A' }]);
  });

  it('singole occorrenze: due eccezioni in giorni diversi convivono', async () => {
    await a.put('events', ev({ rule: { freq: 'weekly', interval: 1 } }));
    await both();
    const base = (await a.get('events', 'e1'))!;
    await a.put('events', { ...base, exceptions: { '2027-01-14': { skip: true } } });
    await b.put('events', { ...base, exceptions: { '2027-01-21': { override: { title: 'Spostata' } } } });
    await both();
    const x = await same();
    expect(Object.keys(x.events[0]!.exceptions!).sort()).toEqual(['2027-01-14', '2027-01-21']);
  });

  it('stesso contatore nello stesso giorno: i conteggi si sommano', async () => {
    const day = (v: number) => ({ date: '2027-01-07', day: { date: '2027-01-07', schema: 5, createdAt: 1, updatedAt: 1, counters: { c: v } }, notes: [] });
    await a.putDay(day(1));
    await both();
    await a.putDay(day(3));
    await b.putDay(day(2));
    await both();
    expect((await same()).days[0]!.day!.counters).toEqual({ c: 4 });
    await b.putDay(day(0));
    await both();
    expect((await same()).days).toEqual([]);
    await a.putDay(day(1));
    await both();
    expect((await same()).days[0]!.day!.counters).toEqual({ c: 1 });
  });

  it('eliminazione contro modifica: non risorge, e la versione persa si può ripristinare', async () => {
    await a.put('events', ev());
    await both();
    await a.delete('events', 'e1');
    await b.put('events', ev({ title: 'Modificata intanto' }));
    await both();
    let x = await same();
    expect(x.events).toEqual([]);
    expect(x.conflicts).toHaveLength(1);
    const lost = x.conflicts[0]!.deleted as CalEvent;
    expect(lost.title).toBe('Modificata intanto');
    await a.put('events', lost);
    await a.delete('conflicts', x.conflicts[0]!.id);
    await both();
    x = await same();
    expect(x.events[0]!.title).toBe('Modificata intanto');
    expect(x.conflicts).toEqual([]);
  });

  it('modifica già inviata contro eliminazione fatta senza saperlo: stesso risultato', async () => {
    await a.put('events', ev());
    await both();
    await b.put('events', ev({ title: 'Prima' }));
    await s.sync(b);
    await a.delete('events', 'e1');
    await both();
    const x = await same();
    expect(x.events).toEqual([]);
    expect((x.conflicts[0]!.deleted as CalEvent).title).toBe('Prima');
  });

  it('umore da una parte e nota dall’altra nello stesso giorno', async () => {
    const note = { id: 'n1', date: '2027-01-07', kind: 'free' as const, text: 'Ciao', createdAt: 1, updatedAt: 1 };
    await a.putDay({ date: '2027-01-07', day: null, notes: [note] });
    await b.putDay({ date: '2027-01-07', day: { date: '2027-01-07', mood: 4, schema: 5, createdAt: 1, updatedAt: 1 }, notes: [] });
    await both();
    const x = await same();
    expect(x.days[0]!.day!.mood).toBe(4);
    expect(x.days[0]!.notes[0]!.text).toBe('Ciao');
  });

  it('lo stesso backup importato su due telefoni non raddoppia nulla e non cancella le modifiche successive', async () => {
    const snap: Snapshot = {
      ...emptySnapshot(),
      days: [{ date: '2026-12-01', schema: 5, createdAt: 5, updatedAt: 5, mood: 3, counters: { c: 7 } }],
      events: [ev({ updatedAt: 5 })],
    };
    await a.writeSnapshot(snap, new Map(), 'merge', false);
    await both();
    await a.put('events', ev({ title: 'Cambiato dopo', updatedAt: 9 }));
    const c = await openRepo('mc' + n);
    await c.writeSnapshot(snap, new Map(), 'merge', false);
    await s.sync(a);
    await s.sync(c);
    const x = await c.loadAll();
    expect(x.days[0]!.day!.counters).toEqual({ c: 7 });
    expect(x.events[0]!.title).toBe('Cambiato dopo');
    expect(x.conflicts).toEqual([]);
  });

  it('un backup importato apposta riporta ciò che era stato eliminato su questo telefono', async () => {
    await a.put('events', ev());
    await both();
    await a.delete('events', 'e1');
    await both();
    await a.writeSnapshot({ ...emptySnapshot(), events: [ev()] }, new Map(), 'merge', false);
    await both();
    expect((await same()).events).toHaveLength(1);
  });

  it('preferenze condivise: le domande personali arrivano, il tema no', async () => {
    const st = await a.getSettings();
    await a.putSettings({ ...st, theme: 'dark', prompts: [...st.prompts, { id: 'p9', text: 'Cosa ti ha fatto ridere?', enabled: true }] });
    await both();
    const got = await b.adoptShared();
    expect(got!.prompts.at(-1)!.text).toBe('Cosa ti ha fatto ridere?');
    expect(got!.theme).toBe('system');
  });

  it('un server svuotato si riempie di nuovo dal telefono', async () => {
    await a.put('events', ev());
    await both();
    s = new FakeServer();
    await a.forgetServer();
    await s.sync(a);
    expect(s.rows.size).toBe(1);
  });

  it('modifiche a caso su due telefoni: alla fine sono uguali', async () => {
    let seed = 7;
    const rnd = (m: number) => (seed = (seed * 48271) % 2147483647) % m;
    for (let i = 0; i < 160; i++) {
      const r = rnd(2) ? a : b;
      const id = 'e' + rnd(4);
      const cur = await r.get('events', id);
      const what = rnd(6);
      if (what === 0 && cur) await r.delete('events', id);
      else if (what === 1) await s.sync(r);
      else if (what === 2) {
        const date = '2027-01-0' + (1 + rnd(3));
        await r.putDay({ date, day: { date, schema: 5, createdAt: 1, updatedAt: i + 1, counters: { c: rnd(5) } }, notes: [] });
      } else await r.put('events', { ...(cur ?? ev({ id })), title: 'T' + i, ...(rnd(2) ? { place: 'L' + i } : {}) });
    }
    await both();
    const x = await same();
    expect(x.days.length + x.events.length).toBeGreaterThan(0);
  });
});
