import { useEffect, useState } from 'preact/hooks';
import { fmtMedium, useT, locale } from '../../i18n';
import { toISODate } from '../../model/dates';
import { openLayer } from '../../app/nav';
import { errorText, remote, server } from '../../app/sync';
import { openExternal } from '../../platform/native';
import type { DiaryAgent, DiaryPerm, LogRow } from '../../sync/engine';
import { confirmDialog, toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { CopyButton } from './Sync';
import './sync.css';

export function AgentsTool() {
  const t = useT();
  const on = server.value;
  const [list, setList] = useState<DiaryAgent[] | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [err, setErr] = useState('');
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const load = async () => {
    if (!server.peek()) return;
    try {
      setErr('');
      const [a, l] = await Promise.all([remote().agents(), remote().log()]);
      setList(a.filter((x) => x.perms.length));
      setLog(l);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  useEffect(() => void load(), [on]);
  return (
    <div class="stack">
      <p class="lead">{t.agents.intro}</p>
      {!on ? (
        <section class="card stack">
          <p>{t.agents.needServer}</p>
          <button type="button" class="btn btn-primary" onClick={() => openLayer({ type: 'tool', name: 'sync' })}>
            {t.agents.setup}
          </button>
          <p class="hint">{t.agents.needServerPaste}</p>
          <button type="button" class="btn" onClick={() => openLayer({ type: 'tool', name: 'paste' })}>
            {t.proposals.paste}
          </button>
        </section>
      ) : (
        <>
          {err && (
            <section class="card stack">
              <p class="error-text" role="alert">
                {err}
              </p>
              <button type="button" class="btn" onClick={() => void load()}>
                {t.common.retry}
              </button>
            </section>
          )}
          {made ? (
            <Made name={made.name} secret={made.key} url={on.url} onClose={() => setMade(null)} />
          ) : (
            <Create
              onMade={(m) => {
                setMade(m);
                void load();
              }}
            />
          )}
          <section>
            <h3 class="section-title">{t.agents.list}</h3>
            {list && !list.length && <p class="empty">{t.agents.none}</p>}
            <div class="stack">
              {list?.map((a) => (
                <AgentCard key={a.id} a={a} reload={load} />
              ))}
            </div>
          </section>
        </>
      )}
      <HowTo title={t.agents.howClaude} steps={t.agents.stepsClaude} link="https://claude.ai/customize/connectors" />
      <HowTo title={t.agents.howGpt} steps={t.agents.stepsGpt} link="https://chatgpt.com/plugins" />
      <section class="card stack">
        <h3>{t.agents.ask}</h3>
        <blockquote class="say">{t.agents.askText}</blockquote>
        <CopyButton text={t.agents.askText} label={t.agents.copy} />
      </section>
      {on && (
        <section>
          <h3 class="section-title">{t.agents.log}</h3>
          {!log.length && <p class="empty">{t.agents.logEmpty}</p>}
          <ul class="list log">
            {log.slice(0, 60).map((l, i) => (
              <li key={i}>
                <span>
                  <b>{l.agent}</b> {t.agents.logRows[l.what](l.n, l.detail ?? '')}
                </span>
                <span class="hint">{new Date(l.at).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Perms({
  perms,
  direct,
  onChange,
}: {
  perms: DiaryPerm[];
  direct: boolean;
  onChange: (perms: DiaryPerm[], direct: boolean) => void;
}) {
  const t = useT();
  const flip = (p: DiaryPerm) => {
    const next = perms.includes(p) ? perms.filter((x) => x !== p) : [...perms, p];
    onChange(next, direct && next.includes('diary_propose'));
  };
  return (
    <>
      <label class="check">
        <input type="checkbox" checked={perms.includes('diary_read')} onChange={() => flip('diary_read')} />
        <span>{t.agents.read}</span>
      </label>
      <label class="check">
        <input type="checkbox" checked={perms.includes('diary_propose')} onChange={() => flip('diary_propose')} />
        <span>{t.agents.propose}</span>
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={direct}
          disabled={!perms.includes('diary_propose')}
          onChange={() => onChange(perms, !direct)}
          data-testid="agent-direct"
        />
        <span>{t.agents.direct}</span>
      </label>
      <p class="hint">{t.agents.directHint}</p>
    </>
  );
}

function Create({ onMade }: { onMade: (m: { name: string; key: string }) => void }) {
  const t = useT();
  const [name, setName] = useState(t.agents.names[0]!);
  const [perms, setPerms] = useState<DiaryPerm[]>(['diary_read', 'diary_propose']);
  const [direct, setDirect] = useState(false);
  const [busy, setBusy] = useState(false);
  const make = async (e: Event) => {
    e.preventDefault();
    if (!perms.length) return toast(t.agents.needOne, 'error');
    setBusy(true);
    try {
      const r = await remote().createAgent({ name: name.trim() || t.agents.names[2]!, perms, direct });
      onMade({ name, key: r.key });
    } catch (x) {
      toast(errorText(x), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="card stack" onSubmit={(e) => void make(e)}>
      <h3>{t.agents.add}</h3>
      <div class="row wrap">
        {t.agents.names.map((n) => (
          <button key={n} type="button" class="chip" aria-pressed={name === n} onClick={() => setName(n)}>
            {n}
          </button>
        ))}
      </div>
      <label class="field">
        <span>{t.agents.name}</span>
        <input class="input" maxLength={40} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} data-testid="agent-name" />
      </label>
      <Perms
        perms={perms}
        direct={direct}
        onChange={(p, d) => {
          setPerms(p);
          setDirect(d);
        }}
      />
      <button type="submit" class="btn btn-primary" disabled={busy} data-testid="agent-create">
        <Icon name="key" size={18} />
        {t.agents.create}
      </button>
    </form>
  );
}

function Made({ url, name, secret: key, onClose }: { url: string; name: string; secret: string; onClose: () => void }) {
  const t = useT();
  return (
    <section class="card stack" data-testid="agent-made">
      <h3>
        {t.agents.made}: {name}
      </h3>
      <p class="notice">
        <Icon name="alert" size={18} />
        <span>{t.agents.once}</span>
      </p>
      <Secret label={t.agents.addressPlain} value={`${url}/mcp`} />
      <Secret label={t.agents.keyPlain} value={key} />
      <Secret label={t.agents.addressKey} value={`${url}/mcp/${key}`} hint={t.agents.addressKeyHint} />
      <button type="button" class="btn btn-primary" onClick={onClose}>
        {t.common.done}
      </button>
    </section>
  );
}
function Secret({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const t = useT();
  return (
    <div class="stack secret-row">
      <span class="label">{label}</span>
      <output class="secret">{value}</output>
      {hint && <p class="hint">{hint}</p>}
      <CopyButton text={value} label={t.agents.copy} />
    </div>
  );
}

function AgentCard({ a, reload }: { a: DiaryAgent; reload: () => Promise<void> }) {
  const t = useT();
  return (
    <article class="card stack" data-testid="agent">
      <div class="row">
        <Icon name="bot" size={22} />
        <h3>{a.name}</h3>
      </div>
      <p class="hint">
        {a.last_used ? t.agents.lastUsed(fmtMedium(toISODate(new Date(a.last_used)))) : t.agents.neverUsed}
        {a.notes && `. ${t.agents.notes}`}
      </p>
      <Perms
        perms={a.perms}
        direct={a.direct}
        onChange={(perms, direct) => {
          if (!perms.length && !a.notes) return toast(t.agents.needOne, 'error');
          void remote()
            .updateAgent(a.id, { perms, direct })
            .then(reload)
            .catch((e) => toast(errorText(e), 'error'));
        }}
      />
      <button
        type="button"
        class="btn btn-danger"
        onClick={async () => {
          if (!(await confirmDialog({ title: t.agents.revokeTitle(a.name), body: a.notes ? t.agents.revokeNotes : t.agents.revokeBody, confirm: t.agents.revoke, danger: true }))) return;
          try {
            await remote().revokeAgent(a.id);
            toast(t.agents.revoked, 'ok');
            await reload();
          } catch (e) {
            toast(errorText(e), 'error');
          }
        }}
        data-testid="agent-revoke"
      >
        {t.agents.revoke}
      </button>
    </article>
  );
}

function HowTo({ title, steps, link }: { title: string; steps: string[]; link: string }) {
  const t = useT();
  return (
    <details class="card howto">
      <summary>{title}</summary>
      <ol>
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <button type="button" class="btn" onClick={() => void openExternal(link)}>
        <Icon name="external" size={18} />
        {t.common.open} {link.replace('https://', '')}
      </button>
      <p class="hint">{t.agents.checked}</p>
    </details>
  );
}
