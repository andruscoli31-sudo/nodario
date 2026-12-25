import type { Day, Note, Settings } from './types';

/**
 * Sezioni del giorno, ordinabili e nascondibili (seconda mandata, punto 8; DECISIONS D35).
 * L'ordine vale per l'editor e per Oggi. Nascondere una sezione non tocca i dati.
 */
export type SectionId =
  | 'mood'
  | 'note'
  | 'weather'
  | 'counters'
  | 'dream'
  | 'reflection'
  | 'learned'
  | 'questions'
  | 'song'
  | 'photos'
  | 'places';

/** Ordine predefinito: quello dell'editor della prima mandata, così chi non lo cambia non vede differenze. */
export const DEFAULT_ORDER: SectionId[] = [
  'mood',
  'note',
  'weather',
  'counters',
  'dream',
  'reflection',
  'learned',
  'questions',
  'song',
  'photos',
  'places',
];

const KNOWN = new Set<string>(DEFAULT_ORDER);

/** Sezioni che corrispondono a una domanda guida predefinita: la visibilità è il suo flag `enabled`. */
export const PROMPT_SECTIONS = ['dream', 'reflection', 'learned'] as const;
type PromptSection = (typeof PROMPT_SECTIONS)[number];
const isPromptSection = (id: SectionId): id is PromptSection =>
  (PROMPT_SECTIONS as readonly string[]).includes(id);

export interface SectionPrefs {
  order: SectionId[];
  hidden: SectionId[];
}

/** Ripulisce un ordine letto da impostazioni o backup: solo id noti, senza doppioni, quelli mancanti in coda. */
export function normalizeOrder(order: unknown): SectionId[] {
  const out: SectionId[] = [];
  if (Array.isArray(order))
    for (const x of order)
      if (typeof x === 'string' && KNOWN.has(x) && !out.includes(x as SectionId)) out.push(x as SectionId);
  for (const id of DEFAULT_ORDER) if (!out.includes(id)) out.push(id);
  return out;
}

export function normalizePrefs(p: unknown): SectionPrefs {
  const o = (p && typeof p === 'object' ? p : {}) as Partial<SectionPrefs>;
  const hidden = Array.isArray(o.hidden)
    ? [...new Set(o.hidden.filter((x): x is SectionId => typeof x === 'string' && KNOWN.has(x)))].filter(
        (x) => !isPromptSection(x),
      )
    : [];
  return { order: normalizeOrder(o.order), hidden };
}

export function isHidden(s: Pick<Settings, 'sections' | 'prompts'>, id: SectionId): boolean {
  if (isPromptSection(id)) return !(s.prompts.find((p) => p.builtin === id)?.enabled ?? false);
  return s.sections.hidden.includes(id);
}

/** Modifica delle impostazioni per mostrare o nascondere una sezione. */
export function hiddenPatch(
  s: Pick<Settings, 'sections' | 'prompts'>,
  id: SectionId,
  hide: boolean,
): Partial<Settings> {
  if (isPromptSection(id))
    return { prompts: s.prompts.map((p) => (p.builtin === id ? { ...p, enabled: !hide } : p)) };
  const hidden = s.sections.hidden.filter((x) => x !== id);
  if (hide) hidden.push(id);
  return { sections: { ...s.sections, hidden } };
}

/** Sezioni visibili, nell'ordine scelto. */
export function visibleSections(s: Pick<Settings, 'sections' | 'prompts'>): SectionId[] {
  return s.sections.order.filter((id) => !isHidden(s, id));
}

/** Sposta l'elemento da `from` a `to` (indici), restituendo un nuovo ordine. */
export function moveSection(order: SectionId[], from: number, to: number): SectionId[] {
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return order;
  const next = [...order];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x!);
  return next;
}

/** La sezione ha dati in questo giorno? Serve a non far «sparire» testo scritto in una sezione nascosta. */
export function sectionHasData(
  id: SectionId,
  b: { day: Day | null; notes: Note[] } | null | undefined,
  photos: unknown[],
): boolean {
  const d = b?.day;
  const text = (k: Note['kind']) => !!b?.notes.some((n) => n.kind === k && n.text.trim());
  switch (id) {
    case 'mood':
      return !!d?.mood;
    case 'weather':
      return !!d?.weather;
    case 'counters':
      return !!d?.counters && Object.keys(d.counters).length > 0;
    case 'note':
      return text('free');
    case 'dream':
    case 'reflection':
    case 'learned':
      return text(id);
    case 'questions':
      return text('answer');
    case 'song':
      return !!d?.song;
    case 'photos':
      return photos.length > 0;
    case 'places':
      return !!d?.placeIds?.length;
  }
}
