import { CheckIcon, XIcon } from '@phosphor-icons/react';
import type { Card, Suggestion } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app, cats, catOf, close, open, say, useLive, type Cat } from '../app';
import { actorName, reasonText, t } from '../i18n';
import { PlaceSheet } from './StudySheets';
import { Bullet, Button, Empty, lineStyle, Top } from '../ui';

export async function suggestionLabel(s: Suggestion): Promise<{ text: string; verb: string; cat?: Pick<Cat, 'color' | 'icon'>; detail?: string }> {
  const p = JSON.parse(s.payload) as Record<string, string>;
  if (s.kind === 'category') { const c = catOf(p.category_id); return { verb: t('sug.category'), text: c?.name ?? '?', cat: c }; }
  if (s.kind === 'new_category') return { verb: t('sug.new_category'), text: p.name!, cat: { color: p.color ?? 'red', icon: p.icon ?? 'tag' } };
  if (s.kind === 'tag') return { verb: t('sug.tag'), text: `#${p.name}` };
  if (s.kind === 'link') { const c = await app.a.card(p.to!); return { verb: t('sug.link', { type: t(`link.${p.type ?? 'related'}`) }), text: c?.title || '?', cat: catOf(c?.category_id), detail: c?.excerpt }; }
  return { verb: t(`sug.${s.kind}`), text: p.value ?? '', detail: s.kind === 'question' ? p.answer : p.quote };
}
export const needsPlace = async (s: Suggestion): Promise<boolean> => s.kind === 'question' && !(await app.a.study.topicsOf(s.note_id)).some((x) => !x.archived);
type Item = { key: string; card: Card; by?: string } & ({ s: Suggestion; l: Awaited<ReturnType<typeof suggestionLabel>> } | { s: null; l: null });

export function Review() {
  const list = cats.use();
  const items = useLive(async (): Promise<Item[]> => {
    const fresh = (await app.a.db.query<{ id: string }>(`SELECT id FROM notes WHERE pending = 1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 20`)).map((r) => r.id);
    const by = new Map((await app.a.db.query<{ id: string; actor_id: string }>(`SELECT entity_id AS id, actor_id FROM events WHERE entity = 'notes' AND op = 'create' AND actor_kind = 'agent' AND entity_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(fresh)])).map((r) => [r.id, r.actor_id]));
    const sugg = await app.a.suggestions(undefined, 40);
    const cards = new Map((await app.a.cards([...new Set([...fresh, ...sugg.map((s) => s.note_id)])])).map((c) => [c.id, c]));
    return [...fresh.map((id): Item => ({ key: id, card: cards.get(id)!, by: by.get(id), s: null, l: null })), ...(await Promise.all(sugg.filter((s) => !fresh.includes(s.note_id)).map(async (s): Promise<Item> => ({ key: s.id, card: cards.get(s.note_id)!, s, l: await suggestionLabel(s) }))))];
  }, [list]);
  const total = useLive(() => app.a.counts().then((c) => c.review), []);
  const [gone, setGone] = useState<string[]>([]);
  const left = items?.filter((i) => !gone.includes(i.key)) ?? [];
  const [placing, setPlacing] = useState<Item | null>(null);
  const decide = async (i: Item, yes: boolean, topic?: string) => {
    // Una domanda vive in un argomento: se la nota non ne ha uno, lo sceglie la persona.
    if (yes && !topic && i.s && (await needsPlace(i.s))) { setPlacing(i); return; }
    setGone((g) => [...g, i.key]);
    app.p.haptic('light');
    if (i.s) await (yes ? app.a.accept(i.s.id, topic ? { topic } : undefined) : app.a.reject(i.s.id));
    else if (yes) await app.a.updateNote(i.card.id, { pending: false });
    else await app.a.trash([i.card.id]);
    say(yes ? t('accepted') : t('rejected'), t('undo'), () => {
      void (async () => {
        if (i.s) await app.a.undecide(i.s.id);
        else await app.a.store.mutate([{ entity: 'notes', id: i.card.id, patch: { pending: 1, deleted_at: null } }]);
        setGone((g) => g.filter((k) => k !== i.key));
      })();
    });
  };
  return (
    <main className="screen over">
      <Top title={t('sort')} onBack={close}>{!!total && <b style={{ paddingRight: 16 }}>{total}</b>}</Top>
      {items && !left.length ? <div className="scroll"><Empty title={t('review.empty')} text={t('review.emptyText')} /></div> : <>
        <div className="deck">{left.slice(0, 2).reverse().map((i) => <Ticket key={i.key} i={i} top={i === left[0]} onDecide={(y) => void decide(i, y)} />)}</div>
        <div className="deck-btns"><Button icon={XIcon} disabled={!left.length} onClick={() => void decide(left[0]!, false)}>{t('reject')}</Button><Button kind="primary" icon={CheckIcon} disabled={!left.length} onClick={() => void decide(left[0]!, true)}>{t('accept')}</Button></div></>}
      {placing && <PlaceSheet chosen={[]} onPick={(id) => { const i = placing; setPlacing(null); void decide(i, true, id); }} onClose={() => setPlacing(null)} />}
    </main>
  );
}
function Ticket({ i, top, onDecide }: { i: Item; top: boolean; onDecide: (yes: boolean) => void }) {
  const el = useRef<HTMLElement>(null);
  const x0 = useRef<number | null>(null);
  const dx = useRef(0);
  const yes = useRef<HTMLSpanElement>(null), no = useRef<HTMLSpanElement>(null);
  const paint = (x: number, ease = false) => {
    dx.current = x;
    el.current!.style.transition = ease ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none';
    el.current!.style.transform = x ? `translateX(${x}px) rotate(${x / 28}deg)` : '';
    yes.current!.style.opacity = String(Math.min(1, Math.max(0, x / 90)));
    no.current!.style.opacity = String(Math.min(1, Math.max(0, -x / 90)));
  };
  const end = () => {
    if (x0.current === null) return;
    x0.current = null;
    const x = dx.current;
    if (Math.abs(x) > 100) { paint(Math.sign(x) * innerWidth * 1.3, true); setTimeout(() => onDecide(x > 0), 170); } else paint(0, true);
  };
  useEffect(() => { if (top) paint(0, true); }, [top]);
  const color = i.l?.cat?.color ?? catOf(i.card.category_id)?.color;
  return (
    <article ref={el} className={`ticket${top ? '' : ' under'}`} style={lineStyle(color)} aria-hidden={!top}
      onPointerDown={(e) => { if (top) { x0.current = e.clientX; } }}
      onPointerMove={(e) => { if (x0.current === null) return; const x = e.clientX - x0.current; if (Math.abs(x) > 8 && !el.current!.hasPointerCapture(e.pointerId)) el.current!.setPointerCapture(e.pointerId); if (Math.abs(x) > 8) paint(x); }} onPointerUp={end} onPointerCancel={end}>
      <header>{i.l?.cat && <Bullet cat={i.l.cat} size={40} />}<span>{i.s ? <><small style={{ display: 'block', fontWeight: 600 }}>{i.l.verb}</small>{i.l.text.slice(0, 160)}</> : t('sug.fromAgent', { name: actorName('agent', i.by ?? '', null) })}</span></header>
      <div>
        <h2>{i.card.title || t(`kind.${i.card.kind}`)}</h2>
        {i.card.excerpt && <p>{i.card.excerpt}</p>}
        {i.l?.detail && <p className="why">{i.l.text}<br />{i.l.detail}</p>}
        {i.s?.reason && <p className="why">{reasonText(i.s.reason)}</p>}
        {i.s && i.s.actor_kind !== 'system' && <p>{actorName(i.s.actor_kind, i.s.actor_id, i.s.model)}</p>}
        <p><Button kind="ghost" onClick={() => open({ name: 'note', id: i.card.id })}>{t('openIt')}</Button></p>
      </div>
      <span ref={yes} className="verdict yes" aria-hidden>{t('accept')}</span><span ref={no} className="verdict no" aria-hidden>{t('reject')}</span>
    </article>
  );
}
