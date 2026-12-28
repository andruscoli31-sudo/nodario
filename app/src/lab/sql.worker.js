// SQL: un archivio nuovo e vuoto a ogni esecuzione, tutto in memoria.
let boot;
const start = (files) => (boot ??= (async () => {
  const url = URL.createObjectURL(new Blob([files.js], { type: 'text/javascript' })), m = await import(url);
  self.fetch = async () => new Response(files.wasm, { headers: { 'content-type': 'application/wasm' } });
  console.warn = console.error = console.log = () => {};
  return (m.default ?? m.t)({ wasmBinary: files.wasm, locateFile: () => 'https://nodario.invalid/sqlite3.wasm', print: () => {}, printErr: () => {} });
})());
const cell = (v) => (v === null ? null : v instanceof Uint8Array ? `[${v.length} byte]` : short(v, 300));
/** Divide in istruzioni con le regole di SQLite: un punto e virgola dentro un testo non conta. */
function* split(sq, code) {
  let from = 0;
  for (let i = code.indexOf(';'); i >= 0; i = code.indexOf(';', i + 1)) { const s = code.slice(from, i + 1); if (sq.capi.sqlite3_complete(s)) { yield [s, from]; from = i + 1; } }
  if (code.slice(from).trim()) yield [code.slice(from), from];
}
const bare = (s) => s.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/;/g, '').trim();
onmessage = async ({ data: { id, code, setup, files, dump } }) => {
  let sq; try { sq = await start(files); } catch (e) { postMessage({ broken: String(e) }); return; }
  const t0 = begin(id), db = new sq.oo1.DB(':memory:'), tables = []; let line, part = 'setup';
  try {
    if (setup) db.exec(setup);
    part = 'code';
    for (const [s, at] of split(sq, code)) {
      if (!bare(s)) continue;
      line = code.slice(0, at + s.search(/\S/)).split('\n').length;
      const st = db.prepare(s);
      try {
        const cols = st.columnCount ? st.getColumnNames() : []; const rows = []; let more = 0;
        while (st.step()) { if (rows.length < 200) rows.push(cols.map((_, i) => cell(st.get(i)))); else if (++more > 100000) break; }
        if (cols.length) { tables.push({ cols, rows, more }); if (tables.length > 20) tables.shift(); }
      } finally { st.finalize(); }
    }
    // Come restano le tabelle, per giudicare chi le modifica: ogni riga in ordine, qualunque sia quello in cui è entrata.
    const state = dump ? short(JSON.stringify(db.selectArrays("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by lower(name)").map(([n]) => [n.toLowerCase(), db.selectArrays(`select * from "${n.replaceAll('"', '""')}" limit 5000`).map((r) => JSON.stringify(r.map(cell))).sort()])), 200000) : undefined;
    finish(t0, { tables, state });
  } catch (e) { finish(t0, { tables, error: short(String(e.message ?? e).replace(/^sqlite3?[\w ]*result code \d+: |^SQLITE_\w+: |^sqlite3 result code \d+: /i, '')), line: part === 'code' ? line : undefined }); }
  finally { db.close(); }
};
