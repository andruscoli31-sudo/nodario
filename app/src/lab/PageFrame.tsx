import { useEffect, useRef, useState } from 'react';
import { app, say } from '../app';
import { theme } from '../theme';
import { t } from '../i18n';
import { isolated, look, pageDoc, STORE_MAX } from './page';

export interface PageError { text: string; line?: number }
/** Una pagina HTML chiusa nel suo riquadro. Con `store` ricorda le sue poche cose tra una volta e l'altra. */
export function PageFrame({ html, title, line, on, store, onError }: { html: string; title: string; line: string; on: string; store?: string; onError?: (e: PageError) => void }) {
  const box = useRef<HTMLIFrameElement>(null), [doc, setDoc] = useState<string | null>(null), told = useRef(onError), mode = theme.use();
  told.current = onError;
  useEffect(() => {
    let live = true;
    void (store ? app.a.setting<Record<string, string>>(store, {}) : Promise.resolve({})).then(async (data) => { const safe = await isolated(); if (!live) return; if (!safe) { told.current?.({ text: 'BRIDGE' }); return; } setDoc(pageDoc(html, { data, look: look(line, on) })); });
    return () => { live = false; };
  }, [html, store, line, on, mode]);
  useEffect(() => {
    let errors = 0, spoke = 0;
    const hear = (e: MessageEvent<{ tool?: { store?: unknown; error?: unknown; alert?: unknown; line?: unknown } }>) => {
      const m = e.data?.tool;
      if (e.source !== box.current?.contentWindow || !m || typeof m !== 'object') return;
      if (typeof m.store === 'string' && store && m.store.length <= STORE_MAX) { try { const x: unknown = JSON.parse(m.store); if (x && typeof x === 'object' && !Array.isArray(x)) void app.a.setSetting(store, Object.fromEntries(Object.entries(x).map(([k, v]) => [k, String(v)]))); } catch { /* non è una memoria */ } }
      // Gli avvisi della pagina si riconoscono: non parla l'app.
      if (typeof m.alert === 'string' && Date.now() - spoke > 1500) { spoke = Date.now(); say(t('lab.page.says', { x: m.alert })); }
      if (typeof m.error === 'string' && errors++ < 5) told.current?.({ text: m.error, line: typeof m.line === 'number' ? m.line : undefined });
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, [doc, store]);
  return doc === null ? <div className="page-frame" /> : <iframe ref={box} className="page-frame" title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} />;
}
