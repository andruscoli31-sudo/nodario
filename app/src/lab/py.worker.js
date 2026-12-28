// Python: si accende una volta e resta caldo; ogni esecuzione ha i suoi nomi, nuovi.
let boot, dead = false;
const DRIVER = `
import ast, sys, io, builtins, math, traceback
from pyodide.code import eval_code_async

def _same(a, b, n=0):
    if type(a).__module__ == 'numpy' and hasattr(a, 'tolist'): a = a.tolist()
    if type(b).__module__ == 'numpy' and hasattr(b, 'tolist'): b = b.tolist()
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b or (isinstance(a, float) or isinstance(b, float)) and (math.isclose(a, b, rel_tol=1e-6, abs_tol=1e-9) or a != a and b != b)
    if n < 50 and type(a) is type(b) and isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(_same(x, y, n + 1) for x, y in zip(a, b))
    if n < 50 and isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(a[k], b[k], n + 1) for k in a)
    try: return bool(a == b)
    except Exception: return False

def _short(x, n=400):
    try: s = x if isinstance(x, str) else repr(x)
    except Exception as e: s = '<' + type(x).__name__ + '>'
    return s if len(s) <= n else s[:n] + '…'

def _say(e):
    if isinstance(e, EOFError) and str(e) == 'NO_INPUT': return 'NO_INPUT', None
    if isinstance(e, ModuleNotFoundError) and e.name: return 'NO_LIB:' + e.name.split('.')[0], None
    line = None
    if isinstance(e, SyntaxError) and e.filename == '<codice>': line = e.lineno
    else:
        for f in traceback.extract_tb(e.__traceback__):
            if f.filename == '<codice>': line = f.lineno
    text = (e.msg if isinstance(e, SyntaxError) and e.msg else str(e)).split('\\n')[0]
    return _short(type(e).__name__ + (': ' + text if text else ''), 400), line

# I moduli più usati tornano com'erano: chi scrive \`math.pi = 3\` lo cambia solo per quella esecuzione.
_KEEP = {'math', 'random', 'json', 're', 'string', 'collections', 'itertools', 'functools', 'datetime', 'statistics', 'os', 'time', 'copy', 'operator', 'heapq', 'bisect'}
_snap, _import = {}, builtins.__import__
def _imp(name, *a, **k):
    m = _import(name, *a, **k); top = name.split('.')[0]
    if top in _KEEP and top not in _snap: _snap[top] = dict(vars(sys.modules[top]))
    return m
for _n in ('math', 're', 'os', 'collections', 'functools', 'operator', 'copy', 'json'):
    if _n in sys.modules: _snap[_n] = dict(vars(sys.modules[_n]))
builtins.__import__ = _imp; _snap['builtins'] = dict(vars(builtins))
import os as _os, shutil as _sh
_home = _os.getcwd(); _files = set(_os.listdir(_home)); _limit = sys.getrecursionlimit()
def _clean():
    vars(builtins).update(_snap['builtins'])
    for n, d in _snap.items():
        v = vars(sys.modules[n])
        for k in [k for k in v if k not in d]: del v[k]
        v.update(d)
    sys.setrecursionlimit(_limit); _os.chdir(_home)
    for f in set(_os.listdir(_home)) - _files:
        if _os.path.isdir(f): _sh.rmtree(f, ignore_errors=True)
        else: _os.remove(f)

async def _nodario(code, setup, given, tests, mute):
    ns = {'__name__': '__main__', '__builtins__': builtins}
    lines = io.StringIO(given)
    def ask(prompt=''):
        s = lines.readline()
        if not s: raise EOFError('NO_INPUT')
        print(str(prompt) + s.rstrip('\\n')); return s.rstrip('\\n')
    old = builtins.input, sys.stdin; builtins.input = ask; sys.stdin = lines
    r = {'value': None, 'error': None, 'line': None, 'tests': []}
    try:
        try:
            if setup: await eval_code_async(setup, globals=ns, filename='<preparazione>')
            v = await eval_code_async(code, globals=ns, filename='<codice>')
            if v is not None: r['value'] = _short(repr(v), 4000)
        except BaseException as e:
            if isinstance(e, SystemExit): pass
            else: r['error'], r['line'] = _say(e); return r
        for run, want in tests:
            t = {'ok': False, 'got': '', 'error': None, 'printed': ''}
            mute(True)
            try:
                got = eval(compile(run.strip(), '<prova>', 'eval'), ns)
                if hasattr(got, '__await__'): got = await got
                try: exp = eval(compile(want.strip(), '<prova>', 'eval'), ns)
                except Exception: exp = want
                t['ok'] = _same(got, exp) or exp is want and _short(got) == want
                t['got'] = _short(repr(got))
                if got is None and not t['ok']:
                    sys.stdout.flush(); t['printed'] = mute(False)
            except BaseException as e: t['error'] = _say(e)[0]
            mute(False); r['tests'].append(t)
        return r
    finally:
        builtins.input, sys.stdin = old
        try: sys.stdout.flush(); sys.stderr.flush()
        except Exception: pass
        _clean()
`;
const start = (files) => (boot ??= (async () => {
  const url = (n) => URL.createObjectURL(new Blob([files[n]], { type: 'text/javascript' }));
  self.fetch = async (u) => { const n = String(u?.url ?? u).split('/').pop(); if (!files[n]) throw new TypeError('Failed to fetch'); return new Response(files[n], { headers: { 'content-type': n.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }); };
  const asm = await import(url('pyodide.asm.mjs')), m = await import(url('pyodide.mjs'));
  const py = await m.loadPyodide({ createPyodideModule: asm.default, indexURL: 'https://nodario.invalid/py/', lockFileContents: new TextDecoder().decode(files['pyodide-lock.json']), stdout: () => {}, stderr: () => {} });
  const dec = new TextDecoder(), put = { write: (b) => { write(dec.decode(b, { stream: true })); return b.length; }, isatty: false };
  py.setStdout(put); py.setStderr(put); py.runPython(DRIVER);
  return { py, files, run: py.globals.get('_nodario') };
})());
onmessage = async ({ data: { id, files, extra, warm, code, setup, input, tests } }) => {
  let k; try { k = await start(files); if (extra) { Object.assign(k.files, extra.files); await k.py.loadPackage(extra.names, { messageCallback: () => {}, errorCallback: () => {} }); } } catch (e) { postMessage({ broken: String(e) }); return; }
  if (warm) { postMessage({ id, done: { ms: 0 } }); return; }
  const t0 = begin(id);
  try {
    const list = k.py.toPy((tests ?? []).map((t) => [t.run, t.want])), mute = (on) => { const s = outAside; outMute = on; outAside = ''; return short(s.trim(), 100); };
    const p = await k.run(code, setup ?? '', input ?? '', list, mute), r = p.toJs({ dict_converter: Object.fromEntries }); p.destroy(); list.destroy();
    // print con end='' non svuota da solo.
    outMute = false; finish(t0, { value: r.value ?? undefined, error: r.error ?? undefined, line: r.line ?? undefined, tests: r.tests });
  } catch (e) { dead = true; finish(t0, { error: short(e?.message ?? e).split('\n').filter(Boolean).at(-1), dead }); }
};
