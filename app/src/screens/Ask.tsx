import { ArrowUpIcon, SparkleIcon } from '@phosphor-icons/react';
import type { Answer, Card } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { aiError } from '../ai';
import { app, close, open, useLive } from '../app';
import { langCode, t } from '../i18n';
import { relevant } from '../meaning';
import { Button, NoteRow, Top } from '../ui';

interface Result { q: string; answer: Answer | null; cards: Card[]; error: string }
// Resta quando si apre una fonte e si torna indietro.
let kept: Result | null = null;

/** Domande a cui si risponde solo con le proprie note. Senza AI mostra comunque dove guardare. */
export function Ask({ first }: { first?: string }) {
  const ai = useLive(() => app.ai.config(), []);
  const [q, setQ] = useState(first ?? kept?.q ?? '');
  const [r, setR] = useState<Result | null>(first && kept?.q !== first ? null : kept);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);
  kept = r;
  const ask = async (text: string) => {
    const question = text.trim();
    if (!question) return;
    const id = ++run.current;
    setBusy(true); setR(null);
    const ids = await relevant(question);
    let answer: Answer | null = null, error = '';
    if ((await app.ai.config()).on) try { answer = await app.ai.ask(question, ids, langCode()); } catch (e) { error = aiError(e); }
    const cards = await app.a.cards(answer?.found ? answer.sources : ids.slice(0, 6));
    if (id === run.current) { setR({ q: question, answer, cards, error }); setBusy(false); }
  };
  useEffect(() => { if (first && kept?.q !== first) void ask(first); }, []);
  const a = r?.answer;
  return <main className="screen over">
    <Top title={t('ask')} onBack={close} />
    <div className="scroll">
      {!r && !busy && <p className="p">{t(ai?.on ? 'ask.text' : 'ask.textOff')}</p>}
      {busy && <div className="answer" role="status"><p className="busy">{t('ask.busy')}</p><div className="loading" /></div>}
      {r && <div aria-live="polite">
        <h2 className="question">{r.q}</h2>
        {r.error && <div className="notice bad" style={{ margin: 0 }}><span>{r.error}</span></div>}
        {a?.found && <p className="answer">{a.text.split(/(\[\d+\])/).map((x, i) => { const m = /^\[(\d+)\]$/.exec(x), c = m && r.cards.find((y) => y.id === a.sources[Number(m[1]) - 1]); return c ? <button key={i} type="button" className="cite" aria-label={t('ask.source', { name: c.title })} onClick={() => open({ name: 'note', id: c.id })}>{m[1]}</button> : m ? null : x; })}</p>}
        {a && !a.found && <p className="answer">{t('ask.none')}</p>}
        {r.cards.length > 0 ? <><h2 className="sec-h">{t(a?.found ? 'ask.sources' : 'ask.near')}</h2>{r.cards.map((c) => <NoteRow key={c.id} card={c} onOpen={() => open({ name: 'note', id: c.id })} />)}</> : !a && <p className="answer">{t('ask.nothing')}</p>}
        {!ai?.on && <Button className="wide" icon={SparkleIcon} onClick={() => open({ name: 'settings', page: 'ai' })}>{t('ask.turnOn')}</Button>}
      </div>}
    </div>
    <form className="askbar" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); void ask(q); }}>
      <input value={q} placeholder={t('ask.ph')} aria-label={t('ask.ph')} enterKeyHint="send" autoFocus={!first && !r} onChange={(e) => setQ(e.target.value)} />
      <button type="submit" className="send" disabled={!q.trim() || busy} aria-label={t('ask.send')}><ArrowUpIcon size={24} weight="bold" /></button>
    </form>
  </main>;
}
