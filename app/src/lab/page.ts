import { parse, type Node } from 'acorn';

/**
 * Prepara una pagina HTML scritta dalla persona o da un'AI per girare chiusa: niente rete, niente archivio, niente app.
 * La pagina non si cambia: le si mette davanti ciò che la tiene ferma, e i suoi cicli imparano a fermarsi se non finiscono.
 */
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";
export const STORE_MAX = 100_000;

const LOOPS = new Set(['WhileStatement', 'DoWhileStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement']);
/** Aggiunge un controllo a ogni ciclo. Se il codice non si legge resta com'è: l'errore lo dirà il browser. */
export function guardLoops(code: string, type: 'script' | 'module' = 'script'): string {
  let tree: Node;
  try { tree = parse(code, { ecmaVersion: 'latest', sourceType: type, allowReturnOutsideFunction: true, allowHashBang: true }); } catch { return code; }
  const cuts: [number, string][] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) { for (const x of n) walk(x); return; }
    if (!n || typeof n !== 'object' || typeof (n as Node).type !== 'string') return;
    if (LOOPS.has((n as Node).type)) { const b = (n as unknown as { body: Node }).body; if (b.type === 'BlockStatement') cuts.push([b.start + 1, '__passo();']); else cuts.push([b.start, '{__passo();'], [b.end, '}']); }
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v);
  };
  walk(tree);
  // Dal fondo, così le posizioni prima restano valide; a parità di posto si chiude prima di aprire.
  return cuts.map((c, i) => ({ c, i })).sort((a, b) => b.c[0] - a.c[0] || b.i - a.i).reduce((s, { c: [at, x] }) => s.slice(0, at) + x + s.slice(at), code);
}
const PRELUDE = `(() => {
  const up = (m) => parent.postMessage({ tool: m }, '*'), say = (x) => String(x && x.message || x).slice(0, 300);
  if (window.androidBridge) { up({ error: 'BRIDGE' }); document.documentElement.innerHTML = ''; throw new Error('chiuso'); }
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) { try { Object.defineProperty(window, k, { value: undefined }); } catch {} }
  let n = 0, t0 = 0;
  window.__passo = () => { if (++n & 1023) return; const t = performance.now(); if (!t0) { t0 = t; setTimeout(() => { t0 = 0; }); } else if (t - t0 > 3000) { t0 = 0; throw new Error('LOOP'); } };
  addEventListener('error', (e) => { up({ error: say(e.error || e.message), line: e.lineno }); });
  addEventListener('unhandledrejection', (e) => { up({ error: say(e.reason) }); });
  const make = (data, keep) => { let timer; const save = () => { if (!keep) return; clearTimeout(timer); timer = setTimeout(() => up({ store: JSON.stringify(data) }), 150); };
    const api = { getItem: (k) => Object.hasOwn(data, k) ? data[k] : null, setItem: (k, v) => { data[k] = String(v); save(); }, removeItem: (k) => { delete data[k]; save(); }, clear: () => { for (const k in data) delete data[k]; save(); }, key: (i) => Object.keys(data)[i] ?? null };
    return new Proxy(api, { get: (o, k) => k === 'length' ? Object.keys(data).length : k in o ? o[k] : data[k], set: (o, k, v) => { o.setItem(k, v); return true; }, deleteProperty: (o, k) => { o.removeItem(k); return true; }, has: (o, k) => k in o || k in data, ownKeys: () => Object.keys(data), getOwnPropertyDescriptor: (o, k) => k in data ? { value: data[k], enumerable: true, configurable: true, writable: true } : undefined }); };
  Object.defineProperty(window, 'localStorage', { value: make(__DATI__, true) }); Object.defineProperty(window, 'sessionStorage', { value: make({}, false) });
  window.alert = (x) => up({ alert: String(x).slice(0, 200) }); window.confirm = () => true; window.prompt = () => null; window.open = () => null;
  addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a && !(a.getAttribute('href') || '').startsWith('#')) e.preventDefault(); }, true);
  addEventListener('submit', (e) => e.preventDefault(), true);
})();`;
const NAMES = ['ground', 'surface', 'ink', 'muted', 'hair'] as const;
export interface Look { line: string; on: string; dark: boolean; vars: Record<string, string> }
export function look(line: string, on: string): Look { const s = getComputedStyle(document.documentElement); return { line, on, dark: document.documentElement.dataset.theme === 'dark', vars: Object.fromEntries(NAMES.map((n) => [n, s.getPropertyValue(`--${n}`).trim()])) }; }
export function pageDoc(html: string, o: { data: Record<string, string>; look: Look }): string {
  const { vars, line, on, dark } = o.look, json = JSON.stringify(o.data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  const css = `:root{${Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(';')};--line:${line};--on:${on};--good:${dark ? '#7ddba9' : '#00703f'};--bad:${dark ? '#ff8f8a' : '#b8201c'};color-scheme:${dark ? 'dark' : 'light'}}*{box-sizing:border-box}body{margin:0;padding:16px;background:var(--ground);color:var(--ink);font:400 17px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}button,input,select,textarea{font:inherit}`;
  const body = html.replace(/^\s*<!doctype[^>]*>/i, '').replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script\s*>)/gi, (all, open: string, attrs: string, code: string, end: string) => {
    if (/\bsrc\s*=/i.test(attrs) || !code.trim()) return all;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    return !type || type === 'module' || /javascript/.test(type) ? open + guardLoops(code, type === 'module' ? 'module' : 'script') + end : all;
  });
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><script>${PRELUDE.replace('__DATI__', () => json)}</script>${body}`;
}
