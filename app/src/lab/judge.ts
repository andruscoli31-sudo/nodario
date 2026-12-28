import { codeScore, readExtra, unfence, type Asked, type Lang } from '@nodario/core';
import { run, type Out, type Table } from './run';

/** Il giudizio di una domanda di codice: le sue prove, oppure il confronto con ciò che fa la soluzione. */
export interface Verdict { score: 0 | 0.5 | 1; lines: { name: string; want: string; got: string; ok: boolean; error?: string; printed?: string }[]; run: Out; /** Il motore non è partito: giudica la persona. */ broken: boolean }
const cells = (t: Table | undefined, sorted: boolean) => { const l = (t?.rows ?? []).map((r) => JSON.stringify(r.map((c) => (c !== null && c !== '' && Number.isFinite(Number(c)) ? String(Number(Number(c).toPrecision(9))) : c)))); return JSON.stringify([t?.more ?? 0, t?.cols.length ?? 0, sorted ? l : l.sort()]); };
const said = (o: Out) => [o.out, o.value].filter(Boolean).join('\n').split('\n').map((x) => x.trimEnd()).join('\n').trim();
const few = (t: Table | undefined) => (t ? `${t.rows.length + t.more} × ${t.cols.length}` : '');
export async function judge(q: Pick<Asked, 'answer' | 'extra'>, code: string, onOut?: (s: string) => void): Promise<Verdict> {
  const e = readExtra(q.extra), lang = e.lang as Lang, base = { lang, setup: e.setup, dump: lang === 'sql' };
  const mine = await run({ ...base, code, tests: e.tests }, onOut), broken = mine.error === 'ENGINE' || mine.error === 'STOPPED';
  if (broken || mine.error) return { score: 0, lines: [], run: mine, broken };
  if (e.tests) { const lines = e.tests.map((t, i) => ({ name: t.run, want: t.want, ...(mine.tests[i] ?? { ok: false, got: '' }) })); return { score: codeScore(lines.map((x) => x.ok)), lines, run: mine, broken: false }; }
  const right = await run({ ...base, code: unfence(q.answer) });
  // Se la soluzione stessa non gira non c'è con che cosa confrontare.
  if (right.error) return { score: 0, lines: [], run: mine, broken: true };
  if (lang === 'sql') { // Conta solo l'ordine chiesto alla fine, non quello dentro parentesi. Chi modifica le tabelle si giudica da come le lascia.
    let text = unfence(q.answer).replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, ' '); for (let was = ''; was !== text;) { was = text; text = text.replace(/\([^()]*\)/g, ' '); }
    const sorted = /\border\s+by\b/i.test(text), a = mine.tables.at(-1), b = right.tables.at(-1), ok = (!b || cells(a, sorted) === cells(b, sorted)) && mine.state === right.state; return { score: ok ? 1 : 0, lines: [{ name: '', want: few(b), got: few(a), ok }], run: mine, broken: false }; }
  const a = said(mine), b = said(right); if (!b) return { score: 0, lines: [], run: mine, broken: true };
  return { score: a === b ? 1 : 0, lines: [{ name: '', want: b.slice(0, 400), got: a.slice(0, 400), ok: a === b }], run: mine, broken: false };
}
/** Una domanda proposta è affidabile solo se la sua soluzione supera le sue prove. */
export async function sound(q: Pick<Asked, 'answer' | 'extra'>): Promise<boolean | null> { const v = await judge(q, unfence(q.answer)); return v.broken && (v.run.error === 'ENGINE' || v.run.error === 'STOPPED') ? null : v.score === 1; }
