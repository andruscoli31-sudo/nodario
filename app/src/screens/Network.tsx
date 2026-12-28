import { ArrowsOutIcon, CaretLeftIcon, CheckIcon, FunnelIcon, LinkSimpleIcon, ListBulletsIcon, MagnifyingGlassIcon, MinusIcon, PathIcon, PlusIcon, ShareNetworkIcon, XIcon } from '@phosphor-icons/react';
import { buildMetro, findRoute, type Card, type Metro, type MetroNote, type RouteStep } from '@nodario/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { app, cats, catOf, focusNote, open, say, tab, useBack, useLive } from '../app';
import { lang, reasonText, t } from '../i18n';
import { theme } from '../theme';
import { Bullet, Button, CatChip, Empty, IconButton, lineStyle, Sheet, Switch } from '../ui';
import { draw, type Cam, type Label, type Scene } from './netdraw';
import { LinkSheet } from './Sheets';

const MIN = 0.012, MAX = 5;
const month = (ms: number) => new Intl.DateTimeFormat(lang(), { month: 'short', year: '2-digit' }).format(ms);
// La vista resta dov'era quando si torna dalla nota.
let kept: Cam | null = null;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Network() {
  cats.use();
  const m = useLive(() => buildMetro(app.a, month), []);
  const [list, setList] = useState(false);
  if (!m) return <main className="screen tabbed"><header className="head"><h1>{t('network')}</h1></header><div className="scroll"><div className="loading" /></div></main>;
  if (!m.notes.length) return <main className="screen tabbed"><header className="head"><h1>{t('network')}</h1></header><div className="scroll"><Empty title={t('net.empty')} text={t('net.emptyText')} /></div></main>;
  return list ? <NetList m={m} onMap={() => setList(false)} /> : <NetMap m={m} onList={() => setList(true)} />;
}

function NetMap({ m, onList }: { m: Metro; onList: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Va letto prima di disegnare: il disegno aggiorna `kept`.
  const fresh = useRef(!kept);
  const cam = useRef<Cam>(kept ?? { x: 0, y: 0, k: 0.1 });
  const size = useRef([0, 0]);
  const labels = useRef<Label[]>([]);
  const frame = useRef(0);
  const anim = useRef(0);
  const drag = useRef<Scene['drag']>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [route, setRoute] = useState<{ from: string; steps: RouteStep[] | null | undefined } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [sugg, setSugg] = useState(true);
  const [lonely, setLonely] = useState(false);
  const [filters, setFilters] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Card[] | null>(null);
  const [link, setLink] = useState<{ from: string; to?: string } | null>(null);
  const [steps, setSteps] = useState(false);
  theme.use();

  const near = useMemo(() => {
    const set = new Set<string>();
    if (focus) { set.add(focus); for (const l of m.links) if (!l.suggested || sugg) { if (l.a === focus) set.add(l.b); if (l.b === focus) set.add(l.a); } }
    return set;
  }, [focus, m, sugg]);
  const lit = useMemo(() => (route?.steps ? new Set(route.steps.map((s) => s.id)) : focus ? near : hits ? new Set(hits.map((h) => h.id)) : lonely ? new Set(m.notes.filter((n) => !n.degree).map((n) => n.id)) : null), [route, focus, near, hits, lonely, m]);
  const scene = useRef<Scene>(null!);
  scene.current = { m, cam: cam.current, w: size.current[0]!, h: size.current[1]!, dark: document.documentElement.dataset.theme === 'dark', lit, top: 78, hidden, suggestions: sugg, chosen, route: route?.steps?.map((s) => s.id) ?? null, drag: drag.current, noneName: t('noCategory') };

  const paint = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = canvas.current;
      if (!el) return;
      const c = el.getContext('2d', { alpha: false })!, d = Math.min(3, devicePixelRatio);
      c.setTransform(d, 0, 0, d, 0, 0);
      labels.current = draw(c, { ...scene.current, cam: cam.current, w: size.current[0]!, h: size.current[1]!, drag: drag.current });
      kept = cam.current;
    });
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;
  useEffect(paint);
  const fly = (to: Cam, ms = 420) => {
    cancelAnimationFrame(anim.current);
    if (calm()) { cam.current = to; paint(); return; }
    const a = { ...cam.current }, t0 = performance.now();
    const go = (now: number) => {
      const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
      const k = a.k * Math.pow(to.k / a.k, e);
      // Interpolazione che tiene ferma la destinazione sullo schermo mentre lo zoom cambia.
      const f = Math.abs(to.k - a.k) < 1e-6 ? e : (1 / a.k - 1 / k) / (1 / a.k - 1 / to.k);
      cam.current = { k, x: a.x + (to.x - a.x) * f, y: a.y + (to.y - a.y) * f };
      paintRef.current();
      if (p < 1) anim.current = requestAnimationFrame(go);
    };
    anim.current = requestAnimationFrame(go);
  };
  const fit = (pts: { x: number; y: number }[], max = 1.6, bottom = 250) => {
    if (!pts.length) return;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), [w, h] = size.current as [number, number];
    const k = Math.min(max, (w - 70) / Math.max(1, x1 - x0), (h - bottom - 110) / Math.max(1, y1 - y0));
    fly({ k: Math.max(MIN, k), x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (bottom - 90) / 2 / Math.max(MIN, k) });
  };
  const all = () => { const [x0, y0, x1, y1] = m.bounds; fit([{ x: x0, y: y0 }, { x: x1, y: y1 }], 1, 165); };

  useEffect(() => {
    const el = canvas.current!;
    const o = new ResizeObserver(() => {
      const first = !size.current[0];
      size.current = [el.clientWidth, el.clientHeight];
      const d = Math.min(3, devicePixelRatio);
      el.width = el.clientWidth * d; el.height = el.clientHeight * d;
      if (first) {
        const n = focusNote.value ? m.byId.get(focusNote.value) : undefined;
        focusNote.set(null);
        // Arrivo dalle note: si parte vicino alla nota che si stava guardando e ci si allontana.
        if (n) { cam.current = { x: n.x, y: n.y, k: 3.4 }; setChosen(n.id); setTimeout(() => fly({ x: n.x, y: n.y, k: 0.95 }, 650), 40); } else if (fresh.current) { cam.current = { x: 0, y: 0, k: 0.03 }; all(); }
        fresh.current = false;
      }
      paintRef.current();
    });
    o.observe(el);
    void document.fonts.load(`700 14px 'Overpass Variable'`).then(() => paintRef.current());
    return () => { o.disconnect(); cancelAnimationFrame(anim.current); };
  }, []);

  useEffect(() => { if (focus) fit([...near].map((id) => m.byId.get(id)).filter((n) => !!n), 1.8, 300); }, [focus]);
  useEffect(() => {
    if (!q.trim()) { setHits(null); return; }
    let live = true;
    const id = setTimeout(() => { void app.a.search(q, {}, 60).then((h) => { if (live) setHits(h.map((x) => x.card).filter((c) => m.byId.has(c.id))); }); }, 140);
    return () => { live = false; clearTimeout(id); };
  }, [q, m]);
  const go = (id: string) => { const n = m.byId.get(id); if (n) { setChosen(id); fly({ x: n.x, y: n.y + 60 / 1.5, k: 1.5 }); } };
  const clear = () => { setChosen(null); setFocus(null); setRoute(null); };
  useBack(!!(chosen || focus || route), clear);
  useBack(!!hits, () => setQ(''));

  // ---------- gesti
  const act = useRef({ chosen, focus, route, m, hidden });
  act.current = { chosen, focus, route, m, hidden };
  useEffect(() => {
    const el = canvas.current!;
    const ptr = new Map<number, { x: number; y: number }>();
    let start = { x: 0, y: 0, t: 0 }, moved = false, hold: ReturnType<typeof setTimeout> | undefined, held: MetroNote | null = null, v = { x: 0, y: 0 }, last = 0, tapAt = 0;
    const world = (x: number, y: number) => ({ x: (x - size.current[0]! / 2) / cam.current.k + cam.current.x, y: (y - size.current[1]! / 2) / cam.current.k + cam.current.y });
    const at = (x: number, y: number, reach = 26): MetroNote | null => {
      const p = world(x, y), r = reach / cam.current.k;
      if (cam.current.k * 26 < 5 && !scene.current.lit) return null;
      let best: MetroNote | null = null, d = r;
      for (const n of act.current.m.notes) { if (act.current.hidden.has(n.line) || (scene.current.lit && !scene.current.lit.has(n.id) && scene.current.lit.size && cam.current.k * 26 < 5)) continue; const e = Math.hypot(n.x - p.x, n.y - p.y); if (e < d) { d = e; best = n; } }
      return best;
    };
    const zoom = (f: number, x: number, y: number) => { const p = world(x, y), k = Math.min(MAX, Math.max(MIN, cam.current.k * f)); cam.current = { k, x: p.x - (x - size.current[0]! / 2) / k, y: p.y - (y - size.current[1]! / 2) / k }; paintRef.current(); };
    const xy = (e: PointerEvent | WheelEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      cancelAnimationFrame(anim.current);
      const p = xy(e);
      ptr.set(e.pointerId, p);
      clearTimeout(hold);
      if (ptr.size === 1) {
        start = { ...p, t: performance.now() }; moved = false; held = null; v = { x: 0, y: 0 }; last = performance.now();
        const n = at(p.x, p.y);
        if (n && !act.current.route) hold = setTimeout(() => { held = n; app.p.haptic('medium'); setChosen(n.id); setFocus(null); }, 400);
      } else { moved = true; held = null; drag.current = null; }
    };
    const move = (e: PointerEvent) => {
      const o = ptr.get(e.pointerId);
      if (!o) return;
      const p = xy(e);
      if (ptr.size >= 2) {
        const [a, b] = [...ptr.values()] as [typeof p, typeof p];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        ptr.set(e.pointerId, p);
        const [c, d] = [...ptr.values()] as [typeof p, typeof p];
        const m2 = { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 };
        cam.current = { ...cam.current, x: cam.current.x - (m2.x - mid.x) / cam.current.k, y: cam.current.y - (m2.y - mid.y) / cam.current.k };
        zoom(Math.hypot(c.x - d.x, c.y - d.y) / Math.max(1, d0), m2.x, m2.y);
        return;
      }
      ptr.set(e.pointerId, p);
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 9) return;
      moved = true;
      clearTimeout(hold);
      if (held) { const over = at(p.x, p.y, 34); if (over && over.id !== held.id && over.id !== drag.current?.over?.id) app.p.haptic('light'); drag.current = { from: held, ...p, over: over && over.id !== held.id ? over : null }; paintRef.current(); return; }
      const now = performance.now(), dt = Math.max(1, now - last);
      last = now;
      v = { x: v.x * 0.6 + ((p.x - o.x) / dt) * 0.4, y: v.y * 0.6 + ((p.y - o.y) / dt) * 0.4 };
      cam.current = { ...cam.current, x: cam.current.x - (p.x - o.x) / cam.current.k, y: cam.current.y - (p.y - o.y) / cam.current.k };
      paintRef.current();
    };
    const up = (e: PointerEvent) => {
      if (!ptr.delete(e.pointerId)) return;
      clearTimeout(hold);
      if (ptr.size) return;
      const p = xy(e);
      if (drag.current) { const { from, over } = drag.current; drag.current = null; held = null; paintRef.current(); if (over) setLink({ from: from.id, to: over.id }); return; }
      if (held) { setFocus(held.id); held = null; return; }
      if (e.type === 'pointercancel') return;
      if (moved) { if (performance.now() - last < 60 && Math.hypot(v.x, v.y) > 0.15 && !calm()) { let t0 = performance.now(); const glide = (now: number) => { const dt = now - t0; t0 = now; v = { x: v.x * Math.pow(0.996, dt), y: v.y * Math.pow(0.996, dt) }; cam.current = { ...cam.current, x: cam.current.x - (v.x * dt) / cam.current.k, y: cam.current.y - (v.y * dt) / cam.current.k }; paintRef.current(); if (Math.hypot(v.x, v.y) > 0.02) anim.current = requestAnimationFrame(glide); }; anim.current = requestAnimationFrame(glide); } return; }
      const { chosen: ch, route: rt, m: mm } = act.current;
      const lab = labels.current.find((l) => p.x > l.x - 6 && p.x < l.x + l.w + 6 && p.y > l.y - 8 && p.y < l.y + l.h + 8);
      const n = at(p.x, p.y);
      if (rt && rt.steps === undefined) { if (n && n.id !== rt.from) { const steps = findRoute(mm, rt.from, n.id); setRoute({ from: rt.from, steps }); if (steps) fit(steps.map((s) => mm.byId.get(s.id)!), 1.6, 300); } return; }
      if (n && (cam.current.k > 0.42 || !lab)) { if (n.id === ch) open({ name: 'note', id: n.id }); else { setChosen(n.id); app.p.haptic('light'); } return; }
      if (lab) { const l = mm.lines.find((x) => x.id === lab.line)!; fit(l.pts.map(([x, y]) => ({ x, y })), 0.9, 130); return; }
      const w = world(p.x, p.y);
      let stop: { x: number; y: number } | null = null, d = 34 / cam.current.k;
      for (const l of mm.lines) for (const s of l.stops) { const q2 = Math.hypot(s.x - w.x, s.y - w.y); if (s.count && q2 < d) { d = q2; stop = s; } }
      if (stop && cam.current.k < 0.8) { fly({ x: stop.x, y: stop.y, k: 1.15 }); return; }
      const now = performance.now();
      if (now - tapAt < 320) { fly({ ...w, k: Math.min(MAX, cam.current.k * 2.4) }, 260); tapAt = 0; return; }
      tapAt = now;
      if (ch) clear();
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const p = xy(e); zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('wheel', wheel, { passive: false });
    return () => { clearTimeout(hold); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel); };
  }, []);

  const note = chosen ? m.byId.get(chosen) : undefined;
  const line = note && m.lines.find((l) => l.id === note.line);
  const step = (f: number) => fly({ ...cam.current, k: Math.min(MAX, Math.max(MIN, cam.current.k * f)) }, 240);
  const proposals = focus ? m.links.filter((l) => l.suggested && (l.a === focus || l.b === focus)) : [];
  return (
    <main className="screen tabbed">
      <canvas ref={canvas} className="net" role="img" aria-label={t('net.aria', { n: m.notes.length, l: m.lines.length })} data-testid="net" />
      <div className="net-ui net-top">
        <IconButton icon={CaretLeftIcon} label={t('net.back')} onClick={() => tab.set('home')} />
        <div className="searchbox"><MagnifyingGlassIcon size={20} weight="bold" aria-hidden /><input type="search" value={q} placeholder={t('net.search')} aria-label={t('net.search')} onChange={(e) => setQ(e.target.value)} />{q && <IconButton icon={XIcon} label={t('clear')} onClick={() => setQ('')} />}</div>
        <IconButton icon={ListBulletsIcon} label={t('net.list')} onClick={onList} />
        <IconButton icon={FunnelIcon} label={t('filters')} on={hidden.size > 0 || lonely || !sugg} onClick={() => setFilters(true)} />
      </div>
      {hits && <div className="net-hits">{hits.length ? hits.slice(0, 6).map((h) => <button key={h.id} type="button" className="item" onClick={() => { setQ(''); go(h.id); (document.activeElement as HTMLElement | null)?.blur(); }}><Bullet cat={catOf(h.category_id)} size={26} /><span>{h.title || t(`kind.${h.kind}`)}</span></button>) : <p className="p">{t('search.none')}</p>}</div>}
      {!note && !route && <div className="net-side"><IconButton icon={PlusIcon} label={t('zoomIn')} onClick={() => step(1.8)} /><IconButton icon={MinusIcon} label={t('zoomOut')} onClick={() => step(1 / 1.8)} /><IconButton icon={ArrowsOutIcon} label={t('net.all')} onClick={all} /></div>}
      {lonely && !note && !route && <div className="net-card"><p style={{ padding: 16, display: 'block' }}>{t('net.lonely', { n: m.notes.filter((n) => !n.degree).length })}</p></div>}
      {route ? (
        <div className="net-card" role="status">
          <button type="button" style={{ '--line': 'var(--ink)' } as React.CSSProperties} onClick={() => { if (route.steps) setSteps(true); }}>
            <b>{route.steps === undefined ? t('route.pick') : route.steps ? t('route.found', { n: route.steps.length - 2 }) : t('route.none')}</b>
            <p>{route.steps ? route.steps.map((s) => m.byId.get(s.id)!.title).join(' → ') : route.steps === null ? t('route.noneText') : t('route.pickText')}</p></button>
          <footer>{route.steps && <Button icon={ListBulletsIcon} onClick={() => setSteps(true)}>{t('route.steps')}</Button>}<Button icon={XIcon} onClick={() => { setRoute(null); }}>{t('close')}</Button></footer>
        </div>
      ) : note && (
        <div className="net-card" style={lineStyle(line?.color)}>
          <button type="button" onClick={() => open({ name: 'note', id: note.id })}><b>{note.title || t(`kind.${note.kind}`)}</b><p>{note.excerpt || (note.degree ? t('net.links', { n: note.degree }) : t('net.alone'))}</p></button>
          {proposals.slice(0, 2).map((l) => { const o = m.byId.get(l.a === focus ? l.b : l.a)!; return <div key={l.id} className="proposal" style={{ margin: '0 12px 10px' }}><span>{o.title}<small>{reasonText(l.reason)}, {Math.round(l.confidence * 100)}%</small></span><IconButton icon={XIcon} label={t('reject')} onClick={() => void app.a.reject(l.id)} /><IconButton icon={CheckIcon} label={t('accept')} onClick={() => { app.p.haptic('success'); void app.a.accept(l.id); }} /></div>; })}
          <footer><Button icon={ShareNetworkIcon} onClick={() => setFocus(focus === note.id ? null : note.id)}>{focus === note.id ? t('net.allNotes') : t('net.focus')}</Button><Button icon={LinkSimpleIcon} onClick={() => setLink({ from: note.id })}>{t('link')}</Button><Button icon={PathIcon} onClick={() => { setFocus(null); setRoute({ from: note.id, steps: undefined }); }}>{t('route')}</Button></footer>
        </div>
      )}
      {link && <LinkSheet from={link.from} to={link.to} onClose={() => setLink(null)} />}
      {steps && route?.steps && <Sheet title={t('route')} onClose={() => setSteps(false)}>{route.steps.map((s) => { const n = m.byId.get(s.id)!; return <button key={s.id} type="button" className="conn" style={lineStyle(m.lines.find((l) => l.id === n.line)?.color)} onClick={() => open({ name: 'note', id: s.id })}><small>{s.via === 'start' ? t('route.start') : s.via === 'link' ? t(`link.${s.type}`) : t('route.line', { name: catOf(s.line)?.name ?? '' })}</small><b>{n.title}</b></button>; })}</Sheet>}
      {filters && <Sheet title={t('filters')} onClose={() => setFilters(false)}>
        <h3 className="sec-h">{t('net.lines')}</h3>
        <div className="chips wrap">{m.lines.map((l) => <CatChip key={l.id} cat={catOf(l.id)} on={!hidden.has(l.id)} onClick={() => { const h = new Set(hidden); if (!h.delete(l.id)) h.add(l.id); setHidden(h); }} />)}</div>
        <Switch label={t('net.showSugg')} hint={t('net.showSuggHint')} on={sugg} onChange={setSugg} />
        <Switch label={t('net.showLonely')} hint={t('net.showLonelyHint')} on={lonely} onChange={(v) => { setLonely(v); if (v) { clear(); say(t('net.lonely', { n: m.notes.filter((n) => !n.degree).length })); } }} />
      </Sheet>}
    </main>
  );
}

/** Le stesse informazioni in forma di elenco, per chi usa un lettore di schermo o preferisce leggere. */
function NetList({ m, onMap }: { m: Metro; onMap: () => void }) {
  const [line, setLine] = useState<string | null>(null);
  const near = useMemo(() => { const x = new Map<string, string[]>(); for (const l of m.links) if (!l.suggested) { x.set(l.a, [...(x.get(l.a) ?? []), l.b]); x.set(l.b, [...(x.get(l.b) ?? []), l.a]); } return x; }, [m]);
  return (
    <main className="screen tabbed">
      <header className="head"><h1>{t('network')}</h1><Button icon={ShareNetworkIcon} onClick={onMap}>{t('net.map')}</Button></header>
      <div className="scroll">{m.lines.map((l) => <section key={l.id}>
        <button type="button" className="item" aria-expanded={line === l.id} onClick={() => setLine(line === l.id ? null : l.id)}><Bullet cat={catOf(l.id)} size={36} /><span>{l.name || t('noCategory')}<small>{t('n.notes', { n: l.count })}</small></span></button>
        {line === l.id && m.notes.filter((n) => n.line === l.id).reverse().slice(0, 300).map((n) => <button key={n.id} type="button" className="conn" style={lineStyle(l.color)} onClick={() => open({ name: 'note', id: n.id })}><b>{n.title || t(`kind.${n.kind}`)}</b><small>{near.get(n.id)?.length ? t('net.linkedTo', { names: near.get(n.id)!.map((i) => m.byId.get(i)!.title).slice(0, 4).join('; ') }) : t('net.alone')}</small></button>)}
      </section>)}</div>
    </main>
  );
}
