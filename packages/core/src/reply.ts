import { compose, filled, gapsOf, langOf, parseTests, type Draft, type Kind, type Test } from './kinds.ts';
import type { ProjectDraft } from './labs.ts';
import { maskCode } from './markdown.ts';
import { fold } from './text.ts';

/**
 * Legge la risposta di un'AI incollata a mano. Attorno al JSON può esserci qualunque cosa, le virgolette possono essere state cambiate,
 * il testo può finire a metà: si salva ogni elemento completo, e di quelli sbagliati si dice quale e perché. Non esegue e non crede a nulla.
 */
export const FORMAT = 'nodario/studio@1';
export type Section = 'topics' | 'notes' | 'questions' | 'explanations' | 'remarks' | 'grades' | 'projects';
export const SECTIONS: Section[] = ['topics', 'notes', 'questions', 'explanations', 'remarks', 'grades', 'projects'];
export type Why = 'BROKEN' | 'EMPTY' | 'NO_TOPIC' | 'NO_NOTE' | 'NO_ANSWER' | 'NO_WRONG' | 'NO_GAPS' | 'NO_STEPS' | 'NO_PROMPT' | 'NO_TARGET' | 'NO_SCORE' | 'NO_LANG';
export interface Bad { section: Section; n: number; why: Why; text: string }
export interface Raw { section: Section; n: number; value: Record<string, unknown> }
export interface Reading { found: boolean; cut: boolean; request: string | null; block: number | null; items: Raw[]; bad: Bad[]; feedback: Record<string, unknown> | null }

const CUT = Symbol('troncato');
interface Broken { [CUT]: true; from: number; to: number }
const isCut = (v: unknown): v is Broken => typeof v === 'object' && v !== null && CUT in v;
const DOUBLE = '"“”„‟«»＂', SPACE = /[\s\u200b\ufeff]/;
const MAX = 2_000_000;

/** Quanto si è disposti a rileggere: un testo scritto apposta per far girare a vuoto il lettore si abbandona. */
interface Fuel { left: number }
class Spent extends Error {}

/** Lettore di JSON che non si arrende. Un oggetto rimasto a metà o illeggibile diventa un segnaposto, e si riparte dal successivo. */
class Loose {
  ended = false;
  constructor(private readonly s: string, public i: number, private readonly fuel: Fuel) {}
  private burn(n: number) { this.fuel.left -= n; if (this.fuel.left < 0) throw new Spent(); }
  private skip() {
    for (;;) {
      while (this.i < this.s.length && SPACE.test(this.s[this.i]!)) this.i++;
      if (this.s.startsWith('//', this.i)) { const n = this.s.indexOf('\n', this.i); this.i = n < 0 ? this.s.length : n; } else return;
    }
  }
  private get c() { return this.s[this.i]; }
  /** Dopo una virgoletta che chiude davvero viene un segno di struttura, o la fine. */
  private closes(i: number): boolean {
    let j = i + 1;
    while (j < this.s.length && SPACE.test(this.s[j]!)) j++;
    const c = this.s[j];
    if (c === undefined || c === '}' || c === ']' || c === ':') return true;
    if (c === ',') { j++; while (j < this.s.length && SPACE.test(this.s[j]!)) j++; const d = this.s[j]; return d === undefined || DOUBLE.includes(d) || '{}[]'.includes(d) || /[\d\-tfn]/.test(d); }
    // Manca la virgola, ma si è andati a capo e comincia un altro campo.
    return DOUBLE.includes(c) && this.s.slice(i + 1, j).includes('\n');
  }
  private string(): string {
    // Dentro virgolette dritte quelle tipografiche sono testo, e non chiudono nulla.
    const ends = this.s[this.i++] === '"' ? '"' : DOUBLE;
    const from = this.i;
    let out = '';
    while (this.i < this.s.length) {
      const c = this.s[this.i]!;
      if (c === '\\') {
        const e = this.s[this.i + 1];
        if (e === undefined) break;
        this.i += 2;
        if (e === 'u') { const h = this.s.slice(this.i, this.i + 4); if (/^[0-9a-f]{4}$/i.test(h)) { out += String.fromCharCode(parseInt(h, 16)); this.i += 4; } else out += '\\u'; } else out += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '' : e === 'b' || e === 'f' ? ' ' : DOUBLE.includes(e) || e === '\\' || e === '/' ? e : `\\${e}`;
        continue;
      }
      if (ends.includes(c) && this.closes(this.i)) { this.i++; this.burn(this.i - from); return out; }
      out += c; this.i++;
    }
    this.burn(this.i - from);
    this.ended = true;
    return out;
  }
  private word(): unknown {
    const m = /^[^\s,:{}[\]"]+/.exec(this.s.slice(this.i, this.i + 60));
    if (!m) { this.i++; throw new SyntaxError('segno'); }
    this.i += m[0].length;
    if (/^(true|false|null)$/i.test(m[0])) return JSON.parse(m[0].toLowerCase());
    const n = Number(m[0]);
    return Number.isNaN(n) ? m[0] : n;
  }
  value(depth = 0): unknown {
    if (depth > 12) throw new SyntaxError('troppo profondo');
    this.skip();
    const c = this.c;
    if (c === undefined) { this.ended = true; return undefined; }
    if (c === '{') return this.object(depth);
    if (c === '[') return this.array(depth);
    return DOUBLE.includes(c) ? this.string() : this.word();
  }
  /** Se da qui parte un oggetto scritto bene, si legge con il lettore normale: nessuna congettura. */
  private exact(): unknown {
    let deep = 0, inside = false;
    for (let j = this.i; j < this.s.length; j++) {
      const c = this.s[j]!;
      if (inside) { if (c === '\\') j++; else if (c === '"') inside = false; continue; }
      if (c === '"') inside = true; else if (c === '{' || c === '[') deep++; else if ((c === '}' || c === ']') && !--deep) {
        this.burn(j - this.i);
        try { const v = JSON.parse(this.s.slice(this.i, j + 1), (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k.trim().toLowerCase(), y])) : x)) as unknown; this.i = j + 1; return v; } catch { return undefined; }
      }
    }
    this.burn(this.s.length - this.i);
    return undefined;
  }
  private object(depth: number): unknown {
    const good = this.exact();
    if (good !== undefined) return good;
    const from = this.i++, out: Record<string, unknown> = {};
    for (;;) {
      this.skip();
      if (this.c === undefined) { this.ended = true; return Object.assign(out, { [CUT]: true, from, to: this.i }); }
      if (this.c === '}') { this.i++; return out; }
      if (this.c === ',') { this.i++; continue; }
      const key = DOUBLE.includes(this.c) ? this.string() : String(this.word());
      if (/["{}[\]\n]/.test(key) && !this.ended) throw new SyntaxError('campo');
      this.skip();
      if (this.c === ':') this.i++; else if (this.c !== undefined) throw new SyntaxError('due punti');
      const v = this.value(depth + 1);
      if (!this.ended || Array.isArray(v)) out[key.trim().toLowerCase()] = v;
      if (this.ended) return Object.assign(out, { [CUT]: true, from, to: this.i });
    }
  }
  /** Dove ricomincia un elemento dopo una parentesi chiusa, oppure la fine dell'elenco. Ogni carattere si guarda una volta sola. */
  private next(from: number): number {
    const { s } = this;
    for (let j = from; j < s.length; j++) {
      const c = s[j]!;
      if (c !== '}' && c !== ']') continue;
      let k = j + 1;
      while (k < s.length && SPACE.test(s[k]!)) k++;
      const end = c === '}' && s[k] === ']';
      if (!end && s[k] === ',') { k++; while (k < s.length && SPACE.test(s[k]!)) k++; }
      if (end || s[k] === '{') { this.burn(k - from); return k; }
      j = k - 1;
    }
    this.burn(s.length - from);
    return -1;
  }
  private array(depth: number): unknown[] {
    this.i++;
    const out: unknown[] = [];
    for (;;) {
      this.skip();
      if (this.c === undefined) { this.ended = true; return out; }
      if (this.c === ']') { this.i++; return out; }
      if (this.c === ',') { this.i++; continue; }
      const from = this.i;
      try { const v = this.value(depth + 1); if (v !== undefined) out.push(v); } catch (e) {
        if (!(e instanceof SyntaxError) || this.s[from] !== '{') throw e;
        // Elemento illeggibile: si salta fino al prossimo che comincia, senza buttare gli altri.
        const next = this.next(from + 1);
        this.ended = next < 0; this.i = next < 0 ? this.s.length : next;
        out.push({ [CUT]: true, from, to: this.i, wrong: true });
      }
    }
  }
}

const NAMES: Record<string, Section> = { topics: 'topics', argomenti: 'topics', notes: 'notes', note: 'notes', questions: 'questions', domande: 'questions', cards: 'questions', explanations: 'explanations', spiegazioni: 'explanations', remarks: 'remarks', osservazioni: 'remarks', grades: 'grades', corrections: 'grades', correzioni: 'grades', projects: 'projects', progetti: 'projects' };
export function readReply(text: string): Reading {
  const s = text.slice(0, MAX), out: Reading = { found: false, cut: false, request: null, block: null, items: [], bad: [], feedback: null }, count: Partial<Record<Section, number>> = {};
  const take = (section: Section, list: unknown) => {
    for (const v of Array.isArray(list) ? list : [list]) {
      const n = (count[section] = (count[section] ?? 0) + 1);
      if (isCut(v)) { if ('wrong' in v) out.bad.push({ section, n, why: 'BROKEN', text: s.slice(v.from, v.to).trim().slice(0, 1200) }); else count[section]!--; continue; }
      if (v && typeof v === 'object' && !Array.isArray(v)) out.items.push({ section, n, value: v as Record<string, unknown> });
      else if (section === 'topics' && typeof v === 'string') out.items.push({ section, n, value: { name: v } });
      else out.bad.push({ section, n, why: 'BROKEN', text: String(JSON.stringify(v)).slice(0, 1200) });
    }
  };
  const use = (v: unknown): boolean => {
    if (Array.isArray(v)) { if (!v.some((x) => x && typeof x === 'object' && !isCut(x) && Object.keys(x).some((k) => ['prompt', 'question', 'domanda', 'text', ...Object.keys(NAMES)].includes(k)))) return false; if (v.some((x) => x && typeof x === 'object' && Object.keys(x as object).some((k) => k in NAMES && Array.isArray((x as Record<string, unknown>)[k])))) return v.map(use).some(Boolean); take('questions', v); return true; }
    if (!v || typeof v !== 'object') return false;
    const o = v as Record<string, unknown>, keys = Object.keys(o).filter((k) => k in NAMES && Array.isArray(o[k]));
    if (typeof o.request === 'string' || typeof o.request === 'number') out.request = String(o.request).trim().toLowerCase();
    if (Number.isInteger(Number(o.block)) && o.block !== null) out.block = Number(o.block);
    if (o.feedback && typeof o.feedback === 'object' && !isCut(o.feedback)) out.feedback = o.feedback as Record<string, unknown>;
    for (const k of keys) take(NAMES[k]!, o[k]);
    // Un elemento solo, senza l'involucro: capita chiedendo la correzione di una domanda.
    if (!keys.length && !isCut(o) && (typeof o.prompt === 'string' || typeof o.domanda === 'string') && 'kind' in o) { take('questions', o); return true; }
    return keys.length > 0 || !!out.feedback || (typeof o.format === 'string' && o.format.startsWith('nodario/'));
  };
  const starts = /[{[]\s*[{["“”„«\w]/g;
  // Oltre un certo numero di tentativi a vuoto quello non è una risposta.
  const fuel: Fuel = { left: 15 * s.length + 10_000_000 };
  for (let i = 0, tries = 0; tries < 400 && fuel.left > 0;) {
    starts.lastIndex = i;
    const at = starts.exec(s)?.index;
    if (at === undefined) break;
    const p = new Loose(s, at, fuel);
    let ok = false;
    try { const v = p.value(); ok = use(v); if (ok && p.ended) out.cut = true; } catch { /* non era JSON: si prova più avanti */ }
    if (ok) { out.found = true; i = p.i; } else { i = at + 1; tries++; }
  }
  return out;
}

// ---------- dagli elementi alle proposte
const text = (o: Record<string, unknown>, ...keys: string[]): string => { for (const k of keys) { const v = o[k]; if (typeof v === 'string' && v.trim()) return v.trim(); if (typeof v === 'number') return String(v); } return ''; };
const list = (o: Record<string, unknown>, ...keys: string[]): string[] => { for (const k of keys) { const v = o[k]; if (Array.isArray(v)) { const l = v.filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => String(x).trim()).filter(Boolean); if (l.length) return l; } if (typeof v === 'string' && v.trim()) return v.split('\n').map((x) => x.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim()).filter(Boolean); } return []; };
const KIND: [RegExp, Kind][] = [[/^cod(?:e|ing)|codice|program|编程|代码/, 'code'], [/cloze|spaz|fill|gap|complet|填空/, 'cloze'], [/choice|scelta|multipl|quiz|选择/, 'choice'], [/order|ordin|sequen|排序/, 'order'], [/short|brev|简答/, 'short'], [/open|apert|essay|问答/, 'open']];
const LIMIT = { prompt: 2000, answer: 8000, note: 40_000 };

/** Il codice conserva i suoi rientri. */
const raw = (o: Record<string, unknown>, ...keys: string[]): string => { for (const k of keys) { const v = o[k]; if (typeof v === 'string' && v.trim()) return v; } return ''; };
/** Prove scritte come oggetti, come `f(2) → 4` o come `assert f(2) == 4`. */
/** I valori di JSON scritti come li vuole Python, fuori dai testi. */
const pythonic = (s: string) => s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:true|false|null)\b/g, (m) => ({ true: 'True', false: 'False', null: 'None' })[m] ?? m);
function readTests(v: unknown): Test[] {
  return (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : []).flatMap((x): Test[] => {
    if (typeof x === 'string') { const own = parseTests(x); if (own.length) return own; const m = /^(?:assert\s+)?(.+?)\s*===?\s*(.+)$/.exec(x.trim()); return m ? [{ run: m[1]!, want: m[2]! }] : []; }
    if (!x || typeof x !== 'object') return [];
    const t = x as Record<string, unknown>, run = text(t, 'run', 'call', 'input', 'chiamata'), w = t.want ?? t.expected ?? t.output ?? t.atteso, want = typeof w === 'string' ? w.trim() : w === undefined ? '' : JSON.stringify(w);
    return run && want ? [{ run: run.slice(0, 500), want: want.slice(0, 500) }] : [];
  }).slice(0, 12);
}
/** Un progetto proposto: titolo, obiettivo e almeno due passi. */
export function readProject(o: Record<string, unknown>): ProjectDraft | Why {
  const title = text(o, 'title', 'titolo', 'name', 'nome').replace(/^#+\s*/, '').replace(/\s+/g, ' ').slice(0, 120), goal = text(o, 'goal', 'obiettivo', 'description', 'descrizione').slice(0, 2000), l = o.steps ?? o.passi;
  const steps = (Array.isArray(l) ? l : []).flatMap((x: unknown) => { if (typeof x === 'string') return x.trim() ? [{ text: x.trim().replace(/\s+/g, ' ').slice(0, 300) }] : []; if (!x || typeof x !== 'object') return []; const s = x as Record<string, unknown>, flat = (v: string) => v.replace(/\s+/g, ' '), t = flat(text(s, 'text', 'title', 'step', 'testo', 'titolo', 'name')), d = flat(text(s, 'done', 'detail', 'check', 'criterion', 'riuscito', 'dettaglio')); return t ? [{ text: t.slice(0, 300), ...(d ? { detail: d.slice(0, 1000) } : {}) }] : []; }).slice(0, 15);
  return !title ? 'EMPTY' : steps.length < 2 ? 'NO_STEPS' : { title, goal, steps };
}
/** Una domanda dell'AI diventa una bozza come quelle scritte a mano, o dice che cosa le manca. */
export function readQuestion(o: Record<string, unknown>): { draft: Draft; quote: string } | Why {
  const said = fold(text(o, 'kind', 'type', 'tipo')), steps = list(o, 'steps', 'passi'), wrong = list(o, 'wrong', 'distractors', 'sbagliate'), options = list(o, 'options', 'opzioni', 'choices');
  let prompt = text(o, 'prompt', 'question', 'domanda', 'front').slice(0, LIMIT.prompt), answer = text(o, 'answer', 'risposta', 'back').slice(0, LIMIT.answer), gaps = text(o, 'text', 'testo');
  const lang = langOf(o.lang ?? o.language ?? o.linguaggio), kind = KIND.find(([r]) => r.test(said))?.[1] ?? (lang ? 'code' : gapsOf(gaps || prompt).length ? 'cloze' : wrong.length || options.length ? 'choice' : steps.length ? 'order' : 'open');
  const why = text(o, 'why', 'explanation', 'spiegazione', 'note'), quote = text(o, 'quote', 'citazione', 'source'), extra: Draft['extra'] = why ? { note: why.slice(0, LIMIT.answer) } : {};
  if (kind === 'cloze') {
    // Anche la forma di Anki, `{{c1::parola::aiuto}}`.
    gaps = (gapsOf(gaps).length ? gaps : gapsOf(prompt).length ? prompt : gaps || prompt).replace(/\{\{c\d+::((?:(?!\}\}|::)[\s\S])+)(?:::(?:(?!\}\})[\s\S])*)?\}\}/g, '{{$1}}').slice(0, LIMIT.answer);
    if (!gaps) return 'NO_PROMPT';
    if (!gapsOf(gaps).length) return 'NO_GAPS';
    if (!filled(gaps).trim()) return 'NO_PROMPT';
    extra.text = gaps; prompt = ''; answer = '';
  } else if (kind === 'code') {
    if (!prompt) return 'NO_PROMPT';
    if (!lang) return 'NO_LANG';
    answer = (answer || text(o, 'solution', 'soluzione', 'code')).slice(0, LIMIT.answer);
    if (!answer) return 'NO_ANSWER';
    const start = raw(o, 'start', 'starter', 'partenza'), setup = raw(o, 'setup', 'preparazione'), tests = readTests(o.tests ?? o.prove).map((x) => (lang === 'python' ? { ...x, want: pythonic(x.want) } : x));
    Object.assign(extra, { lang }, start && { start: start.slice(0, LIMIT.answer) }, setup && { setup: setup.slice(0, LIMIT.answer) }, tests.length && { tests });
  } else {
    if (!prompt) return 'NO_PROMPT';
    if (kind === 'order') { const l = steps.length ? steps : list(o, 'answer'); if (l.length < 2) return 'NO_STEPS'; extra.steps = l.slice(0, 20); answer = ''; } else {
      const letter = /^([a-h])[).]?$/i.exec(answer), pick = letter && options.length ? options[letter[1]!.toLowerCase().charCodeAt(0) - 97] : typeof o.answer === 'number' && options.length ? options[o.answer] : undefined;
      if (pick) answer = pick.replace(/^[a-h][).]\s+/i, '');
      if (!answer) return 'NO_ANSWER';
      if (kind === 'choice') { const l = (wrong.length ? wrong : options.map((x) => x.replace(/^[a-h][).]\s+/i, ''))).filter((x) => fold(x) !== fold(answer)); if (!l.length) return 'NO_WRONG'; extra.wrong = l.slice(0, 7); }
      if (kind === 'short') { const l = list(o, 'accept', 'accetta'); if (l.length) extra.accept = l.slice(0, 12); }
    }
  }
  const draft: Draft = { kind, prompt, answer, extra };
  return compose(draft) ? { draft, quote: quote.slice(0, 1000) } : 'EMPTY';
}
export const readNote = (o: Record<string, unknown>): { title: string; body: string } | Why => {
  let body = text(o, 'text', 'body', 'markdown', 'testo', 'content').slice(0, LIMIT.note), title = text(o, 'title', 'titolo').replace(/^#+\s*/, '').replace(/\s+/g, ' ').slice(0, 120);
  const head = /^#\s+([^\n]+)\n+/.exec(body);
  // Il titolo ripetuto in cima al testo si toglie: la nota ce l'ha già.
  if (head && (!title || fold(head[1]!.trim()) === fold(title))) { title ||= head[1]!.trim().slice(0, 120); body = body.slice(head[0].length); }
  return body ? { title, body: quiet(body) } : 'EMPTY';
};
/** In una nota `domanda :: risposta` crea una domanda senza passare dal controllo: nelle note che arrivano da un'AI si scrive in altro modo. */
function quiet(body: string): string {
  const m = maskCode(body);
  return body.replace(/[^\S\n]::(?=\s)/g, (x, i: number) => (m.startsWith('::', i + 1) ? ':' : x));
}
export { text as fieldText, list as fieldList };

// ---------- citazioni
const DROP = /[*_`~\\\u200b\u00ad]/, QUOTES = /["'“”„‟«»‘’‚＂＇]/, DASH = /[‐‑‒–—―−]/;
/** Lo stesso testo senza ciò che un'AI cambia ricopiando: formattazione, spazi, virgolette, maiuscole. `at` dice da dove viene ogni carattere. */
function smooth(s: string): { t: string; at: number[] } {
  let t = '';
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (DROP.test(c)) continue;
    const x = /\s/.test(c) ? ' ' : QUOTES.test(c) ? "'" : DASH.test(c) ? '-' : c === '…' ? '.' : fold(c);
    if (x === ' ' && (!t || t.endsWith(' '))) continue;
    for (const k of x) { t += k; at.push(i); }
  }
  return { t, at };
}
/** Dove sta una citazione nella nota, anche se ricopiata con piccole differenze. `null` se non c'è. */
export function findQuote(body: string, quote: string): [number, number] | null {
  const q = quote.trim().replace(/^(?:\.{3}|…|["'“«])+\s*|\s*(?:\.{3}|…|["'”»])+$/g, '');
  if (q.length < 3) return null;
  const i = body.indexOf(q);
  if (i >= 0) return [i, i + q.length];
  const b = smooth(body);
  const look = (x: string): [number, number] | null => { const w = smooth(x).t.trim(), k = w.length < 3 ? -1 : b.t.indexOf(w); return k < 0 ? null : [b.at[k]!, b.at[k + w.length - 1]! + 1]; };
  const all = look(q);
  if (all) return all;
  // Una citazione accorciata con i puntini: vale il pezzo più lungo, se basta a riconoscere il punto.
  const piece = q.split(/\s*(?:\[?\.{3}\]?|\[?…\]?)\s*/).sort((x, y) => y.length - x.length)[0]!;
  return piece !== q && piece.length >= 20 ? look(piece) : null;
}
/** Due domande uguali restano uguali anche con maiuscole, accenti e punteggiatura diversi. */
export const twinKey = (d: { kind?: string; prompt: string; answer?: string; extra?: { text?: string } | undefined }): string => fold(d.kind === 'cloze' && d.extra?.text ? filled(d.extra.text) : d.kind === 'cloze' && d.answer ? d.answer : d.prompt).replace(/[^\p{L}\p{N}]+/gu, '');
/** Una domanda che contiene la propria risposta non allena la memoria. */
export function leaks(d: Draft): boolean {
  if (d.kind !== 'short' && d.kind !== 'choice') return false;
  const words = (s: string) => ` ${fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `, a = words(d.answer);
  return a.length > 5 && !(d.extra?.wrong ?? []).some((w) => words(d.prompt).includes(words(w))) && words(d.prompt).includes(a);
}
