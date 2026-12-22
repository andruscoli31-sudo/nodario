import { ArrowSquareOutIcon, DownloadSimpleIcon, PowerIcon, SparkleIcon, TrashIcon } from '@phosphor-icons/react';
import type { AiConfig } from '@nodario/core';
import { useState } from 'react';
import { activate, aiError, deactivate, enrichPast, pastNotes } from '../ai';
import { app, say, useLive } from '../app';
import { lang, t } from '../i18n';
import { download, dropLocal, getLocal, LOCAL, LOCAL_MB } from '../local-model';
import { Button, Segmented, Switch } from '../ui';
import { Bar } from './Backup';

const num = (n: number) => new Intl.NumberFormat(lang(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function Activate() {
  const [who, setWho] = useState<AiConfig['provider']>('gemini');
  const [key, setKey] = useState(''), [url, setUrl] = useState(''), [model, setModel] = useState('');
  const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const go = async () => { setBusy(true); setError(''); try { await activate({ provider: who, key, baseUrl: url, model }); app.p.haptic('success'); say(t('ai.activated')); } catch (e) { setError(aiError(e)); setBusy(false); } };
  return <>
    <p className="p">{t('ai.intro')}</p>
    <h2 className="sec-h">{t('ai.what')}</h2>
    <ul className="plain"><li>{t('ai.what1')}</li><li>{t('ai.what2')}</li><li>{t('ai.what3')}</li></ul>
    <h2 className="sec-h">{t('ai.who')}</h2>
    <Segmented<AiConfig['provider']> label={t('ai.who')} value={who} onChange={setWho} options={[['gemini', 'Google Gemini'], ['openai', t('ai.other')]]} />
    {who === 'gemini' ? <><p className="p">{t('ai.geminiFree')}</p>
      <ol className="plain"><li>{t('ai.step1')}</li><li>{t('ai.step2')}</li><li>{t('ai.step3')}</li></ol>
      <a className="btn plain wide" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer"><ArrowSquareOutIcon size={20} weight="bold" aria-hidden /><span>{t('ai.getKey')}</span></a></> : <><p className="p">{t('ai.otherText')}</p>
      <label className="field"><span>{t('ai.url')}</span><input className="input" type="url" inputMode="url" value={url} placeholder="https://openrouter.ai/api/v1" autoCapitalize="none" onChange={(e) => setUrl(e.target.value)} /></label>
      <label className="field"><span>{t('ai.model')}</span><input className="input" value={model} autoCapitalize="none" autoComplete="off" onChange={(e) => setModel(e.target.value)} /></label></>}
    <label className="field"><span>{t('ai.key')}</span><input className="input" type="password" value={key} autoComplete="off" onChange={(e) => setKey(e.target.value)} /><small>{t('ai.keySafe')}</small></label>
    <Switch label={t('ai.agree')} on={ok} onChange={setOk} />
    {error && <p className="p bad" role="alert">{error}</p>}
    <Button kind="primary" className="wide" icon={SparkleIcon} disabled={busy || !ok || key.trim().length < 8 || (who === 'openai' && !url)} onClick={() => void go()}>{busy ? t('wait') : t('ai.activate')}</Button>
  </>;
}
function Active({ c }: { c: AiConfig }) {
  const u = useLive(() => app.ai.usage(), []), past = useLive(pastNotes, []);
  const stuck = useLive(async () => (await app.a.db.query<{ error: string }>(`SELECT error FROM jobs WHERE status = 'waiting' AND error IN ('AI_BAD_KEY','AI_QUOTA','AI_LIMIT','AI_NO_MODEL') LIMIT 1`))[0]?.error, []);
  const set = (p: Partial<AiConfig>) => void app.ai.setConfig(p).then(() => app.q.wake());
  return <>
    {stuck && <div className="notice bad" role="status"><span>{t(`err.${stuck}`)}</span></div>}
    <p className="p">{t('ai.active', { who: c.provider === 'gemini' ? 'Google Gemini' : new URL(c.baseUrl!).hostname, model: c.model })}</p>
    <Switch label={t('ai.enrich')} hint={t('ai.enrichHint')} on={c.enrich} onChange={(enrich) => set({ enrich })} />
    <Switch label={t('ai.transcribe')} hint={t('ai.transcribeHint')} on={c.transcribe} onChange={(transcribe) => set({ transcribe })} />
    <Switch label={t('ai.meaning')} hint={t(c.embedModel ? 'ai.meaningHint' : 'ai.meaningNo')} on={c.meaning && !!c.embedModel} disabled={!c.embedModel} onChange={(meaning) => void app.ai.setConfig({ meaning }).then(() => (meaning ? app.mean.enqueueMissing(`${c.provider}:${c.embedModel}`) : undefined)).then(() => app.q.wake())} />
    {!!past && c.enrich && <Button className="wide" onClick={() => { void enrichPast(); say(t('ai.pastDone')); }}>{t('ai.past', { n: past })}</Button>}
    <h2 className="sec-h">{t('ai.usage')}</h2>
    {u && <Bar value={u.limit ? Math.min(1, u.tokens / u.limit) : 0} label={u.limit ? t('ai.used', { n: num(u.tokens), max: num(u.limit), calls: u.calls }) : t('ai.usedFree', { n: num(u.tokens), calls: u.calls })} />}
    <Segmented label={t('ai.limit')} value={String(c.limit)} onChange={(v) => set({ limit: Number(v) })} options={[['500000', num(5e5)], ['2000000', num(2e6)], ['10000000', num(1e7)], ['0', t('ai.noLimit')]]} />
    <p className="p">{t('ai.limitText')}</p>
    <h2 className="sec-h">{t('ai.turnOff')}</h2>
    <p className="p">{t('ai.offText')}</p>
    <Button className="danger" icon={PowerIcon} onClick={() => void deactivate().then(() => say(t('ai.stopped')))}>{t('ai.off')}</Button>
  </>;
}
function OnPhone() {
  const on = useLive(() => app.a.setting('ai_local_model', false), []), done = useLive(() => app.mean.count(LOCAL), []), all = useLive(() => app.a.counts().then((c) => c.notes), []);
  const p = download.use();
  const [error, setError] = useState(false);
  return <><h2 className="sec-h">{t('local')}</h2><p className="p">{t('local.text')}</p>
    {error && <p className="p bad" role="alert">{t('local.fail')}</p>}
    {p !== null ? <Bar value={p} label={t('local.loading')} /> : on ? <>
      <p className="p">{(done ?? 0) < (all ?? 0) ? t('local.progress', { n: done ?? 0, all: all ?? 0 }) : t('local.ready')}</p>
      <Button icon={TrashIcon} onClick={() => void dropLocal()}>{t('local.drop')}</Button></>
      : <Button icon={DownloadSimpleIcon} onClick={() => { setError(false); void getLocal().then(() => say(t('local.done')), () => setError(true)); }}>{t('local.get', { mb: LOCAL_MB })}</Button>}</>;
}
export function AiPage() {
  const c = useLive(() => app.ai.config(), []);
  return <>{c && (c.on ? <Active c={c} /> : <Activate />)}<OnPhone /></>;
}
