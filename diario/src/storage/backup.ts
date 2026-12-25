import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { b64, PBKDF2_ITERATIONS } from './crypto';
import type { CalEvent, Day, Note, Photo, Snapshot } from '../model/types';
import { normalize } from '../model/text';
import { countSnapshot, validateSnapshot, type Counts } from '../model/validate';
import { upgradeSnapshot } from './migrations';
import { detectV4, migrateV4, type MigrationReport } from './migrations/v4';
import { parseICS, type ParsedICSEvent } from '../model/ics';
import { parseHex } from '../model/colors';
import { DEFAULT_ORDER, normalizePrefs, type SectionPrefs } from '../model/sections';

/* ---------------- Esportazione ZIP (B1) ---------------- */

const README = `Diario — archivio di esportazione

diario.json      tutte le voci (giorni, note, impegni, categorie, luoghi, conti, impostazioni)
photos/<id>      foto a piena risoluzione (il nome del file è il blobKey della foto)
thumbs/<id>      miniature

Il formato è descritto in docs/DATA-MODEL.md del progetto. Per ripristinare:
Diario › Strumenti › Dati › Importa.
`;

export async function buildZip(
  snapshot: Snapshot,
  getBlob: (key: string) => Promise<Blob | null>,
  onProgress?: (d: number, t: number) => void,
): Promise<Uint8Array> {
  const files: Zippable = {
    'diario.json': strToU8(JSON.stringify(snapshot, null, 1)),
    'LEGGIMI.txt': strToU8(README),
  };
  const photos = snapshot.photos;
  let i = 0;
  for (const p of photos) {
    const full = await getBlob(p.blobKey);
    if (full)
      files[`photos/${p.blobKey}${ext(full.type)}`] = [
        new Uint8Array(await full.arrayBuffer()),
        { level: 0 },
      ];
    if (p.thumbKey !== p.blobKey) {
      const th = await getBlob(p.thumbKey);
      if (th)
        files[`thumbs/${p.thumbKey}${ext(th.type)}`] = [new Uint8Array(await th.arrayBuffer()), { level: 0 }];
    }
    onProgress?.(++i, photos.length);
  }
  return zipSync(files, { level: 6 });
}

function ext(mime: string) {
  return mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
}
function mimeOf(name: string) {
  return name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
}

/* ---------------- Backup cifrato (B8) ---------------- */

const MAGIC = 'DIARIOENC1\n';

export async function encryptBackup(data: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await passKey(passphrase, salt, PBKDF2_ITERATIONS);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data as BufferSource));
  const header = strToU8(
    MAGIC + JSON.stringify({ salt: b64.enc(salt), iv: b64.enc(iv), iterations: PBKDF2_ITERATIONS }) + '\n',
  );
  const out = new Uint8Array(header.length + ct.length);
  out.set(header);
  out.set(ct, header.length);
  return out;
}

export function isEncryptedBackup(bytes: Uint8Array) {
  return strFromU8(bytes.subarray(0, MAGIC.length)) === MAGIC;
}

export async function decryptBackup(bytes: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const start = MAGIC.length;
  const nl = bytes.indexOf(10, start);
  const h = JSON.parse(strFromU8(bytes.subarray(start, nl))) as {
    salt: string;
    iv: string;
    iterations: number;
  };
  const key = await passKey(passphrase, b64.dec(h.salt), h.iterations);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64.dec(h.iv) as BufferSource },
        key,
        bytes.subarray(nl + 1) as BufferSource,
      ),
    );
  } catch {
    throw new ImportError('wrongPassphrase');
  }
}

async function passKey(pass: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey('raw', strToU8(pass.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/* ---------------- Lettura di un file da importare (B2) ---------------- */

export class ImportError extends Error {
  constructor(
    public code: 'unknown' | 'invalid' | 'wrongPassphrase' | 'needsPassphrase' | 'newer',
    detail = '',
  ) {
    super(code + (detail ? ': ' + detail : ''));
  }
}

export type ImportKind = 'zip' | 'snapshot-json' | 'v4' | 'ics';

export interface ParsedImport {
  kind: ImportKind;
  snapshot: Snapshot;
  blobs: Map<string, Blob>;
  v4Report?: MigrationReport;
  ics?: ParsedICSEvent[];
}

export async function parseImportFile(
  bytes: Uint8Array,
  name: string,
  passphrase?: string,
): Promise<ParsedImport> {
  if (isEncryptedBackup(bytes)) {
    if (!passphrase) throw new ImportError('needsPassphrase');
    bytes = await decryptBackup(bytes, passphrase);
  }
  // ZIP: "PK\x03\x04"
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(bytes);
    const json = files['diario.json'];
    if (!json) throw new ImportError('invalid', 'diario.json mancante');
    const snapshot = readSnapshotJSON(JSON.parse(strFromU8(json)));
    const blobs = new Map<string, Blob>();
    for (const [path, data] of Object.entries(files)) {
      const m = /^(photos|thumbs)\/([^/.]+)(\.\w+)?$/.exec(path);
      if (m) blobs.set(m[2]!, new Blob([data as BlobPart], { type: mimeOf(path) }));
    }
    return { kind: 'zip', snapshot, blobs };
  }
  const text = strFromU8(bytes);
  if (/^\s*BEGIN:VCALENDAR/.test(text) || name.toLowerCase().endsWith('.ics')) {
    return { kind: 'ics', snapshot: emptyLike(), blobs: new Map(), ics: parseICS(text) };
  }
  return parseImportText(text);
}

/** Testo incollato o file JSON: istantanea v5, contenuto di diario.v1 o esportazione 4.1. */
export function parseImportText(text: string): ParsedImport {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new ImportError('invalid', 'JSON non valido');
  }
  if (obj && typeof obj === 'object' && (obj as { format?: string }).format === 'diario-snapshot') {
    const o = obj as Snapshot & { photoDataUrls?: Record<string, string> };
    const blobs = dataUrlsToBlobs(o.photoDataUrls ?? {});
    return { kind: 'snapshot-json', snapshot: readSnapshotJSON(o), blobs };
  }
  detectV4(obj); // lancia se non è un formato v4
  const { snapshot, report } = migrateV4(obj);
  return { kind: 'v4', snapshot, blobs: dataUrlsToBlobs(report.photoDataUrls), v4Report: report };
}

function readSnapshotJSON(o: unknown): Snapshot {
  const s = upgradeSnapshot(o as Snapshot);
  const issues = validateSnapshot(s);
  if (issues.length)
    throw new ImportError(
      'invalid',
      issues
        .slice(0, 3)
        .map((i) => `${i.entity} ${i.id}: ${i.problem}`)
        .join('; '),
    );
  return s;
}

export function dataUrlsToBlobs(m: Record<string, string>): Map<string, Blob> {
  const out = new Map<string, Blob>();
  for (const [k, url] of Object.entries(m)) {
    const mm = /^data:([^;]+);base64,(.*)$/.exec(url);
    if (!mm) continue;
    out.set(k, new Blob([b64.dec(mm[2]!) as BlobPart], { type: mm[1] }));
  }
  return out;
}

function emptyLike(): Snapshot {
  return {
    format: 'diario-snapshot',
    schema: 5,
    exportedAt: Date.now(),
    app: '',
    days: [],
    notes: [],
    events: [],
    photos: [],
    categories: [],
    places: [],
    countdowns: [],
    counters: [],
    calendars: [],
    settings: null,
  };
}

/* ---------------- Anteprima e fusione dei duplicati (B2) ---------------- */

export interface MergePlan {
  merged: Snapshot;
  incoming: Counts;
  added: { notes: number; events: number; photos: number; days: number; other: number };
  updated: number;
  duplicates: number;
  /** Foto il cui file manca nell'archivio. */
  missingFiles: number;
  /** Colori personalizzati del backup che qui mancano (tavolozza degli impegni). */
  newColors: string[];
  /** Ordine delle sezioni del backup, adottato solo se qui è ancora quello predefinito. */
  sections: SectionPrefs | null;
}

/**
 * Prepara la fusione: stesso id → vince la modifica più recente; contenuto identico con id diverso → duplicato scartato.
 * Restituisce solo ciò che va scritto (nuovi e aggiornati).
 */
export function planMerge(
  existing: Snapshot,
  inc: Snapshot,
  blobs: Map<string, Blob>,
  existingBlobKeys: Set<string>,
): MergePlan {
  const plan: MergePlan = {
    merged: { ...emptyLike(), settings: null },
    incoming: countSnapshot(inc),
    added: { notes: 0, events: 0, photos: 0, days: 0, other: 0 },
    updated: 0,
    duplicates: 0,
    missingFiles: 0,
    newColors: [],
    sections: null,
  };
  const m = plan.merged;

  // Giorni: campi mancanti completati, altrimenti vince il più recente
  const exDays = new Map(existing.days.map((d) => [d.date, d]));
  for (const d of inc.days) {
    const cur = exDays.get(d.date);
    if (!cur) {
      m.days.push(d);
      plan.added.days++;
    } else {
      const merged: Day = d.updatedAt >= cur.updatedAt ? { ...cur, ...d } : { ...d, ...cur };
      if (JSON.stringify(merged) !== JSON.stringify(cur)) {
        m.days.push(merged);
        plan.updated++;
      } else plan.duplicates++;
    }
  }

  const noteSig = (n: Note) => `${n.date}|${n.kind}|${n.promptId ?? ''}|${normalize(n.text.trim())}`;
  const exNotes = new Map(existing.notes.map((n) => [n.id, n]));
  const exNoteSigs = new Set(existing.notes.map(noteSig));
  for (const n of inc.notes) {
    const cur = exNotes.get(n.id);
    if (cur) {
      if (n.updatedAt > cur.updatedAt && n.text !== cur.text) {
        m.notes.push(n);
        plan.updated++;
      } else plan.duplicates++;
    } else if (exNoteSigs.has(noteSig(n))) plan.duplicates++;
    else {
      // stesso giorno e tipo ma testo diverso: si accoda come nota separata (nessun testo viene perso)
      m.notes.push(n);
      exNoteSigs.add(noteSig(n));
      plan.added.notes++;
    }
  }

  const evSig = (e: CalEvent) => `${normalize(e.title.trim())}|${e.start}|${e.end}|${e.rule?.freq ?? ''}`;
  const exEv = new Map(existing.events.map((e) => [e.id, e]));
  const exEvSigs = new Set(existing.events.map(evSig));
  for (const e of inc.events) {
    const cur = exEv.get(e.id);
    if (cur) {
      if (e.updatedAt > cur.updatedAt) {
        m.events.push(e);
        plan.updated++;
      } else plan.duplicates++;
    } else if (exEvSigs.has(evSig(e))) plan.duplicates++;
    else {
      m.events.push(e);
      exEvSigs.add(evSig(e));
      plan.added.events++;
    }
  }

  const exPh = new Set(existing.photos.map((p) => p.id));
  for (const p of inc.photos) {
    if (exPh.has(p.id)) {
      plan.duplicates++;
      continue;
    }
    if (!blobs.has(p.blobKey) && !existingBlobKeys.has(p.blobKey)) {
      plan.missingFiles++;
      continue;
    }
    const fixed: Photo =
      blobs.has(p.thumbKey) || existingBlobKeys.has(p.thumbKey) ? p : { ...p, thumbKey: p.blobKey };
    m.photos.push(fixed);
    plan.added.photos++;
  }

  const simple = <T extends { id: string; updatedAt: number }>(ex: T[], incList: T[], out: T[]) => {
    const exMap = new Map(ex.map((x) => [x.id, x]));
    for (const x of incList) {
      const cur = exMap.get(x.id);
      if (!cur) {
        out.push(x);
        plan.added.other++;
      } else if (x.updatedAt > cur.updatedAt) {
        out.push(x);
        plan.updated++;
      } else plan.duplicates++;
    }
  };
  // Categorie: stesso nome → si riusa l'esistente e si rimappano gli impegni
  const catByName = new Map(existing.categories.map((c) => [normalize(c.name), c.id]));
  const remap = new Map<string, string>();
  const incCats = inc.categories.filter((c) => {
    const same = catByName.get(normalize(c.name));
    if (same && same !== c.id) {
      remap.set(c.id, same);
      plan.duplicates++;
      return false;
    }
    return true;
  });
  simple(existing.categories, incCats, m.categories);
  if (remap.size)
    m.events = m.events.map((e) =>
      e.categoryId && remap.has(e.categoryId) ? { ...e, categoryId: remap.get(e.categoryId)! } : e,
    );
  simple(existing.places, inc.places, m.places);
  simple(existing.countdowns, inc.countdowns, m.countdowns);
  simple(existing.counters ?? [], inc.counters ?? [], m.counters);
  simple(existing.calendars ?? [], inc.calendars ?? [], m.calendars);
  simple(existing.links ?? [], inc.links ?? [], (m.links = []));
  const have = new Set((existing.settings?.customColors ?? []).map((c) => c.toUpperCase()));
  plan.newColors = [
    ...new Set(
      (inc.settings?.customColors ?? [])
        .map((c) => (typeof c === 'string' ? parseHex(c) : null))
        .filter((c): c is string => !!c && !have.has(c)),
    ),
  ];
  const mine = normalizePrefs(existing.settings?.sections);
  const theirs = inc.settings?.sections ? normalizePrefs(inc.settings.sections) : null;
  const isDefault = (p: SectionPrefs) => p.hidden.length === 0 && p.order.join() === DEFAULT_ORDER.join();
  if (theirs && isDefault(mine) && !isDefault(theirs)) plan.sections = theirs;
  return plan;
}
