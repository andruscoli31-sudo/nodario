import type { Archive } from './archive.ts';
import { SYSTEM } from './store.ts';
import { fold, queryParts, terms } from './text.ts';

/**
 * Suggerimenti sul dispositivo, senza AI. Impara dalle scelte: le note già ordinate sono gli esempi,
 * e una categoria rifiutata per note simili perde peso.
 */
export async function suggestLocally(a: Archive, noteId: string): Promise<void> {
  const note = await a.note(noteId);
  if (!note || note.deleted_at) return;
  const near = await a.similar(noteId, 15);
  const text = ` ${queryParts(await a.fullText(noteId, 8000)).map((p) => p.text).join(' ')} `;
  if (!note.category_id) {
    const cats = await a.categories();
    const score = new Map<string, number>();
    const q = near.map(() => '?').join(',') || "''";
    const ids = near.map((n) => n.id);
    const byId = new Map((await a.db.query<{ id: string; category_id: string | null }>(`SELECT id, category_id FROM notes WHERE id IN (${q})`, ids)).map((r) => [r.id, r.category_id]));
    for (const n of near) { const c = byId.get(n.id); if (c) score.set(c, (score.get(c) ?? 0) + n.score); }
    for (const c of cats) {
      const names = queryParts(c.name).map((p) => p.text);
      if (names.length && names.every((n) => text.includes(` ${n} `) || (n.length > 4 && text.includes(` ${n.slice(0, -1)}`)))) score.set(c.id, (score.get(c.id) ?? 0) + 0.7);
    }
    for (const r of await a.db.query<{ payload: string }>(`SELECT payload FROM suggestions WHERE kind = 'category' AND status = 'rejected' AND note_id IN (${q})`, ids)) {
      const c = (JSON.parse(r.payload) as { category_id: string }).category_id;
      if (score.has(c)) score.set(c, score.get(c)! - 0.35);
    }
    const [best, second] = [...score.entries()].filter(([c]) => cats.some((x) => x.id === c)).sort((x, y) => y[1] - x[1]);
    if (best && best[1] > 0.3 && best[1] > (second?.[1] ?? 0) * 1.25) {
      const example = near.find((n) => byId.get(n.id) === best[0]);
      await a.suggest({ note_id: noteId, kind: 'category', payload: { category_id: best[0] }, confidence: Math.min(0.95, 0.4 + best[1] / 3), reason: example ? `shared:${example.shared.slice(0, 3).join(', ')}` : 'name' }, SYSTEM);
    }
  }
  const mine = new Set((await a.noteTags(noteId)).map((t) => t.name));
  let n = 0;
  for (const t of await a.tags()) {
    if (n >= 2) break;
    if (mine.has(t.name) || fold(t.name).length < 2) continue;
    if (text.includes(` ${queryParts(t.name).map((p) => p.text).join(' ')} `)) { await a.suggest({ note_id: noteId, kind: 'tag', payload: { name: t.name }, confidence: 0.6, reason: 'mentioned' }, SYSTEM); n++; }
  }
  const linked = new Set((await a.db.query<{ x: string }>(`SELECT CASE WHEN from_id = ?1 THEN to_id ELSE from_id END AS x FROM links WHERE (from_id = ?1 OR to_id = ?1) AND deleted_at IS NULL`, [noteId])).map((r) => r.x));
  for (const s of near.filter((x) => x.score > 0.38 && x.shared.length > 2 && !linked.has(x.id)).slice(0, 1))
    await a.suggest({ note_id: noteId, kind: 'link', payload: { to: s.id, type: 'related' }, confidence: Math.min(0.9, 0.35 + s.score / 2), reason: `shared:${s.shared.slice(0, 4).join(', ')}` }, SYSTEM);
}
export const keywords = (s: string, n = 5): string[] => {
  const c = new Map<string, number>();
  for (const t of terms(s)) c.set(t, (c.get(t) ?? 0) + 1);
  return [...c].sort((x, y) => y[1] - x[1]).slice(0, n).map(([t]) => t.replaceAll(' ', ''));
};
