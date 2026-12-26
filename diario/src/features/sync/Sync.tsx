import { useEffect, useState } from 'preact/hooks';
import { fmtBytes, useT, locale } from '../../i18n';
import { openLayer } from '../../app/nav';
import { conflicts } from '../../app/store';
import {
  connectServer,
  errorText,
  forgetServerHere,
  lastReport,
  progress,
  recoveryCode,
  remote,
  sameServerAsNodario,
  server,
  setSyncPrefs,
  startOver,
  syncedAt,
  syncError,
  syncing,
  syncNow,
  syncPrefs,
} from '../../app/sync';
import { ensureNotifications } from '../../app/services';
import { copyText } from '../../platform/clipboard';
import { isNative, openExternal } from '../../platform/native';
import { confirmDialog, toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import './sync.css';

const GUIDE = 'https://github.com/andruscoli31-sudo/nodario/blob/main/docs/diario/TUTORIAL.md';
const host = (u: string) => u.replace(/^https?:\/\//, '');

export function SyncTool() {
  return server.value ? <Connected /> : <Connect />;
}

function Connect() {
  const t = useT();
  const [near, setNear] = useState<{ url: string; key: string } | null>(null);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [code, setCode] = useState('');
  const [withCode, setWithCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => void sameServerAsNodario().then(setNear).catch(() => {}), []);
  const go = async (o: Parameters<typeof connectServer>[0]) => {
    setBusy(true);
    setErr('');
    try {
      await connectServer(o);
      toast(t.sync.connected, 'ok');
    } catch (e) {
      setErr(errorText(e));
      if (e instanceof Error && e.message === 'NEED_CODE') setWithCode(true);
      setBusy(false);
    }
  };
  return (
    <div class="stack">
      <p class="lead">{t.sync.intro}</p>
      <p class="privacy">
        <Icon name="lock" size={20} />
        <span>{t.sync.privacy}</span>
      </p>
      {near && !withCode && (
        <section class="card stack">
          <p>{t.sync.useNodarioHint(host(near.url))}</p>
          <button type="button" class="btn btn-primary" disabled={busy} onClick={() => void go(near)} data-testid="sync-nodario">
            {t.sync.useNodario}
          </button>
        </section>
      )}
      {err && (
        <p class="error-text" role="alert">
          {err}
        </p>
      )}
      {withCode ? (
        <form
          class="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            void go({ code });
          }}
        >
          <label class="field">
            <span>{t.sync.code}</span>
            <textarea
              autocorrect="off"
              autocapitalize="none"
              autocomplete="off"
              spellcheck={false}
              class="input mono"
              rows={4}
              value={code}
              onInput={(e) => setCode((e.target as HTMLTextAreaElement).value)}
              data-testid="sync-code"
            />
            <span class="hint">{t.sync.codeHint}</span>
          </label>
          <button type="submit" class="btn btn-primary" disabled={busy || !code.trim()}>
            {busy ? t.sync.connecting : t.sync.withCode}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => setWithCode(false)}>
            {t.common.back}
          </button>
        </form>
      ) : (
        <>
          <form
            class="card stack"
            onSubmit={(e) => {
              e.preventDefault();
              void go({ url, key });
            }}
          >
            <label class="field">
              <span>{t.sync.address}</span>
              <input
                class="input"
                type="text"
                inputMode="url"
                autocorrect="off"
                autocapitalize="none"
                autocomplete="off"
                placeholder="https://"
                value={url}
                onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
                data-testid="sync-url"
              />
            </label>
            <label class="field">
              <span>{t.sync.key}</span>
              <input
                class="input"
                type="password"
                autocomplete="off"
                value={key}
                onInput={(e) => setKey((e.target as HTMLInputElement).value)}
                data-testid="sync-key"
              />
            </label>
            <button type="submit" class={'btn' + (near ? '' : ' btn-primary')} disabled={busy || !url.trim() || !key.trim()} data-testid="sync-connect">
              {busy ? t.sync.connecting : t.sync.connect}
            </button>
          </form>
          <button type="button" class="btn btn-block" onClick={() => setWithCode(true)} data-testid="sync-have-code">
            <Icon name="phone" size={18} />
            {t.sync.haveCode}
          </button>
          <button type="button" class="btn btn-ghost btn-block" onClick={() => void openExternal(GUIDE)}>
            <Icon name="external" size={18} />
            {t.sync.noServer}
          </button>
        </>
      )}
    </div>
  );
}

function Connected() {
  const t = useT();
  const [code, setCode] = useState<string | null>(null);
  const [space, setSpace] = useState<{ used: number; limit: number } | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const prefs = syncPrefs.value;
  const r = lastReport.value;
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);
  useEffect(() => void remote().space().then(setSpace).catch(() => {}), [syncedAt.value]);
  const at = syncedAt.value;
  const e = syncError.value;
  return (
    <div class="stack">
      <section class="card stack">
        <div class="sync-state">
          <span class={'sync-dot' + (e ? ' bad' : '')} aria-hidden="true">
            <Icon name={e ? 'alert' : syncing.value ? 'refresh' : 'check'} size={22} />
          </span>
          <div>
            <b>{host(server.value!.url)}</b>
            <p class="hint" role="status">
              {syncing.value
                ? progress.value?.left
                  ? t.sync.left(progress.value.left)
                  : t.sync.running
                : at
                  ? t.sync.at(new Date(at).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' }))
                  : t.sync.never}
            </p>
          </div>
        </div>
        {!online ? <p class="hint">{t.sync.offlineNow}</p> : e && <p class="error-text" role="alert">{t.sync.errors[e]}</p>}
        {!e && r && !syncing.value && (
          <p class="hint">
            {r.waiting ? t.sync.waiting(r.waiting) : t.sync.allSent}
            {r.photosMissing > 0 && `. ${t.sync.photosMissing(r.photosMissing)}`}
            {r.tooBig > 0 && `. ${t.sync.tooBig(r.tooBig)}`}
          </p>
        )}
        {e === 'WIPED' ? (
          <>
            <p class="hint">{t.sync.startOverHint}</p>
            <button type="button" class="btn btn-primary" onClick={() => void startOver().catch((x) => toast(errorText(x), 'error'))}>
              {t.sync.startOver}
            </button>
          </>
        ) : (
          <button type="button" class="btn btn-primary" disabled={syncing.value} onClick={() => void syncNow()} data-testid="sync-now">
            <Icon name="refresh" size={18} />
            {t.sync.now}
          </button>
        )}
      </section>
      {conflicts.value.length > 0 && (
        <button type="button" class="wait-card" onClick={() => openLayer({ type: 'tool', name: 'conflicts' })}>
          <Icon name="alert" size={24} />
          <span class="wait-text">
            <b>{t.sync.conflicts(conflicts.value.length)}</b>
          </span>
          <Icon name="right" size={20} />
        </button>
      )}
      <button type="button" class="btn btn-block" onClick={() => openLayer({ type: 'tool', name: 'agents' })}>
        <Icon name="bot" size={18} />
        {t.agents.title}
      </button>
      <section class="card stack">
        <label class="check">
          <input type="checkbox" checked={prefs.photos} onChange={(x) => void setSyncPrefs({ photos: (x.target as HTMLInputElement).checked })} data-testid="sync-photos" />
          <span>{t.sync.photos}</span>
        </label>
        <p class="hint">{t.sync.photosHint}</p>
        {space && <p class="hint">{t.sync.space(fmtBytes(space.used), fmtBytes(Math.max(0, space.limit - space.used)))}</p>}
        {isNative() && (
          <>
            <label class="check">
              <input
                type="checkbox"
                checked={prefs.notify}
                onChange={(x) => {
                  const on = (x.target as HTMLInputElement).checked;
                  if (on) void ensureNotifications();
                  void setSyncPrefs({ notify: on });
                }}
              />
              <span>{t.sync.notify}</span>
            </label>
            <p class="hint">{t.sync.notifyHint}</p>
          </>
        )}
      </section>
      <section class="card stack">
        <h3>{t.sync.code2}</h3>
        <p class="hint">{t.sync.codeWhy}</p>
        {code ? (
          <>
            <output class="secret" data-testid="recovery-code">
              {code}
            </output>
            <CopyButton text={code} label={t.sync.copyCode} />
          </>
        ) : (
          <button type="button" class="btn" onClick={() => setCode(recoveryCode())} data-testid="show-code">
            <Icon name="key" size={18} />
            {t.sync.showCode}
          </button>
        )}
      </section>
      <p class="privacy">
        <Icon name="lock" size={20} />
        <span>{t.sync.privacy}</span>
      </p>
      <section class="card stack">
        <button
          type="button"
          class="btn"
          onClick={async () => {
            if (await confirmDialog({ title: t.sync.stop, body: t.sync.stopBody, confirm: t.sync.stop })) await forgetServerHere();
          }}
          data-testid="sync-stop"
        >
          {t.sync.stop}
        </button>
        <button
          type="button"
          class="btn btn-danger"
          onClick={async () => {
            if (!(await confirmDialog({ title: t.sync.wipe, body: t.sync.wipeBody, confirm: t.sync.wipe, danger: true }))) return;
            try {
              await remote().wipe();
              await forgetServerHere();
              toast(t.sync.wiped, 'ok');
            } catch (x) {
              toast(errorText(x), 'error');
            }
          }}
        >
          <Icon name="trash" size={18} />
          {t.sync.wipe}
        </button>
      </section>
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button type="button" class="btn" onClick={() => void copyText(text).then(setDone)}>
      <Icon name={done ? 'check' : 'copy'} size={18} />
      {done ? t.sync.copied : label}
    </button>
  );
}
