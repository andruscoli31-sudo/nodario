import { describe, expect, it } from 'vitest';
import {
  activeCounters,
  fmtCounter,
  history,
  moveCounter,
  parseCounterInput,
  shiftPeriod,
  stepValue,
  totals,
  withCounterValue,
} from '../../src/model/counters';
import { validateCounter, validateDay, countSnapshot } from '../../src/model/validate';
import { emptySnapshot, type Counter, type Day } from '../../src/model/types';
import { isEmptyBundle } from '../../src/storage/repo';
import { openRepo, testEnv } from './env';
import { buildZip, parseImportFile, planMerge } from '../../src/storage/backup';
import { upgradeSnapshot } from '../../src/storage/migrations';

const counter = (id: string, order: number, extra: Partial<Counter> = {}): Counter => ({
  id,
  name: id,
  icon: 'hash',
  color: 'blu-3',
  step: 1,
  unit: '',
  active: true,
  order,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

describe('Diario counter: modello (punto 4)', () => {
  it('passo in su e in giù, mai sotto zero, senza errori di virgola mobile', () => {
    expect(stepValue(0, 1, -1)).toBe(0);
    expect(stepValue(2, 1, 1)).toBe(3);
    let v = 0;
    for (let i = 0; i < 3; i++) v = stepValue(v, 0.1, 1);
    expect(v).toBe(0.3);
  });

  it('il valore zero toglie la voce; nessuna voce = nessun oggetto', () => {
    expect(withCounterValue(undefined, 'a', 2)).toEqual({ a: 2 });
    expect(withCounterValue({ a: 2, b: 1 }, 'a', 0)).toEqual({ b: 1 });
    expect(withCounterValue({ a: 2 }, 'a', 0)).toBeUndefined();
  });

  it('valore scritto a mano: virgola italiana, niente negativi o testo', () => {
    expect(parseCounterInput('2,5')).toBe(2.5);
    expect(parseCounterInput(' 3 ')).toBe(3);
    expect(parseCounterInput('-1')).toBeNull();
    expect(parseCounterInput('tre')).toBeNull();
    expect(parseCounterInput('')).toBeNull();
  });

  it('totali di giorno, settimana (da lunedì), mese e anno', () => {
    const vals: Record<string, number> = {
      '2026-01-01': 5, // anno, non mese
      '2026-12-01': 2, // mese, non settimana
      '2026-12-07': 1, // lunedì: settimana
      '2026-12-09': 3, // il giorno
      '2026-12-10': 9, // futuro: escluso
    };
    const t = totals((d) => vals[d] ?? 0, '2026-12-09');
    expect(t).toEqual({ day: 3, week: 4, month: 6, year: 11 });
  });

  it('storico a barre per settimana e per mese, e spostamento del periodo', () => {
    const w = history(() => 1, '2026-12-09', 'week');
    expect(w).toHaveLength(7);
    expect(w[0]!.date).toBe('2026-12-07');
    expect(history(() => 0, '2024-02-10', 'month')).toHaveLength(29);
    expect(shiftPeriod('2026-12-09', 'week', -1)).toBe('2026-11-30');
    expect(shiftPeriod('2026-01-15', 'month', -1)).toBe('2025-12-01');
    expect(shiftPeriod('2026-12-15', 'month', 1)).toBe('2027-01-01');
  });

  it('riordino e filtro dei soli attivi', () => {
    const list = [counter('a', 0), counter('b', 1), counter('c', 2, { active: false })];
    expect(moveCounter(list, 'b', -1).map((c) => c.id)).toEqual(['b', 'a', 'c']);
    expect(moveCounter(list, 'a', -1).map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(activeCounters(list).map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('formato locale con unità', () => {
    expect(fmtCounter(2.5, 'km', 'it-IT')).toBe('2,5 km');
    expect(fmtCounter(3, '', 'it-IT')).toBe('3');
  });
});

describe('Diario counter: dati, validazione e backup', () => {
  it('un giorno con soli contatori non è vuoto; con soli zeri sì', () => {
    const day: Day = { date: '2026-12-09', schema: 5, createdAt: 1, updatedAt: 1, counters: { a: 2 } };
    expect(isEmptyBundle({ date: day.date, day, notes: [] })).toBe(false);
    expect(isEmptyBundle({ date: day.date, day: { ...day, counters: { a: 0 } }, notes: [] })).toBe(true);
  });

  it('validazione di contatori e valori', () => {
    expect(validateCounter(counter('a', 0))).toBeNull();
    expect(validateCounter({ ...counter('a', 0), step: 0 })).not.toBeNull();
    const d: Day = { date: '2026-12-09', schema: 5, createdAt: 1, updatedAt: 1 };
    expect(validateDay({ ...d, counters: { a: 1 } })).toBeNull();
    expect(validateDay({ ...d, counters: { a: 'x' as unknown as number } })).not.toBeNull();
  });

  it('un backup senza contatori (prima mandata) si legge con elenco vuoto', () => {
    const s = emptySnapshot();
    delete (s as Partial<typeof s>).counters;
    expect(upgradeSnapshot(s).counters).toEqual([]);
  });

  it('contatori e valori viaggiano nel backup ZIP e si fondono senza doppioni', async () => {
    const repo = await openRepo('counters-' + Date.now());
    const c = counter('c-1', 0, { name: 'cacche' });
    await repo.put('counters', c);
    await repo.putDay({
      date: '2026-12-09',
      day: { date: '2026-12-09', schema: 5, createdAt: 1, updatedAt: 1, counters: { 'c-1': 3 } },
      notes: [],
    });
    const snap = await repo.snapshot('test');
    expect(snap.counters).toHaveLength(1);
    expect(countSnapshot(snap).counters).toBe(1);
    const zip = await buildZip(snap, async () => null);
    const parsed = await parseImportFile(zip, 'backup.zip');
    expect(parsed.snapshot.counters[0]!.name).toBe('cacche');
    expect(parsed.snapshot.days[0]!.counters).toEqual({ 'c-1': 3 });

    const empty = emptySnapshot();
    const plan = planMerge(empty, parsed.snapshot, parsed.blobs, new Set());
    expect(plan.merged.counters).toHaveLength(1);
    const again = planMerge(snap, parsed.snapshot, parsed.blobs, new Set());
    expect(again.merged.counters).toHaveLength(0);
  });
});

describe('database: riapertura', () => {
  it('le migrazioni non toccano un archivio già aggiornato e un archivio più nuovo non si apre', async () => {
    const name = 'upgrade-' + Date.now();
    const a = await openRepo(name);
    await a.putDay({
      date: '2025-05-01',
      day: null,
      notes: [{ id: 'n', date: '2025-05-01', kind: 'free', text: 'vecchia', createdAt: 1, updatedAt: 1 }],
    });
    const b = await openRepo(name);
    expect((await b.loadAll()).days[0]!.notes[0]!.text).toBe('vecchia');
    await testEnv(name).db.batch([{ sql: 'PRAGMA user_version = 99' }]);
    await expect(openRepo(name)).rejects.toThrow('DB_NEWER');
  });
});
