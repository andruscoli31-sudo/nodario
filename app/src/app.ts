import type { Ai, Archive, Category, Meaning, Queue, SimId, Sync } from '@nodario/core';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FillProps, RequestStep } from './screens/Bridge';
import type { CodeStart } from './screens/Lab';
import type { Platform } from './platform/types';

/** Oggetti creati una sola volta all'avvio. */
export const app = {} as { a: Archive; p: Platform; q: Queue; ai: Ai; mean: Meaning; sync: Sync };

/** Riesegue una lettura quando l'archivio cambia, raggruppando i cambiamenti ravvicinati. */
export function useLive<T>(fn: () => Promise<T>, deps: unknown[]): T | undefined {
  const [v, set] = useState<T>();
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    let live = true, run = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => { const n = ++run; latest.current().then((r) => { if (live && n === run) set(() => r); }, (e) => console.error(e)); };
    const later = () => { clearTimeout(timer); timer = setTimeout(go, 60); };
    go();
    app.a.store.listeners.add(later);
    return () => { live = false; clearTimeout(timer); app.a.store.listeners.delete(later); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}

export class Observable<T> {
  private subs = new Set<() => void>();
  constructor(public value: T) {}
  set(v: T): void { this.value = v; for (const s of this.subs) s(); }
  use(): T { return useSyncExternalStore((s) => { this.subs.add(s); return () => this.subs.delete(s); }, () => this.value); }
}

export type Cat = Category & { count: number };
export const cats = new Observable<Cat[]>([]);
export const catOf = (id: string | null | undefined): Cat | undefined => cats.value.find((c) => c.id === id);

// ---------- navigazione
/** `network` non ha un posto nella barra: è l'altra vista delle note. */
export type Tab = 'today' | 'courses' | 'home' | 'search' | 'network';
export type View =
  | { name: 'capture'; topic?: { id: string; name: string } } | { name: 'note'; id: string; at?: [number, number] } | { name: 'settings'; page?: string } | { name: 'ask'; q?: string }
  | { name: 'sort' } | { name: 'check' } | { name: 'course'; id: string } | { name: 'topic'; id: string } | { name: 'session'; size: number; course?: string; topic?: string; ahead?: boolean; ids?: string[] }
  | { name: 'exam' } | { name: 'result'; id: string } | { name: 'progress'; course?: string } | { name: 'hard'; course?: string }
  | { name: 'gaps'; course: string } | ({ name: 'fill' } & FillProps) | { name: 'request'; id: string; step?: RequestStep } | { name: 'explain'; topic: string } | { name: 'tutor'; topic: string }
  | { name: 'lab'; course?: string; topic?: string } | { name: 'code'; id?: string; start?: CodeStart } | { name: 'tool'; id?: string; start?: { course: string | null; topic: string | null } } | { name: 'project'; id: string } | { name: 'sim'; id: SimId; topic?: string };
export const tab = new Observable<Tab>('today');
export const stack = new Observable<View[]>([]);
export const open = (v: View): void => stack.set([...stack.value, v]);
export const close = (): void => {
  stack.set(stack.value.slice(0, -1));
  // Aperta dal Diario: chiudere la nota riporta là, al punto di prima.
  if (!stack.value.length && fromDiary.value) { fromDiary.set(false); app.p.diary.back(); }
};
export const fromDiary = new Observable(false);
/** Nota da mettere al centro quando si passa dalle note alla rete. */
export const focusNote = new Observable<string | null>(null);

const backs: { run: () => void; depth: number }[] = [];
/** Un foglio o una modalità aperta si chiude col gesto indietro prima della schermata. */
export function useBack(active: boolean, fn: () => void): void {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    if (!active) return;
    const h = { run: () => f.current(), depth: stack.value.length };
    backs.push(h);
    return () => { backs.splice(backs.indexOf(h), 1); };
  }, [active]);
}
export function goBack(): boolean {
  // Vale solo ciò che appartiene alla schermata in primo piano, non ciò che è rimasto aperto sotto.
  const h = backs.findLast((x) => x.depth >= stack.value.length);
  if (h) { h.run(); return true; }
  if (stack.value.length) { close(); return true; }
  fromDiary.set(false);
  if (tab.value === 'network') { tab.set('home'); return true; }
  if (tab.value !== 'today') { tab.set('today'); return true; }
  return false;
}

// ---------- messaggi brevi
export interface Toast { text: string; action?: string; run?: () => void; key: number }
export const toast = new Observable<Toast | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string, action?: string, run?: () => void): void {
  clearTimeout(timer);
  toast.set({ text, action, run, key: Date.now() });
  timer = setTimeout(() => toast.set(null), action ? 6000 : 3200);
}
