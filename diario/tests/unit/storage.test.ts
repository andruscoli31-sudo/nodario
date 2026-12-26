import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DayBundle, Repo } from '../../src/storage/repo';
import { openRepo, testEnv } from './env';
import { WrongPinError } from '../../src/storage/crypto';
import {
  buildZip,
  decryptBackup,
  encryptBackup,
  parseImportFile,
  parseImportText,
  planMerge,
} from '../../src/storage/backup';
import { migrateV4 } from '../../src/storage/migrations/v4';
import type { Photo } from '../../src/model/types';

let dbn = 0;
let repo: Repo;
beforeEach(async () => {
  repo = await openRepo('test-' + dbn++);
});

const bundle = (date: string, text = '', mood?: 1): DayBundle => ({
  date,
  day: mood ? { date, mood, schema: 5, createdAt: 1, updatedAt: 1 } : null,
  notes: text ? [{ id: 'n-' + date, date, kind: 'free', text, createdAt: 1, updatedAt: 1 }] : [],
});
const photo = (id: string, date: string): Photo => ({
  id,
  date,
  caption: '',
  width: 1,
  height: 1,
  mime: 'image/jpeg',
  bytes: 3,
  blobKey: 'b-' + id,
  thumbKey: 't-' + id,
  createdAt: 1,
  updatedAt: 1,
});
const blob = (s: string) => new Blob([s], { type: 'image/jpeg' });

describe('repository', () => {
  it('un giorno con sole foto non perde le foto al salvataggio (bug A1)', async () => {
    await repo.putPhoto(photo('p1', '2024-01-01'), blob('full'), blob('th'));
    // il giorno non ha testo né umore: putDay lo considera vuoto
    await repo.putDay(bundle('2024-01-01'));
    const photos = await repo.photosOn('2024-01-01');
    expect(photos.map((p) => p.id)).toEqual(['p1']);
    expect(await (await repo.getBlob('b-p1'))!.text()).toBe('full');
    expect(await repo.orphanBlobs()).toEqual([]);
  });

  it('eliminare una foto elimina anche i file (nessun orfano)', async () => {
    const p = photo('p2', '2024-01-02');
    await repo.putPhoto(p, blob('a'), blob('b'));
    await repo.deletePhoto(p);
    expect(await repo.blobKeys()).toEqual([]);
  });

  it('il reset azzera tutto (bug A2)', async () => {
    await repo.put('days', bundle('2024-01-01', 'ciao'));
    await repo.putPhoto(photo('p', '2024-01-01'), blob('x'), blob('y'));
    await repo.put('countdowns', {
      id: 'c',
      name: 'n',
      date: '2025-01-01',
      pinned: false,
      createdAt: 1,
      updatedAt: 1,
    });
    await repo.putSettings({ ...(await repo.getSettings()), theme: 'dark' });
    await repo.enableEncryption('123456');
    await repo.wipeAll();
    const c = await repo.counts();
    expect(Object.values(c).every((v) => v === 0)).toBe(true);
    expect(repo.encrypted).toBe(false);
    expect((await repo.getSettings()).theme).toBe('system');
  });

  it('cifratura: attivazione, blocco, PIN errato, sblocco, disattivazione (B8)', async () => {
    await repo.put('days', bundle('2024-01-01', 'segreto', 1));
    await repo.putPhoto(photo('p', '2024-01-01'), blob('foto'), blob('mini'));
    await repo.enableEncryption('2468');
    // sul disco non c'è testo in chiaro
    const raw = await repo.raw<{ v: string }>('SELECT v FROM recs');
    expect(raw.length).toBeGreaterThan(1);
    expect(raw.every((r) => r.v.startsWith('~'))).toBe(true);
    const files = [...testEnv('test-' + (dbn - 1)).files.map.values()].map((b) => new TextDecoder().decode(b));
    expect(files).toHaveLength(2);
    expect(files.join()).not.toMatch(/foto|mini/);

    repo.lock();
    expect(repo.locked).toBe(true);
    await expect(repo.loadAll()).rejects.toThrow('bloccato');
    await expect(repo.unlock('0000')).rejects.toBeInstanceOf(WrongPinError);
    await repo.unlock('2468');
    expect((await repo.loadDay('2024-01-01'))!.notes[0]!.text).toBe('segreto');
    expect(await (await repo.getBlob('b-p'))!.text()).toBe('foto');

    await repo.changePin('2468', 'nuova frase lunga');
    repo.lock();
    await repo.unlock('nuova frase lunga');
    const raw2 = await repo.rawKeyForBiometric('nuova frase lunga');
    repo.lock();
    await repo.unlockWithRawKey(raw2);
    expect((await repo.loadAll()).days).toHaveLength(1);

    await repo.disableEncryption('nuova frase lunga');
    expect(repo.encrypted).toBe(false);
    const r2 = await openRepo('test-' + (dbn - 1));
    expect((await r2.loadDay('2024-01-01'))!.notes[0]!.text).toBe('segreto');
    expect(await (await r2.getBlob('t-p'))!.text()).toBe('mini');
  });

  it('migrazione v4 scritta in un’unica transazione, poi esportazione e reimportazione ZIP senza perdite', async () => {
    const { snapshot } = migrateV4(
      readFileSync(new URL('../fixtures/v4-full.json', import.meta.url), 'utf8'),
    );
    const blobs = new Map(snapshot.photos.map((p) => [p.blobKey, blob('img-' + p.id)]));
    await repo.writeSnapshot(snapshot, blobs, 'replace');
    const snap = await repo.snapshot('test');
    expect(snap.notes).toHaveLength(snapshot.notes.length);
    expect(snap.events).toHaveLength(snapshot.events.length);
    expect(snap.photos).toHaveLength(3);

    const zip = await buildZip(snap, (k) => repo.getBlob(k));
    const parsed = await parseImportFile(zip, 'backup.zip');
    expect(parsed.kind).toBe('zip');
    expect(parsed.snapshot.notes).toEqual(snap.notes);
    expect(parsed.blobs.size).toBe(3);

    // reimportare lo stesso archivio non crea duplicati
    const plan = planMerge(snap, parsed.snapshot, parsed.blobs, new Set(await repo.blobKeys()));
    expect(plan.added).toEqual({ notes: 0, events: 0, photos: 0, days: 0, other: 0 });
    expect(plan.duplicates).toBeGreaterThan(10);
  });

  it('fusione: stesso testo con id diverso è un duplicato, testo diverso si aggiunge', async () => {
    const a = migrateV4({
      days: { '2024-01-01': { t: 'Ciao', ev: [{ id: 'x', s: 600, e: 660, t: 'Yoga', c: '#123456' }] } },
    }).snapshot;
    const b = migrateV4({
      days: {
        '2024-01-01': {
          t: 'ciao',
          so: 'Sogno nuovo',
          ev: [{ id: 'y', s: 600, e: 660, t: 'yoga', c: '#123456' }],
        },
      },
    }).snapshot;
    const plan = planMerge(a, b, new Map(), new Set());
    expect(plan.added.notes).toBe(1); // solo il sogno
    expect(plan.added.events).toBe(0); // stesso titolo e orario
    expect(plan.merged.categories).toHaveLength(0); // categoria con lo stesso nome riusata
  });

  it('backup cifrato con frase segreta', async () => {
    const data = new TextEncoder().encode('contenuto');
    const encd = await encryptBackup(data, 'frase');
    await expect(decryptBackup(encd, 'sbagliata')).rejects.toThrow();
    expect(new TextDecoder().decode(await decryptBackup(encd, 'frase'))).toBe('contenuto');
    await expect(parseImportFile(encd, 'x.diario')).rejects.toThrow('needsPassphrase');
  });

  it('importa il testo di diario.v1 incollato', () => {
    const p = parseImportText(
      readFileSync(new URL('../fixtures/v4-photo-only.json', import.meta.url), 'utf8'),
    );
    expect(p.kind).toBe('v4');
    expect(p.v4Report!.before.photos).toBe(4);
  });
});
