import { Decompress } from 'fzstd';
import type { Archive } from './archive.ts';
import { readZip, type FileStore, type Progress, type Source } from './backup.ts';
import { reblock } from './blocks.ts';
import { uuid } from './ids.ts';
import { base, decodeText, ImportError, imports, MIME, whole, type ImportRecord } from './import.ts';
import { compose, KINDS, kindOf, readExtra, type Draft, type Kind } from './kinds.ts';
import { SqliteFile } from './sqlitefile.ts';
import type { Actor, Change } from './store.ts';
import type { Question, Vote } from './study.ts';
import { groupBy } from './text.ts';

/** Una domanda pronta da portare dentro. `twin`: in archivio ce n'è già una uguale. */
export interface CardItem extends Draft { deck: string; votes: { rating: Vote; at: number }[]; twin: boolean }
export interface CardPlan { items: CardItem[]; decks: { name: string; count: number }[]; images: number; sounds: number; skipped: number; votes: number }
export interface CardImport { plan: CardPlan; media: Map<string, () => Promise<Uint8Array>> }
const PACK = /\.(apkg|colpkg)$/i, TABLE = /\.(csv|tsv|txt)$/i, IMG = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const MAX_CARDS = 20_000, MAX_DB = 250 * 2 ** 20, MAX_IMAGE = 30 * 2 ** 20, MAX_TABLE = 30 * 2 ** 20, MAX_LIST = 20 * 2 ** 20, HISTORY = 12;

// ---------- dall'HTML delle carte al testo formattato
const NAMED: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", hellip: '…', ndash: '–', mdash: '—', rarr: '→', larr: '←', times: '×', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', deg: '°', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', Egrave: 'È' };
const point = (n: number) => { try { return String.fromCodePoint(n); } catch { return ''; } };
const entities = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h: string, d: string, n: string) => (h ? point(parseInt(h, 16)) : d ? point(Number(d)) : NAMED[n] ?? m));
/** Asterischi e simili scritti a mano nelle carte sono testo: senza una barra davanti diventerebbero formattazione. */
const shield = (s: string) => s.replace(/[*`\\]|__|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|~~|\[\[/gu, (m) => [...m].map((c) => '\\' + c).join(''));
/** Divide l'HTML in testo ed etichette in una sola passata: un file scritto male, o apposta, non può rallentarla. */
function* pieces(html: string): Generator<{ text: string } | { tag: string; shut: boolean; all: string }> {
  let from = 0, i = 0;
  for (;;) {
    i = html.indexOf('<', i);
    if (i < 0) break;
    const note = html.startsWith('<!--', i), end = note ? html.indexOf('-->', i + 4) : /[a-z/]/i.test(html[i + 1] ?? '') ? html.indexOf('>', i) : -2;
    if (end === -1) break;
    if (end === -2) { i++; continue; }
    if (i > from) yield { text: html.slice(from, i) };
    if (!note) { const all = html.slice(i, end + 1), m = /^<(\/?)([a-z][a-z0-9]*)/i.exec(all); if (m) yield { tag: m[2]!.toLowerCase(), shut: !!m[1], all }; }
    from = i = end + (note ? 3 : 1);
  }
  if (from < html.length) yield { text: html.slice(from) };
}
export function htmlToMarkdown(html: string): string {
  const keep: string[] = [], hold = (x: string) => `\ufdd1${keep.push(x) - 1}\ufdd2`;
  let s = '', inside = '', code = '';
  const shut = () => {
    if (inside === 'pre') { const c = entities(code).replace(/^\n+/, '').trimEnd(), f = c.includes('```') ? '~~~~' : '```'; if (c) s += hold(`\n${f}\n${c}\n${f}\n`); }
    else if (inside === 'code') { const c = entities(code).trim(); if (c) s += hold(c.includes('`') ? `\`\` ${c} \`\`` : `\`${c}\``); }
    inside = code = '';
  };
  for (const p of pieces(html.replace(/[\ufdd1-\ufdd6]/g, '').replace(/\r\n?/g, '\n'))) {
    if ('text' in p) { if (inside) code += p.text; else s += p.text; continue; }
    const n = p.tag;
    if (inside) { if (p.shut && n === inside) shut(); else if (n === 'br' || (p.shut && n === 'div')) code += '\n'; continue; }
    if (/^(pre|code|style|script)$/.test(n)) { if (!p.shut) inside = n; }
    else if (n === 'img') {
      const m = /[\s"']src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(p.all);
      let src = entities(m?.[1] ?? m?.[2] ?? m?.[3] ?? '');
      try { src = decodeURIComponent(src); } catch { /* resta com'è */ }
      if (src && !/[[\]|\n]/.test(src) && !src.startsWith('data:')) s += hold(`![[${src}]]`);
    } else if (n === 'b' || n === 'strong') s += '\ufdd5';
    else if (n === 'i' || n === 'em') s += '\ufdd6';
    else if (n === 'li') s += p.shut ? '' : `\n${hold('- ')}`;
    else if (/^(br|div|p|ul|ol|tr|h[1-6]|blockquote|table|hr)$/.test(n)) s += '\n';
    else if (n === 'td' || n === 'th') s += ' ';
  }
  shut();
  s = shield(entities(s)).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n');
  // Grassetto e corsivo vuoti, o con gli spazi dalla parte sbagliata, non sarebbero riconosciuti.
  for (const [c, w] of [['\ufdd5', '**'], ['\ufdd6', '*']] as const) s = s.replace(new RegExp(`${c}([^${c}]*)${c}`, 'g'), (_, x: string) => x.split('\n').map((l) => (l.trim() ? l.replace(/^(\s*)(.*?)(\s*)$/, `$1${w}$2${w}$3`) : l)).join('\n')).replaceAll(c, '');
  s = s.replace(/ {2,}/g, ' ').replace(/\ufdd1(\d+)\ufdd2/g, (_, i: string) => keep[Number(i)]!);
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- spazi da riempire
const clozes = (s: string) => [...new Set([...s.matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
/** Di tutti gli spazi numerati ne resta aperto uno: gli altri si leggono, senza il suggerimento. Uno spazio dentro un altro vale come uno solo. */
function only(s: string, n: number): string {
  const stack: { open: string; n: number; text: string; hint: string | null }[] = [{ open: '', n: 0, text: '', hint: null }];
  const add = (x: string) => { const t = stack.at(-1)!; if (t.hint === null) t.text += x; else t.hint += x; };
  let from = 0;
  for (const m of s.matchAll(/\{\{c(\d+)::|\}\}|::/g)) {
    add(s.slice(from, m.index)); from = m.index + m[0].length;
    const t = stack.at(-1)!;
    if (m[1]) stack.push({ open: m[0], n: Number(m[1]), text: '', hint: null });
    else if (stack.length === 1) add(m[0]);
    else if (m[0] === '::') { if (t.hint === null) t.hint = '::'; else t.hint += '::'; }
    else { stack.pop(); add(t.n === n && !stack.some((x) => x.n === n) ? `{{${t.text}}}` : t.text); }
  }
  add(s.slice(from));
  while (stack.length > 1) { const t = stack.pop()!; add(t.open + t.text + (t.hint ?? '')); }
  return stack[0]!.text;
}

type Raw = Omit<CardItem, 'twin'>;
const heard = /\[(?:sound|anki:play):[^[\]]*\]/g, MAX_FIELD = 500_000;
/** Da una carta di Anki alle domande: davanti, dietro, e al contrario se la carta girava nei due versi. */
function fromFields(fields: string[], html: boolean, deck: string, cards: { ord: number; votes: Raw['votes'] }[]): Raw[] {
  // Le immagini da coprire non hanno senso senza la figura; un campo smisurato non è una carta.
  if (fields.some((f) => f.length > MAX_FIELD || f.includes('::image-occlusion:'))) return [];
  const md = fields.map((f) => { const x = f.replace(heard, ''); return html ? htmlToMarkdown(x) : x.trim(); }), where = md.findIndex((x) => clozes(x).length), holes = where < 0 ? [] : clozes(md[where]!);
  if (holes.length) return (cards.length ? cards.map((c) => ({ n: c.ord + 1, votes: c.votes })).filter((c) => holes.includes(c.n)) : holes.map((n) => ({ n, votes: [] as Raw['votes'] }))).map(({ n, votes }) => ({ kind: 'cloze' as const, prompt: '', answer: '', extra: { text: only(md[where]!, n), note: md.filter((x, i) => x && i !== where).join('\n\n') }, deck, votes }));
  const full = md.filter(Boolean), front = full[0] ?? '', back = full.slice(1).join('\n\n');
  if (!front || !back) return [];
  const one = (ord: number) => cards.find((c) => c.ord === ord)?.votes ?? [], out: Raw[] = [{ kind: 'open', prompt: front, answer: back, deck, votes: one(cards.length === 1 ? cards[0]!.ord : 0) }];
  if (cards.length === 2 && cards.some((c) => c.ord === 1)) out.push({ kind: 'open', prompt: full[1]!, answer: [front, ...full.slice(2)].join('\n\n'), deck, votes: one(1) });
  return out;
}

// ---------- mazzi .apkg
/** Il poco di protobuf che serve per l'elenco dei file nei mazzi recenti. */
function fields(b: Uint8Array): { n: number; bytes?: Uint8Array; value?: number }[] {
  const out: { n: number; bytes?: Uint8Array; value?: number }[] = [];
  let p = 0;
  const vi = () => { let n = 0, m = 1; for (;;) { const x = b[p++]; if (x === undefined) throw new Error('DAMAGED'); n += (x & 127) * m; if (x < 128) return n; m *= 128; } };
  while (p < b.length) {
    const k = vi(), n = Math.floor(k / 8), w = k % 8;
    if (w === 0) out.push({ n, value: vi() });
    else if (w === 2) { const l = vi(); out.push({ n, bytes: b.subarray(p, p + l) }); p += l; }
    else if (w === 1 || w === 5) p += w === 1 ? 8 : 4;
    else throw new Error('DAMAGED');
  }
  return out;
}
const zstd = (b: Uint8Array) => b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
/** Quanto diventerebbe grande, se il file lo dichiara: si guarda prima di aprirlo. */
function inflated(b: Uint8Array): number | null {
  const d = b[4]!, single = (d >> 5) & 1, size = [single, 2, 4, 8][d >> 6]!;
  if (!size) return null;
  let n = 0;
  for (let i = size - 1, o = 5 + (single ? 0 : 1) + [0, 1, 2, 4][d & 3]!; i >= 0; i--) n = n * 256 + (b[o + i] ?? 0);
  return size === 2 ? n + 256 : n;
}
/** Molti file non dichiarano quanto diventano grandi: si contano i byte mentre escono, e oltre il limite ci si ferma. */
function unpack(b: Uint8Array, max: number): Uint8Array {
  if (!zstd(b)) { if (b.length > max) throw new ImportError('TOO_BIG'); return b; }
  // Il quinto byte dice anche quanta memoria serve per aprirlo: oltre 128 MB non è un mazzo.
  if ((inflated(b) ?? 0) > max || (!((b[4]! >> 5) & 1) && b[5]! >> 3 > 17)) throw new ImportError('TOO_BIG');
  const out: Uint8Array[] = [];
  let n = 0;
  const d = new Decompress((c) => { n += c.length; if (n > max) throw new ImportError('TOO_BIG'); out.push(c.slice()); });
  for (let i = 0; i < b.length; i += 65_536) d.push(b.subarray(i, i + 65_536), i + 65_536 >= b.length);
  const all = new Uint8Array(n);
  let o = 0;
  for (const c of out) { all.set(c, o); o += c.length; }
  return all;
}
async function pack(src: Source): Promise<{ raw: Raw[]; seen: number; sounds: number; media: CardImport['media'] }> {
  const zip = await readZip(src), db = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].map((n) => zip.get(n)).find(Boolean);
  if (!db) throw new ImportError('DAMAGED');
  if (db.size > MAX_DB) throw new ImportError('TOO_BIG');
  const q = new SqliteFile(unpack(await whole(src, db), MAX_DB)), decks = new Map<number, string>();
  if (q.has('decks')) for (const { id, row } of q.rows('decks')) decks.set(id, String(row[1]).replaceAll('\u001f', '::'));
  if (!decks.size) for (const { row } of q.rows('col')) { const d = row.find((c) => typeof c === 'string' && c.startsWith('{') && c.includes('"dyn"')); if (typeof d === 'string') for (const [k, v] of Object.entries(JSON.parse(d) as Record<string, { name: string }>)) decks.set(Number(k), v.name); }
  // cards: id, nid, did, ord, … odid; revlog: id (quando), cid, usn, ease, …
  const cards = groupBy([...q.rows('cards')].map(({ id, row }) => ({ id, nid: Number(row[1]), did: Number(row[15] || row[2]), ord: Number(row[3]) })), (c) => c.nid), votes = new Map<number, Raw['votes']>();
  for (const { id, row } of q.rows('revlog')) { const r = Number(row[3]); if (r >= 1 && r <= 4) { const l = votes.get(Number(row[1])); const v = { rating: r as Vote, at: id }; if (l) l.push(v); else votes.set(Number(row[1]), [v]); } }
  const raw: Raw[] = [];
  let seen = 0, sounds = 0;
  for (const { id, row } of q.rows('notes')) {
    const own = (cards.get(id) ?? []).sort((a, b) => a.ord - b.ord), flds = String(row[6] ?? '');
    if (!own.length) continue;
    sounds += flds.match(heard)?.length ?? 0;
    const made = fromFields(flds.split('\u001f'), true, decks.get(own[0]!.did) ?? '', own.map((c) => ({ ord: c.ord, votes: (votes.get(c.id) ?? []).sort((a, b) => a.at - b.at).slice(-HISTORY) })));
    seen += Math.max(0, own.length - made.length);
    raw.push(...made);
    if (raw.length > MAX_CARDS) throw new ImportError('TOO_BIG');
  }
  const media: CardImport['media'] = new Map(), list = zip.get('media');
  if (list) {
    if (list.size > MAX_LIST) throw new ImportError('TOO_BIG');
    const b = unpack(await whole(src, list), MAX_LIST), names: [string, string][] = b[0] === 0x7b ? Object.entries(JSON.parse(new TextDecoder().decode(b)) as Record<string, string>)
      : fields(b).filter((f) => f.n === 1 && f.bytes).map((f, i) => { const x = fields(f.bytes!), old = x.find((y) => y.n === 255)?.value; return [String(old ?? i), new TextDecoder().decode(x.find((y) => y.n === 1)?.bytes)]; });
    for (const [k, name] of names) { const e = zip.get(k); if (e && IMG.test(name) && e.size <= MAX_IMAGE) media.set(name.normalize('NFC'), async () => unpack(await whole(src, e), MAX_IMAGE)); }
  }
  return { raw, seen, sounds, media };
}

// ---------- tabelle: CSV, TSV e testo esportato da altre app
export function parseTable(src: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false, i = 0;
  const end = () => { row.push(cell); cell = ''; };
  for (; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) end();
    else if (c === '\n') { end(); rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { end(); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
const SEPS: Record<string, string> = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', colon: ':', space: ' ' };
function guess(src: string): string {
  const score = (sep: string) => { const n = parseTable(src.slice(0, 20_000), sep).slice(0, 40).map((r) => r.length), two = n.filter((x) => x > 1 && x === n[0]).length; return two / Math.max(1, n.length); };
  return ['\t', ';', ',', '|'].map((s) => [s, score(s)] as const).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}
const HEAD: Record<string, string> = { domanda: 'q', risposta: 'a', tipo: 'kind', corso: 'course', argomento: 'topic', dati: 'extra', question: 'q', answer: 'a', front: 'q', back: 'a', fronte: 'q', retro: 'a', term: 'q', definition: 'a', termine: 'q', definizione: 'a', deck: 'deck', mazzo: 'deck', tags: 'tags', tag: 'tags', 问题: 'q', 答案: 'a', 正面: 'q', 背面: 'a' };
function table(text: string): { raw: Raw[]; seen: number; sounds: number } {
  const head = new Map<string, string>();
  let body = text;
  for (let m = /^#([a-z ]+):([^\n]*)(?:\n|$)/i.exec(body); m; m = /^#([a-z ]+):([^\n]*)(?:\n|$)/i.exec(body)) { head.set(m[1]!.toLowerCase(), m[2]!.replace(/\r$/, '')); body = body.slice(m[0].length); }
  const s = head.get('separator'), sep = s ? SEPS[s.trim().toLowerCase()] ?? (s.length === 1 ? s : '\t') : guess(body), rows = parseTable(body, sep);
  const html = head.has('html') ? head.get('html')!.trim() === 'true' : /<br\s*\/?>|<\/?(b|i|div|p|span)\b[^<>]*>|&nbsp;/i.test(body.slice(0, 200_000));
  const col = (n: string) => Number(head.get(`${n} column`) ?? 0) - 1, special = ['guid', 'notetype', 'deck', 'tags'].map(col).filter((x) => x >= 0);
  const names = rows[0]?.map((c) => HEAD[c.trim().toLowerCase()]), titled = !!names?.includes('q') && names.includes('a'), at = (n: string) => (titled ? names!.indexOf(n) : -1);
  const raw: Raw[] = [];
  let seen = 0, sounds = 0;
  for (const r of titled ? rows.slice(1) : rows) {
    if (raw.length > MAX_CARDS) throw new ImportError('TOO_BIG');
    const deck = titled ? (at('deck') >= 0 ? r[at('deck')] : [r[at('course')], r[at('topic')]].filter(Boolean).join('::')) ?? '' : col('deck') >= 0 ? r[col('deck')] ?? '' : head.get('deck') ?? '';
    // Le tabelle scritte da Nodario riportano anche il tipo e i suoi dati: il testo è già il loro, e non si interpreta.
    const kind = r[at('kind')] as Kind, own = at('extra') >= 0 && KINDS.includes(kind) ? { kind, extra: readExtra(r[at('extra')]) } : null;
    const made: Raw[] = own ? [{ ...own, prompt: (r[at('q')] ?? '').trim(), answer: (r[at('a')] ?? '').trim(), deck, votes: [] }] : fromFields(titled ? [r[at('q')] ?? '', r[at('a')] ?? ''] : r.filter((_, i) => !special.includes(i)), html, deck, []);
    if (!own) sounds += r.join(' ').match(heard)?.length ?? 0;
    if (!made.length) seen++;
    raw.push(...made);
  }
  return { raw, seen, sounds };
}

// ---------- anteprima e salvataggio
const key = (q: { prompt: string; answer: string }) => `${q.prompt}\u0000${q.answer}`.replace(/\s+/g, ' ');
/** Legge i file e dice che cosa diventerebbero. L'archivio non viene toccato. */
export async function planCards(a: Archive, files: { name: string; source: Source }[]): Promise<CardImport> {
  const raw: Raw[] = [], media: CardImport['media'] = new Map();
  let skipped = 0, sounds = 0;
  for (const f of files) {
    if (PACK.test(f.name)) {
      let p;
      try { p = await pack(f.source); } catch (e) { throw e instanceof ImportError ? e : new ImportError('DAMAGED'); }
      raw.push(...p.raw); skipped += p.seen; sounds += p.sounds;
      for (const [k, v] of p.media) media.set(k, v);
    } else if (TABLE.test(f.name)) {
      if (f.source.size > MAX_TABLE) throw new ImportError('TOO_BIG');
      const p = table(decodeText(await f.source.read(0, f.source.size)));
      raw.push(...p.raw.map((x) => ({ ...x, deck: x.deck || base(f.name).replace(TABLE, '') }))); skipped += p.seen; sounds += p.sounds;
    }
  }
  const have = new Set((await a.db.query<{ prompt: string; answer: string }>(`SELECT q.prompt, q.answer FROM questions q JOIN notes n ON n.id = q.note_id WHERE q.deleted_at IS NULL AND n.deleted_at IS NULL`)).map(key)), items: CardItem[] = [], used = new Set<string>();
  for (const x of raw) {
    const c = compose(x);
    if (!c) { skipped++; continue; }
    const k = key(c), item: CardItem = { ...x, prompt: c.prompt, answer: c.answer, twin: have.has(k) };
    if (used.has(k)) { skipped++; continue; }
    used.add(k); items.push(item);
  }
  if (!items.length) throw new ImportError('NO_CARDS');
  const shown = new Set(items.flatMap(pictures)), count = groupBy(items, (i) => i.deck);
  for (const n of media.keys()) if (!shown.has(n)) media.delete(n);
  return { media, plan: { items, decks: [...count].map(([name, l]) => ({ name, count: l.length })), images: media.size, sounds, skipped, votes: items.reduce((n, i) => n + i.votes.length, 0) } };
}
const pictures = (i: Draft) => [...`${i.prompt}\n${i.answer}\n${i.extra?.text ?? ''}\n${i.extra?.note ?? ''}`.matchAll(/!\[\[([^[\]]+)\]\]/g)].map((m) => m[1]!.normalize('NFC'));
/** Il corso e gli argomenti che nascerebbero da questi mazzi: la parte in comune dà il nome al corso. */
export function deckNames(decks: string[]): { course: string; topics: Map<string, string> } {
  const parts = decks.map((d) => d.split('::').map((x) => x.trim()).filter(Boolean)), first = parts[0] ?? [];
  let n = 0;
  while (first[n] && parts.every((p) => p[n] === first[n])) n++;
  return { course: n ? first[n - 1]! : '', topics: new Map(decks.map((d, i) => [d, parts[i]!.slice(n).join(', ') || parts[i]!.at(-1) || ''])) };
}
export interface CardTarget { name: string; course?: string; create?: { name: string; color: string; icon: string }; about: string; twins?: boolean; flip?: boolean; history?: boolean; untitled: string; onProgress?: Progress }
/**
 * Salva le carte. Ogni mazzo diventa un argomento con una sua nota, perché ogni domanda deve rimandare a una nota.
 * Tutto porta lo stesso segno dell'importazione, così si toglie in un colpo solo.
 */
export async function runCards(a: Archive, files: FileStore, p: CardImport, o: CardTarget): Promise<ImportRecord> {
  const id = uuid().slice(0, 13), source = `import:${id}`, by: Actor = { kind: 'user', id: 'me', source }, items = p.plan.items.filter((i) => o.twins || !i.twin), now = a.now(), s = a.study;
  const need = [...new Set(items.flatMap(pictures))].filter((n) => p.media.has(n)), total = need.length + items.length, sha = new Map<string, { sha256: string; size: number; mime: string }>();
  for (const [i, n] of need.entries()) {
    const bytes = await p.media.get(n)!(), mime = MIME[n.slice(n.lastIndexOf('.') + 1).toLowerCase()]!;
    sha.set(n, { sha256: await files.write((async function* () { yield bytes; })(), n, mime), size: bytes.length, mime });
    o.onProgress?.(i + 1, total);
  }
  const rec: ImportRecord = { id, at: now, name: o.name, notes: 0, cards: items.length };
  await a.setSetting('imports', [rec, ...(await imports(a))].slice(0, 30));
  const course = o.course ?? (await s.createCourse({ ...o.create!, name: o.create!.name || o.untitled }, source)), groups = groupBy(items, (i) => i.deck), names = deckNames([...groups.keys()]).topics;
  const have = await s.topics(course);
  let pos = have.reduce((m, t) => Math.max(m, t.position), -1), done = need.length;
  for (const [deck, list] of groups) {
    const name = names.get(deck) || o.untitled, old = have.find((t) => t.name === name), topic = old?.id ?? uuid(), note = uuid(), images = [...new Set(list.flatMap(pictures))].filter((n) => sha.has(n));
    const start: Change[] = [...(old ? [] : [{ entity: 'topics', id: topic, create: true, patch: { course_id: course, name, position: ++pos } } as Change]),
      { entity: 'notes', id: note, create: true, patch: { kind: 'text', title: name, body: o.about, blocks: JSON.stringify(reblock(o.about)), source_url: null, source_key: null, source_app: 'import', category_id: null, private: 0, pinned: 0, pending: 0 } },
      { entity: 'topic_notes', id: `tn-${topic}-${note}`, create: true, patch: { topic_id: topic, note_id: note, position: (old?.notes ?? 0) } },
      ...images.map((n, position): Change => { const f = sha.get(n)!; return { entity: 'attachments', create: true, patch: { note_id: note, name: n, mime: f.mime, size: f.size, sha256: f.sha256, position } }; })];
    await a.store.mutate(start, by);
    for (let i = 0; i < list.length; i += 150) {
      const changes: Change[] = [];
      for (const [k, x] of list.slice(i, i + 150).entries()) {
        // Invertire ha senso solo dove davanti e dietro sono due testi liberi.
        const c = compose(o.flip && x.kind === 'open' ? { ...x, prompt: x.answer, answer: x.prompt } : x)!, q = uuid();
        changes.push({ entity: 'questions', id: q, create: true, at: now - list.length + i + k, patch: { note_id: note, topic_id: topic, ...c, origin: 'manual', anchor: null, suspended: 0 } });
        if (o.history && !o.flip) for (const v of x.votes) if (v.at <= now) changes.push({ entity: 'reviews', create: true, at: v.at, patch: { question_id: q, note_id: note, rating: v.rating, answer: null, ms: null, mode: 'import' } });
      }
      await a.store.mutate(changes, by);
      done += Math.min(150, list.length - i);
      o.onProgress?.(done, total);
    }
  }
  await s.flush(); await a.flushIndex();
  return rec;
}

// ---------- verso altre app
const cell = (s: string, sep: string) => (s.includes(sep) || /["\n\r]/.test(s) || s.startsWith('#') ? `"${s.replaceAll('"', '""')}"` : s);
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function toHtml(md: string): string {
  const keep: string[] = [], hold = (x: string) => `\ufdd1${keep.push(x) - 1}\ufdd2`;
  let s = md.replace(/^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm, (_, _f, c: string) => hold(`<pre><code>${esc(c).replaceAll('\n', '<br>')}</code></pre>`)).replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, (_, _f, c: string) => hold(`<code>${esc(c.trim())}</code>`)).replace(/\\([*_`~[\\])/g, (_, c: string) => hold(c));
  s = esc(s).replace(/!\[\[[^\]]*\]\]/g, '').replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<b>$1</b>').replace(/(?<!\*)\*(?=[^\s*])([^*\n]*[^\s*])\*(?!\*)/g, '<i>$1</i>').replace(/\[\[(?:[^[\]|\n]*\|)?([^[\]|\n]+)\]\]/g, '$1');
  return s.replaceAll('\n', '<br>').replace(/\ufdd1(\d+)\ufdd2/g, (_, i: string) => keep[Number(i)]!);
}
/** Tutte le domande vive, o quelle di un corso. Quelle delle note private restano fuori, e `left` dice quante. `anki`: testo da importare in Anki. `table`: tabella per Excel, che Nodario sa rileggere senza perdere i tipi. */
export async function exportCards(a: Archive, format: 'anki' | 'table', course?: string): Promise<{ text: string; n: number; left: number }> {
  const all = await a.db.query<Question & { course: string; topic: string; private: number }>(`SELECT q.*, n.private, c.name AS course, t.name AS topic FROM questions q JOIN notes n ON n.id = q.note_id AND n.deleted_at IS NULL JOIN topics t ON t.id = q.topic_id AND t.deleted_at IS NULL JOIN courses c ON c.id = t.course_id AND c.deleted_at IS NULL
    WHERE q.deleted_at IS NULL ${course ? 'AND c.id = ?' : ''} ORDER BY c.position, t.position, q.created_at, q.id`, course ? [course] : []);
  const rows = all.filter((q) => !q.private), left = all.length - rows.length, bare = (s: string) => s.replaceAll('::', ':');
  if (format === 'anki') return { n: rows.length, left, text: ['#separator:tab', '#html:true', '#deck column:3', ...rows.map((q) => { const e = readExtra(q.extra); return [toHtml(q.prompt), toHtml(e.note ? `${q.answer}\n\n${e.note}` : q.answer), `${bare(q.course)}::${bare(q.topic)}`].map((x) => cell(x, '\t')).join('\t'); })].join('\n') + '\n' };
  const line = (l: string[]) => l.map((x) => cell(x, ',')).join(',');
  return { n: rows.length, left, text: '\uFEFF' + [line(['Domanda', 'Risposta', 'Tipo', 'Corso', 'Argomento', 'Dati']), ...rows.map((q) => { const e = readExtra(q.extra); return line([q.prompt, q.answer, kindOf(q), bare(q.course), bare(q.topic), Object.keys(e).length ? JSON.stringify(e) : '']); })].join('\r\n') + '\r\n' };
}
