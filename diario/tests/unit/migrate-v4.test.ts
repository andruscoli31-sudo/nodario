import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EventIndex } from '../../src/model/recurrence';
import { SCHEMA_VERSION, type Snapshot } from '../../src/model/types';
import { MigrationError, migrateV4 } from '../../src/storage/migrations/v4';
import { SchemaError, upgradeSnapshot } from '../../src/storage/migrations';

const fx = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

describe('migrazione v4 → v5', () => {
  it('fixture vuota', () => {
    const { snapshot, report } = migrateV4(fx('v4-empty.json'));
    expect(report.before).toMatchObject({ days: 0, notes: 0, events: 0, photos: 0 });
    expect(snapshot.days).toEqual([]);
    expect(snapshot.schema).toBe(SCHEMA_VERSION);
    expect(snapshot.settings).not.toBeNull();
  });

  it('giorni solo-foto: nessuna foto persa (bug A1)', () => {
    const { snapshot, report } = migrateV4(fx('v4-photo-only.json'));
    expect(report.before.photos).toBe(4);
    expect(snapshot.photos.map((p) => p.id).sort()).toEqual([
      'lx1a2b3c4d',
      'lx1a2b3c4e',
      'lx1a2b3c4f',
      'lx1a2b3c50',
    ]);
    expect(snapshot.days.map((d) => d.date)).toEqual(['2024-07-14', '2024-08-02', '2024-08-03']);
    expect(snapshot.photos.find((p) => p.id === 'lx1a2b3c4f')!.date).toBe('2024-08-02');
  });

  it('fixture completa con ricorrenze: senza perdite', () => {
    const input = fx('v4-full.json');
    const raw = JSON.parse(input);
    const { snapshot, report } = migrateV4(input, { now: 1_800_000_000_000 });
    expect(report.after.notes).toBe(report.before.notes);
    expect(report.after.events).toBe(report.before.events);
    expect(report.after.recurring).toBe(4);
    expect(report.after.photos).toBe(3);
    expect(report.after.words).toBe(report.before.words);

    // Ogni testo originale è presente con il tipo giusto
    const kinds = { t: 'free', so: 'dream', ri: 'reflection', im: 'learned' } as const;
    for (const [date, d] of Object.entries<Record<string, unknown>>(raw.days)) {
      for (const [f, kind] of Object.entries(kinds)) {
        if (typeof d[f] === 'string')
          expect(snapshot.notes.find((n) => n.date === date && n.kind === kind)?.text).toBe(d[f]);
      }
    }
    // Umore e meteo
    const day = (k: string) => snapshot.days.find((d) => d.date === k)!;
    expect(day('2023-12-05')).toMatchObject({
      mood: 4,
      weather: { code: 'snow', temperatureC: -2, note: 'strade bianche' },
    });
    expect(day('2024-01-08').weather).toEqual({ code: 'sun', temperatureC: 7 }); // temperatura stringa → numero
    expect(day('2025-06-21').weather).toEqual({ code: 'partly', note: 'afa' });

    // Impegni e ricorrenze espanse come nella v4
    const idx = new EventIndex(snapshot.events);
    expect(idx.on('2024-02-12').map((o) => o.title)).toContain('Lezione di cinese'); // settimanale
    expect(idx.on('2024-03-31').map((o) => o.title)).toContain('Pagare affitto'); // mensile il 31
    expect(idx.on('2024-04-30').map((o) => o.title)).not.toContain('Pagare affitto');
    expect(idx.on('2028-02-29').map((o) => o.title)).toContain('Festa'); // annuale bisestile
    const festa = snapshot.events.find((e) => e.id === 'ev-bis')!;
    expect(festa.end).toBe('2024-03-01T00:00'); // fine a mezzanotte (e = 1440)
    expect(idx.on('2024-03-05').map((o) => o.title)).toContain('corsa'); // giornaliera

    // Categorie dai colori, nominate col titolo più frequente
    const cat = (id: string | null) => snapshot.categories.find((c) => c.id === id);
    expect(cat(snapshot.events.find((e) => e.id === 'ev-lavoro1')!.categoryId)).toMatchObject({
      color: '#c4704f',
    });
    expect(cat(snapshot.events.find((e) => e.id === 'ev-cinese')!.categoryId)!.name).toBe(
      'Lezione di cinese',
    );
    expect(snapshot.categories).toHaveLength(5);

    // Foto
    expect(snapshot.photos.filter((p) => p.date === '2024-12-05')).toHaveLength(2);
  });

  it('esportazione 4.1 con foto, conti e preferenze', () => {
    const { snapshot, report } = migrateV4(fx('v41-export.json'));
    expect(report.source).toBe('v4-export');
    expect(Object.keys(report.photoDataUrls)).toEqual(['p1']);
    expect(snapshot.countdowns).toMatchObject([{ id: 'c1', name: 'Natale', date: '2026-12-25' }]);
    expect(snapshot.settings!.theme).toBe('dark');
    expect(snapshot.settings!.remindersEnabled).toBe(true);
    expect(snapshot.notes[0]!.text).toBe('Capodanno');
  });

  it('non modifica l’ingresso', () => {
    const raw = JSON.parse(fx('v4-full.json'));
    const copy = structuredClone(raw);
    migrateV4(raw);
    expect(raw).toEqual(copy);
  });

  it('dati non validi: errore chiaro e nessun risultato parziale', () => {
    expect(() => migrateV4('{non json')).toThrow(MigrationError);
    expect(() => migrateV4('{"foo": 1}')).toThrow(/Formato non riconosciuto/);
  });

  it('valori strani vengono corretti con avvisi', () => {
    const { snapshot, report } = migrateV4({
      days: {
        '2024-01-01': { m: 9, w: { c: 'boh' }, ev: [{ s: 600, e: 500, t: 'x', rr: 'q' }] },
        'non-data': { t: 'x' },
      },
    });
    expect(report.warnings.length).toBeGreaterThanOrEqual(4);
    expect(snapshot.events[0]!.end).toBe('2024-01-01T11:00');
    expect(snapshot.days[0]!.mood).toBeUndefined();
  });
});

describe('schema versionato (B3)', () => {
  it('istantanea corrente invariata', () => {
    const { snapshot } = migrateV4(fx('v4-full.json'));
    expect(upgradeSnapshot(snapshot)).toEqual(snapshot);
  });
  it('rifiuta versioni future', () => {
    const { snapshot } = migrateV4(fx('v4-empty.json'));
    expect(() => upgradeSnapshot({ ...snapshot, schema: SCHEMA_VERSION + 1 } as Snapshot)).toThrow(
      SchemaError,
    );
  });
});
