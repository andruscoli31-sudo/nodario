import type { Archive } from './archive.ts';
import { hiddenCourse, hiddenTopics } from './gaps.ts';
import { uuid } from './ids.ts';
import type { Lang } from './kinds.ts';
import type { Change } from './store.ts';

/**
 * Il laboratorio: codice da provare, strumenti fatti su misura, progetti a passi. Sono cose della persona, come i corsi:
 * un'AI può proporle, ma entrano solo dopo un sì. Il codice qui è testo: lo esegue l'app, chiuso in un riquadro isolato.
 */
export type LabKind = 'code' | 'tool' | 'project';
export type CodeLang = Lang | 'html';
export interface LabExtra {
  /** Codice: il passo di progetto a cui serve. */
  step?: string;
  /** Codice: righe da dare a `input()`. */
  input?: string;
  /** Nato da una nota privata che non esiste più: resta sul telefono. */
  hidden?: 1;
  /** Strumento: che cosa si è chiesto, e l'ultima modifica chiesta. */
  ask?: string; change?: string;
}
interface LabRow { id: string; created_at: number; updated_at: number; deleted_at: number | null; course_id: string | null; topic_id: string | null; from_note: string | null; kind: LabKind; title: string; lang: CodeLang | null; body: string; extra: string | null; verify: number | null }
export interface Lab extends Omit<LabRow, 'extra'> { extra: LabExtra }
export interface LabCard extends Lab { course: string | null; topic: string | null; color: string | null; steps: { id: string; text: string; done: boolean }[] }
export interface LabStep { id: string; lab_id: string; text: string; detail: string | null; note: string | null; position: number; done_at: number | null; deleted_at: number | null }

const readLab = (r: LabRow): Lab => { let extra: LabExtra = {}; try { const x: unknown = JSON.parse(r.extra ?? '{}'); if (x && typeof x === 'object') extra = x; } catch { /* scritto da altri: si fa senza */ } return { ...r, extra }; };
export async function lab(a: Archive, id: string): Promise<Lab | undefined> { const r = await a.store.get<LabRow>('labs', id); return r && !r.deleted_at ? readLab(r) : undefined; }
/** Ciò che c'è nel laboratorio, dal più recente. Il codice scritto per un passo sta dentro il suo progetto, non nell'elenco. */
export async function labs(a: Archive, o: { course?: string; kind?: LabKind; topic?: string } = {}): Promise<LabCard[]> {
  const w = ['l.deleted_at IS NULL', `(l.kind <> 'code' OR json_extract(coalesce(l.extra, '{}'), '$.step') IS NULL)`, '(l.course_id IS NULL OR c.deleted_at IS NULL)'], v: string[] = [];
  for (const [k, x] of [['course_id', o.course], ['topic_id', o.topic], ['kind', o.kind]] as const) if (x) { w.push(`l.${k} = ?`); v.push(x); }
  const rows = await a.db.query<LabRow & { course: string | null; topic: string | null; color: string | null }>(`SELECT l.*, c.name AS course, c.color, t.name AS topic FROM labs l LEFT JOIN courses c ON c.id = l.course_id LEFT JOIN topics t ON t.id = l.topic_id AND t.deleted_at IS NULL WHERE ${w.join(' AND ')} ORDER BY l.updated_at DESC, l.rid DESC LIMIT 300`, v);
  const steps = await a.db.query<{ id: string; lab_id: string; text: string; done_at: number | null }>(`SELECT id, lab_id, text, done_at FROM lab_steps WHERE deleted_at IS NULL AND lab_id IN (SELECT value FROM json_each(?)) ORDER BY position, rid`, [JSON.stringify(rows.filter((r) => r.kind === 'project').map((r) => r.id))]);
  return rows.map((r) => ({ ...r, ...readLab(r), steps: steps.filter((s) => s.lab_id === r.id).map((s) => ({ id: s.id, text: s.text, done: !!s.done_at })) }));
}
export const steps = (a: Archive, id: string): Promise<LabStep[]> => a.db.query<LabStep>(`SELECT * FROM lab_steps WHERE lab_id = ? AND deleted_at IS NULL ORDER BY position, rid`, [id]);
/** Il codice scritto per i passi di un progetto. */
export async function stepCode(a: Archive, ids: string[]): Promise<Map<string, Lab>> {
  const l = await a.db.query<LabRow>(`SELECT * FROM labs WHERE deleted_at IS NULL AND kind = 'code' AND json_extract(coalesce(extra, '{}'), '$.step') IN (SELECT value FROM json_each(?)) ORDER BY updated_at`, [JSON.stringify(ids)]);
  return new Map(l.map(readLab).map((x) => [x.extra.step!, x]));
}
/** Il progetto a cui si sta lavorando: quello toccato per ultimo tra i non finiti. */
export async function currentProject(a: Archive): Promise<LabCard | undefined> {
  const l = (await labs(a, { kind: 'project' })).filter((p) => p.steps.some((s) => !s.done));
  if (!l.length) return undefined;
  const at = new Map((await a.db.query<{ id: string; at: number }>(`SELECT lab_id AS id, max(updated_at) AS at FROM lab_steps WHERE lab_id IN (SELECT value FROM json_each(?)) GROUP BY lab_id`, [JSON.stringify(l.map((p) => p.id))])).map((x) => [x.id, x.at]));
  return l.sort((x, y) => Math.max(y.updated_at, at.get(y.id) ?? 0) - Math.max(x.updated_at, at.get(x.id) ?? 0))[0];
}

export interface LabDraft { kind: LabKind; title: string; lang?: CodeLang | null; body?: string; course_id?: string | null; topic_id?: string | null; from_note?: string | null; extra?: LabExtra; verify?: 1 | null }
const pack = (e: LabExtra | undefined) => { const l = Object.entries(e ?? {}).filter(([, v]) => v); return l.length ? JSON.stringify(Object.fromEntries(l)) : null; };
export async function addLab(a: Archive, d: LabDraft, id = uuid()): Promise<string> {
  const course = d.course_id ?? (d.topic_id ? (await a.study.topic(d.topic_id))?.course_id : null) ?? null;
  await a.store.mutate([{ entity: 'labs', id, create: true, patch: { kind: d.kind, title: d.title.trim(), lang: d.lang ?? null, body: d.body ?? '', course_id: course, topic_id: d.topic_id ?? null, from_note: d.from_note ?? null, extra: pack(d.extra), verify: d.verify ?? null } }]);
  return id;
}
export async function updateLab(a: Archive, id: string, p: Partial<Omit<LabDraft, 'kind'>>): Promise<void> {
  const { extra, title, ...rest } = p, patch = { ...rest, ...(title === undefined ? {} : { title: title.trim() }), ...(extra ? { extra: pack(extra) } : {}) };
  await a.store.mutate([{ entity: 'labs', id, patch }]);
}
export const removeLab = (a: Archive, id: string, on = true) => a.store.mutate([{ entity: 'labs', id, patch: { deleted_at: on ? a.now() : null } }]);

// ---------- progetti
export interface StepDraft { text: string; detail?: string }
export interface ProjectDraft { title: string; goal: string; steps: StepDraft[] }
/** Dalla riga scritta a mano: `Che cosa fare | come capire se è riuscito`. */
export const parseSteps = (s: string): StepDraft[] => s.split('\n').flatMap((l) => { const [text, ...detail] = l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').split(/\s+\|\s+/); return text?.trim() ? [{ text: text.trim(), ...(detail.length ? { detail: detail.join(' | ').trim() } : {}) }] : []; });
export const stepChange = (lab_id: string, s: StepDraft, position: number, id = uuid()): Change => ({ entity: 'lab_steps', id, create: true, patch: { lab_id, text: s.text.trim(), detail: s.detail?.trim() || null, note: null, position, done_at: null } });
export async function addProject(a: Archive, p: ProjectDraft & { course_id?: string | null; topic_id?: string | null }): Promise<string> {
  const id = uuid(), course = p.course_id ?? (p.topic_id ? (await a.study.topic(p.topic_id))?.course_id : null) ?? null;
  await a.store.mutate([{ entity: 'labs', id, create: true, patch: { kind: 'project', title: p.title.trim(), lang: null, body: p.goal.trim(), course_id: course, topic_id: p.topic_id ?? null, from_note: null, extra: null, verify: null } }, ...p.steps.map((s, i) => stepChange(id, s, i))]);
  return id;
}
export async function addSteps(a: Archive, id: string, l: StepDraft[]): Promise<void> { const at = (await steps(a, id)).at(-1)?.position ?? -1; if (l.length) await a.store.mutate(l.map((s, i) => stepChange(id, s, at + 1 + i))); }
export const updateStep = (a: Archive, id: string, p: { text?: string; detail?: string | null; note?: string | null; done?: boolean; gone?: boolean }) => a.store.mutate([{ entity: 'lab_steps', id, patch: { ...(p.text === undefined ? {} : { text: p.text.trim() }), ...(p.detail === undefined ? {} : { detail: p.detail?.trim() || null }), ...(p.note === undefined ? {} : { note: p.note?.trim() ? p.note : null }), ...(p.done === undefined ? {} : { done_at: p.done ? a.now() : null }), ...(p.gone === undefined ? {} : { deleted_at: p.gone ? a.now() : null }) } }]);
export const orderSteps = (a: Archive, ids: string[]) => a.store.mutate(ids.map((id, position): Change => ({ entity: 'lab_steps', id, patch: { position } })));

/** Nome del corso e dell'argomento per un prompt; niente se sono privati. */
export async function placeName(a: Archive, topic: string | null | undefined, course: string | null | undefined): Promise<string> {
  const x = topic ? await a.study.topic(topic) : undefined, c = x?.course_id ?? course;
  if (!c || await hiddenCourse(a, c) || (x && (await hiddenTopics(a, c)).has(x.id))) return '';
  return [(await a.study.course(c))?.name, x?.name].filter(Boolean).join(', ');
}

// ---------- strumenti
export const TOOL_MAX = 600_000;
/** Il documento dentro la risposta di un'AI. Con `cut` la risposta si è interrotta: così com'è non funzionerebbe. */
export function readTool(text: string): { html: string; title: string; cut: boolean } | null {
  const starts = [...text.matchAll(/<!doctype\s+html|<html[\s>]/gi)].map((m) => m.index).filter((i, k, l) => !(k && /^<html/i.test(text.slice(i, i + 5)) && i - l[k - 1]! < 200));
  let best: { html: string; cut: boolean } | null = null;
  for (const [i, from] of starts.entries()) {
    const part = text.slice(from, starts[i + 1] ?? text.length), end = part.toLowerCase().lastIndexOf('</html>');
    const x = end < 0 ? { html: part.replace(/\n(`{3,}|~{3,})[\s\S]*$/, ''), cut: true } : { html: part.slice(0, end + 7), cut: false };
    // «da <!doctype html> a </html>» è una frase del prompt, non una pagina.
    if (!/<(?:body|div|main|script|section|button|canvas|svg|style|p|h1|table|form|input)[\s>]/i.test(x.html)) continue;
    if (!best || best.cut || !x.cut) best = x;
  }
  if (!best) {
    // Senza la cornice del documento vale il blocco di codice, se contiene davvero una pagina.
    const m = [...text.matchAll(/(`{3,})html?[^\n]*\n([\s\S]*?)(?:\n\1|$)/gi)].at(-1);
    if (!m || !/<(?:body|div|main|script|section|button|canvas|svg|style)[\s>]/i.test(m[2]!)) return null;
    best = { html: m[2]!, cut: !m[0].endsWith(m[1]!) || (m[2]!.match(/<script[\s>]/gi)?.length ?? 0) > (m[2]!.match(/<\/script>/gi)?.length ?? 0) };
  }
  if (best.html.length > TOOL_MAX || best.html.trim().length < 20) return null;
  const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(best.html)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&(?:#39|apos|rsquo);/g, '’').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim().slice(0, 80);
  return { html: best.html.trim(), title, cut: best.cut };
}
/** Un nome per ciò che si è scritto: il primo commento, la prima funzione, o la prima riga. */
export function codeTitle(code: string, lang: CodeLang): string {
  const page = lang === 'html' ? /<(?:title|h1)[^>]*>([^<]+)</i.exec(code)?.[1] : undefined, lines = code.split('\n').map((l) => l.trim()).filter(Boolean);
  const note = /^(?:#(?!!)|\/\/|--)\s*(\S.*)$/.exec(lines[0] ?? '')?.[1], name = /(?:\bdef|\bfunction|\bclass|create\s+table(?:\s+if\s+not\s+exists)?)\s+([\p{L}_$][\p{L}\p{N}_$]*)/iu.exec(code)?.[1];
  const s = (page ?? note ?? name ?? lines.find((l) => !/^(?:import|from)\s/.test(l)) ?? lines[0] ?? '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return s ? s[0]!.toUpperCase() + s.slice(1) : '';
}
