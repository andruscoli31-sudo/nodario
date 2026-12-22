import { fuse, type Embedder, type Filters, type Hit } from '@nodario/core';
import { app } from './app';
import { localEmbedder } from './local-model';

/** Il modello sul telefono ha la precedenza: è gratuito, privato e funziona senza rete. */
export async function embedder(): Promise<Embedder | null> {
  const l = await localEmbedder();
  if (l) return l;
  const c = await app.ai.config();
  if (!c.on || !c.meaning || !c.embedModel) return null;
  return { model: `${c.provider}:${c.embedModel}`, local: false, embed: async (t, k) => (await app.ai.embed(t, k)).vectors };
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Risultati testuali subito; quelli per significato si aggiungono appena pronti. */
export async function find(q: string, f: Filters, show: (h: Hit[]) => void, live: () => boolean = () => true): Promise<void> {
  const text = await app.a.search(q, f);
  show(text);
  const e = q.trim().length > 2 ? await embedder() : null;
  if (!e) return;
  // Mentre si scrive non si calcola a ogni lettera.
  await wait(e.local ? 250 : 700);
  if (!live()) return;
  try {
    const near = await app.mean.search(q, e, 20), ok = await app.a.matching(near.map((x) => x.id), f), have = new Set(text.map((h) => h.card.id));
    const extra = near.filter((x) => ok.has(x.id) && !have.has(x.id));
    if (!extra.length || !live()) return;
    show([...text, ...(await app.a.hits(new Map(extra.map((x) => [x.id, x.score])), q)).map((h) => ({ ...h, where: 'meaning' as const }))]);
  } catch (err) { console.warn('significato', (err as Error).message); }
}
export async function similarNotes(id: string, limit = 6): Promise<string[]> {
  const words = await app.a.similar(id, 12), e = await embedder();
  const near = e ? await app.mean.similar(id, e.model, 12) : [];
  if (!near.length) return words.slice(0, limit).map((x) => x.id);
  return [...fuse([words, near])].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([x]) => x);
}
/** Note che potrebbero contenere la risposta: parole in comune, ricerca esatta e significato. */
export async function relevant(question: string, limit = 14): Promise<string[]> {
  const lists: { id: string }[][] = [await app.a.near(question, 20, '', true), (await app.a.search(question, {}, 10)).map((h) => ({ id: h.card.id }))];
  const e = await embedder();
  if (e) try { lists.push(await app.mean.search(question, e, 15)); } catch { /* restano le parole */ }
  return [...fuse(lists)].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([x]) => x);
}
