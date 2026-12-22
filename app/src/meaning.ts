import type { Filters, Hit } from '@nodario/core';
import { app } from './app';

/** Risultati testuali subito; quelli per significato si aggiungono appena pronti. */
export async function find(q: string, f: Filters, show: (h: Hit[]) => void): Promise<void> {
  show(await app.a.search(q, f));
}
