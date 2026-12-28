const NO_SPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const NO_SPACE_G = new RegExp(NO_SPACE.source, 'gu');

/** Minuscole e senza accenti. */
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().normalize('NFKC');
}
export const isNoSpace = (ch: string): boolean => NO_SPACE.test(ch);

/** Testo pronto per l'indice: senza accenti, con i caratteri cinesi separati uno per uno. */
export function indexable(s: string): string {
  return fold(s).replace(NO_SPACE_G, ' $& ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export interface QueryPart { text: string; phrase: boolean }
/** Divide ciò che scrive l'utente in parole (prefissi) e sequenze cinesi (frasi esatte). */
export function queryParts(q: string): QueryPart[] {
  const out: QueryPart[] = [];
  for (const word of fold(q).split(/[^\p{L}\p{N}]+/u)) {
    let run = '';
    let han = false;
    const push = () => { if (run) out.push({ text: han ? [...run].join(' ') : run, phrase: han }); run = ''; };
    for (const ch of word) {
      const h = isNoSpace(ch);
      if (h !== han) push();
      han = h;
      run += ch;
    }
    push();
  }
  return out;
}
export function ftsQuery(parts: QueryPart[], op: 'AND' | 'OR' = 'AND'): string {
  return parts.map((p) => (p.phrase ? `"${p.text}"` : `"${p.text}"*`)).join(` ${op} `);
}

/** Mappa ogni posizione del testo senza accenti alla posizione nell'originale. */
function foldMap(s: string): { f: string; at: number[] } {
  let f = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of s) {
    const x = fold(ch);
    for (let k = 0; k < x.length; k++) at.push(i);
    f += x;
    i += ch.length;
  }
  at.push(s.length);
  return { f, at };
}
export type Range = [start: number, end: number];

/** Dove evidenziare le parole cercate, in coordinate del testo originale. */
export function highlight(text: string, q: string): Range[] {
  const needles = queryParts(q).map((p) => p.text.replaceAll(' ', '')).filter(Boolean);
  if (!needles.length) return [];
  const { f, at } = foldMap(text);
  const found: Range[] = [];
  for (const n of needles) {
    for (let i = f.indexOf(n); i >= 0; i = f.indexOf(n, i + n.length)) {
      let end = at[i + n.length]!;
      const start = at[i]!;
      if (end <= start) end = start + 1;
      found.push([start, end]);
      if (found.length > 200) break;
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const r of found) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}
export function groupBy<T, K>(list: T[], key: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of list) { const k = key(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return m;
}
export interface Snippet { text: string; ranges: Range[] }
export function snippet(text: string, q: string, size = 160): Snippet {
  const clean = text.replace(/\s+/g, ' ').trim();
  const first = highlight(clean.slice(0, 200_000), q)[0];
  let start = first ? Math.max(0, first[0] - Math.floor(size / 3)) : 0;
  if (start > 0) {
    const sp = clean.indexOf(' ', start);
    if (sp >= 0 && sp < (first?.[0] ?? 0)) start = sp + 1;
  }
  const cut = clean.slice(start, start + size);
  const shown = (start > 0 ? '…' : '') + cut + (start + size < clean.length ? '…' : '');
  return { text: shown, ranges: highlight(shown, q) };
}

const STOP = new Set(
  ('il lo la i gli le un uno una di a da in con su per tra fra e o ma se che chi cui non piu come dove quando quanto anche del dello della dei degli delle al allo alla ai agli alle dal dalla dai dalle nel nello nella nei nelle sul sulla sui sulle col ed ad od sono sei siamo siete era erano essere stato ho hai ha abbiamo avete hanno avere questo questa questi queste quello quella quelli quelle mi ti ci vi si ne suo sua suoi sue mio mia tuo tua loro nostro fare fa solo molto poi cosi perche ogni tutti tutto tutte gia ' +
    'the a an of to in on at by for with from and or but if then else is are was were be been being it its this that these those as not no so do does did have has had you your we our they their he she his her i me my will would can could should about into over than there here what which who when where how all any more most some such only own same too very just ' +
    'http https www com html 的 了 是 在 我 有 和 不 就 人 都 一 也 他 这 那 你 们 个 上 到 说 要 会 着').split(' '),
);
/** Parole utili per confrontare i contenuti; per il cinese usa coppie di caratteri. */
export function terms(s: string): string[] {
  const out: string[] = [];
  for (const p of queryParts(s.slice(0, 60_000))) {
    if (p.phrase) {
      const c = p.text.split(' ');
      for (let i = 0; i + 1 < c.length; i++) if (!STOP.has(c[i]!) || !STOP.has(c[i + 1]!)) out.push(`${c[i]} ${c[i + 1]}`);
    } else if (p.text.length > 2 && !STOP.has(p.text) && !/^\d+$/.test(p.text)) out.push(p.text);
  }
  return out;
}

/** Toglie i segni di formattazione dentro una riga: `**forte**`, `[testo](indirizzo)`, `[[Nota]]`. */
export const unmark = (s: string): string => (/[*_[`~]/.test(s) ? s.replace(/\\([*_`~[\]\\])/g, (_, c: string) => String.fromCharCode(0xe000 + c.charCodeAt(0))).replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]+)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__)(?=\S)(.*?\S)\1/g, '$2').replace(/~~(?=\S)(.*?\S)~~/g, '$1').replace(/(^|[^\p{L}\p{N}*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\p{L}\p{N}*])/gu, '$1$2').replace(/`([^`]+)`/g, '$1').replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000)).trim() : s);

/** Titolo leggibile ricavato dalla prima riga, quando l'utente non ne ha scelto uno. */
export function firstLine(body: string, max = 90): string {
  const line = body.split('\n').map((l) => l.replace(/^[#>\-*\s]+/, '').replace(/^\[[ xX]\]\s+/, '').trim()).filter((l) => !/^(`{3,}|~{3,})/.test(l)).map(unmark).find(Boolean) ?? '';
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut) + '…';
}

const URL_RE = /https?:\/\/[^\s<>"']+/i;
export function findUrl(s: string): string | null {
  const m = URL_RE.exec(s);
  return m ? m[0].replace(/[).,;:!?\]]+$/, '') : null;
}
/** Forma canonica per riconoscere lo stesso link anche con parametri di tracciamento diversi. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|igsh|mc_|si$|ref$|ref_src)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.hostname.replace(/^(www|m)\./, '')}${u.port ? ':' + u.port : ''}${path}${u.search}`;
  } catch { return raw.trim(); }
}
export async function sha256(data: string | Uint8Array): Promise<string> {
  const b = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const h = await crypto.subtle.digest('SHA-256', b as BufferSource);
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join('');
}
