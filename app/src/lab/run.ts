import { sha256, type Lang, type Test } from '@nodario/core';
import asmUrl from 'pyodide/pyodide.asm.mjs?url';
import wasmUrl from 'pyodide/pyodide.asm.wasm?url';
import loaderUrl from 'pyodide/pyodide.mjs?url';
import lockUrl from 'pyodide/pyodide-lock.json?url';
import stdUrl from 'pyodide/python_stdlib.zip?url';
import sqlWasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { app } from '../app';
import box from './box.html?raw';
import { parse } from 'acorn';
import common from './common.worker.js?raw';
import js from './js.worker.js?raw';
import py from './py.worker.js?raw';
import sql from './sql.worker.js?raw';

/**
 * Esegue il codice della persona chiuso in un riquadro senza origine: non vede note, archivio, chiavi e rete.
 * Ciò che torna indietro è un dato: si mostra come testo, mai come comando.
 */
export interface Table { cols: string[]; rows: (string | null)[][]; more: number }
export interface TestOut { ok: boolean; got: string; error?: string; printed?: string }
/** `error` è il messaggio del linguaggio, oppure uno dei nostri: TIMEOUT, STOPPED, ENGINE, NO_INPUT, NO_LIB:<nome>. */
export interface Out { out: string; value?: string; error?: string; line?: number; ms: number; cut: boolean; tests: TestOut[]; tables: Table[]; /** SQL, se chiesto: come restano le tabelle. */ state?: string }
export interface Job { lang: Lang; code: string; dump?: boolean; setup?: string; input?: string; tests?: Test[] }
type Msg = { id?: number; start?: true; out?: string; broken?: string; done?: Partial<Out> & { dead?: boolean } };

const SRC: Record<Lang, string> = { javascript: `${common}\n${js}`, sql: `${common}\n${sql}`, python: `${common}\n${py}` };
const LIMIT = 10_000, BOOT = 90_000;
// Il nome del file cambia a ogni versione della libreria.
const SQLJS = Object.values(import.meta.glob('../../../node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3-bundler-friendly-*.mjs', { query: '?url', import: 'default', eager: true }))[0] as string;
const bytes = async (url: string): Promise<ArrayBuffer> => { const r = await fetch(url); if (!r.ok) throw new Error('ENGINE'); return r.arrayBuffer(); };
async function engine(lang: Lang): Promise<Record<string, ArrayBuffer>> {
  if (lang === 'sql') { const [j, w] = await Promise.all([bytes(SQLJS), bytes(sqlWasmUrl)]); return { js: j, wasm: w }; }
  if (lang === 'python') { const names = ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'pyodide.mjs', 'pyodide-lock.json', 'python_stdlib.zip'], got = await Promise.all([asmUrl, wasmUrl, loaderUrl, lockUrl, stdUrl].map(bytes)); return Object.fromEntries(names.map((n, i) => [n, got[i]!])); }
  return {};
}

let frame: Promise<HTMLIFrameElement> | null = null, turn = 0, id = 0;
/** Per linguaggio: il turno dell'operaio acceso, e se ha già ricevuto i suoi file. */
const alive = new Map<Lang, { turn: number; numpy: boolean }>();
let now: { warm?: true; id: number; lang: Lang; turn: number; out: string; onOut?: (s: string) => void; end: (r: Partial<Out>) => void; timer: ReturnType<typeof setTimeout> } | null = null;
const isText = (x: unknown): x is string => typeof x === 'string';
function hear(lang: Lang, t: number, m: Msg): void {
  if (!now || now.lang !== lang || now.turn !== t || !m || typeof m !== 'object') return;
  const j = now;
  if (m.broken !== undefined) { console.warn('motore', lang, m.broken); alive.delete(lang); j.end({ error: 'ENGINE' }); return; }
  if (m.id !== j.id) return;
  if (m.start) { clearTimeout(j.timer); j.timer = setTimeout(() => halt('TIMEOUT'), LIMIT); }
  if (isText(m.out) && j.out.length < 25_000) { j.out += m.out; j.onOut?.(j.out); }
  if (m.done) {
    const d = m.done; if (d.dead) alive.delete(lang);
    j.end({ value: isText(d.value) ? d.value : undefined, error: isText(d.error) ? d.error : undefined, line: typeof d.line === 'number' ? d.line : undefined, ms: Number(d.ms) || 0, cut: !!d.cut, state: isText(d.state) ? d.state : undefined,
      tests: (Array.isArray(d.tests) ? d.tests : []).map((x) => ({ ok: x.ok === true, got: String(x.got ?? ''), error: x.error ? String(x.error) : undefined, printed: x.printed ? String(x.printed) : undefined })),
      tables: (Array.isArray(d.tables) ? d.tables : []).map((x) => ({ cols: x.cols.map(String), rows: x.rows.map((r) => r.map((c) => (c === null ? null : String(c)))), more: Number(x.more) || 0 })) });
  }
}
const theFrame = () => (frame ??= new Promise((ok) => {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts'); f.title = 'codice'; f.hidden = true; f.srcdoc = box;
  addEventListener('message', (e: MessageEvent<{ ready?: true; lang: Lang; turn: number; msg: Msg }>) => { if (e.source !== f.contentWindow) return; if (e.data?.ready) ok(f); else if (e.data?.msg) hear(e.data.lang, e.data.turn, e.data.msg); });
  document.body.append(f);
}));
const tell = async (m: object) => (await theFrame()).contentWindow!.postMessage(m, '*');
function halt(error: string): void { const j = now; if (!j) return; alive.delete(j.lang); void tell({ do: 'stop', lang: j.lang }); j.end({ error }); }
/** Chi aspetta il suo turno: fermare vale anche per loro. L'accensione di Python invece continua, servirà dopo. */
const queued = new Set<(r: Out) => void>();
export const stop = (): void => { for (const f of queued) f({ out: '', ms: 0, cut: false, tests: [], tables: [], error: 'STOPPED' }); queued.clear(); if (!now?.warm) halt('STOPPED'); };

async function send(lang: Lang, what: { id: number; code?: string } & Record<string, unknown>): Promise<void> {
  // Fermato mentre si accendeva: non deve partire di nascosto.
  const gone = () => now?.id !== what.id;
  let a = alive.get(lang);
  const extra: { files?: Record<string, ArrayBuffer>; extra?: object } = {}, code = what.code ?? '';
  if (!a || lang === 'javascript') { a = { turn: ++turn, numpy: false }; extra.files = await engine(lang); if (gone()) return; alive.set(lang, a); await tell({ do: 'start', lang, turn: a.turn, src: SRC[lang] }); }
  if (lang === 'python' && !a.numpy && wantsNumpy(code)) { const w = await numpy(false); if (w) { extra.extra = { names: ['numpy'], files: { [w.name]: w.bytes } }; a.numpy = true; } }
  if (gone()) return;
  now!.turn = a.turn;
  await tell({ do: 'post', lang, msg: { ...what, ...extra } });
}
let line: Promise<unknown> = Promise.resolve();
/** Il motore non dice dove si trova un errore di sintassi: la riga si cerca rileggendo il codice. */
function wrongLine(code: string): number | undefined {
  try { parse(code, { ecmaVersion: 'latest', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true }); return undefined; } catch (e) { return (e as { loc?: { line: number } }).loc?.line; }
}
/** Una cosa alla volta: chi arriva dopo aspetta. */
export function run(j: Job, onOut?: (s: string) => void): Promise<Out> {
  let gone = false, wait: (r: Out) => void = () => {};
  const stopped = new Promise<Out>((ok) => { wait = (r) => { gone = true; ok(r); }; });
  queued.add(wait);
  const p = line.then(() => new Promise<Out>((ok) => {
    queued.delete(wait); if (gone) { ok({ out: '', ms: 0, cut: false, tests: [], tables: [], error: 'STOPPED' }); return; }
    const me = ++id;
    const mine = { id: me, lang: j.lang, turn: 0, out: '', onOut, timer: setTimeout(() => halt('ENGINE'), BOOT), end: (r: Partial<Out>) => { if (now !== mine) return; clearTimeout(mine.timer); now = null; ok({ ms: 0, cut: false, tests: [], tables: [], ...r, line: r.line ?? (j.lang === 'javascript' && r.error?.startsWith('SyntaxError') ? wrongLine(j.code) : undefined), out: mine.out }); } };
    now = mine;
    send(j.lang, { id: me, code: j.code, setup: j.setup, input: j.input, tests: j.tests, dump: j.dump }).catch((e: Error) => { console.warn('motore', e.message); alive.delete(j.lang); mine.end({ error: 'ENGINE' }); });
  }));
  line = p;
  return Promise.race([p, stopped]);
}
/** Accende Python prima che serva: la prima volta impiega un paio di secondi. */
export function warm(lang: Lang): void { if (lang !== 'python' || alive.has(lang) || now) return; line = line.then(() => (alive.has(lang) ? undefined : new Promise<void>((ok) => { const me = ++id, mine = { warm: true as const, id: me, lang, turn: 0, out: '', timer: setTimeout(() => halt('ENGINE'), BOOT), end: () => { if (now !== mine) return; clearTimeout(mine.timer); now = null; ok(); } }; now = mine; send(lang, { id: me, warm: true }).catch(() => { alive.delete(lang); mine.end(); }); }))); }
export const isWarm = (lang: Lang): boolean => lang !== 'python' || alive.has(lang);

// ---------- NumPy: non sta nell'app, si scarica una volta sola e solo se la persona dice di sì
const STORE = 'nodario-laboratorio';
export const wantsNumpy = (code: string): boolean => /^[ \t]*(?:import|from)[ \t]+(?:[\w.]+[ \t]*,[ \t]*)*numpy\b/m.test(code);
/** Con `get` lo scarica, altrimenti torna solo se c'è già. */
export async function numpy(get: boolean): Promise<{ name: string; bytes: ArrayBuffer } | null> {
  const lock = JSON.parse(new TextDecoder().decode(await bytes(lockUrl))) as { info: { version: string }; packages: Record<string, { file_name: string; sha256: string }> }, p = lock.packages.numpy!, key = `/lab/${p.file_name}`, cache = await caches.open(STORE);
  const old = await cache.match(key); if (old) return { name: p.file_name, bytes: await old.arrayBuffer() };
  if (!get) return null;
  const r = await app.p.fetch(`https://cdn.jsdelivr.net/pyodide/v${lock.info.version}/full/${p.file_name}`, { timeout: 180_000 });
  if (r.status !== 200 || (await sha256(r.bytes)) !== p.sha256) throw new Error('NUMPY');
  for (const k of await cache.keys()) await cache.delete(k);
  await cache.put(key, new Response(new Blob([r.bytes as BlobPart])));
  return { name: p.file_name, bytes: r.bytes.slice().buffer as ArrayBuffer };
}
