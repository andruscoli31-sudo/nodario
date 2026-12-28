import { CameraIcon, CheckIcon, HashIcon, ImagesIcon, LockSimpleIcon, LockSimpleOpenIcon, MicrophoneIcon, PaperclipIcon, TextAaIcon, GraduationCapIcon, WaveformIcon, VideoCameraIcon, XIcon } from '@phosphor-icons/react';
import { cleanTags, findUrl, type Card, type NewAttachment } from '@nodario/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { app, cats, close, open, say, useBack } from '../app';
import { lang, t } from '../i18n';
import { imageSize } from '../services';
import { Button, CatChip, IconButton } from '../ui';
import { FormatBar, useEditor } from '../editor';
import { TagSheet } from './Sheets';

export interface Draft { body: string; files: NewAttachment[]; cat: string | null; tags: string[]; priv: boolean; topic?: { id: string; name: string } | null }
const EMPTY: Draft = { body: '', files: [], cat: null, tags: [], priv: false, topic: null };
export const DOCS = ['application/pdf', 'text/*', 'application/epub+zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '*/*'];
const hashtags = (s: string) => [...s.matchAll(/(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)].map((m) => m[1]!);
const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

type Place = { id: string; name: string };
export function Capture({ topic }: { topic?: Place }) {
  const [first, setFirst] = useState<Draft | null>(null);
  useEffect(() => { void app.a.setting<Draft>('draft', EMPTY).then((x) => setFirst({ ...EMPTY, ...x, topic: topic ?? x.topic ?? null })); }, []);
  return first ? <Write first={first} /> : <main className="screen capture" />;
}
function Write({ first }: { first: Draft }) {
  const list = cats.use();
  const [d, setD] = useState(first);
  const [shut, setShut] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [dupes, setDupes] = useState<Card[]>([]);
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState(false);
  const ed = useEditor({ initial: first.body, onText: (body) => setD((x) => ({ ...x, body })) });
  const rec = useRef<{ r: MediaRecorder; keep: boolean } | null>(null);
  const [secs, setSecs] = useState<number | null>(null);
  const latest = useRef<Draft>(first);
  latest.current = d;
  const has = (d.body.trim() !== '' || d.files.length > 0);

  useEffect(() => { requestAnimationFrame(() => { const el = ed.box.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }); }, []);
  // La bozza si scrive mentre si digita: se l'app viene chiusa di colpo, alla riapertura è ancora qui.
  const persist = useCallback(() => app.a.setSetting('draft', latest.current.body.trim() || latest.current.files.length ? latest.current : { ...latest.current, topic: null }), []);
  useEffect(() => { const id = setTimeout(() => void persist(), 250); return () => clearTimeout(id); }, [d, persist]);
  useEffect(() => { const f = () => { if (document.hidden) void persist(); }; document.addEventListener('visibilitychange', f); return () => { document.removeEventListener('visibilitychange', f); if (rec.current) { rec.current.keep = false; rec.current.r.stop(); } }; }, [persist]);
  const url = findUrl(d.body);
  const shas = d.files.map((f) => f.sha256).join();
  useEffect(() => { const id = setTimeout(() => { void app.a.duplicates({ url, sha256: shas ? shas.split(',') : [] }).then(setDupes); }, 250); return () => clearTimeout(id); }, [url, shas]);

  const leave = () => { setShut(true); void persist(); setTimeout(close, 190); };
  useBack(!tagging, leave);
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const addFiles = async (get: () => Promise<NewAttachment[]>) => {
    setBusy(true);
    try { const f = await Promise.all((await get()).map(imageSize)); setD((x) => ({ ...x, files: [...x.files, ...f] })); }
    catch (e) { say(String(e).includes('NO_APP') ? t('noApp') : t('fileError')); }
    setBusy(false);
  };
  const save = async () => {
    if (!has || busy) return;
    setBusy(true);
    try {
      // In un corso riservato anche ciò che si scrive per un suo argomento resta riservato.
      const tp = d.topic && !d.cat ? await app.a.study.topic(d.topic.id) : undefined, home = tp ? (await app.a.study.course(tp.course_id))?.category_id : null, shut = home ? (await app.a.categories()).find((c) => c.id === home && c.private)?.id : undefined;
      const id = await app.a.createNote({ body: d.body.trim(), attachments: d.files, category_id: d.cat ?? shut ?? null, tags: cleanTags([...d.tags, ...hashtags(d.body)]), private: d.priv });
      if (d.topic) await app.a.study.putNotes(d.topic.id, [id]);
      latest.current = EMPTY;
      setD(EMPTY);
      app.p.haptic('success');
      say(t('saved'), t('openIt'), () => open({ name: 'note', id }));
      leave();
      void app.q.run();
    } catch (e) { console.error(e); say(t('saveError')); setBusy(false); }
  };
  const record = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(s, { mimeType: mime, audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];
      const start = Date.now();
      const tick = setInterval(() => setSecs(Math.floor((Date.now() - start) / 1000)), 250);
      rec.current = { r, keep: true };
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        clearInterval(tick); setSecs(null); s.getTracks().forEach((x) => x.stop());
        const keep = rec.current?.keep; rec.current = null;
        if (!keep) return;
        const type = (r.mimeType || 'audio/webm').split(';')[0]!;
        void addFiles(async () => [{ ...(await app.p.storeFile(new Uint8Array(await new Blob(chunks).arrayBuffer()), `${t('recording')} ${new Date().toLocaleString(lang())}.${type.endsWith('mp4') ? 'm4a' : 'webm'}`, type)), duration: (Date.now() - start) / 1000 }]);
      };
      r.start(1000); setSecs(0);
    } catch { say(t('micDenied'), app.p.native ? t('openSettings') : undefined, () => app.p.appSettings()); }
  };
  const dictate = async () => { try { const s = await app.p.dictate!(lang()); if (s) { const el = ed.box.current!; el.setSelectionRange(el.value.length, el.value.length); ed.insert((el.value && !/\s$/.test(el.value) ? ' ' : '') + s); } } catch { say(t('noApp')); } };

  return (
    <main className={`screen capture${shut ? ' shut' : ''}`} aria-label={t('capture')}>
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={leave} /><h1>{t('capture')}</h1>
        <IconButton icon={TextAaIcon} label={t('fmt')} on={format} onMouseDown={(e) => e.preventDefault()} onClick={() => setFormat(!format)} />
        <IconButton icon={d.priv ? LockSimpleIcon : LockSimpleOpenIcon} label={t('private')} on={d.priv} onClick={() => { up({ priv: !d.priv }); say(d.priv ? t('privateOff') : t('privateOn')); }} /></header>
      <textarea {...ed.bind} placeholder={t('capture.ph')} aria-label={t('capture.ph')} />
      {dupes.length > 0 && <div className="notice" role="status"><span>{t('dupe', { title: dupes[0]!.title })}</span><button type="button" onClick={() => { void persist(); open({ name: 'note', id: dupes[0]!.id }); }}>{t('see')}</button></div>}
      {(d.files.length > 0 || busy) && <div className="tray">{d.files.map((f, i) => <div key={f.sha256 + i} className="piece">{f.mime.startsWith('image/') ? <img src={app.p.fileUrl(f.sha256)} alt={f.name} /> : <span>{f.name}</span>}<button type="button" aria-label={t('removeFile', { name: f.name })} onClick={() => up({ files: d.files.filter((_, j) => j !== i) })}><XIcon weight="bold" /></button></div>)}{busy && <div className="piece"><span>{t('working')}</span></div>}</div>}
      {(format || ed.hits.length > 0) && <FormatBar ed={ed} />}
      <div className="tools">
        {secs !== null ? <div className="rec" role="status"><i /><span>{time(secs)}</span><Button kind="ghost" onClick={() => { rec.current!.keep = false; rec.current!.r.stop(); }}>{t('cancel')}</Button><Button kind="primary" icon={CheckIcon} onClick={() => rec.current!.r.stop()}>{t('stop')}</Button></div> : <>
          <div className="chips">
            {d.topic && <button type="button" className="chip text on" aria-label={t('tag.remove', { name: d.topic.name })} onClick={() => up({ topic: null })}><GraduationCapIcon weight="fill" />{d.topic.name} ×</button>}
            <button type="button" className={`chip text${d.tags.length ? ' on' : ''}`} onClick={() => setTagging(true)}><HashIcon weight="bold" />{d.tags.length ? d.tags.join(', ') : t('tags')}</button>
            {list.map((c) => <CatChip key={c.id} cat={c} on={d.cat === c.id} onClick={() => up({ cat: d.cat === c.id ? null : c.id })} />)}
          </div>
          <div className="tools-row"><div>
            <IconButton icon={CameraIcon} label={t('photo')} onClick={() => void addFiles(() => app.p.camera(false))} />
            <IconButton icon={ImagesIcon} label={t('gallery')} onClick={() => void addFiles(() => app.p.pick(['image/*', 'video/*']))} />
            <IconButton icon={MicrophoneIcon} label={t('record')} onClick={() => void record()} />
            {app.p.dictate && <IconButton icon={WaveformIcon} label={t('dictate')} onClick={() => void dictate()} />}
            <IconButton icon={PaperclipIcon} label={t('file')} onClick={() => void addFiles(() => app.p.pick(['*/*']))} />
            <IconButton icon={VideoCameraIcon} label={t('video')} onClick={() => void addFiles(() => app.p.camera(true))} />
          </div><Button kind="primary" className="save" disabled={!has || busy} onClick={() => void save()}>{t('save')}</Button></div></>}
      </div>
      {tagging && <TagSheet value={d.tags} onSave={(tags) => up({ tags })} onClose={() => setTagging(false)} />}
    </main>
  );
}
