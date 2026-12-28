import { PaperPlaneRightIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { aiError } from '../ai';
import { app, close, say, useLive } from '../app';
import { langCode, t } from '../i18n';
import { Markdown } from '../Markdown';
import { useHeader } from '../study';
import { cx, IconButton, lineStyle, Top } from '../ui';

/** Tutor a conversazione, solo con la propria chiave. Conosce le note dell'argomento che possono uscire; ciò che si dice qui non si salva. */
export function Tutor({ topic }: { topic: string }) {
  const d = useLive(async () => { const x = await app.a.study.topic(topic), c = x && await app.a.study.course(x.course_id); return x && c ? { x, c } : null; }, [topic]);
  const [talk, setTalk] = useState<{ me: boolean; text: string }[]>([]), [busy, setBusy] = useState(false), box = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null);
  useHeader(d ? d.c.color : undefined);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [talk, busy]);
  if (!d) return <main className="screen over"><Top onBack={close} /></main>;
  const send = async (text: string, typed = false) => {
    if (!text.trim() || busy) return;
    const next = [...talk, { me: true, text: text.trim() }];
    setTalk(next); setBusy(true);
    // Il campo si svuota subito: ciò che si scrive mentre il tutor risponde non si tocca.
    if (typed && box.current) box.current.value = '';
    try { const said = await app.ai.tutor(topic, next, langCode()); setTalk([...next, { me: false, text: said }]); } catch (e) { setTalk(talk); if (typed && box.current && !box.current.value) box.current.value = text; say(aiError(e)); } finally { setBusy(false); }
  };
  return (
    <main className="screen over" style={lineStyle(d.c.color)}>
      <header className="chead small"><Top onBack={close} title={<small>{t('tutor')}</small>} /><h1>{d.x.name}</h1></header>
      <div className="scroll talk" aria-live="polite">
        <p className="p">{t('tutor.text')}</p>
        {!talk.length && <div className="chips wrap">{['tutor.a', 'tutor.b', 'tutor.c'].map((k) => <button key={k} type="button" className="chip text" onClick={() => void send(t(k))}>{t(k)}</button>)}</div>}
        {talk.map((m, i) => <div key={i} className={cx('said', m.me && 'me')}>{m.me ? <p>{m.text}</p> : <div className="md"><Markdown src={m.text} files={[]} /></div>}</div>)}
        {busy && <div className="said"><p className="busy">{t('tutor.wait')}</p></div>}
        <div ref={end} />
      </div>
      <form className="footbar" onSubmit={(e) => { e.preventDefault(); void send(box.current!.value, true); }}><textarea ref={box} className="input" rows={1} aria-label={t('tutor.ph')} placeholder={t('tutor.ph')} autoCapitalize="sentences" /><IconButton type="submit" icon={PaperPlaneRightIcon} label={t('tutor.send')} disabled={busy} /></form>
    </main>
  );
}
