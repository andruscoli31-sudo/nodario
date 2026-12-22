import { MagnifyingGlassIcon, PlusIcon } from '@phosphor-icons/react';
import { cleanTags, LINK_TYPES, type Block, type Card, type LinkType, type Note } from '@nodario/core';
import { useEffect, useState } from 'react';
import { app, cats, say, useLive, type Cat } from '../app';
import { t } from '../i18n';
import { COLOR_NAMES, ICON_NAMES, iconOf } from '../palette';
import { Bullet, Button, IconButton, lineStyle, NoteRow, Sheet, Switch } from '../ui';

export function CategoryEditor({ cat, onClose, onDone }: { cat?: Cat; onClose: () => void; onDone?: (id: string) => void }) {
  const used = cats.value.map((c) => c.color);
  const [name, setName] = useState(cat?.name ?? '');
  const [color, setColor] = useState<string>(cat?.color ?? COLOR_NAMES.find((c) => !used.includes(c)) ?? 'red');
  const [icon, setIcon] = useState(cat?.icon ?? 'tag');
  const [priv, setPriv] = useState(!!cat?.private);
  const [remove, setRemove] = useState(false);
  const save = async () => {
    if (!name.trim()) return;
    if (cat) await app.a.updateCategory(cat.id, { name: name.trim(), color, icon, private: priv ? 1 : 0 });
    const id = cat?.id ?? (await app.a.createCategory({ name, color, icon, private: priv }));
    onDone?.(id);
    onClose();
  };
  if (remove && cat) return (
    <Sheet title={t('cat.remove')} onClose={onClose}>
      <p className="p">{t('cat.removeText', { n: cat.count })}</p>
      <button type="button" className="item" onClick={() => { void app.a.removeCategory(cat.id); onClose(); }}><Bullet /><span>{t('noCategory')}</span></button>
      {cats.value.filter((c) => c.id !== cat.id).map((c) => <button key={c.id} type="button" className="item" onClick={() => { void app.a.removeCategory(cat.id, c.id); say(t('cat.merged', { name: c.name })); onClose(); }}><Bullet cat={c} /><span>{t('cat.mergeInto', { name: c.name })}</span></button>)}
    </Sheet>
  );
  return (
    <Sheet title={cat ? t('cat.edit') : t('cat.new')} onClose={onClose}>
      <div className="conn-box" style={{ gap: 12 }}><Bullet cat={{ color, icon }} size={50} /><input className="input" value={name} autoFocus={!cat} placeholder={t('cat.name')} aria-label={t('cat.name')} autoCapitalize="sentences" maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} /></div>
      <h3 className="sec-h">{t('color')}</h3>
      <div className="colors">{COLOR_NAMES.map((c) => <button key={c} type="button" style={lineStyle(c)} aria-label={t(`color.${c}`)} aria-pressed={c === color} onClick={() => setColor(c)} />)}</div>
      <h3 className="sec-h">{t('icon')}</h3>
      <div className="colors icons">{ICON_NAMES.map((i) => { const I = iconOf(i); return <button key={i} type="button" aria-label={i} aria-pressed={i === icon} onClick={() => setIcon(i)}><I size={24} weight="fill" /></button>; })}</div>
      <Switch label={t('private')} hint={t('cat.privateHint')} on={priv} onChange={setPriv} />
      <Button kind="primary" className="wide" disabled={!name.trim()} onClick={() => void save()}>{t('save')}</Button>
      {cat && <Button kind="ghost" className="wide danger" onClick={() => setRemove(true)}>{t('cat.remove')}</Button>}
    </Sheet>
  );
}

export function CategorySheet({ value, onPick, onClose }: { value: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const list = cats.use();
  const [make, setMake] = useState(false);
  if (make) return <CategoryEditor onClose={() => setMake(false)} onDone={(id) => { onPick(id); onClose(); }} />;
  const pick = (id: string | null) => { onPick(id); onClose(); };
  return (
    <Sheet title={t('category')} onClose={onClose}>
      {list.map((c) => <button key={c.id} type="button" className="item" aria-pressed={value === c.id} onClick={() => pick(c.id)}><Bullet cat={c} size={32} /><span>{c.name}</span>{value === c.id && <b>✓</b>}</button>)}
      <button type="button" className="item" onClick={() => pick(null)}><Bullet size={32} /><span>{t('noCategory')}</span></button>
      <p style={{ marginTop: 16 }}><Button className="wide" icon={PlusIcon} onClick={() => setMake(true)}>{t('cat.new')}</Button></p>
    </Sheet>
  );
}

export function TagSheet({ value, onSave, onClose }: { value: string[]; onSave: (tags: string[]) => void | Promise<void>; onClose: () => void }) {
  const [tags, setTags] = useState(value);
  const [text, setText] = useState('');
  const all = useLive(() => app.a.tags(), []) ?? [];
  const typed = () => cleanTags(text.split(/[,，\n]/));
  const add = () => { setTags((x) => cleanTags([...x, ...typed()])); setText(''); };
  const near = all.filter((x) => !tags.includes(x.name) && (!text || x.name.includes(text.trim().toLowerCase().replace(/^#/, '')))).slice(0, 24);
  return (
    <Sheet title={t('tags')} onClose={onClose}>
      <div className="conn-box" style={{ gap: 8 }}><input className="input" autoFocus value={text} placeholder={t('tag.add')} aria-label={t('tag.add')} autoCapitalize="none" enterKeyHint="done" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} /><IconButton icon={PlusIcon} label={t('add')} disabled={!text.trim()} onClick={add} /></div>
      <div className="chips wrap" style={{ marginTop: 8 }}>{tags.map((x) => <button key={x} type="button" className="chip text on" aria-label={t('tag.remove', { name: x })} onClick={() => setTags(tags.filter((y) => y !== x))}>#{x} ×</button>)}{near.map((x) => <button key={x.name} type="button" className="chip text" onClick={() => { setTags([...tags, x.name]); setText(''); }}>#{x.name}</button>)}</div>
      <p style={{ marginTop: 16 }}><Button kind="primary" className="wide" onClick={() => { void onSave(cleanTags([...tags, ...typed()])); onClose(); }}>{t('save')}</Button></p>
    </Sheet>
  );
}

/** Collega una nota, o un suo passaggio, a un'altra nota o a un suo passaggio. */
export function LinkSheet({ from, range, to, onClose }: { from: string; range?: [number, number]; to?: string; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [target, setTarget] = useState<Note | null>(null);
  const [type, setType] = useState<LinkType>('related');
  const [part, setPart] = useState<string | null>(null);
  const [hits, setHits] = useState<Card[]>([]);
  useEffect(() => { if (to) void app.a.note(to).then((n) => setTarget(n ?? null)); }, [to]);
  useEffect(() => {
    let live = true;
    const id = setTimeout(async () => {
      const r = q.trim() ? (await app.a.search(q, {}, 30)).map((h) => h.card) : await app.a.cards((await app.a.similar(from, 8)).map((s) => s.id)).then(async (c) => [...c, ...(await app.a.list({}, 20)).filter((x) => !c.some((y) => y.id === x.id))]);
      if (live) setHits(r.filter((c) => c.id !== from));
    }, q ? 120 : 0);
    return () => { live = false; clearTimeout(id); };
  }, [q, from]);
  if (target) {
    const blocks = JSON.parse(target.blocks) as Block[];
    const save = async () => {
      const b = blocks.find((x) => x.id === part);
      const id = await app.a.link(from, target.id, { type, fromRange: range, toRange: b ? [b.start, b.end] : undefined });
      app.p.haptic('success');
      say(t('linked'), t('undo'), () => { if (id) void app.a.unlink(id); });
      onClose();
    };
    return (
      <Sheet title={t('link.how')} onClose={onClose} tall={blocks.length > 1}>
        <div className="chips wrap">{LINK_TYPES.map((x) => <button key={x} type="button" className={`chip text${x === type ? ' on' : ''}`} aria-pressed={x === type} onClick={() => setType(x)}>{t(`link.${x}`)}</button>)}</div>
        <p className="p">{t(`link.${type}.hint`)}</p>
        <Button kind="primary" className="wide" onClick={() => void save()}>{part ? t('link.toPart') : t('link.toNote')}</Button>
        {blocks.length > 1 && <><h3 className="sec-h">{t('link.pickPart')}</h3>{blocks.map((b) => <button key={b.id} type="button" className="item" aria-pressed={part === b.id} style={part === b.id ? { background: 'var(--sunk)' } : undefined} onClick={() => setPart(part === b.id ? null : b.id)}><span style={{ fontWeight: 400 }}>{target.body.slice(b.start, b.end)}</span></button>)}</>}
      </Sheet>
    );
  }
  return (
    <Sheet title={t('link.to')} onClose={onClose} tall>
      <div className="searchbox" style={{ margin: 0 }}><MagnifyingGlassIcon size={22} weight="bold" aria-hidden /><input type="search" value={q} placeholder={t('search.ph')} aria-label={t('search.ph')} onChange={(e) => setQ(e.target.value)} /></div>
      <div style={{ padding: '0 16px' }}>{hits.map((c) => <NoteRow key={c.id} card={c} onOpen={() => { void app.a.note(c.id).then((n) => setTarget(n ?? null)); }} />)}</div>
    </Sheet>
  );
}

export function TextSheet({ title, value, multiline, onSave, onClose }: { title: string; value: string; multiline?: boolean; onSave: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(value);
  return (
    <Sheet title={title} onClose={onClose}>
      {multiline ? <textarea className="input" autoFocus value={v} aria-label={title} onChange={(e) => setV(e.target.value)} /> : <input className="input" autoFocus value={v} aria-label={title} onChange={(e) => setV(e.target.value)} />}
      <p style={{ marginTop: 16 }}><Button kind="primary" className="wide" onClick={() => { onSave(v); onClose(); }}>{t('save')}</Button></p>
    </Sheet>
  );
}
