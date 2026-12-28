import type { Archive, LinkType, NoteKind } from './archive.ts';
import { plain } from './markdown.ts';

/**
 * Mappa della rete. Ogni categoria è una linea che parte dal centro e cresce verso l'esterno:
 * le prime note sono fermate sulla linea, poi ogni fermata si apre in una diramazione sempre più ampia.
 * La posizione dipende solo da linea e posto assegnato, quindi una nota non si sposta mai da sola.
 */
export const STEP = 110;
const GAP = 26;
const HUB = 165;
const NONE = 'none';
/** Quante note ospita ogni fermata: aumenta con la distanza, dove c'è più spazio tra le linee. */
const cap = (i: number): number => (i < 8 ? 1 : i < 16 ? 4 : i < 31 ? 12 : i < 47 ? 24 : 48);
export function slotToStop(slot: number): { stop: number; k: number } {
  let i = 0, s = slot;
  while (s >= cap(i)) { s -= cap(i); i++; if (i > 47) { i += Math.floor(s / 48); s %= 48; break; } }
  return { stop: i, k: s };
}
// Prima le direzioni che riempiono uno schermo verticale; le successive si infilano negli spazi.
const DIRS = [6, 2, 0, 4, 7, 3, 1, 5, 6.5, 2.5, 0.5, 4.5, 7.5, 3.5, 1.5, 5.5];
const vec = (d: number): [number, number] => [Math.cos((d * Math.PI) / 4), Math.sin((d * Math.PI) / 4)];

function trunk(index: number, n: number): { pts: [number, number][]; lead: [number, number][]; normal: [number, number] } {
  const d = DIRS[index % DIRS.length]!;
  const whole = Number.isInteger(d);
  const [bx, by] = vec(d);
  const lap = Math.floor(index / DIRS.length) * 60;
  const lead: [number, number][] = [];
  let x = bx * (HUB + lap), y = by * (HUB + lap);
  if (!whole) {
    // Prima un tratto diritto, poi la scaletta: anche l'uscita dal centro resta a 45 o 90 gradi.
    const [ax, ay] = vec(Math.floor(d)), [cx, cy] = vec(Math.ceil(d));
    x = ax * (HUB + lap); y = ay * (HUB + lap);
    lead.push([x, y]);
    x += cx * STEP; y += cy * STEP;
  }
  const pts: [number, number][] = [[x, y]];
  for (let i = 1; i < n; i++) {
    // Solo tratti a 0, 45 e 90 gradi, come nelle vere mappe.
    let dir = whole ? d : i % 2 ? Math.floor(d) : Math.ceil(d);
    if (whole && i >= 6) { const m = (i - 6) % 20; if (m === 0 || m === 1) dir += 1; else if (m === 10 || m === 11) dir -= 1; }
    const [dx, dy] = vec(dir);
    x += dx * STEP; y += dy * STEP;
    pts.push([x, y]);
  }
  return { pts, lead, normal: vec(d + 2) };
}

export interface MetroNote { id: string; title: string; excerpt: string; kind: NoteKind; line: string; stop: number; x: number; y: number; at: number; degree: number }
export interface MetroStop { x: number; y: number; count: number; label: string; ends: [number, number, number, number] | null; from: number; to: number }
export interface MetroLine { id: string; index: number; name: string; color: string | null; icon: string | null; pts: [number, number][]; lead: [number, number][]; stops: MetroStop[]; count: number }
export interface MetroLink { id: string; a: string; b: string; type: LinkType; suggested: boolean; reason: string | null; confidence: number }
export interface Metro { lines: MetroLine[]; notes: MetroNote[]; byId: Map<string, MetroNote>; links: MetroLink[]; bounds: [number, number, number, number] }

/** Assegna un posto alle note che non ce l'hanno o che hanno cambiato linea; gli altri posti non cambiano. */
export async function assignPositions(a: Archive): Promise<void> {
  const missing = await a.db.query<{ id: string; line: string }>(
    `SELECT n.id, COALESCE(c.id, '${NONE}') AS line FROM notes n LEFT JOIN categories c ON c.id = n.category_id AND c.deleted_at IS NULL LEFT JOIN positions p ON p.note_id = n.id
     WHERE n.deleted_at IS NULL AND n.pending = 0 AND (p.note_id IS NULL OR p.line <> COALESCE(c.id, '${NONE}')) ORDER BY n.created_at, n.id`);
  if (!missing.length) return;
  const next = new Map((await a.db.query<{ line: string; s: number }>(`SELECT line, max(slot) + 1 AS s FROM positions GROUP BY line`)).map((r) => [r.line, r.s]));
  const stmts = missing.map((m) => {
    const slot = next.get(m.line) ?? 0;
    next.set(m.line, slot + 1);
    return { sql: `INSERT INTO positions(note_id, line, slot) VALUES (?,?,?) ON CONFLICT(note_id) DO UPDATE SET line = excluded.line, slot = excluded.slot`, params: [m.id, m.line, slot] };
  });
  for (let i = 0; i < stmts.length; i += 500) await a.db.batch(stmts.slice(i, i + 500));
}

export async function buildMetro(a: Archive, fmtMonth: (ms: number) => string = (ms) => new Date(ms).toISOString().slice(0, 7)): Promise<Metro> {
  await assignPositions(a);
  const [rows, cats, tags, links, sugg, cited] = await Promise.all([
    a.db.query<{ id: string; title: string | null; body: string; kind: NoteKind; at: number; line: string; slot: number }>(
      `SELECT n.id, COALESCE(n.title, (SELECT value FROM derived d WHERE d.note_id = n.id AND d.kind IN ('title','page_title') AND d.deleted_at IS NULL ORDER BY d.kind DESC LIMIT 1)) AS title, substr(n.body, 1, 220) AS body, n.kind, n.created_at AS at, p.line, p.slot
       FROM notes n JOIN positions p ON p.note_id = n.id WHERE n.deleted_at IS NULL AND n.pending = 0 ORDER BY p.line, p.slot`),
    a.db.query<{ id: string; name: string; color: string; icon: string; position: number }>(`SELECT id, name, color, icon, position FROM categories WHERE deleted_at IS NULL ORDER BY position, created_at`),
    a.db.query<{ note_id: string; name: string }>(`SELECT note_id, name FROM tags WHERE deleted_at IS NULL`),
    a.allLinks(), a.suggestedLinks(), a.mentions(),
  ]);
  const tagOf = new Map<string, string[]>();
  for (const x of tags) { const l = tagOf.get(x.note_id); if (l) l.push(x.name); else tagOf.set(x.note_id, [x.name]); }
  const lines: MetroLine[] = [], notes: MetroNote[] = [], byId = new Map<string, MetroNote>();
  const groups = new Map<string, typeof rows>();
  for (const r of rows) { const g = groups.get(r.line); if (g) g.push(r); else groups.set(r.line, [r]); }
  // L'indice della linea è il suo posto fisso tra le categorie; "senza categoria" ha l'ultima direzione.
  const defs = [...cats.map((c) => ({ ...c, index: c.position % 15 + Math.floor(c.position / 15) * 16 })), { id: NONE, name: '', color: null, icon: null, index: 15 }];
  for (const c of defs) {
    const g = groups.get(c.id);
    if (!g) continue;
    const last = slotToStop(g.at(-1)!.slot).stop;
    const { pts, lead, normal: [nx, ny] } = trunk(c.index, last + 1);
    const stops: MetroStop[] = pts.map(([x, y]) => ({ x, y, count: 0, label: '', ends: null, from: Infinity, to: 0 }));
    const words = pts.map(() => new Map<string, number>());
    for (const r of g) {
      const { stop, k } = slotToStop(r.slot);
      const s = stops[stop]!;
      const off = cap(stop) === 1 ? 0 : (Math.floor(k / 2) + 0.75) * GAP * (k % 2 ? -1 : 1);
      const body = plain(r.body).trim();
      const first = body.split('\n')[0]!.trim();
      const n: MetroNote = { id: r.id, title: r.title ?? first.slice(0, 90), excerpt: (r.title ? body : body.slice(first.length)).trim().replace(/\s+/g, ' ').slice(0, 120), kind: r.kind, line: c.id, stop, x: s.x + nx * off, y: s.y + ny * off, at: r.at, degree: 0 };
      s.count++; s.from = Math.min(s.from, r.at); s.to = Math.max(s.to, r.at);
      if (off) {
        s.ends ??= [s.x, s.y, s.x, s.y];
        if (off > 0) { if (Math.hypot(n.x - s.x, n.y - s.y) > Math.hypot(s.ends[2] - s.x, s.ends[3] - s.y)) { s.ends[2] = n.x; s.ends[3] = n.y; } } else if (Math.hypot(n.x - s.x, n.y - s.y) > Math.hypot(s.ends[0] - s.x, s.ends[1] - s.y)) { s.ends[0] = n.x; s.ends[1] = n.y; }
      }
      for (const w of tagOf.get(r.id) ?? []) words[stop]!.set(w, (words[stop]!.get(w) ?? 0) + 1);
      notes.push(n); byId.set(n.id, n);
    }
    stops.forEach((s, i) => { if (cap(i) === 1 || !s.count) return; const top = [...words[i]!].sort((p, q) => q[1] - p[1])[0]; s.label = top && top[1] > 1 ? `#${top[0]}` : fmtMonth(s.to); });
    lines.push({ id: c.id, index: c.index, name: c.name, color: c.color, icon: c.icon, pts, lead, stops, count: g.length });
  }
  const all: MetroLink[] = [];
  // Un `[[collegamento]]` scritto nel testo vale come uno fatto a mano, se quello a mano non c'è già.
  const tied = new Set(links.map((l) => [l.from_id, l.to_id].sort().join('|')));
  for (const m of cited) { const k = [m.from_id, m.to_id].sort().join('|'); if (!tied.has(k)) { tied.add(k); links.push({ id: `m-${k}`, ...m, type: 'related' }); } }
  for (const l of links) if (byId.has(l.from_id) && byId.has(l.to_id)) { all.push({ id: l.id, a: l.from_id, b: l.to_id, type: l.type, suggested: false, reason: null, confidence: 1 }); byId.get(l.from_id)!.degree++; byId.get(l.to_id)!.degree++; }
  for (const s of sugg) { const to = (JSON.parse(s.payload) as { to: string; type?: LinkType }); if (byId.has(s.note_id) && byId.has(to.to)) all.push({ id: s.id, a: s.note_id, b: to.to, type: to.type ?? 'related', suggested: true, reason: s.reason, confidence: s.confidence }); }
  const xs = [-HUB, HUB, ...notes.map((n) => n.x)], ys = [-HUB, HUB, ...notes.map((n) => n.y)];
  const min = (v: number[]) => v.reduce((p, q) => (q < p ? q : p)), max = (v: number[]) => v.reduce((p, q) => (q > p ? q : p));
  return { lines, notes, byId, links: all, bounds: [min(xs), min(ys), max(xs), max(ys)] };
}

export interface RouteStep { id: string; via: 'start' | 'link' | 'line'; type?: LinkType; line?: string }
/** Percorso tra due note: preferisce i collegamenti reali; percorrere la linea di una categoria costa di più. */
export function findRoute(m: Metro, from: string, to: string): RouteStep[] | null {
  const adj = new Map<string, { to: string; type: LinkType }[]>();
  const push = (a: string, b: string, type: LinkType) => { const l = adj.get(a); if (l) l.push({ to: b, type }); else adj.set(a, [{ to: b, type }]); };
  for (const l of m.links) if (!l.suggested) { push(l.a, l.b, l.type); push(l.b, l.a, l.type); }
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, RouteStep & { from: string }>();
  // Costi interi e piccoli: bastano code per livello al posto di una coda di priorità.
  const buckets: string[][] = [[from]];
  const lineCost = new Map<string, number>();
  const members = new Map<string, string[]>();
  for (const n of m.notes) if (n.line !== NONE && (adj.has(n.id) || n.id === to)) { const l = members.get(n.line); if (l) l.push(n.id); else members.set(n.line, [n.id]); }
  const relax = (id: string, d: number, step: RouteStep & { from: string }) => { if (d < (dist.get(id) ?? Infinity)) { dist.set(id, d); prev.set(id, step); (buckets[d] ??= []).push(id); } };
  for (let d = 0; d < buckets.length; d++) {
    for (const id of buckets[d] ?? []) {
      if (dist.get(id) !== d) continue;
      if (id === to) {
        const out: RouteStep[] = [];
        for (let at = to; at !== from; ) { const p = prev.get(at)!; out.unshift({ id: at, via: p.via, type: p.type, line: p.line }); at = p.from; }
        return [{ id: from, via: 'start' }, ...out];
      }
      for (const e of adj.get(id) ?? []) relax(e.to, d + 1, { id: e.to, via: 'link', type: e.type, from: id });
      const line = m.byId.get(id)?.line;
      if (line && line !== NONE && !lineCost.has(line)) { lineCost.set(line, d); for (const o of members.get(line) ?? []) if (o !== id) relax(o, d + 4, { id: o, via: 'line', line, from: id }); }
    }
  }
  return null;
}
