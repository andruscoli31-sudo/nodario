import { describe, expect, it } from 'vitest';
import { findQuote, leaks, readNote, readQuestion, readReply } from '../src/index.ts';

const Q = (n: number) => ({ topic: 'A1', kind: 'open', prompt: `Domanda ${n}?`, answer: `Risposta ${n}`, quote: `passo ${n}` });
const whole = { format: 'nodario/studio@1', request: 'ab12', block: 2, questions: [Q(1), Q(2), Q(3)] };
const names = (t: string) => readReply(t).items.map((x) => x.value.prompt);

describe('la risposta di un’AI', () => {
  it('si legge con testo intorno, in un blocco, in più blocchi o come solo elenco', () => {
    const j = JSON.stringify(whole, null, 2);
    for (const t of [j, `Ecco le domande:\n\`\`\`json\n${j}\n\`\`\`\nBuono studio {davvero}!`, `Usa [questo]: ${j}`]) { const r = readReply(t); expect(r).toMatchObject({ found: true, cut: false, request: 'ab12', block: 2, bad: [] }); expect(r.items).toHaveLength(3); }
    expect(names(`Prima parte ${JSON.stringify({ ...whole, questions: [Q(1)] })} e poi ${JSON.stringify({ ...whole, questions: [Q(2)] })}`)).toEqual(['Domanda 1?', 'Domanda 2?']);
    expect(names(JSON.stringify([Q(4), Q(5)]))).toEqual(['Domanda 4?', 'Domanda 5?']);
    expect(names(JSON.stringify([whole]))).toHaveLength(3);
    for (const t of ['', 'Mi dispiace, non posso.', '{ "a": 1 }', '[1, 2, 3]', '{{{{[[[[', 'parole { senza } senso']) expect(readReply(t).found, t).toBe(false);
  });
  it('sopporta virgolette tipografiche, virgole in più, a capo e virgolette non protette', () => {
    const t = `{ “format”: “nodario/studio@1”, “request”: “ab12”, “questions”: [ { “kind”: “open”, “prompt”: “Che cos’è un “router”?”, “answer”: “Collega reti”, }, ] }`;
    expect(readReply(t).items.map((x) => x.value)).toEqual([{ kind: 'open', prompt: 'Che cos’è un “router”?', answer: 'Collega reti' }]);
    expect(names(`{"questions":[{"kind":"open","prompt":"Che cos'è un "router"?","answer":"Una riga\ne un'altra"}, // commento\n]}`)).toEqual([`Che cos'è un "router"?`]);
    // Le virgolette tipografiche dentro un JSON giusto sono testo.
    expect(names(JSON.stringify({ questions: [{ ...Q(1), prompt: 'Confronta “TCP”, “UDP” e “IP”' }] }))).toEqual(['Confronta “TCP”, “UDP” e “IP”']);
    expect(names(JSON.stringify({ questions: [{ ...Q(1), prompt: 'Confronta “TCP”, “UDP”' }, Q(2)] }).replace(/\]\}$/, ',]}'))).toEqual(['Confronta “TCP”, “UDP”', 'Domanda 2?']);
  });
  it('troncata in qualunque punto, salva gli elementi completi', () => {
    const j = JSON.stringify(whole);
    for (let n = 0; n < j.length; n++) {
      const r = readReply(j.slice(0, n)), full = [1, 2, 3].filter((k) => j.slice(0, n).includes(`passo ${k}"}`)).length;
      expect(r.items.length, j.slice(0, n)).toBe(full);
      if (full) expect(r).toMatchObject({ cut: true, bad: [], request: 'ab12' });
    }
  });
  it('un elemento illeggibile non butta via gli altri', () => {
    const j = `{"questions":[${JSON.stringify(Q(1))},{"kind" "open" rotto},${JSON.stringify(Q(3))},"testo",${JSON.stringify(Q(5))}]}`, r = readReply(j);
    expect(r.items.map((x) => [x.n, x.value.prompt])).toEqual([[1, 'Domanda 1?'], [3, 'Domanda 3?'], [5, 'Domanda 5?']]);
    expect(r.bad.map((b) => [b.n, b.why])).toEqual([[2, 'BROKEN'], [4, 'BROKEN']]);
    expect(r.bad[0]!.text).toContain('rotto');
  });
  it('non si blocca su testi enormi o fatti apposta', () => {
    const t0 = Date.now();
    for (const t of ['{'.repeat(20_000), '['.repeat(20_000), '{"a":'.repeat(4000), '"'.repeat(50_000), `{"questions":[${'{"prompt":"x'.repeat(3000)}`]) expect(readReply(t).items).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });
});
describe('gli elementi', () => {
  it('i cinque tipi, anche con altri nomi', () => {
    const d = (o: object) => { const r = readQuestion(o as never); return typeof r === 'string' ? r : { ...r.draft }; };
    expect(d({ kind: 'Aperta', domanda: 'a?', risposta: 'b', spiegazione: 'c' })).toEqual({ kind: 'open', prompt: 'a?', answer: 'b', extra: { note: 'c' } });
    expect(d({ kind: 'short', prompt: 'a?', answer: 80, accept: ['ottanta'] })).toEqual({ kind: 'short', prompt: 'a?', answer: '80', extra: { accept: ['ottanta'] } });
    expect(d({ kind: 'cloze', text: 'Il {{c1::router::apparato}} usa {{c2::IP}}' })).toMatchObject({ kind: 'cloze', extra: { text: 'Il {{router}} usa {{IP}}' } });
    expect(d({ prompt: 'Il {{router}} unisce' })).toMatchObject({ kind: 'cloze' });
    expect(d({ kind: 'multiple choice', prompt: 'a?', options: ['A) uno', 'B) due', 'C) tre'], answer: 'B' })).toEqual({ kind: 'choice', prompt: 'a?', answer: 'due', extra: { wrong: ['uno', 'tre'] } });
    expect(d({ kind: 'order', prompt: 'a?', steps: ['x', 'y'] })).toMatchObject({ kind: 'order', extra: { steps: ['x', 'y'] } });
    expect([d({ kind: 'open', prompt: 'a?' }), d({ kind: 'choice', prompt: 'a?', answer: 'b' }), d({ kind: 'cloze', text: 'niente' }), d({ kind: 'order', prompt: 'a?', steps: ['x'] }), d({ kind: 'open', answer: 'x' }), d({})]).toEqual(['NO_ANSWER', 'NO_WRONG', 'NO_GAPS', 'NO_STEPS', 'NO_PROMPT', 'NO_PROMPT']);
  });
  it('una nota non crea domande di nascosto', () => {
    expect(readNote({ title: 'File', text: '# File\n\nSi apre :: con open\n`a :: b`\nstd::x' })).toEqual({ title: 'File', body: 'Si apre: con open\n`a :: b`\nstd::x' });
    expect(readNote({ title: 'x' })).toBe('EMPTY');
  });
  it('le citazioni si trovano anche ricopiate male, e se mancano si dice', () => {
    const body = 'Il **router** collega «reti diverse»\ne sceglie la strada. Poi l’indirizzo cambia sempre, a ogni salto.', at = (q: string) => { const r = findQuote(body, q); return r && body.slice(...r); };
    expect(at('sceglie la strada')).toBe('sceglie la strada');
    expect(at('“Il router collega "reti diverse" e sceglie”')).toBe('router** collega «reti diverse»\ne sceglie'.replace(/^/, 'Il **'));
    expect(at("l'indirizzo cambia sempre")).toBe('l’indirizzo cambia sempre');
    expect(at('Il router … l’indirizzo cambia sempre, a ogni salto')).toBe('l’indirizzo cambia sempre, a ogni salto');
    expect([at('non c’è'), at('…'), at('')]).toEqual([null, null, null]);
  });
  it('riconosce la risposta scritta nella domanda', () => {
    expect([leaks({ kind: 'short', prompt: 'Il router che cosa instrada?', answer: 'router' }), leaks({ kind: 'short', prompt: 'Chi instrada?', answer: 'router' }), leaks({ kind: 'choice', prompt: 'Meglio TCP o UDP?', answer: 'TCP', extra: { wrong: ['UDP'] } })]).toEqual([true, false, false]);
  });
});
