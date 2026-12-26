import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { useT } from '../i18n';

/* ================= Toast e annullamento (A6) ================= */

interface ToastItem {
  id: number;
  message: string;
  kind: 'info' | 'error' | 'ok';
  undo?: () => void;
  timer?: ReturnType<typeof setTimeout>;
  commit?: () => void;
}

export const toasts = signal<ToastItem[]>([]);
let seq = 0;

function remove(id: number) {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

export function toast(message: string, kind: ToastItem['kind'] = 'info', ms = 2600) {
  const id = ++seq;
  const item: ToastItem = { id, message, kind };
  item.timer = setTimeout(() => remove(id), kind === 'error' ? Math.max(ms, 6000) : ms);
  toasts.value = [...toasts.value, item].slice(-3);
}

/**
 * Eliminazione annullabile per 5 secondi. `undo` ripristina; `commit` (facoltativo) rende definitiva
 * l'operazione alla scadenza, per esempio cancellando i file delle foto.
 */
export function undoable(
  message: string,
  undo: () => void | Promise<void>,
  commit?: () => void | Promise<void>,
) {
  // una nuova eliminazione rende definitive le precedenti
  flushUndo();
  const id = ++seq;
  const item: ToastItem = {
    id,
    message,
    kind: 'info',
    undo: () => void undo(),
    commit: commit ? () => void commit() : undefined,
  };
  item.timer = setTimeout(() => {
    item.commit?.();
    remove(id);
  }, 5000);
  toasts.value = [...toasts.value, item].slice(-3);
}

export function flushUndo() {
  for (const t of toasts.value) {
    if (t.undo) {
      clearTimeout(t.timer);
      t.commit?.();
      remove(t.id);
    }
  }
}

export function Toasts() {
  const t = useT();
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.value.map((it) => (
        <div
          key={it.id}
          class={'toast' + (it.kind === 'error' ? ' toast-error' : '')}
          role={it.kind === 'error' ? 'alert' : undefined}
        >
          <span class="msg">{it.message}</span>
          {it.undo && (
            <button
              type="button"
              onClick={() => {
                clearTimeout(it.timer);
                remove(it.id);
                it.undo!();
              }}
            >
              {t.common.undo}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/* ================= Finestre di dialogo proprie (A6) ================= */

interface DialogState {
  id: number;
  render: (close: (v: unknown) => void) => ComponentChildren;
  resolve: (v: unknown) => void;
  label: string;
}
export const dialogs = signal<DialogState[]>([]);

export function openDialog<T>(
  label: string,
  render: (close: (v: T | null) => void) => ComponentChildren,
): Promise<T | null> {
  return new Promise((resolve) => {
    const id = ++seq;
    dialogs.value = [
      ...dialogs.value,
      { id, label, render: render as DialogState['render'], resolve: resolve as (v: unknown) => void },
    ];
  });
}

export function confirmDialog(o: {
  title: string;
  body?: string;
  confirm: string;
  danger?: boolean;
  cancel?: string;
}): Promise<boolean> {
  return openDialog<boolean>(o.title, (close) => <ConfirmBody {...o} close={close} />).then((v) => !!v);
}

function ConfirmBody(o: {
  title: string;
  body?: string;
  confirm: string;
  danger?: boolean;
  cancel?: string;
  close: (v: boolean | null) => void;
}) {
  const t = useT();
  return (
    <>
      <h2>{o.title}</h2>
      {o.body && <p>{o.body}</p>}
      <div class="dialog-actions">
        <button type="button" class="btn" data-autofocus onClick={() => o.close(false)}>
          {o.cancel ?? t.common.cancel}
        </button>
        <button
          type="button"
          class={'btn ' + (o.danger ? 'btn-danger' : 'btn-primary')}
          onClick={() => o.close(true)}
        >
          {o.confirm}
        </button>
      </div>
    </>
  );
}

/** Scelta tra più opzioni (es. ambito di modifica delle ricorrenze). */
export function chooseDialog<T extends string>(
  title: string,
  body: string,
  options: { value: T; label: string }[],
): Promise<T | null> {
  return openDialog<T>(title, (close) => (
    <ChooseBody title={title} body={body} options={options} close={close} />
  ));
}
function ChooseBody<T extends string>(p: {
  title: string;
  body: string;
  options: { value: T; label: string }[];
  close: (v: T | null) => void;
}) {
  const t = useT();
  return (
    <>
      <h2>{p.title}</h2>
      <p>{p.body}</p>
      <div class="dialog-actions vertical">
        {p.options.map((o, i) => (
          <button
            type="button"
            key={o.value}
            class={'btn' + (i === 0 ? ' btn-primary' : '')}
            data-autofocus={i === 0 ? true : undefined}
            onClick={() => p.close(o.value)}
          >
            {o.label}
          </button>
        ))}
        <button type="button" class="btn btn-ghost" onClick={() => p.close(null)}>
          {t.common.cancel}
        </button>
      </div>
    </>
  );
}

export function Dialogs() {
  return (
    <>
      {dialogs.value.map((d) => (
        <DialogFrame key={d.id} d={d} />
      ))}
    </>
  );
}

function DialogFrame({ d }: { d: DialogState }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = (v: unknown) => {
    dialogs.value = dialogs.value.filter((x) => x.id !== d.id);
    d.resolve(v);
  };
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    (
      el.querySelector<HTMLElement>('[data-autofocus]') ??
      el.querySelector<HTMLElement>('button, input, select, textarea')
    )?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(null);
      } else if (e.key === 'Tab') trapFocus(el, e);
    };
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div class="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && close(null)}>
      <div ref={ref} class="dialog" role="alertdialog" aria-modal="true" aria-label={d.label}>
        {d.render(close)}
      </div>
    </div>
  );
}

export function trapFocus(el: HTMLElement, e: KeyboardEvent) {
  const f = [
    ...el.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!f.length) return;
  const first = f[0]!,
    last = f[f.length - 1]!;
  if (!el.contains(document.activeElement)) {
    // il fuoco era fuori (elemento rimosso): rientra dallo strato
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}
