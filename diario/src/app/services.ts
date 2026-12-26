import { countSnapshot } from '../model/validate';
import type { SectionPrefs } from '../model/sections';
import { effect } from '@preact/signals';
import { t } from '../i18n';
import { addDays, dateOf, minutesOf, hhmm, isValidISODate, todayISO } from '../model/dates';
import { newId } from '../model/ids';
import { PHOTO_QUALITY } from '../model/settings';
import { styleCSS } from '../model/colors';
import type { ISODate, Occurrence, Photo, Snapshot } from '../model/types';
import { buildZip, encryptBackup, planMerge, type ParsedImport } from '../storage/backup';
import { DiarioNative, isNative, type WidgetPayload } from '../platform/native';
import { notifier } from '../platform/notifications';
import { planCounters, planMemories, planReminders, planWriting } from '../platform/reminders';
import { activeCounters, counterValue } from '../model/counters';
import { isEmptyBundle } from '../storage/repo';
import type { Settings } from '../model/types';
import { processPhoto, makeThumb } from '../platform/image';
import { saveFile, stamp, writeDocument, listDocuments, deleteDocument } from '../platform/files';
import { toast } from '../ui/feedback';
import { pending, proposalLine } from './proposals';
import { forgetServerHere } from './sync';
import {
  addPhoto,
  allPhotos,
  contentDates,
  eventIndex,
  eventsRev,
  categoryById,
  occurrencesOn,
  loadAllData,
  repo,
  resetMemory,
  settings,
  today,
  updateSettings,
  setNoteText,
  noteText,
  daySignal,
  counters,
  ready,
  setCounterValue,
  counterValueOn,
  flushSaves,
} from './store';

declare const __APP_VERSION__: string;
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/* ================= Foto ================= */

export async function addPhotoFiles(date: ISODate, files: File[]) {
  const q = PHOTO_QUALITY[settings.peek().photoQuality];
  let ok = 0;
  for (const f of files) {
    try {
      const p = await processPhoto(f, q.maxSide, q.quality);
      const id = newId('p');
      const now = Date.now();
      const meta: Photo = {
        id,
        date,
        caption: '',
        width: p.width,
        height: p.height,
        mime: p.full.type,
        bytes: p.full.size,
        blobKey: id,
        thumbKey: id + '-t',
        createdAt: now,
        updatedAt: now,
      };
      await addPhoto(meta, p.full, p.thumb);
      ok++;
    } catch (e) {
      console.warn(e);
      toast(t().photos.failed, 'error');
    }
  }
  if (ok) toast(t().photos.added(ok));
}

/** Foto migrate dalla v4: crea le miniature mancanti in background. */
export async function ensureThumbnails() {
  for (const p of allPhotos()) {
    if (p.thumbKey !== p.blobKey) continue;
    try {
      const full = await repo.getBlob(p.blobKey);
      if (!full) continue;
      const { thumb, width, height } = await makeThumb(full);
      const next: Photo = {
        ...p,
        thumbKey: p.id + '-t',
        width,
        height,
        bytes: full.size,
        mime: full.type || 'image/jpeg',
      };
      await repo.putPhoto(next, full, thumb);
    } catch {
      /* riproverà al prossimo avvio */
    }
  }
}

/* ================= Promemoria ================= */

let schedTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleReminders(delay = 800) {
  clearTimeout(schedTimer);
  schedTimer = setTimeout(() => void rescheduleNow(), delay);
}

export async function rescheduleNow() {
  const s = settings.peek();
  const n = notifier();
  try {
    if ((await n.permission()) !== 'granted') {
      if (n.native) await n.replaceAll([]);
      return;
    }
    const tx = t();
    const list = s.remindersEnabled
      ? planReminders(eventIndex, Date.now(), {
          body: tx.notif.reminderBody,
          bodyDayBefore: tx.notif.reminderBodyDayBefore,
          fallbackTitle: tx.event.defaultTitle,
        })
      : [];
    const now = Date.now();
    if (s.memoriesNotification)
      list.push(
        ...planMemories(contentDates.peek(), now, s.memoriesNotificationTime, {
          title: tx.notif.memoriesTitle,
          body: tx.notif.memoriesBody,
        }),
      );
    const day = todayISO();
    if (s.writeReminder && s.writeReminderDays.length)
      list.push(
        ...planWriting(now, s.writeReminderTime, s.writeReminderDays, wroteOn(day), {
          title: tx.notif.writingTitle,
          body: tx.notif.writingBody,
        }),
      );
    const active = activeCounters(counters.peek());
    if (s.counterReminder && active.length) {
      const d = daySignal(day).peek()?.day;
      const updated = active.some((c) => counterValue(d, c.id) !== 0);
      list.push(
        ...planCounters(now, s.counterReminderTime, updated, {
          title: tx.notif.countersTitle,
          body: tx.notif.countersBody(active.map((c) => c.name).join(', ')),
        }),
      );
    }
    await n.replaceAll(list.sort((a, b) => a.at - b.at));
  } catch (e) {
    console.warn('Programmazione promemoria non riuscita', e);
  }
}

/** Oggi c'è qualcosa di scritto (i soli contatori non contano come «scritto»)? */
function wroteOn(date: ISODate): boolean {
  const b = daySignal(date).peek();
  if (!b) return false;
  const day = b.day ? { ...b.day } : b.day;
  if (day) delete day.counters;
  return !isEmptyBundle({ ...b, day });
}

/**
 * Il permesso si chiede alla prima funzione che ne ha bisogno (punto 5): una sola volta da sé;
 * dopo, solo dal pulsante nelle impostazioni.
 */
export async function ensureNotifications(patch: Partial<Settings> = {}): Promise<void> {
  const first = !settings.peek().notifAsked;
  await updateSettings({ ...patch, notifAsked: true });
  const n = notifier();
  if (first && (await n.permission()) === 'prompt') await n.request();
  void rescheduleNow();
}

/** Ricalcola all'apertura, al cambio di impegni, al ritorno in primo piano e al cambio di fuso/ora legale. */
export function installReminderWatchers() {
  effect(() => {
    void eventsRev.value;
    void settings.value.remindersEnabled;
    void settings.value.memoriesNotification;
    void settings.value.memoriesNotificationTime;
    void settings.value.writeReminder;
    void settings.value.writeReminderTime;
    void settings.value.writeReminderDays;
    void settings.value.counterReminder;
    void settings.value.counterReminderTime;
    void settings.value.locale;
    void counters.value;
    scheduleReminders();
  });
  // scrivere o segnare un contatore oggi toglie l'avviso di oggi: si ricalcola quando cambia il giorno corrente
  let lastKey = '';
  effect(() => {
    const s = settings.value;
    if (!s.writeReminder && !s.counterReminder) return;
    const d = today.value;
    const day = daySignal(d).value?.day;
    // solo quando cambia davvero la risposta («scritto?», «segnato?»), non a ogni tasto
    const key = `${d}|${wroteOn(d)}|${activeCounters(counters.value).some((c) => counterValue(day, c.id) !== 0)}`;
    if (key === lastKey) return;
    const first = !lastKey;
    lastKey = key;
    if (!first) scheduleReminders(1500);
  });
  let tz = Intl.DateTimeFormat().resolvedOptions().timeZone + new Date().getTimezoneOffset();
  const check = () => {
    const now = Intl.DateTimeFormat().resolvedOptions().timeZone + new Date().getTimezoneOffset();
    if (now !== tz) {
      tz = now;
      scheduleReminders(0);
    }
    const d = todayISO();
    if (d !== today.peek()) today.value = d;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      check();
      scheduleReminders(200);
    }
  });
  setInterval(check, 60_000);
}

/* ================= Widget (G1) ================= */

/** Contenuto dei widget (docs/diario/WIDGET.md): agenda di 14 giorni, contatori e proposte in attesa. */
const eventColor = (o: Occurrence) => (o.style ? styleCSS(o.style)['--ev-bg'] : (categoryById(o.categoryId)?.color ?? '#6B7280'));

export function widgetPayload(from: ISODate, isLocked: boolean): WidgetPayload {
  const tx = t();
  const agenda: WidgetPayload['agenda'] = {};
  // Con il PIN attivo ai widget non arriva alcun contenuto, nemmeno i nomi dei contatori.
  for (let i = 0; i < 14 && !isLocked; i++) {
    const d = addDays(from, i);
    const lines = occurrencesOn(d).map((o) => {
      const time = o.allDay || o.external?.allDay ? '' : dateOf(o.start) === d ? hhmm(minutesOf(o.start)) : '…';
      return { time, title: o.title, color: eventColor(o) };
    });
    if (lines.length) agenda[d] = lines.slice(0, 8);
  }
  const waiting = pending.peek();
  const active = isLocked ? [] : activeCounters(counters.peek());
  const counterValues: Record<string, Record<string, number>> = {};
  for (const d of [addDays(from, -1), from]) {
    const day = daySignal(d).peek()?.day;
    const vals: Record<string, number> = {};
    for (const c of active) {
      const v = counterValue(day, c.id);
      if (v) vals[c.id] = v;
    }
    counterValues[d] = vals;
  }
  return {
    texts: {
      agendaTitle: tx.widget.agenda,
      agendaEmpty: tx.today.agendaEmpty,
      write: tx.nav.write,
      countersTitle: tx.widget.counters,
      countersEmpty: tx.widget.countersEmpty,
      locked: tx.widget.locked,
      minus: tx.widget.minus,
      plus: tx.widget.plus,
      dateFormat: tx.widget.dateFormat,
      locale: tx.locale.split('-')[0]!,
      proposalsTitle: tx.proposals.title,
      proposalsNone: tx.widget.proposalsNone,
      proposalsOne: tx.widget.proposalsOne,
      proposalsMany: tx.widget.proposalsMany,
      proposalsLabel: tx.widget.proposalsLabel,
      proposalsLabelOne: tx.widget.proposalsLabelOne,
    },
    proposals: { count: waiting.length, next: isLocked ? [] : waiting.slice(0, 4).map(proposalLine) },
    agenda,
    locked: isLocked,
    counters: active.map((c) => ({ id: c.id, name: c.name, unit: c.unit, step: c.step })),
    counterValues,
  };
}

/** Applica al diario i tocchi fatti sul widget dei contatori ad app chiusa. */
export async function applyWidgetDeltas(): Promise<number> {
  if (!isNative() || !ready.peek()) return 0;
  const { deltas } = await DiarioNative.consumeCounterDeltas();
  const known = new Set(counters.peek().map((c) => c.id));
  let n = 0;
  for (const d of deltas ?? []) {
    if (!known.has(d.id) || !isValidISODate(d.date) || !Number.isFinite(d.delta)) continue;
    setCounterValue(d.date, d.id, Math.max(0, counterValueOn(d.id, d.date) + d.delta));
    n++;
  }
  if (n) await flushSaves();
  return n;
}

export function installWidgetUpdater() {
  if (!isNative()) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void DiarioNative.syncWidgets(widgetPayload(today.peek(), settings.peek().lock.enabled)).catch(
        () => {},
      );
    }, 300);
  };
  effect(() => {
    if (!ready.value) return;
    void eventsRev.value;
    void counters.value;
    void settings.value.locale;
    void settings.value.lock.enabled;
    void pending.value;
    const d = today.value;
    void daySignal(d).value; // valori di oggi
    push();
  });
  // all'avvio (a dati caricati) e al ritorno in primo piano: prima la coda del widget, poi l'invio
  effect(() => {
    if (!ready.value) return;
    void applyWidgetDeltas().then(push, push);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void applyWidgetDeltas().then(push, push);
  });
}

/* ================= Esportazione e backup ================= */

export async function exportZip(onProgress?: (d: number, t: number) => void, passphrase?: string) {
  const snap = await repo.snapshot('Diario ' + APP_VERSION);
  let bytes = await buildZip(snap, (k) => repo.getBlob(k), onProgress);
  let name = `diario-${stamp()}.zip`;
  if (passphrase) {
    bytes = await encryptBackup(bytes, passphrase);
    name = `diario-${stamp()}.diario`;
  }
  await saveFile(name, bytes, passphrase ? 'application/octet-stream' : 'application/zip');
}

/* Backup automatico (B6): sul telefono in Documenti/Diario 6; nel browser di prova si scarica il file. */
export async function runBackup(manual = false): Promise<boolean> {
  try {
    const snap = await repo.snapshot('Diario ' + APP_VERSION + ' (backup automatico)');
    const bytes = await buildZip(snap, (k) => repo.getBlob(k));
    const name = `diario-backup-${stamp()}.zip`;
    if (isNative()) {
      await writeDocument(name, bytes);
      // tiene gli ultimi 5 backup
      const old = (await listDocuments()).filter((f) => f.startsWith('diario-backup-')).sort();
      for (const f of old.slice(0, Math.max(0, old.length - 5))) await deleteDocument(f);
    } else {
      if (!manual) return false;
      await saveFile(name, bytes, 'application/zip');
    }
    const s = settings.peek();
    await updateSettings({ backup: { ...s.backup, lastAt: Date.now() } });
    return true;
  } catch (e) {
    console.warn('Backup non riuscito', e);
    return false;
  }
}

export function installAutoBackup() {
  if (!isNative()) return;
  const tick = async () => {
    const b = settings.peek().backup;
    if (!b.enabled) return;
    if (b.lastAt && Date.now() - b.lastAt < b.everyDays * 86_400_000) return;
    await runBackup(false);
  };
  setTimeout(() => void tick(), 15_000);
  setInterval(() => void tick(), 3_600_000);
}

/* ================= Importazione (B2) ================= */

export async function previewImport(parsed: ParsedImport) {
  const existing = await repo.snapshot('');
  const keys = new Set(await repo.blobKeys());
  return planMerge(existing, parsed.snapshot, parsed.blobs, keys);
}

/**
 * Preferenze del backup. Al primo avvio arrivano tutte, tranne ciò che riguarda il telefono: PIN, schermate
 * bloccate e colori di sistema (la tinta del mese è parte del nuovo aspetto). Dopo, solo ciò che manca:
 * le domande personali, senza le quali le vecchie risposte resterebbero senza titolo, e i ricordi fissati.
 */
async function importPrefs(from: Settings, first: boolean) {
  const s = await repo.getSettings();
  const mine = new Set(s.prompts.map((p) => p.id));
  const { lock: _l, secureScreen: _s, dynamicColor: _d, notifAsked: _n, onboardingDone: _o, lastSeenVersion: _v, countersSeeded: _c, ...all } = from;
  const next: Settings = {
    ...s,
    ...(first ? { ...all, backup: { ...s.backup, enabled: from.backup.enabled, everyDays: from.backup.everyDays } } : {}),
    prompts: first ? from.prompts : [...s.prompts, ...from.prompts.filter((p) => !mine.has(p.id))],
    pinnedMemories: [...new Set([...s.pinnedMemories, ...from.pinnedMemories])],
    updatedAt: Date.now(),
  };
  await repo.putSettings(next);
  settings.value = next;
}

export async function applyImport(
  merged: Snapshot,
  blobs: Map<string, Blob>,
  newColors: string[] = [],
  sections: SectionPrefs | null = null,
  prefs?: { from: Settings | null | undefined; first: boolean },
) {
  if (prefs?.from) await importPrefs(prefs.from, prefs.first);
  if (newColors.length || sections) {
    const s = await repo.getSettings();
    const next = {
      ...s,
      customColors: [...s.customColors, ...newColors].slice(-24),
      ...(sections ? { sections } : {}),
      updatedAt: Date.now(),
    };
    await repo.putSettings(next);
    settings.value = next;
  }
  const needed = new Set(merged.photos.flatMap((p) => [p.blobKey, p.thumbKey]));
  const useBlobs = new Map([...blobs].filter(([k]) => needed.has(k)));
  await repo.writeSnapshot(merged, useBlobs, 'merge', false);
  resetMemory();
  await loadAllData();
  void ensureThumbnails();
}

export interface ImportCheck {
  before: Record<string, number>;
  after: Record<string, number>;
  ok: boolean;
}
/**
 * Dopo un'importazione rilegge l'archivio e conta, tra ciò che c'era nel backup, quanto c'è davvero.
 * Per le foto non basta la scheda: conta solo se c'è anche il file.
 */
export async function checkImport(from: Snapshot): Promise<ImportCheck> {
  const now = await repo.snapshot('');
  const files = new Set(await repo.blobKeys());
  const ids = (l: { id: string }[] = []) => new Set(l.map((x) => x.id));
  const days = new Set(from.days.map((d) => d.date));
  // Una nota può essersi unita a quella che c'era già: conta il testo, non l'identificativo.
  const texts = new Set(from.notes.map((n) => n.date + n.kind + n.text.trim()));
  const one = <T extends { id: string }>(l: T[] = [], f: { id: string }[] = []) => {
    const s = ids(f);
    return l.filter((x) => s.has(x.id));
  };
  const got = {
    ...now,
    days: now.days.filter((d) => days.has(d.date)),
    notes: now.notes.filter((n) => texts.has(n.date + n.kind + n.text.trim())),
    events: one(now.events, from.events),
    photos: one(now.photos, from.photos).filter((p) => files.has(p.blobKey)),
    categories: one(now.categories, from.categories),
    places: one(now.places, from.places),
    countdowns: one(now.countdowns, from.countdowns),
    counters: one(now.counters, from.counters),
    calendars: one(now.calendars, from.calendars),
  } as Snapshot;
  const before = countSnapshot(from) as unknown as Record<string, number>;
  const after = countSnapshot(got) as unknown as Record<string, number>;
  return { before, after, ok: Object.keys(before).every((k) => after[k]! >= before[k]!) };
}

/* ================= Reset (A2) ================= */

export async function wipeEverything() {
  await forgetServerHere();
  await repo.wipeAll();
  if (isNative()) {
    await DiarioNative.vaultClear().catch(() => {});
    await notifier()
      .replaceAll([])
      .catch(() => {});
  }
  resetMemory();
  settings.value = await repo.getSettings();
}

/* ================= Condivisione verso l'app (G2) ================= */

export function appendSharedText(text: string) {
  const d = today.peek();
  const cur = noteText(daySignal(d).peek(), 'free');
  setNoteText(d, 'free', cur ? cur.replace(/\s*$/, '') + '\n\n' + text : text);
  toast(t().share.received);
}
