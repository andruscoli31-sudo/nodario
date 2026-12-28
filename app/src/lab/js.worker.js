/* oxlint-disable no-eval -- eseguire il codice della persona è il suo mestiere, chiuso nel riquadro senza origine */
// JavaScript: un operaio nuovo a ogni esecuzione, così nulla resta da quella di prima.
const real = { set: self.setTimeout.bind(self), clear: self.clearTimeout.bind(self) };
const show = (v, depth = 0, seen = []) => {
  if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
  if (typeof v === 'bigint') return `${v}n`;
  if (typeof v === 'function') return `[Function ${v.name || 'anonima'}]`;
  if (typeof v === 'symbol') return v.toString();
  if (Object.is(v, -0)) return '-0';
  if (v === null || typeof v !== 'object') return String(v);
  if (seen.includes(v)) return '[Circular]';
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (v instanceof Date || v instanceof RegExp) return v instanceof Date && !isNaN(v) ? v.toISOString() : String(v);
  if (v instanceof Promise) return 'Promise {}';
  const next = [...seen, v], in_ = (x) => show(x, depth + 1, next);
  if (depth > 5) return Array.isArray(v) ? '[Array]' : '[Object]';
  if (Array.isArray(v) || ArrayBuffer.isView(v)) { const l = Array.from(v.length === undefined ? [] : v).slice(0, 200).map(in_); if (v.length > 200) l.push('…'); return `[${l.join(', ')}]`; }
  if (v instanceof Map) return `Map(${v.size}) {${[...v].slice(0, 200).map(([k, x]) => `${in_(k)} => ${in_(x)}`).join(', ')}}`;
  if (v instanceof Set) return `Set(${v.size}) {${[...v].slice(0, 200).map(in_).join(', ')}}`;
  const name = Object.getPrototypeOf(v)?.constructor?.name, l = Object.entries(v).slice(0, 200).map(([k, x]) => `${/^[\w$]+$/.test(k) ? k : JSON.stringify(k)}: ${in_(x)}`);
  return `${name && name !== 'Object' ? name + ' ' : ''}{${l.length ? ` ${l.join(', ')} ` : ''}}`;
};
const same = (a, b, n = 0) => {
  if (Object.is(a, b) || (a === 0 && b === 0)) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b), 1e-3);
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || n > 50 || Array.isArray(a) !== Array.isArray(b)) return false;
  if (a instanceof Date && b instanceof Date) return +a === +b;
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && same(v, b.get(k), n + 1));
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((x) => b.has(x) || [...b].some((y) => same(x, y, n + 1)));
  const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && same(a[x], b[x], n + 1));
};
const said = (e) => (e instanceof Error ? `${e.name}: ${e.message}` : show(e, 1));
const lineOf = (e) => { const m = /codice\.js:(\d+)/.exec(String(e?.stack ?? '')); return m ? Number(m[1]) : undefined; };
onmessage = async ({ data: { id, code, setup, input, tests } }) => {
  const t0 = begin(id), lines = input ? input.split('\n') : [], timers = new Map(); let late = null, wake = () => {}, n = 0;
  const log = (...a) => write((typeof a[0] === 'string' && /%[sdifoO]/.test(a[0]) && a.length > 1 ? [a.shift().replace(/%[sdifoO]/g, (m) => (a.length ? show(a.shift()) : m)), ...a.map((x) => show(x))] : a.map((x) => show(x))).join(' ') + '\n');
  for (const k of ['log', 'info', 'debug', 'warn', 'error']) console[k] = log;
  console.table = log; console.dir = log; console.assert = (ok, ...a) => { if (!ok) log('Assertion failed:', ...a); }; console.clear = () => {};
  self.alert = (x) => log(x); self.confirm = () => true;
  self.prompt = (q) => { if (!lines.length) throw Object.assign(new Error('NO_INPUT'), { name: 'NO_INPUT' }); const v = lines.shift(); write(`${q ?? ''}${v}\n`); return v; };
  // Si aspetta anche ciò che il codice ha rimandato a più tardi.
  const guard = (f, a) => { try { const r = typeof f === 'function' ? f(...a) : undefined; if (r instanceof Promise) r.catch((e) => { late ??= e; wake(); }); } catch (e) { late ??= e; } };
  self.setTimeout = (f, ms = 0, ...a) => { const k = ++n; timers.set(k, real.set(() => { timers.delete(k); guard(f, a); wake(); }, ms)); return k; };
  self.setInterval = (f, ms = 0, ...a) => { const k = ++n, go = () => { timers.set(k, real.set(() => { if (!timers.has(k)) return; go(); guard(f, a); wake(); }, Math.max(ms, 4))); }; go(); return k; };
  self.clearTimeout = self.clearInterval = (k) => { real.clear(timers.get(k)); timers.delete(k); wake(); };
  self.requestAnimationFrame = (f) => self.setTimeout(() => f(performance.now()), 16);
  self.addEventListener('unhandledrejection', (e) => { e.preventDefault(); late ??= e.reason; wake(); });
  const head = 'function __nodario(x){return eval(x)}', tail = '\n//# sourceURL=codice.js'; let look, value;
  try {
    if (setup) (0, eval)(setup);
    try { value = (0, eval)(`${head}${code}${tail}`); look = self.__nodario ?? ((x) => (0, eval)(x)); }
    catch (e) {
      // `await` fuori da una funzione: si rifà tutto dentro una funzione che lo permette.
      if (!(e instanceof SyntaxError) || !/\bawait\b/.test(code)) throw e;
      const F = (async () => {}).constructor; await new F('__back', `${head};__back(__nodario);${code}${tail}`)((f) => { look = f; });
    }
    if (value instanceof Promise) value = await value;
    while (timers.size && !late) await new Promise((ok) => { wake = ok; });
    await new Promise((ok) => real.set(ok, 0));
    if (late) throw late;
  } catch (e) { const x = e ?? new Error('undefined'); finish(t0, { error: x.name === 'NO_INPUT' ? 'NO_INPUT' : short(said(x)), line: lineOf(x) }); return; }
  const out = [];
  for (const { run, want } of tests ?? []) {
    outMute = true; outAside = '';
    let got, error, ok = false, exp;
    try { got = await look(`(${run})`); } catch (e) { error = short(said(e)); }
    try { exp = (0, eval)(`(${want})`); } catch { try { exp = await look(`(${want})`); } catch { exp = want; } }
    if (!error) ok = same(got, exp) || (typeof exp === 'string' && exp === want && show(got) === want);
    out.push({ ok, got: error ? '' : short(show(got, 1)), error, printed: !ok && got === undefined && !error ? short(outAside.trim(), 100) : '' });
  }
  outMute = false;
  finish(t0, { value: value === undefined || typeof value === 'function' || (typeof value === 'string' && /^use strict$/.test(value)) ? undefined : short(show(value, 1), 4000), tests: out });
};
