import { useRef, useState } from 'preact/hooks';
import { useT } from '../../i18n';
import { DEFAULT_ORDER, hiddenPatch, isHidden, moveSection, type SectionId } from '../../model/sections';
import { settings, updateSettings } from '../../app/store';
import { Icon } from '../../ui/icons';
import './settings.css';

/**
 * «Ordine delle sezioni» (seconda mandata, punto 8): maniglia da trascinare (dito o mouse)
 * e frecce su/giù per tastiera e lettori di schermo. Ogni sezione si può nascondere.
 */
export function SectionsTool() {
  const t = useT();
  const s = settings.value;
  const [order, setOrder] = useState<SectionId[]>(s.sections.order);
  const [live, setLive] = useState('');
  const [dragging, setDragging] = useState<SectionId | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const drag = useRef<{ id: SectionId; pointer: number } | null>(null);

  const save = (next: SectionId[]) =>
    void updateSettings({ sections: { ...settings.peek().sections, order: next } });
  const announce = (id: SectionId, next: SectionId[]) =>
    setLive(t.sections.moved(t.sections.names[id]!, next.indexOf(id) + 1, next.length));

  const moveBy = (id: SectionId, dir: -1 | 1) => {
    const i = order.indexOf(id);
    const next = moveSection(order, i, i + dir);
    if (next === order) return;
    setOrder(next);
    save(next);
    announce(id, next);
    // il pulsante premuto può diventare disattivo (primo o ultimo): il fuoco resta sulla riga
    requestAnimationFrame(() => {
      const q = (d: number) => document.querySelector<HTMLButtonElement>(`[data-sec-move="${id}:${d}"]`);
      (q(dir)?.disabled ? q(-dir) : q(dir))?.focus();
    });
  };

  const onDown = (id: SectionId) => (e: PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id, pointer: e.pointerId };
    setDragging(id);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId || !listRef.current) return;
    const rows = [...listRef.current.querySelectorAll<HTMLElement>('[data-sec]')];
    const i = rows.findIndex((r) => r.dataset.sec === d.id);
    const prev = rows[i - 1]?.getBoundingClientRect();
    const next = rows[i + 1]?.getBoundingClientRect();
    // si scambia con la vicina appena il dito ne supera la metà
    if (prev && e.clientY < prev.top + prev.height / 2) setOrder((o) => moveSection(o, i, i - 1));
    else if (next && e.clientY > next.top + next.height / 2) setOrder((o) => moveSection(o, i, i + 1));
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setDragging(null);
    setOrder((o) => {
      save(o);
      announce(d.id, o);
      return o;
    });
  };

  const toggle = (id: SectionId, show: boolean) =>
    void updateSettings(hiddenPatch(settings.peek(), id, !show));

  return (
    <div class="stack sections-tool">
      <p class="hint">{t.sections.hint}</p>
      <ol class="sec-list" ref={listRef} data-testid="section-list">
        {order.map((id, i) => {
          const name = t.sections.names[id]!;
          const shown = !isHidden(s, id);
          return (
            <li
              key={id}
              data-sec={id}
              class={'sec-row' + (dragging === id ? ' dragging' : '') + (shown ? '' : ' off')}
            >
              <span
                class="sec-handle"
                role="img"
                aria-label={t.sections.drag(name)}
                title={t.sections.drag(name)}
                onPointerDown={onDown(id)}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
              >
                <Icon name="grip" />
              </span>
              <label class="check grow">
                <input
                  type="checkbox"
                  checked={shown}
                  aria-label={t.sections.show(name)}
                  onChange={(e) => toggle(id, (e.target as HTMLInputElement).checked)}
                />
                <span>{name}</span>
              </label>
              <button
                type="button"
                class="btn btn-ghost btn-icon"
                aria-label={t.sections.moveUp(name)}
                data-sec-move={`${id}:-1`}
                disabled={i === 0}
                onClick={() => moveBy(id, -1)}
              >
                <Icon name="up" />
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-icon"
                aria-label={t.sections.moveDown(name)}
                data-sec-move={`${id}:1`}
                disabled={i === order.length - 1}
                onClick={() => moveBy(id, 1)}
              >
                <Icon name="down" />
              </button>
            </li>
          );
        })}
      </ol>
      <p class="visually-hidden" aria-live="polite">
        {live}
      </p>
      <button
        type="button"
        class="btn"
        onClick={() => {
          setOrder([...DEFAULT_ORDER]);
          save([...DEFAULT_ORDER]);
        }}
      >
        {t.sections.reset}
      </button>
    </div>
  );
}
