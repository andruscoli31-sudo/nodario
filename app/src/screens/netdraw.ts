import type { Metro, MetroLink, MetroNote } from '@nodario/core';
import { lineOf } from '../palette';

export interface Cam { x: number; y: number; k: number }
export interface Scene {
  m: Metro; cam: Cam; w: number; h: number; dark: boolean; noneName: string;
  /** Se presente, tutto il resto è attenuato. */
  lit: Set<string> | null; top: number; hidden: Set<string>; suggestions: boolean; chosen: string | null; route: string[] | null;
  drag: { from: MetroNote; x: number; y: number; over: MetroNote | null } | null;
}
const FONT = `'Overpass Variable','Noto Sans SC','MiSans',system-ui,sans-serif`;
const cache = new Map<string, string[]>();
function wrap(c: CanvasRenderingContext2D, s: string, w: number, lines: number): string[] {
  const key = `${c.font}|${w}|${s}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out: string[] = [];
  let line = '';
  // Il cinese può andare a capo ovunque, le altre lingue tra una parola e l'altra.
  for (const word of s.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+\s*|\s+/gu) ?? []) {
    if (line && c.measureText(line + word.trimEnd()).width > w) { out.push(line.trimEnd()); line = ''; if (out.length === lines) break; }
    line += word;
  }
  if (out.length < lines) { if (line) out.push(line.trimEnd()); } else out[lines - 1] = out[lines - 1]!.replace(/.{2}$/u, '') + '…';
  if (cache.size > 6000) cache.clear();
  cache.set(key, out.map((l) => { let x = l; while (x.length > 3 && c.measureText(x).width > w) x = x.slice(0, -2) + '…'; return x; }));
  return cache.get(key)!;
}
export interface Label { x: number; y: number; w: number; h: number; line: string }

/** Disegna un fotogramma e restituisce le targhe delle linee, che sono toccabili. */
export function draw(c: CanvasRenderingContext2D, s: Scene): Label[] {
  const { m, cam: { x: cx, y: cy, k }, w, h, dark } = s;
  const ink = dark ? '#EDF2FF' : '#0E1B3D', ground = dark ? '#0A1229' : '#F3F6FA', muted = dark ? '#A3B0D3' : '#566380';
  const X = (x: number) => (x - cx) * k + w / 2, Y = (y: number) => (y - cy) * k + h / 2;
  const seen = (x: number, y: number, pad = 60) => x > -pad && x < w + pad && y > -pad && y < h + pad;
  c.fillStyle = ground;
  c.fillRect(0, 0, w, h);
  c.lineCap = c.lineJoin = 'round';
  const dim = s.lit ? 0.16 : 1;
  const trunkW = Math.min(16, Math.max(4.5, 9 * Math.pow(k, 0.35)));
  const lines = m.lines.filter((l) => !s.hidden.has(l.id));

  // centro: il nodo di interscambio da cui partono tutte le linee
  for (const l of lines) {
    const color = lineOf(l.color)[0];
    c.globalAlpha = dim;
    c.strokeStyle = color;
    if (k * 26 > 2.2) {
      c.lineWidth = Math.max(1.5, trunkW * 0.42);
      for (const t of l.stops) if (t.ends) {
        const x0 = X(t.ends[0]), y0 = Y(t.ends[1]), x1 = X(t.ends[2]), y1 = Y(t.ends[3]);
        if (Math.max(x0, x1) < -20 || Math.min(x0, x1) > w + 20 || Math.max(y0, y1) < -20 || Math.min(y0, y1) > h + 20) continue;
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      }
    }
    c.lineWidth = trunkW;
    c.beginPath(); c.moveTo(X(0), Y(0));
    for (const [x, y] of [...l.lead, ...l.pts]) c.lineTo(X(x), Y(y));
    c.stroke();
  }
  c.globalAlpha = 1;
  if (seen(X(0), Y(0))) { const r = Math.max(9, 26 * Math.pow(k, 0.5)); c.beginPath(); c.arc(X(0), Y(0), r, 0, 7); c.fillStyle = ground; c.fill(); c.lineWidth = r * 0.42; c.strokeStyle = ink; c.stroke(); }

  // collegamenti: solo quando sono leggibili, o quando riguardano ciò che si sta guardando
  const curve = (l: MetroLink, a: MetroNote, b: MetroNote) => {
    const x0 = X(a.x), y0 = Y(a.y), x1 = X(b.x), y1 = Y(b.y), d = Math.hypot(x1 - x0, y1 - y0) || 1;
    const bend = Math.min(60, d * 0.18);
    c.setLineDash(l.suggested ? [5, 6] : []);
    c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2 + ((y1 - y0) / d) * bend, (y0 + y1) / 2 - ((x1 - x0) / d) * bend, x1, y1); c.stroke();
  };
  if (k > 0.42 || s.lit) {
    let n = 0;
    for (const l of m.links) {
      if (l.suggested && !s.suggestions) continue;
      const a = m.byId.get(l.a)!, b = m.byId.get(l.b)!;
      if (s.hidden.has(a.line) || s.hidden.has(b.line)) continue;
      const hot = s.lit ? s.lit.has(l.a) && s.lit.has(l.b) : false;
      if (s.lit ? !hot : !(seen(X(a.x), Y(a.y)) || seen(X(b.x), Y(b.y))) || ++n > 260) continue;
      c.strokeStyle = l.suggested ? muted : ink;
      c.globalAlpha = s.lit ? 0.9 : l.suggested ? 0.5 : Math.min(0.5, 0.18 + k * 0.12);
      c.lineWidth = s.lit ? 2.5 : 1.6;
      curve(l, a, b);
    }
    c.setLineDash([]);
  }
  if (s.route) {
    c.globalAlpha = 1; c.strokeStyle = ink; c.lineWidth = 7;
    c.beginPath();
    s.route.forEach((id, i) => { const n = m.byId.get(id)!; if (i) c.lineTo(X(n.x), Y(n.y)); else c.moveTo(X(n.x), Y(n.y)); });
    c.stroke();
  }

  // fermate e note
  const dots = k * 26 > 5;
  const visible: MetroNote[] = [];
  const colors = new Map(lines.map((l) => [l.id, lineOf(l.color)[0]]));
  for (const l of lines) {
    if (k * 110 > 9) for (const t of l.stops) {
      if (!t.count || (!t.ends && dots)) continue;
      const x = X(t.x), y = Y(t.y);
      if (!seen(x, y)) continue;
      const hub = t.ends && k * 110 > 24;
      const r = hub ? Math.min(11, 3 + trunkW * 0.45) : Math.max(1.6, trunkW * 0.34);
      c.globalAlpha = dim;
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = ground; c.fill();
      if (hub || r > 3) { c.lineWidth = Math.max(1.5, r * 0.4); c.strokeStyle = hub ? ink : colors.get(l.id)!; c.stroke(); }
    }
  }
  const R = Math.min(12, Math.max(2.2, 6.5 * Math.pow(k, 0.6)));
  if (dots || s.lit) for (const n of m.notes) {
    const color = colors.get(n.line);
    if (!color) continue;
    const x = X(n.x), y = Y(n.y);
    if (!seen(x, y)) continue;
    const lit = !s.lit || s.lit.has(n.id);
    if (!dots && !lit) continue;
    visible.push(n);
    const big = n.id === s.chosen || n.id === s.drag?.over?.id;
    const r = (lit && s.lit ? Math.max(R, 7) : R) * (big ? 1.3 : 1) * (n.degree > 3 ? 1.2 : 1);
    c.globalAlpha = lit ? 1 : dim;
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = big ? color : ground; c.fill();
    c.lineWidth = Math.max(1.6, r * 0.42); c.strokeStyle = color; c.stroke();
    if (big) { c.beginPath(); c.arc(x, y, r + 5, 0, 7); c.lineWidth = 2.5; c.strokeStyle = ink; c.stroke(); }
  }
  c.globalAlpha = 1;

  // scritte: si posano solo dove c'è posto, dalle più importanti alle meno importanti
  const taken: [number, number, number, number][] = [];
  const free = (x: number, y: number, bw: number, bh: number) => { for (const t of taken) if (x < t[2] && x + bw > t[0] && y < t[3] && y + bh > t[1]) return false; taken.push([x, y, x + bw, y + bh]); return true; };
  const labels: Label[] = [], plates: (() => void)[] = [];
  c.textBaseline = 'middle';
  for (const l of [...lines].sort((a, b) => b.count - a.count)) {
    const [bg, on] = lineOf(l.color);
    const size = k < 0.3 ? 15 : 13.5;
    c.font = `800 ${size}px ${FONT}`;
    const text = `${l.name || s.noneName}`, num = String(l.count);
    const tw = c.measureText(text).width;
    c.font = `600 ${size - 2.5}px ${FONT}`;
    const bw = tw + c.measureText(num).width + 27, bh = size + 15;
    const p = l.pts;
    // Da lontano sulla metà esterna della linea; altrimenti sul primo tratto visibile.
    const far = k < 0.3, [ex, ey] = p.at(-1)!, len = Math.hypot(ex, ey) || 1, ux = ex / len, uy = ey / len;
    // Da lontano la targa sta al capolinea, spinta verso l'esterno; se non c'è posto scorre lungo la linea.
    const spots: [number, number][] = far
      ? [[X(ex) + ux * (bw / 2 + 12), Y(ey) + uy * (bh / 2 + 12)], [X(ex) + ux * 14, Y(ey) + uy * 34], ...[0.8, 0.6, 0.4, 1].flatMap((f): [number, number][] => { const [a, b] = p[Math.round((p.length - 1) * f)]!; return [[X(a), Y(b)], [X(a) - uy * (bw / 2 + 14), Y(b) + ux * (bh / 2 + 14)], [X(a) + uy * (bw / 2 + 14), Y(b) - ux * (bh / 2 + 14)]]; })]
      : [p.at(-1)!, p[0]!, ...p.filter((_, i) => i % 6 === 3)].map(([a, b]) => [X(a), Y(b) - 30]);
    // Se è tutto occupato la targa si allontana e un tratto sottile la lega al suo capolinea: nessuna linea resta senza nome.
    const near = spots.length;
    if (far) for (const d of [30, 60, 95, 130]) for (const a of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) { const vx = ux * Math.cos(a) - uy * Math.sin(a), vy = ux * Math.sin(a) + uy * Math.cos(a); spots.push([X(ex) + vx * (bw / 2 + d), Y(ey) + vy * (bh / 2 + d)]); }
    for (const [i, [px, py]] of spots.entries()) {
      const x = Math.round(px - bw / 2), y = Math.round(py - bh / 2);
      if (x < 6 || x + bw > w - 6 || y < s.top || y + bh > h - 6 || !free(x - 5, y - 5, bw + 10, bh + 10)) continue;
      c.globalAlpha = s.lit ? 0.35 : 1;
      if (i >= near) { c.beginPath(); c.moveTo(X(ex), Y(ey)); c.lineTo(px, py); c.lineWidth = 2; c.strokeStyle = bg; c.stroke(); }
      plates.push(() => {
      c.beginPath(); c.roundRect(x, y, bw, bh, 8); c.fillStyle = bg; c.fill(); c.lineWidth = 2.5; c.strokeStyle = ground; c.stroke();
      c.fillStyle = on; c.font = `800 ${size}px ${FONT}`; c.fillText(text, x + 10, y + bh / 2 + 1.5);
      c.font = `600 ${size - 2.5}px ${FONT}`; c.fillText(num, x + 17 + tw, y + bh / 2 + 1.5);
      });
      labels.push({ x, y, w: bw, h: bh, line: l.id });
      break;
    }
  }
  // Le targhe sopra a tutto, anche ai tratti di richiamo.
  for (const f of plates) f();
  c.globalAlpha = 1;
  const text = (rows: string[], x: number, y: number, lh: number, color: string) => { c.lineWidth = 4; c.strokeStyle = ground; c.fillStyle = color; rows.forEach((r, i) => { c.strokeText(r, x, y + i * lh); c.fillText(r, x, y + i * lh); }); };
  if (k > 0.16 && k < 0.95 && !s.lit) {
    c.font = `700 12.5px ${FONT}`;
    for (const l of lines) for (const t of l.stops) {
      if (!t.label) continue;
      const x = X(t.x) + 13, y = Y(t.y), tw = c.measureText(t.label).width;
      if (seen(x, y, 0) && free(x - 2, y - 9, tw + 6, 18)) text([t.label], x, y + 1, 0, muted);
    }
  }
  if (k > 0.55 || s.lit) {
    const tw = Math.min(190, Math.max(112, 105 * k));
    const mid = [w / 2, h / 2];
    const rank = (n: MetroNote) => (n.id === s.chosen ? -1e9 : 0) + (s.lit?.has(n.id) ? -1e6 : 0) - Math.min(n.degree, 5) * 60 + Math.hypot(X(n.x) - mid[0]!, Y(n.y) - mid[1]!) * 0.5;
    for (const n of visible.filter((v) => !s.lit || s.lit.has(v.id)).sort((a, b) => rank(a) - rank(b)).slice(0, 90)) {
      c.font = `700 14px ${FONT}`;
      const rows = wrap(c, n.title || '…', tw, 2);
      const more = k > 1.7 && n.excerpt;
      const bh = rows.length * 17 + (more ? 32 : 0);
      const wide = Math.max(...rows.map((r) => c.measureText(r).width));
      const x = X(n.x), y = Y(n.y), g = R + 8;
      // Prova a destra, poi sotto, poi a sinistra.
      for (const [lx, ly] of [[x + g, y - 8], [x - wide / 2, y + g + 2], [x - g - wide, y - 8], [x - wide / 2, y - g - bh]] as const) {
        if (lx < 4 || lx + wide > w - 4 || !free(lx - 3, ly - 3, (more ? tw : wide) + 6, bh + 6)) continue;
        text(rows, lx, ly + 9, 17, ink);
        if (more) { c.font = `400 12.5px ${FONT}`; text(wrap(c, n.excerpt, tw, 2), lx, ly + 9 + rows.length * 17, 15, muted); }
        break;
      }
    }
  }
  if (s.drag) {
    const { from, x, y, over } = s.drag;
    c.setLineDash([]); c.strokeStyle = ink; c.lineWidth = 5; c.beginPath(); c.moveTo(X(from.x), Y(from.y)); c.lineTo(over ? X(over.x) : x, over ? Y(over.y) : y); c.stroke();
    if (!over) { c.beginPath(); c.arc(x, y, 9, 0, 7); c.fillStyle = ground; c.fill(); c.lineWidth = 5; c.stroke(); }
  }
  return labels;
}
