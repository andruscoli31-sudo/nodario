import { ArrowSquareOutIcon, ArrowsClockwiseIcon, CloudSlashIcon, CopyIcon, KeyIcon, PlusIcon, RobotIcon } from '@phosphor-icons/react';
import type { AgentInfo } from '@nodario/core';
import { useEffect, useState } from 'react';
import { app, cats, say, useLive } from '../app';
import { ago, dateTime, t } from '../i18n';
import { connectServer, disconnectServer, newKey, remote, syncError, syncing, syncNow } from '../sync';
import { Button, CatChip, Sheet, Switch } from '../ui';
import { Bar } from './Backup';

const GUIDE = 'https://github.com/andruscoli31-sudo/nodario/blob/main/docs/SERVER.md';
const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => say(t('copied')));

function Connect() {
  const [url, setUrl] = useState(''), [key, setKey] = useState(''), [mine, setMine] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const go = async () => { setBusy(true); setError(''); try { await connectServer(url, key); app.p.haptic('success'); say(t('sync.connected')); } catch (e) { setError((e as { code?: string }).code === 'OFFLINE' ? t('sync.noAnswer') : syncError(e)); setBusy(false); } };
  return <>
    <p className="p">{t('sync.intro')}</p>
    <ul className="plain"><li>{t('sync.what1')}</li><li>{t('sync.what2')}</li><li>{t('sync.what3')}</li></ul>
    <h2 className="sec-h">{t('sync.setup')}</h2>
    <p className="p">{t('sync.setupText')}</p>
    <a className="btn plain wide" href={GUIDE} target="_blank" rel="noreferrer"><ArrowSquareOutIcon size={20} weight="bold" aria-hidden /><span>{t('sync.guide')}</span></a>
    <label className="field"><span>{t('sync.key')}</span><input className="input" type={mine ? 'text' : 'password'} value={key} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => { setKey(e.target.value); setMine(false); }} /><small>{t('sync.keyHint')}</small></label>
    <div className="btns"><Button icon={KeyIcon} onClick={() => { setKey(newKey()); setMine(true); }}>{t('sync.newKey')}</Button>{mine && <Button icon={CopyIcon} onClick={() => copy(key)}>{t('copy')}</Button>}</div>
    <label className="field"><span>{t('sync.url')}</span><input className="input" type="url" inputMode="url" value={url} placeholder="https://nodario.nome.workers.dev" autoCapitalize="none" autoComplete="off" onChange={(e) => setUrl(e.target.value)} /></label>
    {error && <p className="p bad" role="alert">{error}</p>}
    <Button kind="primary" className="wide" disabled={busy || !url.trim() || key.trim().length < 32} onClick={() => void go()}>{busy ? t('wait') : t('sync.connect')}</Button>
  </>;
}

const PERMS = ['read', 'propose', 'write'] as const;
function NewAgent({ onClose, onMade }: { onClose: () => void; onMade: (key: string) => void }) {
  const list = cats.use().filter((c) => !c.private);
  const [name, setName] = useState(''), [perms, setPerms] = useState<AgentInfo['perms']>(['read', 'propose']), [limit, setLimit] = useState(false), [only, setOnly] = useState<string[]>([]), [direct, setDirect] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const go = async () => { setBusy(true); setError(''); try { onMade((await (await remote(await app.sync.config()))!.createAgent({ name, perms, categories: limit ? only : null, direct })).key); } catch (e) { setError(syncError(e)); setBusy(false); } };
  return <Sheet title={t('agent.new')} onClose={onClose}>
    <label className="field"><span>{t('agent.name')}</span><input className="input" value={name} maxLength={40} placeholder="Claude" autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
    {PERMS.map((x) => <Switch key={x} label={t(`agent.${x}`)} hint={t(`agent.${x}Hint`)} on={perms.includes(x)} onChange={(v) => setPerms(PERMS.filter((y) => (y === x ? v : perms.includes(y))))} />)}
    {perms.includes('write') && <Switch label={t('agent.direct')} hint={t('agent.directHint')} on={direct} onChange={setDirect} />}
    {list.length > 0 && <Switch label={t('agent.limit')} on={limit} onChange={setLimit} />}
    {limit && <div className="chips wrap">{list.map((c) => <CatChip key={c.id} cat={c} on={only.includes(c.id)} onClick={() => setOnly((o) => (o.includes(c.id) ? o.filter((x) => x !== c.id) : [...o, c.id]))} />)}</div>}
    {error && <p className="p bad" role="alert">{error}</p>}
    <Button kind="primary" className="wide" disabled={busy || !name.trim() || !perms.length || (limit && !only.length)} onClick={() => void go()}>{busy ? t('wait') : t('agent.create')}</Button>
  </Sheet>;
}
function Agents({ url }: { url: string }) {
  const all = cats.use();
  const [list, setList] = useState<AgentInfo[] | null>(null), [error, setError] = useState(''), [making, setMaking] = useState(false), [key, setKey] = useState(''), [sure, setSure] = useState('');
  const load = async () => { try { setList(await (await remote(await app.sync.config()))!.agents()); setError(''); } catch (e) { setError(syncError(e)); } };
  useEffect(() => { void load(); }, []);
  return <><h2 className="sec-h">{t('agents.title')}</h2>
    <p className="p">{t('agents.text')}</p>
    {error && <p className="p bad" role="alert">{error}</p>}
    {list?.map((a) => <div key={a.id} className="item agent"><RobotIcon size={24} weight="bold" aria-hidden /><span>{a.name}<small>{a.perms.map((p) => t(`agent.${p}`)).join(', ')}</small>{a.categories && <small>{t('agent.only', { list: a.categories.map((id) => all.find((c) => c.id === id)?.name ?? '?').join(', ') })}</small>}<small>{a.last_used ? t('agent.used', { when: ago(a.last_used) }) : t('agent.never')}</small></span>
      {sure === a.id ? <Button className="danger" onClick={() => void remote({ on: true, url, private: false }).then((r) => r!.revokeAgent(a.id)).then(() => { say(t('agent.revoked')); setSure(''); return load(); }, (e) => setError(syncError(e)))}>{t('agent.sure')}</Button> : <Button kind="ghost" onClick={() => setSure(a.id)}>{t('agent.revoke')}</Button>}</div>)}
    <Button icon={PlusIcon} disabled={!list} onClick={() => setMaking(true)}>{t('agent.new')}</Button>
    {making && <NewAgent onClose={() => setMaking(false)} onMade={(k) => { setMaking(false); setKey(k); void load(); }} />}
    {key && <Sheet title={t('agent.ready')} onClose={() => setKey('')}>
      <p className="p">{t('agent.once')}</p>
      {([['agent.mcp', `${url}/mcp`], ['agent.key', key], ['agent.link', `${url}/mcp/${key}`]] as const).map(([l, v]) => <div key={l} className="secret"><span>{t(l)}<code>{v}</code></span><Button icon={CopyIcon} aria-label={`${t('copy')}: ${t(l)}`} onClick={() => copy(v)} /></div>)}
      <p className="p">{t('agent.linkText')}</p>
    </Sheet>}</>;
}
function Connected({ url, priv }: { url: string; priv: boolean }) {
  const s = useLive(() => app.sync.state(), []), left = useLive(() => app.sync.pending(), []), now = syncing.use();
  const [off, setOff] = useState(false), [error, setError] = useState('');
  const stop = (wipe: boolean) => { setError(''); disconnectServer(wipe).then(() => say(t('sync.stopped')), (e) => setError(syncError(e))); };
  return <>
    {now !== false ? <Bar value={now} label={t('sync.working')} /> : <p className="p">{s?.at ? t('sync.last', { when: dateTime(s.at) }) : t('sync.not')}{left ? ` ${t('sync.left', { n: left })}` : ''}</p>}
    {s?.error && now === false && <div className="notice bad" role="status"><span>{t(`err.SYNC_${s.error}`)}</span></div>}
    <Button kind="primary" icon={ArrowsClockwiseIcon} disabled={now !== false} onClick={() => void syncNow()}>{t('sync.now')}</Button>
    <p className="p">{t('sync.where', { name: new URL(url).host })}</p>
    <Switch label={t('sync.private')} hint={t('sync.privateHint')} on={priv} onChange={(v) => void app.sync.setPrivate(v).then(() => syncNow())} />
    <Agents url={url} />
    <h2 className="sec-h">{t('sync.stop')}</h2>
    <p className="p">{t('sync.stopText')}</p>
    {error && <p className="p bad" role="alert">{error}</p>}
    {off ? <><Button className="wide" onClick={() => stop(false)}>{t('sync.keep')}</Button><p /><Button className="wide danger" onClick={() => stop(true)}>{t('sync.wipe')}</Button></> : <Button className="danger" icon={CloudSlashIcon} onClick={() => setOff(true)}>{t('sync.stop')}</Button>}
  </>;
}
export function SyncPage() {
  const c = useLive(() => app.sync.config(), []);
  return c ? c.on ? <Connected url={c.url} priv={c.private} /> : <Connect /> : null;
}
