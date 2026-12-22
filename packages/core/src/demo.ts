import type { Archive } from './archive.ts';
import { reblock } from './blocks.ts';
import { uuid } from './ids.ts';
import type { Change } from './store.ts';
import { cleanTags } from './archive.ts';
import { canonicalUrl } from './text.ts';

const TOPICS: [string, string, string, string[]][] = [
  ['Cucina', 'red', 'pot', ['farina', 'lievito', 'forno', 'impasto', 'basilico', 'risotto', 'brodo', 'zafferano', 'ricetta', 'cottura', '茶', '面条']],
  ['Cinese', 'yellow', 'translate', ['汉字', '拼音', '语法', '书法', 'toni', 'radicali', 'vocabolario', '学习', '声调', 'frase', 'caratteri', '北京']],
  ['Musica', 'violet', 'music', ['ritmo', 'accordo', 'sincope', 'batteria', 'armonia', 'metronomo', 'jazz', 'melodia', 'concerto', 'registrazione']],
  ['Viaggi', 'green', 'map', ['treno', 'biglietto', 'ostello', 'Lisbona', 'museo', 'sentiero', 'passaporto', 'mappa', 'quartiere', 'traghetto']],
  ['Scienza', 'blue', 'atom', ['neuroni', 'memoria', 'esperimento', 'ipotesi', 'cellula', 'quantistica', 'sonno', 'statistica', 'studio', 'corteccia']],
  ['Idee', 'orange', 'bulb', ['applicazione', 'progetto', 'prototipo', 'utente', 'interfaccia', 'schermata', 'servizio', 'abbonamento', 'nome', 'colore']],
  ['Libri', 'teal', 'book', ['romanzo', 'capitolo', 'autore', 'citazione', 'saggio', 'personaggio', 'traduzione', 'biblioteca', 'poesia', 'edizione']],
  ['Casa', 'pink', 'home', ['bolletta', 'contratto', 'riparazione', 'idraulico', 'vernice', 'mobile', 'garanzia', 'misure', 'balcone', 'piante']],
];
const COMMON = 'oggi ho scoperto che questa cosa funziona meglio quando si prova con calma e si confronta con altre note prese in passato perché alcuni dettagli cambiano il risultato finale'.split(' ');

/** Archivio di prova ripetibile, usato per misure e screenshot. Mai incluso nei dati dell'utente. */
export async function seedDemo(a: Archive, n: number, seed = 7): Promise<string[]> {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T>(x: T[]) => x[Math.floor(rnd() * x.length)]!;
  const cats: string[] = [];
  for (const [name, color, icon] of TOPICS) cats.push(await a.createCategory({ name, color, icon }));
  const ids: string[] = [];
  let bulk: Change[] = [];
  const flush = async () => { if (bulk.length) await a.store.mutate(bulk); bulk = []; };
  for (let i = 0; i < n; i++) {
    const k = Math.min(TOPICS.length - 1, Math.floor(rnd() * rnd() * TOPICS.length * 1.5));
    const w = TOPICS[k]![3];
    const line = (len: number) => Array.from({ length: len }, () => (rnd() < 0.3 ? pick(w) : pick(COMMON))).join(' ');
    const cap = (x: string) => x[0]!.toUpperCase() + x.slice(1);
    const body = `${cap(`${pick(w)} e ${pick(w)}: ${line(3)}`)}\n${cap(line(20 + Math.floor(rnd() * 60)))}.`;
    const url = rnd() < 0.12 ? `https://example.com/${k}/${i}` : null;
    const id = uuid(), at = a.now() - Math.floor(rnd() * 400 * 86_400_000);
    ids.push(id);
    bulk.push({ entity: 'notes', id, create: true, at, patch: { kind: 'text', title: null, body, blocks: JSON.stringify(reblock(body)), source_url: url, source_key: url && canonicalUrl(url), category_id: rnd() < 0.88 ? cats[k]! : null, private: 0, pinned: 0, pending: 0 } });
    if (rnd() < 0.5) for (const name of cleanTags([pick(w), pick(w)])) bulk.push({ entity: 'tags', create: true, at, patch: { note_id: id, name } });
    if (bulk.length > 600) await flush();
  }
  for (let i = 0; i < n * 0.35; i++) { const [x, y] = [pick(ids), pick(ids)]; if (x !== y) bulk.push({ entity: 'links', create: true, patch: { from_id: x, to_id: y, type: pick(['related', 'related', 'deepens', 'source', 'example', 'contradicts']) } }); }
  await flush();
  return ids;
}
