import { PlayIcon, StopIcon } from '@phosphor-icons/react';
import { readExtra, type Asked, type Lang } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app } from '../app';
import { t } from '../i18n';
import { CodeBox, type CodeHandle } from '../lab/CodeBox';
import { Result } from '../lab/Result';
import { run, stop, warm, type Out } from '../lab/run';
import { Button } from '../ui';

/** Dove si risponde a una domanda di codice: si scrive, si prova quante volte si vuole, e le prove arrivano solo alla fine. */
export function CodeAnswer({ q, reply, onReply }: { q: Pick<Asked, 'extra'>; reply: string | null; onReply: (r: string | null) => void }) {
  const e = readExtra(q.extra), lang = e.lang as Lang, code = useRef(reply ?? e.start ?? ''), [any, setAny] = useState(!!code.current.trim()), [out, setOut] = useState<Out | null>(null), [live, setLive] = useState<string | null>(null), box = useRef<CodeHandle>(null), mine = useRef(false);
  useEffect(() => { warm(lang); return () => { if (mine.current) stop(); }; }, []);
  const go = async () => { if (live !== null) { stop(); return; } (document.activeElement as HTMLElement | null)?.blur(); app.p.haptic('light'); setOut(null); setLive(''); mine.current = true; const r = await run({ lang, code: code.current, setup: e.setup }, setLive); mine.current = false; setOut(r); setLive(null); };
  return <div className="code-answer">
    <CodeBox ref={box} small initial={code.current} lang={lang} label={t('answer.code')} placeholder={t('answer.code')} onText={(v) => { code.current = v; setAny(!!v.trim()); onReply(v.trim() && v !== e.start ? v : null); }} />
    <Button icon={live !== null ? StopIcon : PlayIcon} disabled={!any} onClick={() => void go()}>{t(live !== null ? 'code.stop' : 'code.try')}</Button>
    {(out || live !== null) && <section className="console" aria-live="polite"><Result o={out} live={live ?? undefined} code={code.current} onLine={(n) => box.current?.goTo(n)} onAgain={() => void go()} /></section>}
  </div>;
}
